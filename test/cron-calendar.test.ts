import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CronError, applyMoves, describe, neverRuns, nextRuns, parse, parseCrontab, runsBetween, stamp, suggest, wallTime, week } from '../src/cron-calendar.ts';

const MINUTE = 60000, DAY = 1440 * MINUTE;
const utc = (s: string) => Date.parse(`${s}Z`);
// The next runs as "03-29 02:30 +01:00", from a time in UTC.
const next = (when: string, from: string, n: number, zone = 'UTC') => nextRuns(parse(when), utc(from), n, zone).map(t => stamp(t, zone).slice(9));

test('lists, ranges, steps and names', () => {
  const s = parse('0,30 8-10 */10 JAN,jun-aug MON-fri');
  assert.deepEqual([s.minutes, s.hours, s.days, s.months, s.weekdays], [[0, 30], [8, 9, 10], [1, 11, 21, 31], [1, 6, 7, 8], [1, 2, 3, 4, 5]]);
  assert.deepEqual(parse('5-59/15,0,5 * * * *').minutes, [0, 5, 20, 35, 50]);
});

test('Sunday is 0, 7 and SUN, at either end of a range', () => {
  for (const day of ['0', '7', 'SUN', 'sun', '0,7']) assert.deepEqual(parse(`0 0 * * ${day}`).weekdays, [0], day);
  for (const days of ['5-7', 'FRI-SUN', 'FRI-7']) assert.deepEqual(parse(`0 0 * * ${days}`).weekdays, [0, 5, 6], days);
  assert.deepEqual(parse('0 0 * * SUN-TUE').weekdays, [0, 1, 2]);
  assert.equal(parse('0 0 * * 0-7').weekdays.length, 7);
});

test('shortcuts', () => {
  assert.deepEqual(parse('@daily'), parse('0 0 * * *'));
  assert.deepEqual(parse('@Weekly'), parse('0 0 * * 0'));
  assert.throws(() => parse('@reboot'), /when the machine starts/);
  assert.throws(() => parse('@often'), /not a shortcut/);
});

test('errors name the field and what is wrong with it', () => {
  const says = (when: string, message: string) => assert.throws(() => parse(when), (e: unknown) => e instanceof CronError && e.message === message, `${when} should give: ${message}`);
  says('60 * * * *', 'minute: 60 is out of range, it goes from 0 to 59');
  says('0 24 * * *', 'hour: 24 is out of range, it goes from 0 to 23');
  says('0 0 0 * *', 'day of month: 0 is out of range, it goes from 1 to 31');
  says('0 0 * 13 *', 'month: 13 is out of range, it goes from 1 to 12');
  says('0 0 * FOO *', 'month: "FOO" is not a number or a name like FEB');
  says('0 0 * * 8', 'day of week: 8 is out of range, it goes from 0 to 7');
  says('0 17-9 * * *', 'hour: the range 17-9 runs backwards');
  says('5/15 * * * *', 'minute: a step needs a range or *, as in 5-59/15');
  says('*/0 * * * *', 'minute: "*/0" has a step that is not a whole number above 0');
  says('*/5/2 * * * *', 'minute: "*/5/2" has a step that is not a whole number above 0');
  says('1,,2 * * * *', 'minute: "1,,2" has a piece missing');
  says('0 0 L * *', 'day of month: "L" is not a number');
  says('0 0 * *', 'a schedule has 5 fields and this has 4');
  says('0 0 0 * * *', 'a schedule has 5 fields and this has 6');
  says('', 'a schedule has 5 fields and this has none');
});

