import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getAccessToken, refreshSession } from './api.js';

// Which cached queries to refetch when the server says a resource changed.
const KEYS = {
  tasks: [['tasks'], ['projects'], ['dashboard'], ['analytics']],
  projects: [['projects'], ['dashboard'], ['analytics'], ['usage']],
  customers: [['customers']],
  org: [['members'], ['invites'], ['usage'], ['dashboard']],
  billing: [['billing'], ['invoices'], ['usage']],
  notifications: [['notifications']],
  'saved-filters': [['saved-filters']],
};

// Parse a chunk of an SSE stream into complete "data:" messages, keeping any partial tail.
export function parseSse(buffer) {
  const parts = buffer.split('\n\n');
  const rest = parts.pop();
  const events = [];
  for (const part of parts) {
    const data = part.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    if (!data) continue; // heartbeat comment
    try {
      events.push(JSON.parse(data));
    } catch {
      /* ignore malformed frames */
    }
  }
  return { events, rest };
}

// Opens one server-sent-events stream for the signed-in workspace and keeps it alive with backoff.
// Uses fetch (not EventSource) so the bearer token travels in a header, never in the URL.
export function useRealtime(userId) {
  const qc = useQueryClient();
  const [live, setLive] = useState(false);

  useEffect(() => {
    let stop = false;
    let controller;
    let retry = 0;
    let timer;

    const handle = (ev) => {
      if (ev.type === 'changed' && ev.actor !== userId) (KEYS[ev.resource] ?? []).forEach((key) => qc.invalidateQueries({ queryKey: key }));
      if (ev.type === 'notifications') qc.invalidateQueries({ queryKey: ['notifications'] });
    };

    async function connect() {
      controller = new AbortController();
      try {
        const res = await fetch('/api/events', { headers: { Authorization: `Bearer ${getAccessToken()}`, Accept: 'text/event-stream' }, credentials: 'include', signal: controller.signal });
        if (res.status === 401) {
          await refreshSession();
          throw new Error('renewed');
        }
        if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
        setLive(true);
        retry = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!stop) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSse(buffer);
          buffer = parsed.rest;
          parsed.events.forEach(handle);
        }
      } catch {
        /* fall through to reconnect */
      }
      setLive(false);
      if (stop) return;
      retry += 1;
      timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** Math.min(retry, 5)));
    }

    connect();
    return () => {
      stop = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [qc, userId]);

  return live;
}
