import { describe, expect, it } from 'vitest';
import { logger } from '../../src/lib/logger.js';
import { open, seal } from '../../src/lib/secretBox.js';
import { base32Decode, base32Encode, generateRecoveryCodes, generateSecret, hotp, otpauthUrl, totp, verifyTotp } from '../../src/lib/totp.js';
import * as templates from '../../src/services/emailTemplates.js';
import { publish, subscribe, subscriberCount } from '../../src/services/events.js';
import { computeProration } from '../../src/services/proration.js';
import { describeTaskChanges } from '../../src/services/taskActivity.js';

// RFC 6238 appendix B test secret ("12345678901234567890" in ASCII)
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (RFC 6238)', () => {
  it('matches the published test vectors', () => {
    expect(totp(RFC_SECRET, 59 * 1000)).toBe('287082');
    expect(totp(RFC_SECRET, 1111111109 * 1000)).toBe('081804');
    expect(totp(RFC_SECRET, 1234567890 * 1000)).toBe('005924');
    expect(totp(RFC_SECRET, 2000000000 * 1000)).toBe('279037');
  });
  it('round-trips base32', () => {
    const s = generateSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(s))).toBe(s);
    expect(hotp(s, 1)).toHaveLength(6);
  });
  it('accepts one step of clock drift, rejects the rest, and blocks replays', () => {
    const t = 1_700_000_000_000;
    const now = totp(RFC_SECRET, t);
    expect(verifyTotp(RFC_SECRET, now, { timeMs: t })).toBeTypeOf('number');
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, t - 30_000), { timeMs: t })).toBeTypeOf('number');
    expect(verifyTotp(RFC_SECRET, totp(RFC_SECRET, t - 90_000), { timeMs: t })).toBeNull();
    const step = verifyTotp(RFC_SECRET, now, { timeMs: t });
    expect(verifyTotp(RFC_SECRET, now, { timeMs: t, lastStep: step })).toBeNull(); // same code again
    expect(verifyTotp(RFC_SECRET, 'abcdef', { timeMs: t })).toBeNull();
    expect(verifyTotp(RFC_SECRET, '12345', { timeMs: t })).toBeNull();
  });
  it('builds an otpauth link and unique recovery codes', () => {
    expect(otpauthUrl({ secret: 'ABC', account: 'a@b.test' })).toContain('otpauth://totp/FlowSuite:a%40b.test?secret=ABC');
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(8);
    expect(codes[0]).toMatch(/^[0-9a-f]{5}-[0-9a-f]{5}$/);
  });
});

