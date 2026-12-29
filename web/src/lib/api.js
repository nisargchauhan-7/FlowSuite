// Thin fetch wrapper: bearer access token kept in memory only, httpOnly refresh cookie for renewal.
let accessToken = null;
let refreshing = null;
const listeners = new Set();
let sessionExpiredHandler = () => {};

export const setAccessToken = (t) => {
  accessToken = t;
};
export const getAccessToken = () => accessToken;
export const onSessionExpired = (fn) => {
  sessionExpiredHandler = fn;
};
// Subscribers are told about plan-limit failures so one global dialog can offer the upgrade.
export const onPlanError = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || 'Something went wrong. Please try again.');
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
    this.requestId = body?.error?.requestId;
  }
}

async function raw(path, { method = 'GET', body, headers, blob } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { error: { code: 'NETWORK', message: 'Cannot reach the server. Check your connection and try again.' } });
  }
  if (blob && res.ok) return res.blob();
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export function refreshSession() {
  refreshing ??= raw('/auth/refresh', { method: 'POST', body: {} })
    .then((r) => {
      accessToken = r.accessToken;
      return r;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const RENEWABLE = new Set(['TOKEN_EXPIRED', 'UNAUTHENTICATED', 'INVALID_TOKEN']);

export async function api(path, opts) {
  try {
    return await raw(path, opts);
  } catch (e) {
    if (e.status === 401 && RENEWABLE.has(e.code) && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh')) {
      try {
        await refreshSession();
      } catch {
        sessionExpiredHandler();
        throw e;
      }
      return raw(path, opts);
    }
    if (e.code === 'PLAN_LIMIT_REACHED' || e.code === 'API_LIMIT_EXCEEDED') listeners.forEach((fn) => fn(e));
    throw e;
  }
}

export const get = (path) => api(path);
export const post = (path, body = {}) => api(path, { method: 'POST', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const del = (path, body) => api(path, { method: 'DELETE', body });

export const qs = (params) => {
  const s = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '' && v !== false) s.set(k, String(v));
  });
  const str = s.toString();
  return str ? `?${str}` : '';
};

export async function download(path, filename) {
  const blob = await api(path, { blob: true });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// Fire-and-forget crash report. Never throws, never blocks the UI, sends no personal data.
export function reportClientError(error, extra = {}) {
  try {
    const body = JSON.stringify({
      message: String(error?.message ?? error).slice(0, 500),
      stack: String(error?.stack ?? '').slice(0, 4000),
      url: window.location.pathname,
      ...extra,
    });
    if (navigator.sendBeacon) navigator.sendBeacon('/api/client-errors', new Blob([body], { type: 'application/json' }));
    else fetch('/api/client-errors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    /* reporting must never cause another error */
  }
}
