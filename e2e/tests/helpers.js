import crypto from 'node:crypto';

export const PASSWORD = 'Passw0rd!';

export async function signIn(page, email, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
}

export async function signInAndWait(page, email) {
  await signIn(page, email);
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
}

export const uniqueEmail = (tag = 'e2e') => `${tag}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.test`;

// ---- minimal TOTP (RFC 6238), same algorithm authenticator apps use
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(s) {
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += B32.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export function totp(secret, at = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const code = (h.readUInt32BE(o) & 0x7fffffff) % 1e6;
  return String(code).padStart(6, '0');
}

// Reads the newest email sent to `to` from the local Mailpit inbox.
export async function latestEmail(request, to, { retries = 15 } = {}) {
  const base = process.env.MAILPIT_URL || 'http://localhost:8025';
  for (let i = 0; i < retries; i += 1) {
    const res = await request.get(`${base}/api/v1/search`, { params: { query: `to:${to}` } }).catch(() => null);
    if (res?.ok()) {
      const body = await res.json();
      if (body.messages?.length) {
        const msg = await (await request.get(`${base}/api/v1/message/${body.messages[0].ID}`)).json();
        return msg;
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}
