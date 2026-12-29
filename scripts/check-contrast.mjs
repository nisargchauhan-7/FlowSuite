// WCAG contrast check for the two supplied palettes. Run: node scripts/check-contrast.mjs
// Text needs 4.5:1 (3:1 for large text and UI outlines). Soft text is ink mixed 70% / 72% into the page colour.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, pct) => a.map((v, i) => Math.round((v * pct + b[i] * (100 - pct)) / 100));
const lum = (c) => {
  const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const P = { powder: hex('#8db9f0'), lavender: hex('#e9e8f8'), peach: hex('#f5b69e'), graphite: hex('#1c1d20'), cloud: hex('#f2f4f1'), sun: hex('#ffc020') };
const cards = {
  light: mix(P.cloud, P.lavender, 82), // glass-strong card over the page
  dark: mix(P.cloud, P.graphite, 10),
};
const pairs = [
  ['light', 'body text on page', P.graphite, P.lavender, 4.5],
  ['light', 'soft text on page', mix(P.graphite, P.lavender, 70), P.lavender, 4.5],
  ['light', 'soft text on card', mix(P.graphite, P.lavender, 70), cards.light, 4.5],
  ['light', 'button text on peach', P.graphite, P.peach, 4.5],
  ['light', 'focus ring on page', P.graphite, P.lavender, 3],
  ['dark', 'body text on page', P.cloud, P.graphite, 4.5],
  ['dark', 'soft text on page', mix(P.cloud, P.graphite, 72), P.graphite, 4.5],
  ['dark', 'soft text on card', mix(P.cloud, P.graphite, 72), cards.dark, 4.5],
  ['dark', 'button text on yellow', P.graphite, P.sun, 4.5],
  ['dark', 'focus ring on page', P.sun, P.graphite, 3],
];
let bad = 0;
for (const [theme, name, fg, bg, min] of pairs) {
  const r = ratio(fg, bg);
  const ok = r >= min;
  if (!ok) bad += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${theme.padEnd(5)} ${name.padEnd(24)} ${r.toFixed(2)}:1 (needs ${min})`);
}
process.exit(bad ? 1 : 0);
