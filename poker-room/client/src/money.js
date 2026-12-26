// Chip amounts. On a cents table the server counts in cents (25 = 0.25);
// everything people read or type is in dollars-and-cents.
let cents = false;

export function setCents(on) {
  cents = Boolean(on);
}

export const isCents = () => cents;

// Amount for display.
export function fmt(n) {
  const v = Number(n || 0);
  if (!cents) return v.toLocaleString();
  return (v / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Server units -> the number shown in an input box, and back.
export const toInput = (n) => (cents ? Number(n || 0) / 100 : Number(n || 0));
export const fromInput = (v) => (cents ? Math.round(Number(v) * 100) : Math.round(Number(v)));
export const inputStep = () => (cents ? 0.01 : 1);
