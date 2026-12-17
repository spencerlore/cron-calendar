#!/usr/bin/env node
// cron-calendar explain | next | check | spread    Say a schedule in English, list its runs, or check a whole crontab.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CronError, applyMoves, describe, instants, neverRuns, nextRuns, parse, parseCrontab, stamp, suggest, wallTime, week } from './cron-calendar.ts';
import type { Schedule } from './cron-calendar.ts';

const USAGE = `usage:
  cron-calendar explain "<schedule>"      what it means, in English
  cron-calendar next "<schedule>"         when it runs next
      -n <count>                          how many runs (default: 5)
  cron-calendar check <crontab | ->       every job, and where they pile up over a week
  cron-calendar spread <crontab | ->      the crontab again, with the pile-ups spread out
options for next, check and spread:
      --tz <zone>                         such as Europe/London (default: this machine's)
      --from <date or time>               such as 2026-03-02 or 2026-03-02T09:00, in that zone (default: now)`;

function stop(message: string): never {
  console.error(message);
  process.exit(2);
}

function options() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { n: { type: 'string', short: 'n', default: '5' }, tz: { type: 'string' }, from: { type: 'string' } } });
    if (positionals.length !== 2) stop(USAGE);
    return { ...values, command: positionals[0], what: positionals[1] };
  } catch (err) {
    return stop(`cron-calendar: ${(err as Error).message}\n${USAGE}`);
  }
}

const { command, what, n, tz, from } = options();
const zone = tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { stop(`cron-calendar: there is no time zone called ${zone}`); }

function startAt(): number {
  if (from === undefined) return Date.now();
  if (/(Z|[+-]\d\d:\d\d)$/.test(from) && !Number.isNaN(Date.parse(from))) return Date.parse(from);
  const wall = /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?)?$/.test(from) ? Date.parse(from.length === 10 ? `${from}T00:00Z` : `${from}Z`) : NaN;
  if (Number.isNaN(wall)) stop(`cron-calendar: cannot read "${from}" as a date`);
  const { at, jump } = instants(wall, zone);
  return at[0] ?? jump;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const NEVER = 'It never runs: there is no such date.';

function explain(s: Schedule) {
  console.log(describe(s));
  if (neverRuns(s)) console.log(NEVER);
}

function next(s: Schedule) {
  const many = Number(n);
  if (!Number.isInteger(many) || many < 1) stop(`cron-calendar: -n has to be a whole number above 0, not ${n}`);
  explain(s);
  for (const t of nextRuns(s, startAt(), many, zone)) console.log(`  ${stamp(t, zone)}`);
}

const crontab = () => readFileSync(what === '-' ? 0 : what, 'utf8');
const midnight = () => Math.floor(wallTime(startAt(), zone) / 86400000) * 86400000;

function check() {
  const text = crontab(), jobs = parseCrontab(text), w = week(jobs, midnight(), zone), moves = suggest(jobs, w);
  const wide = Math.max(0, ...jobs.map(j => j.when.length));
  for (const j of jobs) {
    console.log(`${String(j.line).padStart(3)}  ${j.when.padEnd(wide)}  ${j.label}`);
    console.log(`     ${''.padEnd(wide)}  ${j.error ? `error: ${j.error}` : describe(j.schedule!) + (neverRuns(j.schedule!) ? `. ${NEVER}` : '')}`);
  }

  const busy = w.hours.flat().filter(v => v), most = Math.max(...busy), least = Math.min(...busy), shades = '.-=+*#%@';
  const shade = (v: number) => (v ? shades[most === least ? 7 : Math.round(((v - least) / (most - least)) * 7)].repeat(2) : '  ');
  console.log(`\nStarts in each hour, 7 days from ${stamp(w.start, zone).slice(0, 14)}, ${zone}\n`);
  console.log(`     ${Array.from({ length: 24 }, (_, h) => (h % 3 ? '  ' : String(h).padStart(2, '0'))).join(' ').trimEnd()}`);
  w.hours.forEach((row, d) => {
    const day = stamp(w.start + (d * 24 + 12) * 3600000, zone).slice(0, 3);
    console.log(`${day}  ${row.map(shade).join(' ')}`.trimEnd());
  });
  if (busy.length) console.log(most === least ? `\n     @ is ${count(most, 'start')} in the hour` : `\n     . is ${count(least, 'start')} in the hour, up to @ for ${most}`);

  console.log(`\nBusiest minute: ${count(w.peak, 'start')}`);
  for (const c of w.crowds.slice(0, 5)) {
    console.log(`  ${count(c.jobs.length, 'job')} at once, ${c.times === 1 ? 'once' : `${c.times} times`}, first at ${stamp(c.first, zone).slice(0, 20)}: ${c.jobs.map(i => jobs[i].label).join(', ')}`);
  }
  if (w.crowds.length > 5) console.log(`  and ${w.crowds.length - 5} more`);
  if (moves.length) {
    const after = week(parseCrontab(applyMoves(text, jobs, moves)), midnight(), zone).peak;
    console.log(after < w.peak ? `\nTo bring the busiest minute down to ${count(after, 'start')}:` : '\nTo share fewer minutes, though the busiest stays as it is:');
    for (const m of moves) console.log(`  line ${m.line}  ${jobs[m.job].when}  ->  ${m.when}   ${jobs[m.job].label}`);
  }
  if (jobs.some(j => j.error)) process.exitCode = 1;
}

function spread() {
  const text = crontab(), jobs = parseCrontab(text), w = week(jobs, midnight(), zone);
  const changed = applyMoves(text, jobs, suggest(jobs, w));
  process.stdout.write(changed);
  console.error(`busiest minute: ${count(w.peak, 'start')} before, ${week(parseCrontab(changed), midnight(), zone).peak} after`);
}

try {
  if (command === 'explain') explain(parse(what));
  else if (command === 'next') next(parse(what));
  else if (command === 'check') check();
  else if (command === 'spread') spread();
  else stop(USAGE);
} catch (err) {
  if (err instanceof CronError) stop(err.message);
  if ((err as NodeJS.ErrnoException).code) stop(`cron-calendar: ${(err as Error).message}`);
  throw err;
}
