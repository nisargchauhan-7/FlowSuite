const DAY = 86400000;
const round2 = (n) => Math.round(n * 100) / 100;

// Mid-cycle plan change: credit the unused part of the current plan, charge the same part of the new plan.
// Positive `net` = the customer pays now (upgrade); negative = credit towards the next invoice (downgrade).
export function computeProration({ currentPrice, newPrice, periodStart, periodEnd, now = new Date() }) {
  const start = new Date(periodStart).getTime();
  const end = new Date(periodEnd).getTime();
  const total = end - start;
  const remaining = Math.min(Math.max(end - now.getTime(), 0), Math.max(total, 0));
  const fraction = total > 0 ? remaining / total : 0;
  const credit = round2(currentPrice * fraction);
  const charge = round2(newPrice * fraction);
  return { fraction: round2(fraction * 1000) / 1000, daysRemaining: Math.ceil(remaining / DAY), credit, charge, net: round2(charge - credit) };
}
