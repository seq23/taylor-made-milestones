// Dates are plain YYYY-MM-DD strings in the shop's timezone (default Central). Never new Date() math on local time.
export function todayIn(tz = 'America/Chicago', now = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return p; // en-CA gives YYYY-MM-DD
}
export function hourIn(tz = 'America/Chicago', now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(now));
}
const parts = (d) => d.split('-').map(Number);
const utc = (d) => { const [y, m, dd] = parts(d); return Date.UTC(y, m - 1, dd); };
const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d, n) => fmt(utc(d) + n * 86400000);
export const diffDays = (a, b) => Math.round((utc(a) - utc(b)) / 86400000); // a - b
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && fmt(utc(s)) === s;
export function weekday(d) { return new Date(utc(d)).getUTCDay(); } // 0 = Sunday
export function pretty(d, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Date(utc(d)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
}
export const prettyYear = (d) => pretty(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

function nthWeekday(year, month, wd, n) { // month 1-12, wd 0=Sun, n=1.. or -1 for last
  if (n > 0) {
    const first = weekday(`${year}-${String(month).padStart(2, '0')}-01`);
    const day = 1 + ((wd - first + 7) % 7) + (n - 1) * 7;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  throw new Error('only positive n supported');
}
export function easter(year) { // Meeus/Jones/Butcher
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
// rule: fixed:MM-DD | nth:M:weekday:n | easter
export function holidayDate(rule, year) {
  if (rule === 'easter') return easter(year);
  const [kind, ...a] = rule.split(':');
  if (kind === 'fixed') return `${year}-${a[0]}`;
  if (kind === 'nth') return nthWeekday(year, Number(a[0]), Number(a[1]), Number(a[2]));
  throw new Error('bad holiday rule ' + rule);
}

// The next occurrence of a holiday occasion on or after `today`. The day AFTER the holiday it rolls to the next one.
export function nextOccurrence(occ, today) {
  const y = Number(today.slice(0, 4));
  const useOverride = occ.date_override && occ.date_override >= today;
  let date;
  if (useOverride) date = occ.date_override;
  else {
    date = holidayDate(occ.rule, y);
    if (date < today) date = holidayDate(occ.rule, y + 1);
  }
  const orderBy = useOverride && occ.order_by_override ? occ.order_by_override : addDays(date, -(occ.cutoff_days ?? 9));
  return { date, orderBy };
}

// Status of one holiday occasion today. Cutoff day itself is still before the cutoff (order by Fri 5 Feb = Feb 5 is fine).
export function occasionStatus(occ, today) {
  if (occ.kind !== 'holiday') return { holiday: false, date: null, orderBy: null, pastCutoff: false };
  const { date, orderBy } = nextOccurrence(occ, today);
  return { holiday: true, date, orderBy, pastCutoff: today > orderBy };
}

// The one holiday the banner talks about: the soonest upcoming holiday (switches the day after each holiday).
export function bannerOccasion(occasions, today) {
  let best = null;
  for (const o of occasions) {
    if (!o.active || o.kind !== 'holiday') continue;
    const s = occasionStatus(o, today);
    if (!best || s.date < best.s.date) best = { o, s };
  }
  return best;
}
