import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Single-service deployment: the API also serves the built web app.
describe('serving the built web app', () => {
  let server;
  let base;
  beforeAll(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'fs-web-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<html><head><script>document.title="x"</script></head><body>app</body></html>');
    writeFileSync(path.join(dir, 'assets', 'a.js'), 'console.log(1)');
    vi.resetModules();
    process.env.SERVE_WEB_DIR = dir;
    const { createApp } = await import('../../src/app.js');
    await new Promise((resolve) => { server = createApp().listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => { delete process.env.SERVE_WEB_DIR; server?.close(); });

  it('serves index.html for client-side routes', async () => {
    for (const url of ['/', '/login', '/projects/abc']) {
      const res = await fetch(base + url);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('app');
    }
  });
  it('serves assets with long caching, and 404s a missing asset instead of returning the page', async () => {
    const ok = await fetch(`${base}/assets/a.js`);
    expect(ok.headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${base}/assets/missing.js`)).status).toBe(404);
  });
  it('allows only the known inline script in the CSP and never sends upgrade-insecure-requests', async () => {
    const csp = (await fetch(base + '/')).headers.get('content-security-policy');
    expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
    expect(csp).not.toContain('unsafe-inline\'; ');
    expect(csp).not.toContain('upgrade-insecure-requests');
  });
  it('keeps unknown API paths as JSON 404s', async () => {
    const res = await fetch(`${base}/api/nope`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('json');
  });
});
