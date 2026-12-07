// Calendar dates as "YYYY-MM-DD" strings. Invoice dates are calendar days,
// not instants, so all arithmetic is done in UTC on midnight.

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** @param {string} date */
export function assertDate(date) {
  if (!ISO.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error(`"${date}" is not a YYYY-MM-DD date`);
  return date;
}

/** @param {string} date @param {number} days */
export function addDays(date, days) {
  const d = new Date(`${assertDate(date)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${assertDate(b)}T00:00:00Z`) - Date.parse(`${assertDate(a)}T00:00:00Z`)) / 86400000);
}

/** 0 = Sunday ... 6 = Saturday */
export const weekday = (date) => new Date(`${assertDate(date)}T00:00:00Z`).getUTCDay();

/** "2026-10" -> "October 2026" */
export function periodLabel(period) {
  const [y, m] = period.split('-').map(Number);
  if (!y || !m || m > 12) throw new Error(`"${period}" is not a YYYY-MM period`);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[m - 1]} ${y}`;
}

/** The month before the one containing date: "2026-11-02" -> "2026-10" */
export function previousPeriod(date) {
  const [y, m] = assertDate(date).split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** "2026-11-02" -> "2 Nov 2026" */
export function formatDate(date) {
  const [y, m, d] = assertDate(date).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

/** True on the first Monday-to-Friday day of the month: the run's schedule fires on the 1st to 3rd and only proceeds on this one. */
export function isFirstWeekday(date) {
  const d = Number(assertDate(date).slice(8, 10));
  for (let day = 1; day <= d; day++) {
    const wd = weekday(`${date.slice(0, 8)}${String(day).padStart(2, '0')}`);
    if (wd !== 0 && wd !== 6) return day === d;
  }
  return false;
}
