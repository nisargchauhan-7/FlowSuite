import { describe, expect, it } from 'vitest';
import { parseCsv, rowsToCustomers } from '../lib/csv.js';
import { checklistProgress } from '../lib/format.js';
import { parseSse } from '../lib/realtime.js';

describe('csv', () => {
  it('handles quotes, commas, CRLF, BOM and blank lines', () => {
    const rows = parseCsv('\uFEFFName,E-mail,Company\r\n"Doe, Jane",jane@x.com,"Acme ""Co"""\r\n\r\nBob,,\r\n');
    expect(rows).toEqual([['Name', 'E-mail', 'Company'], ['Doe, Jane', 'jane@x.com', 'Acme "Co"'], ['Bob', '', '']]);
  });
  it('maps header synonyms and flags a missing name column', () => {
    const ok = rowsToCustomers(parseCsv('Full Name,Mobile\nAsha,123'));
    expect(ok.customers).toEqual([{ name: 'Asha', phone: '123' }]);
    expect(rowsToCustomers(parseCsv('a,b\n1,2')).missingName).toBe(true);
  });
});

describe('sse parser', () => {
  it('returns complete events, skips heartbeats and keeps a partial tail', () => {
    const { events, rest } = parseSse(': ping\n\ndata: {"type":"changed","resource":"tasks"}\n\ndata: {"type":"no');
    expect(events).toEqual([{ type: 'changed', resource: 'tasks' }]);
    expect(rest).toBe('data: {"type":"no');
  });
});

describe('format', () => {
  it('counts checklist progress', () => {
    expect(checklistProgress({ checklist: [{ done: true }, { done: false }] })).toEqual({ total: 2, done: 1 });
    expect(checklistProgress({})).toEqual({ total: 0, done: 0 });
  });
});