describe('secretBox', () => {
  it('encrypts and decrypts, and tampering fails', () => {
    const boxed = seal('JBSWY3DPEHPK3PXP');
    expect(boxed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(open(boxed)).toBe('JBSWY3DPEHPK3PXP');
    const [iv, tag, enc] = boxed.split('.');
    const bad = [iv, tag, Buffer.from(Buffer.from(enc, 'base64').map((b) => b ^ 1)).toString('base64')].join('.');
    expect(() => open(bad)).toThrow();
  });
});

describe('proration', () => {
  const periodStart = new Date('2026-12-01T00:00:00Z');
  const periodEnd = new Date('2026-12-31T00:00:00Z');
  it('charges the difference for the unused part when upgrading', () => {
    const r = computeProration({ currentPrice: 499, newPrice: 999, periodStart, periodEnd, now: new Date('2026-12-16T00:00:00Z') });
    expect(r.daysRemaining).toBe(15);
    expect(r.credit).toBe(249.5);
    expect(r.charge).toBe(499.5);
    expect(r.net).toBe(250);
  });
  it('gives a credit when downgrading', () => {
    const r = computeProration({ currentPrice: 999, newPrice: 499, periodStart, periodEnd, now: new Date('2026-12-16T00:00:00Z') });
    expect(r.net).toBe(-250);
  });
  it('is zero at the end of the period and full price at the start', () => {
    expect(computeProration({ currentPrice: 499, newPrice: 999, periodStart, periodEnd, now: periodEnd }).net).toBe(0);
    expect(computeProration({ currentPrice: 499, newPrice: 999, periodStart, periodEnd, now: periodStart }).net).toBe(500);
    expect(computeProration({ currentPrice: 499, newPrice: 999, periodStart, periodEnd, now: new Date('2027-02-01') }).net).toBe(0);
  });
});

describe('task history sentences', () => {
  const before = { title: 'A', description: 'd', status: 'TODO', priority: 'LOW', assigneeId: 'u1', dueDate: '2026-12-20', labels: ['bug'], checklist: [] };
  const name = (id) => ({ u1: 'Meera', u2: 'Kabir' })[id];
  it('reports only real changes', () => {
    expect(describeTaskChanges(before, { title: 'A', status: 'TODO' }, name)).toEqual([]);
    expect(describeTaskChanges(before, { status: 'DONE', priority: 'HIGH' }, name)).toEqual(['changed status from To do to Done', 'changed priority from Low to High']);
  });
  it('describes assignment, due date and labels', () => {
    expect(describeTaskChanges(before, { assigneeId: 'u2' }, name)).toEqual(['assigned the task to Kabir']);
    expect(describeTaskChanges(before, { assigneeId: null }, name)).toEqual(['unassigned the task']);
    expect(describeTaskChanges(before, { dueDate: '2026-12-25' }, name)[0]).toMatch(/^set the due date to 25 Dec 2026$/);
    expect(describeTaskChanges(before, { dueDate: '2026-12-20' }, name)).toEqual([]);
    expect(describeTaskChanges(before, { dueDate: null }, name)).toEqual(['removed the due date']);
    expect(describeTaskChanges(before, { labels: ['bug'] }, name)).toEqual([]);
    expect(describeTaskChanges(before, { labels: ['bug', 'ui'] }, name)).toEqual(['updated the labels']);
    expect(describeTaskChanges(before, { checklist: [{ title: 'x' }, { title: 'y' }] }, name)).toEqual(['added 2 checklist items']);
  });
});

describe('email templates', () => {
  it('include the link in both html and text and escape user-supplied text', () => {
    const m = templates.invite({ organizationName: 'Acme <b>', invitedBy: 'Dia "D"', role: 'Member', url: 'https://x.test/a?b=1&c=2' });
    expect(m.html).toContain('Acme &lt;b&gt;');
    expect(m.html).not.toContain('Acme <b>');
    expect(m.html).toContain('b=1&amp;c=2');
    expect(m.text).toContain('https://x.test/a?b=1&c=2');
    expect(m.subject).toContain('invited you');
  });
  it('builds every message with a subject, html and text', () => {
    for (const m of [
      templates.verifyEmail({ name: 'A', url: 'https://x.test' }),
      templates.resetPassword({ name: 'A', url: 'https://x.test' }),
      templates.paymentFailed({ organizationName: 'O', plan: 'starter', graceEnds: 'Mon' }),
      templates.taskAssigned({ title: 'T', assignedBy: 'B', projectUrl: 'https://x.test' }),
    ]) {
      expect(m.subject).toBeTruthy();
      expect(m.html).toContain('<html');
      expect(m.text.length).toBeGreaterThan(20);
    }
  });
});

describe('realtime hub', () => {
  const fakeRes = () => ({ frames: [], write(f) { this.frames.push(f); } });
  it('delivers to the right organization and user only, and unsubscribes', () => {
    const a = fakeRes(); const b = fakeRes(); const other = fakeRes();
    const offA = subscribe('org1', 'u1', a);
    const offB = subscribe('org1', 'u2', b);
    subscribe('org2', 'u9', other);
    expect(publish('org1', { type: 'changed', resource: 'tasks' })).toBe(2);
    expect(JSON.parse(a.frames[0].replace('data: ', '')).resource).toBe('tasks');
    expect(publish('org1', { type: 'notifications' }, { userIds: ['u2'] })).toBe(1);
    expect(a.frames).toHaveLength(1);
    expect(b.frames).toHaveLength(2);
    expect(other.frames).toHaveLength(0);
    offA(); offB();
    expect(publish('org1', { type: 'x' })).toBe(0);
    expect(subscriberCount()).toBe(1);
  });
});

describe('logger', () => {
  it('redacts secrets in structured fields', () => {
    const out = logger.safe({ email: 'a@b.test', password: 'hunter2', nested: { accessToken: 'abc', ok: 1 }, authorization: 'Bearer x' });
    expect(out.password).toBe('[redacted]');
    expect(out.nested.accessToken).toBe('[redacted]');
    expect(out.authorization).toBe('[redacted]');
    expect(out.nested.ok).toBe(1);
    expect(out.email).toBe('a@b.test');
  });
});
