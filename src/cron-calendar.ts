// Reads cron schedules, says them in English, works out when they run, and finds the pile-ups.
// No imports, so the same file runs in Node and in a browser. Time zones come from Intl.

export interface Schedule {
  minutes: number[]; hours: number[]; days: number[]; months: number[];
  weekdays: number[]; // 0 is Sunday
  either: boolean; // day of month and day of week are both restricted, so one of them matching is enough
  byClock: boolean; // minute or hour starts with *, which matters when the clocks change
}

export class CronError extends Error {}

interface FieldRule { name: string; min: number; max: number; names: string[] }
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const YEAR = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const short = (names: string[]) => names.map(n => n.slice(0, 3).toUpperCase());
const RULES: FieldRule[] = [
  { name: 'minute', min: 0, max: 59, names: [] }, { name: 'hour', min: 0, max: 23, names: [] },
  { name: 'day of month', min: 1, max: 31, names: [] }, { name: 'month', min: 1, max: 12, names: short(YEAR) },
  { name: 'day of week', min: 0, max: 7, names: short(WEEK) }];
const SHORTCUTS: Record<string, string> = {
  '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
};

function parseField(text: string, rule: FieldRule): number[] {
  const bad = (why: string) => new CronError(`${rule.name}: ${why}`);
  const one = (s: string, ends = false): number => {
    const named = rule.names.indexOf(s.toUpperCase());
    if (named >= 0) return ends && s.toUpperCase() === 'SUN' ? 7 : named + rule.min; // so that FRI-SUN works
    if (!/^\d+$/.test(s)) throw bad(s ? `"${s}" is not a number${rule.names.length ? ` or a name like ${rule.names[1]}` : ''}` : `"${text}" has a piece missing`);
    if (Number(s) < rule.min || Number(s) > rule.max) throw bad(`${s} is out of range, it goes from ${rule.min} to ${rule.max}`);
    return Number(s);
  };
  const found = new Set<number>();
  for (const part of text.split(',')) {
    const [range, step, extra] = part.split('/');
    const dash = range.indexOf('-');
    let from: number, to: number;
    if (range === '*') [from, to] = [rule.min, rule.name === 'day of week' ? 6 : rule.max];
    else if (dash >= 0) {
      [from, to] = [one(range.slice(0, dash)), one(range.slice(dash + 1), true)];
      if (from > to) throw bad(`the range ${range} runs backwards`);
    } else {
      from = to = one(range);
      if (step !== undefined) throw bad(`a step needs a range or *, as in ${from}-${rule.max}/${step || 2}`);
    }
    if (extra !== undefined || (step !== undefined && !(/^\d+$/.test(step) && Number(step) > 0))) throw bad(`"${part}" has a step that is not a whole number above 0`);
    for (let n = from; n <= to; n += Number(step ?? 1)) found.add(rule.name === 'day of week' ? n % 7 : n);
  }
  return [...found].sort((a, b) => a - b);
}

export function parse(expression: string): Schedule {
  const text = expression.trim();
  if (text.startsWith('@')) {
    if (text.toLowerCase() === '@reboot') throw new CronError('@reboot runs when the machine starts, not at a time');
    const long = SHORTCUTS[text.toLowerCase()];
    if (!long) throw new CronError(`${text} is not a shortcut, there are ${Object.keys(SHORTCUTS).join(' ')}`);
    return parse(long);
  }
  const fields = text.split(/\s+/);
  if (fields.length !== 5) throw new CronError(`a schedule has 5 fields and this has ${text ? fields.length : 'none'}`);
  const [minutes, hours, days, months, weekdays] = fields.map((f, i) => parseField(f, RULES[i]));
  // Cron goes by the first character, so */2 counts as a star here.
  const star = fields.map(f => f.startsWith('*'));
  return { minutes, hours, days, months, weekdays, either: !star[2] && !star[4], byClock: star[0] || star[1] };
}

export interface Job {
  line: number; // in the crontab, from 1
  when: string; // the schedule as written
  command: string;
  label: string; // what follows " # " after the command, or the command itself
  schedule: Schedule | null;
  error: string | null;
}

export function parseCrontab(text: string): Job[] {
  const jobs: Job[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || /^[A-Za-z_]\w*\s*=/.test(line)) return;
    const m = /^(@\S+|\S+(?:\s+\S+){0,4})(?:\s+(.*))?$/.exec(line)!;
    const [, when, rest = ''] = m;
    const [, command, label] = /^(.*?)(?:\s+#\s*(.*))?$/.exec(rest)!;
    const job: Job = { line: i + 1, when, command, label: label || command || when, schedule: null, error: null };
    try {
      job.schedule = parse(when);
      if (!command) { job.schedule = null; job.error = 'there is no command after the schedule'; }
    } catch (err) {
      if (!(err instanceof CronError)) throw err;
      job.error = err.message;
    }
    jobs.push(job);
  });
  return jobs;
}