test('descriptions', () => {
  const said: Record<string, string> = {
    '* * * * *': 'Every minute',
    '*/15 * * * *': 'Every 15 minutes',
    '5-59/15 * * * *': 'Every 15 minutes, starting at 5 minutes past the hour',
    '*/7 * * * *': 'Every 7 minutes from 0 to 56 minutes past each hour',
    '0 * * * *': 'Every hour, on the hour',
    '1 * * * *': 'Every hour at 1 minute past',
    '5,10,40 * * * *': 'At 5, 10 and 40 minutes past each hour',
    '30 2 * * 1-5': 'At 02:30 on weekdays',
    '30 2 * * *': 'At 02:30 every day',
    '*/15 9-17 * * 1-5': 'Every 15 minutes from 09:00 to 17:45, Monday to Friday',
    '0 9-12,14-17 * * *': 'Every hour from 09:00 to 12:00 and from 14:00 to 17:00',
    '0-10 9 * * *': 'Every minute from 09:00 to 09:10',
    '0 */6 * * *': 'Every 6 hours from 00:00',
    '0 8-18/2 * * MON': 'Every 2 hours from 08:00 to 18:00, on Mondays',
    '0 6,12,18 * * *': 'At 06:00, 12:00 and 18:00 every day',
    '5,17,40 1,5,9 * * *': 'At 5, 17 and 40 minutes past every 4th hour from 01:00 to 09:00 every day',
    '*/15 0,3,7,20,22 * * *': 'Every 15 minutes in the hours 00:00, 03:00, 07:00, 20:00 and 22:00',
    '0 4 * * 2-4': 'At 04:00, Tuesday to Thursday',
    '0 4 * * 6,0': 'At 04:00 on Saturdays and Sundays',
    '0 4 1,15 * *': 'At 04:00 on the 1st and 15th of the month',
    '0 4 1-7 6-8 *': 'At 04:00 on the 1st to the 7th of each month from June to August',
    '0 4 * 6 *': 'At 04:00 every day in June',
    '0 0 1 */3 *': 'At 00:00 on the 1st of January, April, July and October',
    '0 0 13 * 5': 'At 00:00 on the 13th of the month, and also on Fridays',
    '0 0 13 6 5-7': 'At 00:00 on the 13th of June, and also from Friday to Sunday in June',
    '0 0 */2 * 1': 'At 00:00 on every 2nd day from the 1st to the 31st of the month, but only on Mondays',
    '0 0 1-31 * 1': 'At 00:00 every day',
    '@weekly': 'At 00:00 on Sundays'
  };
  for (const [when, english] of Object.entries(said)) assert.equal(describe(parse(when)), english, when);
});

test('day of month and day of week: either is enough', () => {
  // 1 May 2026 is a Friday
  assert.deepEqual(next('0 0 13 * 5', '2026-05-01T12:00', 4), ['05-08 00:00 +00:00', '05-13 00:00 +00:00', '05-15 00:00 +00:00', '05-22 00:00 +00:00']);
  // but not when one of them starts with a star: then both have to match, as in cron
  assert.deepEqual(next('0 0 */2 * 5', '2026-05-01T12:00', 2), ['05-15 00:00 +00:00', '05-29 00:00 +00:00']);
  assert.deepEqual(next('0 0 13 * *', '2026-05-01T12:00', 2), ['05-13 00:00 +00:00', '06-13 00:00 +00:00']);
});

test('leap years', () => {
  const leap = (from: string, n: number) => nextRuns(parse('0 12 29 2 *'), utc(from), n, 'UTC').map(t => new Date(t).toISOString().slice(0, 10));
  assert.deepEqual(leap('2026-01-01T00:00', 2), ['2028-02-29', '2032-02-29']);
  assert.deepEqual(leap('2096-03-01T00:00', 1), ['2104-02-29']); // 2100 is not one
  assert.deepEqual(nextRuns(parse('0 0 29 2 */6'), utc('2026-01-01T00:00'), 2, 'UTC').map(t => stamp(t, 'UTC').slice(0, 14)), ['Sun 2032-02-29', 'Sat 2048-02-29']);
});

test('a date that does not exist never runs', () => {
  for (const when of ['0 0 31 2 *', '0 0 30 2 *', '0 0 31 4,6,9,11 *', '0 0 31 2 */2']) {
    assert.equal(neverRuns(parse(when)), true, when);
    assert.deepEqual(nextRuns(parse(when), utc('2026-01-01T00:00'), 1, 'UTC'), []);
  }
  for (const when of ['0 0 29 2 *', '0 0 31 2,3 *', '0 0 31 2 1']) assert.equal(neverRuns(parse(when)), false, when);
});

test('London: the hour that is skipped in March', () => {
  // 01:00 to 02:00 on 29 March 2026 does not happen
  assert.deepEqual(next('30 1 * * *', '2026-03-28T00:00', 3, 'Europe/London'), ['03-28 01:30 +00:00', '03-29 02:00 +01:00', '03-30 01:30 +01:00']);
  assert.deepEqual(next('30 * * * *', '2026-03-29T00:00', 3, 'Europe/London'), ['03-29 00:30 +00:00', '03-29 02:30 +01:00', '03-29 03:30 +01:00']);
  assert.deepEqual(next('10,50 1 * * *', '2026-03-29T00:00', 2, 'Europe/London'), ['03-29 02:00 +01:00', '03-30 01:10 +01:00']);
});

test('London: the hour that happens twice in October', () => {
  assert.deepEqual(next('30 1 * * *', '2026-10-24T12:00', 2, 'Europe/London'), ['10-25 01:30 +01:00', '10-26 01:30 +00:00']);
  assert.deepEqual(next('30 * * * *', '2026-10-24T23:00', 4, 'Europe/London'), ['10-25 00:30 +01:00', '10-25 01:30 +01:00', '10-25 01:30 +00:00', '10-25 02:30 +00:00']);
});

