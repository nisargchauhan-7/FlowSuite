import { expect, test } from '@playwright/test';
import { PASSWORD } from './helpers.js';

async function token(request, email) {
  const res = await request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).accessToken;
}

test("another workspace's records are invisible and unreachable by id", async ({ request }) => {
  const acme = await token(request, 'owner@acme.test');
  const globex = await token(request, 'owner@globex.test');
  const acmeProjects = await (await request.get('/api/projects?limit=100', { headers: { Authorization: `Bearer ${acme}` } })).json();
  expect(acmeProjects.items.length).toBeGreaterThan(0);

  const globexList = await (await request.get('/api/projects?limit=100', { headers: { Authorization: `Bearer ${globex}` } })).json();
  const names = globexList.items.map((p) => p.name);
  for (const p of acmeProjects.items) expect(names).not.toContain(p.name);

  // guessing an Acme id from Globex must look exactly like "does not exist"
  const probe = await request.get(`/api/projects/${acmeProjects.items[0].id}`, { headers: { Authorization: `Bearer ${globex}` } });
  expect(probe.status()).toBe(404);
});