const two = (n: number) => String(n).padStart(2, '0');
const clock = (h: number, m: number) => `${two(h)}:${two(m)}`;
const list = (items: (string | number)[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const past = (m: number[]) => `${list(m)} minute${m.length === 1 && m[0] === 1 ? '' : 's'} past`;
// The gap between numbers that are evenly spaced, or 0.
const spacing = (v: number[]) => (v.length > 1 && v.every((n, i) => !i || n - v[i - 1] === v[1] - v[0]) ? v[1] - v[0] : 0);
const stretches = (v: number[]) => v.reduce<[number, number][]>((out, n) => {
  const last = out[out.length - 1];
  if (last && last[1] === n - 1) last[1] = n; else out.push([n, n]);
  return out;
}, []);

function timeWords({ minutes: m, hours: h }: Schedule): string {
  const first = m[0], last = m[m.length - 1], every = spacing(m), everyHour = spacing(h);
  const allDay = h.length === 24, steadyDay = everyHour > 1 && h.length === 24 / everyHour;
  const steady = every > 0 && m.length === 60 / every; // the same beat right round the hour
  const beat = every === 1 ? 'Every minute' : `Every ${every} minutes`;
  const blocks = stretches(h);

  if (!allDay && m.length * h.length <= 4 && !(steadyDay && h.length > 2)) return `At ${list(h.flatMap(a => m.map(b => clock(a, b))))}`;
  if (m.length === 1) {
    if (allDay) return first ? `Every hour at ${past(m)}` : 'Every hour, on the hour';
    if (steadyDay) return `Every ${everyHour} hours from ${clock(h[0], first)}`;
    if (everyHour > 1) return `Every ${everyHour} hours from ${clock(h[0], first)} to ${clock(h[h.length - 1], first)}`;
    if (blocks.length < 4 && blocks.every(([a, b]) => b > a)) return `Every hour ${list(blocks.map(([a, b]) => `from ${clock(a, first)} to ${clock(b, first)}`))}`;
    return `At ${list(h.map(a => clock(a, first)))}`;
  }
  if (steady && allDay) return beat + (first ? `, starting at ${past([first])} the hour` : '');
  if ((steady && blocks.length < 4) || (every && m.length > 3 && h.length === 1)) return `${beat} ${list(blocks.map(([a, b]) => `from ${clock(a, first)} to ${clock(b, last)}`))}`;
  const which = steady ? beat : every && m.length > 3 ? `${beat} from ${first} to ${last} minutes past` : `At ${past(m)}`;
  const hours = allDay ? 'each hour'
    : everyHour > 1 && h.length > 2 ? `every ${nth(everyHour)} hour from ${clock(h[0], 0)} to ${clock(h[h.length - 1], 0)}`
      : blocks.length === 1 ? `each hour from ${clock(h[0], 0)} to ${clock(h[h.length - 1], 0)}` : list(h.map(a => clock(a, 0)));
  return steady ? `${which} in ${hours.startsWith('e') ? '' : 'the hours '}${hours}` : `${which} ${hours}`;
}

// "At 02:30 on weekdays", "Every 15 minutes from 09:00 to 17:45, Monday to Friday"
export function describe(s: Schedule): string {
  const time = timeWords(s), at = time.startsWith('At');
  const anyDay = s.days.length === 31, anyWeekday = s.weekdays.length === 7, allYear = s.months.length === 12;
  const run = (names: string[], v: number[]) => (v.length > 2 && spacing(v) === 1 ? `${names[v[0]]} to ${names[v[v.length - 1]]}` : '');
  const months = s.months.map(n => n - 1), season = run(YEAR, months);
  const inMonths = allYear ? '' : season ? ` from ${season}` : ` in ${list(months.map(n => YEAR[n]))}`;
  const ofMonths = allYear ? ' of the month' : season ? ` of each month from ${season}` : ` of ${list(months.map(n => YEAR[n]))}`;

  const gap = spacing(s.days), d = s.days;
  const dates = (d.length > 2 && gap === 1 ? `on the ${nth(d[0])} to the ${nth(d[d.length - 1])}`
    : d.length > 3 && gap ? `on every ${nth(gap)} day from the ${nth(d[0])} to the ${nth(d[d.length - 1])}` : `on the ${list(d.map(nth))}`) + ofMonths;
  const week = s.weekdays.map(n => (n + 6) % 7).sort((a, b) => a - b), fromMonday = [...WEEK.slice(1), WEEK[0]];
  const through = run(fromMonday, week);
  const named = `on ${list(week.map(n => `${fromMonday[n]}s`))}`;
  const loose = through ? `from ${through}` : named;
  const weekdays = at && through === 'Monday to Friday' ? 'on weekdays' : through || named;

  if (s.either ? anyDay || anyWeekday : anyDay && anyWeekday) return time + (at && !time.endsWith('each hour') ? ` every day${inMonths}` : inMonths && `,${inMonths}`);
  if (anyDay) return `${time}${at && weekdays !== through ? '' : ','} ${weekdays}${inMonths}`;
  const days = `${time}${at ? '' : ','} ${dates}`;
  return anyWeekday ? days : s.either ? `${days}, and also ${loose}${inMonths}` : `${days}, but only ${loose}`;
}

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const formats = new Map<string, Intl.DateTimeFormat>();

// What the clock on the wall says at an instant, as a time in UTC so it can be added and subtracted.
export function wallTime(instant: number, zone: string): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(zone, format);
  }
  const p: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(instant)) p[type] = Number(value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
const offset = (instant: number, zone: string) => wallTime(instant, zone) - Math.floor(instant / 1000) * 1000;

// The instants at which the wall clock says this: one as a rule, two in an hour that happens
// twice, none in an hour that is skipped. For none, `jump` is the moment the clocks go forward.
export function instants(wall: number, zone: string): { at: number[]; jump: number } {
  const before = offset(wall - 15 * HOUR, zone), after = offset(wall + 13 * HOUR, zone);
  const at = [...new Set([wall - before, wall - after])].filter(t => wallTime(t, zone) === wall).sort((a, b) => a - b);
  let lo = wall - after, hi = wall - before;
  if (!at.length) while (hi - lo > MINUTE) {
    const mid = lo + Math.floor((hi - lo) / 2 / MINUTE) * MINUTE;
    if (offset(mid, zone) === after) hi = mid; else lo = mid;
  }
  return { at, jump: hi };
}

// "Mon 2026-03-02 02:30 +00:00"
export function stamp(instant: number, zone: string): string {
  const wall = wallTime(instant, zone), shift = Math.round((wall - instant) / MINUTE), far = Math.abs(shift);
  const d = new Date(wall);
  return `${WEEK[d.getUTCDay()].slice(0, 3)} ${d.toISOString().slice(0, 16).replace('T', ' ')} ${shift < 0 ? '-' : '+'}${clock(Math.floor(far / 60), far % 60)}`;
}

const monthLength = (month: number) => (month === 2 ? 29 : [4, 6, 9, 11].includes(month) ? 30 : 31);

// True for a date that does not exist, such as 31 February.
export function neverRuns(s: Schedule): boolean {
  return !s.either && !s.months.some(m => s.days.some(d => d <= monthLength(m)));
}

// Every run from an instant on, in order. The clock changes work as they do in cron:
// a job with a fixed time runs once a day whatever happens, so a skipped run happens as soon as the
// clocks have jumped, and a repeated one happens the first time only. A job with a * in its
// minute or hour follows the clock on the wall, so it skips what is skipped and repeats what is repeated.
export function* runsFrom(s: Schedule, from: number, zone: string): Generator<number> {
  if (neverRuns(s)) return;
  const first = Math.floor(wallTime(from, zone) / DAY) * DAY - DAY;
  // 29 February can be 8 years off, and 40 if it also has to be a certain weekday
  for (let day = first; day < first + 60 * 366 * DAY; day += DAY) {
    const date = new Date(day);
    if (!s.months.includes(date.getUTCMonth() + 1)) continue;
    const byDate = s.days.includes(date.getUTCDate()), byWeekday = s.weekdays.includes(date.getUTCDay());
    if (!(s.either ? byDate || byWeekday : byDate && byWeekday)) continue;

    const shift = offset(day - 15 * HOUR, zone), plain = shift === offset(day + 37 * HOUR, zone);
    const runs = new Set<number>();
    for (const h of s.hours) for (const m of s.minutes) {
      const wall = day + h * HOUR + m * MINUTE;
      if (plain) { runs.add(wall - shift); continue; }
      const { at, jump } = instants(wall, zone);
      if (s.byClock) at.forEach(t => runs.add(t)); else runs.add(at[0] ?? jump);
    }
    for (const t of [...runs].sort((a, b) => a - b)) if (t >= from) yield t;
  }
}

export function nextRuns(s: Schedule, after: number, count: number, zone: string): number[] {
  const out: number[] = [];
  if (count > 0) for (const t of runsFrom(s, after + 1, zone)) if (out.push(t) >= count) break;
  return out;
}

export function runsBetween(s: Schedule, from: number, to: number, zone: string): number[] {
  const out: number[] = [];
  for (const t of runsFrom(s, from, zone)) { if (t >= to) break; out.push(t); }
  return out;
}

export interface Crowd { jobs: number[]; first: number; times: number } // jobs by their place in the list
export interface Week {
  start: number; end: number; zone: string;
  runs: number[][]; // for each job, when it starts
  starts: Map<number, number[]>; // for each minute with a start, the jobs that start in it
  hours: number[][]; // starts in each hour, 7 days of 24, by the clock on the wall
  crowds: Crowd[]; // minutes shared by the same jobs, the biggest first
  peak: number; // the most starts in one minute
}

// All the starts in the seven days from a date, given as a wall time at midnight.
export function week(jobs: Job[], midnight: number, zone: string): Week {
  const open = (wall: number) => { const { at, jump } = instants(wall, zone); return at[0] ?? jump; };
  const start = open(midnight), end = open(midnight + 7 * DAY);
  const runs = jobs.map(j => (j.schedule ? runsBetween(j.schedule, start, end, zone) : []));
  const starts = new Map<number, number[]>(), hours = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  runs.forEach((times, job) => times.forEach(t => starts.set(t, [...(starts.get(t) ?? []), job])));
  const groups = new Map<string, Crowd>();
  for (const [t, who] of [...starts].sort((a, b) => a[0] - b[0])) {
    const wall = wallTime(t, zone) - midnight;
    hours[Math.floor(wall / DAY)][Math.floor(wall / HOUR) % 24] += who.length;
    const group = groups.get(who.join());
    if (group) group.times++; else if (who.length > 1) groups.set(who.join(), { jobs: who, first: t, times: 1 });
  }
  const crowds = [...groups.values()].sort((a, b) => b.jobs.length - a.jobs.length || b.times - a.times || a.first - b.first);
  return { start, end, zone, runs, starts, hours, crowds, peak: Math.max(0, ...[...starts.values()].map(w => w.length)) };
}

export interface Move { job: number; line: number; by: number; when: string }

// For each job in a crowded minute, the nearest move that gets it out of the crowd without leaving
// the hour, so it still runs as often. Jobs with the least room to move are placed first.
export function suggest(jobs: Job[], w: Week): Move[] {
  const taken = new Map<number, number>(), moves: Move[] = [];
  const spread = (i: number) => { const m = jobs[i].schedule!.minutes; return m[m.length - 1] - m[0]; };
  const order = jobs.map((_, i) => i).filter(i => w.runs[i].length).sort((a, b) => spread(b) - spread(a) || w.runs[b].length - w.runs[a].length || a - b);
  for (const i of order) {
    const { minutes } = jobs[i].schedule!, runs = w.runs[i];
    const crowd = (by: number) => runs.reduce((most, t) => Math.max(most, taken.get(t + by * MINUTE) ?? 0), 0);
    let best = 0, least = crowd(0);
    for (let n = 1; n < 60 && least > 0; n++) for (const by of [n, -n]) {
      if (minutes[0] + by < 0 || minutes[minutes.length - 1] + by > 59) continue;
      const c = crowd(by);
      if (c < least) [best, least] = [by, c];
    }
    for (const t of runs) taken.set(t + best * MINUTE, (taken.get(t + best * MINUTE) ?? 0) + 1);
    if (best) moves.push({ job: i, line: jobs[i].line, by: best, when: [minuteField(minutes.map(m => m + best)), ...longForm(jobs[i].when).slice(1)].join(' ') });
  }
  // one job at a time is not always the best order, so never hand back something worse
  return Math.max(0, ...taken.values()) > w.peak ? [] : moves.sort((a, b) => a.job - b.job);
}

const longForm = (when: string) => (SHORTCUTS[when.toLowerCase()] ?? when).split(/\s+/);

function minuteField(m: number[]): string {
  const every = spacing(m), last = m[m.length - 1];
  if (m.length < 3 || !every) return m.join(',');
  return every === 1 ? `${m[0]}-${last}` : `${m[0]}-${last + every > 59 ? 59 : last}/${every}`;
}

// The crontab with the moves made and everything else left as it was. The command stays in
// the same column where there is room.
export function applyMoves(text: string, jobs: Job[], moves: Move[]): string {
  const lines = text.split('\n');
  for (const { job, line, when } of moves) {
    const old = jobs[job].when, at = lines[line - 1].indexOf(old), rest = lines[line - 1].slice(at + old.length);
    const gap = rest.length - rest.trimStart().length, wide = old.length + gap;
    lines[line - 1] = lines[line - 1].slice(0, at) + when + (rest.trim() ? ' '.repeat(Math.max(1, wide - when.length)) + rest.trimStart() : rest);
  }
  return lines.join('\n');
}
