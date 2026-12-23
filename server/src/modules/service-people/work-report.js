const dayMs = 86400000;
const dhakaOffset = 6 * 3600000;
export const localDate = time => new Date(Number(new Date(time)) + dhakaOffset).toISOString().slice(0, 10);

// The owner sees pay. Personal history uses the same dates and durations
// without the customer or pay fields. Pre-migration sessions kept whole minutes.
export function workReport(sessions, now, owner = false, receiptMonths = []) {
  const today = localDate(now);
  const current = today.slice(0, 7);
  const previous = localDate(Date.parse(current + '-01') - dayMs).slice(0, 7);
  const months = new Map();
  let seconds = 0;
  let jobs = 0;

  function monthFor(key) {
    if (!months.has(key)) months.set(key, {
      key, seconds: 0, days: [], ...(owner && { pay: 0, completedPay: 0 }),
    });
    return months.get(key);
  }
  monthFor(current);
  monthFor(previous);
  // Demo receipts can exist even when the worker has never clocked in.
  receiptMonths.forEach(monthFor);
  const days = new Map();
  for (const row of sessions) {
    let start = new Date(row.started_at).getTime();
    let remaining = row.worked_seconds ?? row.worked_minutes * 60;
    seconds += remaining;
    if (row.work_type === 'service' && !row.active) jobs++;
    // A clock running across midnight contributes to both dates.
    do {
      const date = localDate(start);
      const midnight = Date.parse(date) - dhakaOffset + dayMs;
      const span = Math.min(remaining, Math.ceil((midnight - start) / 1000));
      if (!days.has(date)) {
        const day = { date, seconds: 0, entries: [] };
        days.set(date, day);
        monthFor(date.slice(0, 7)).days.push(day);
      }
      const day = days.get(date);
      day.seconds += span;
      day.entries.push({
        kind: row.work_type, role: row.service_name, seconds: span,
        start: new Date(start), end: remaining > span ? new Date(midnight) : row.ended_at,
        acceptedAt: row.booking_accepted_at, active: Boolean(row.active && remaining === span),
        ...(owner && { rate: row.hourly_wage, customer: row.customer_name, completed: !row.active }),
      });
      remaining -= span;
      start = midnight;
    } while (remaining > 0);
  }
  for (const month of months.values()) {
    month.days.sort((a, b) => b.date.localeCompare(a.date));
    for (const day of month.days) {
      month.seconds += day.seconds;
      if (owner) {
        // Rate in poisha per hour. Round once per day, then sum the daily amounts.
        const weighted = (sum, e) => sum + Math.round(Number(e.rate) * 100) * e.seconds;
        day.pay = Math.round(day.entries.reduce(weighted, 0) / 3600);
        month.pay += day.pay;
        month.completedPay += Math.round(day.entries.filter(e => e.completed).reduce(weighted, 0) / 3600);
      }
    }
  }
  return { seconds, jobs, months: [...months.values()].sort((a, b) => b.key.localeCompare(a.key)) };
}
