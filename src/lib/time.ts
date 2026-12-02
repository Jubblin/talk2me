/** "just now", "5 min ago", "3 h ago", or a date, for activity lists. */
export function ago(t: number, nowMs = Date.now()): string {
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const startOfToday = (nowMs = Date.now()) => {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