test('Sydney: the same two changes, the other way round the year', () => {
  // clocks go back at 03:00 on 5 April 2026 and forward at 02:00 on 4 October
  assert.deepEqual(next('30 2 * * *', '2026-04-04T00:00', 2, 'Australia/Sydney'), ['04-05 02:30 +11:00', '04-06 02:30 +10:00']);
  assert.deepEqual(next('30 */2 * * *', '2026-04-04T15:00', 3, 'Australia/Sydney'), ['04-05 02:30 +11:00', '04-05 02:30 +10:00', '04-05 04:30 +10:00']);
  assert.deepEqual(next('30 2 * * *', '2026-10-03T00:00', 2, 'Australia/Sydney'), ['10-04 03:00 +11:00', '10-05 02:30 +11:00']);
  assert.deepEqual(next('30 */2 * * *', '2026-10-03T14:00', 2, 'Australia/Sydney'), ['10-04 00:30 +10:00', '10-04 04:30 +11:00']);
});

const TABLE = `# a comment
PATH=/usr/bin:/bin
  MAILTO = someone

*/5 * * * *  poll --all   # poll the queue
0 2 * * *\tload --table a "b # c"
@daily tidy
0 99 * * * broken
15 3 * * *
`;

test('reading a crontab', () => {
  const jobs = parseCrontab(TABLE);
  assert.deepEqual(jobs.map(j => [j.line, j.when, j.command, j.label]), [
    [5, '*/5 * * * *', 'poll --all', 'poll the queue'], [6, '0 2 * * *', 'load --table a "b', 'c"'],
    [7, '@daily', 'tidy', 'tidy'], [8, '0 99 * * *', 'broken', 'broken'], [9, '15 3 * * *', '', '15 3 * * *']]);
  assert.deepEqual(jobs.map(j => j.error), [null, null, null, 'hour: 99 is out of range, it goes from 0 to 23', 'there is no command after the schedule']);
  assert.deepEqual(parseCrontab(TABLE.replaceAll('\n', '\r\n')), jobs);
});

const MONDAY = utc('2026-03-02T00:00');
const peak = (text: string, zone = 'Europe/London') => week(parseCrontab(text), MONDAY, zone).peak;

test('pile-ups over a week', () => {
  const w = week(parseCrontab('0 2 * * * a\n0 2 * * 1-5 b\n0 * * * * c\n30 9 * * 1 d\nnot a job\n'), MONDAY, 'Europe/London');
  assert.equal(w.peak, 3);
  assert.deepEqual(w.crowds.map(c => [c.jobs, c.times, stamp(c.first, 'UTC')]), [[[0, 1, 2], 5, 'Mon 2026-03-02 02:00 +00:00'], [[0, 2], 2, 'Sat 2026-03-07 02:00 +00:00']]);
  assert.deepEqual(w.hours.map(day => day[2]), [3, 3, 3, 3, 3, 2, 2]);
  assert.equal(w.hours[0][9], 2);
  assert.equal(w.hours.flat().reduce((a, b) => a + b), 7 + 5 + 168 + 1);
});

test('a week is seven days by the clock, not 168 hours', () => {
  const hourly = parseCrontab('0 * * * * a');
  assert.equal(week(hourly, utc('2026-03-23T00:00'), 'Europe/London').runs[0].length, 167);
  const back = week(hourly, utc('2026-10-19T00:00'), 'Europe/London');
  assert.equal(back.runs[0].length, 169);
  assert.equal(back.hours[6][1], 2);
});

test('spreading jobs out', () => {
  const text = '# keep me\n*/15 * * * *  a\n0 * * * *\tb # hourly\n@daily        c\n0 0 * * 0     d\n59 23 * * *   e\n59 23 * * *   f\n';
  const jobs = parseCrontab(text), moves = suggest(jobs, week(jobs, MONDAY, 'Europe/London'));
  assert.deepEqual(moves.map(m => [m.line, m.by, m.when]), [[3, 1, '1 * * * *'], [4, 2, '2 0 * * *'], [5, 3, '3 0 * * 0'], [7, -1, '58 23 * * *']]);
  const after = applyMoves(text, jobs, moves);
  assert.equal(after, '# keep me\n*/15 * * * *  a\n1 * * * *\tb # hourly\n2 0 * * *        c\n3 0 * * 0     d\n59 23 * * *   e\n58 23 * * *   f\n');
  assert.deepEqual([peak(text), peak(after)], [4, 1]);
  assert.deepEqual(suggest(parseCrontab(after), week(parseCrontab(after), MONDAY, 'Europe/London')), []);
});

test('moved steps and ranges are still written as steps and ranges', () => {
  const jobs = parseCrontab('*/5 * * * * a\n*/15 * * * * b\n0,30 * * * * c\n0-10 4 * * * d');
  assert.deepEqual(suggest(jobs, week(jobs, MONDAY, 'UTC')).map(m => m.when), ['1-59/15 * * * *', '2,32 * * * *']);
  // these two fill the hour, so there is nowhere better for anybody
  const full = '1-59 4 * * * a\n1-59 4 * * * b\n0 * * * * c\n0 * * * * d';
  assert.equal(peak(applyMoves(full, parseCrontab(full), suggest(parseCrontab(full), week(parseCrontab(full), MONDAY, 'UTC')))), 2);
  const two = parseCrontab('0-10 4 * * * a\n0-10 4 * * * b');
  assert.deepEqual(suggest(two, week(two, MONDAY, 'UTC')).map(m => m.when), ['11-21 4 * * *']);
});

// A small seeded generator, so a failure can be run again.
function random(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}
function field(r: (n: number) => number, min: number, max: number, starry: number): string {
  if (r(10) < starry) return r(3) ? '*' : `*/${2 + r(9)}`;
  return Array.from({ length: 1 + r(2) }, () => {
    const a = min + r(max - min + 1), b = a + r(max - a + 1);
    return r(2) ? String(a) : r(2) ? `${a}-${b}` : `${a}-${b}/${1 + r(5)}`;
  }).join(',');
}
const expression = (r: (n: number) => number) => [field(r, 0, 59, 4), field(r, 0, 23, 5), field(r, 1, 31, 6), field(r, 1, 12, 9), field(r, 0, 7, 6)].join(' ');

// The slow way: walk a real clock minute by minute, as cron does, and look at what it says.
function clockWalk(zone: string, from: number, days: number) {
  const minutes: { t: number; wall: number; again: boolean; skipped: number[] }[] = [];
  let newest = wallTime(from - MINUTE, zone);
  for (let t = from; t < from + days * DAY; t += MINUTE) {
    const wall = wallTime(t, zone), skipped: number[] = [];
    for (let w = newest + MINUTE; w < wall; w += MINUTE) skipped.push(w);
    minutes.push({ t, wall, again: wall <= newest, skipped });
    newest = Math.max(newest, wall);
  }
  return minutes;
}
function matches(when: string) {
  const s = parse(when), stars = when.split(' ').map(f => f[0] === '*');
  const set = [s.minutes, s.hours, s.days, s.months, s.weekdays].map(v => new Set(v));
  const at = (wall: number) => {
    const d = new Date(wall), day = set[2].has(d.getUTCDate()), weekday = set[4].has(d.getUTCDay());
    return set[0].has(d.getUTCMinutes()) && set[1].has(d.getUTCHours()) && set[3].has(d.getUTCMonth() + 1) && (stars[2] || stars[4] ? day && weekday : day || weekday);
  };
  return (m: ReturnType<typeof clockWalk>[number]) => (stars[0] || stars[1] ? at(m.wall) : (at(m.wall) && !m.again) || m.skipped.some(at));
}

test('random schedules agree with walking the clock minute by minute', () => {
  const windows: [string, string][] = [
    ['Europe/London', '2026-03-24T12:00'], ['Europe/London', '2026-10-20T12:00'], ['Australia/Sydney', '2026-04-01T12:00'], ['Australia/Sydney', '2026-10-01T12:00'],
    ['Australia/Lord_Howe', '2026-04-01T12:00'], ['America/Santiago', '2026-09-03T12:00'], ['Asia/Kolkata', '2026-02-24T12:00'], ['America/New_York', '2028-02-25T12:00']];
  let runs = 0;
  windows.forEach(([zone, start], i) => {
    const from = utc(start), walk = clockWalk(zone, from, 7);
    for (let k = 0; k < 150; k++) {
      const when = expression(random(i * 1000 + k)), hit = matches(when);
      const want = walk.filter(hit).map(m => m.t), got = runsBetween(parse(when), from, from + 7 * DAY, zone);
      assert.deepEqual(got, want, `${when} in ${zone}`);
      runs += want.length;
    }
  });
  assert.ok(runs > 10000);
});

test('spreading never adds to the busiest minute or changes how often a job runs', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const r = random(seed);
    const text = Array.from({ length: 2 + r(8) }, (_, n) => `${r(3) ? `${['0', '0', '*/15', '*/5', '30', '0,30'][r(6)]} ${['*', '2', '2', '*/6', '9-17'][r(5)]} * * ${['*', '*', '1-5', '0'][r(4)]}` : expression(r)} job${n}`).join('\n');
    const jobs = parseCrontab(text), before = week(jobs, MONDAY, 'UTC');
    const after = week(parseCrontab(applyMoves(text, jobs, suggest(jobs, before))), MONDAY, 'UTC');
    assert.ok(after.peak <= before.peak, text);
    assert.deepEqual(after.runs.map(x => x.length), before.runs.map(x => x.length), text);
    assert.deepEqual(after.hours, before.hours, text);
  }
});
