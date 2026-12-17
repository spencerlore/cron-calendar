# cron-calendar

Reads a crontab, says each schedule in plain English, works out when each job runs, and finds
the minutes where jobs pile up. The library is one TypeScript file with no dependencies.

Most jobs get set to the top of the hour because it is the easy thing to type. Then five of
them start at 02:00 together and everybody wonders why the night is slow. This shows you that, and
suggests a minute for each one that keeps them apart.

It only reads text. It does not run jobs, and it does not touch the crontab on your machine.

## Use it

Not on npm. Clone it, then:

```
npm install
npm run build
npm test
```

After a build, `npm link` puts the command on your path.

```
$ cron-calendar explain "*/15 9-17 * * 1-5"
Every 15 minutes from 09:00 to 17:45, Monday to Friday

$ cron-calendar next "30 1 * * *" -n 3 --tz Europe/London --from 2026-03-28
At 01:30 every day
  Sat 2026-03-28 01:30 +00:00
  Sun 2026-03-29 02:00 +01:00
  Mon 2026-03-30 01:30 +01:00
```

(There is no 01:30 in London on 29 March 2026. See below.)

`check` takes a whole crontab. There is a made-up one under `examples/`. It lists every job
with its English, then draws the week:

```
$ cron-calendar check examples/warehouse.cron --tz Europe/London --from 2026-03-02
...
Starts in each hour, 7 days from Mon 2026-03-02, Europe/London

     00       03       06       09       12       15       18       21
Mon  == .. @@ .. .. .. ## .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..
Tue  == .. @@ .. .. .. ## .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..
Wed  == .. @@ .. .. .. ## .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..
Thu  == .. @@ .. .. .. ## .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..
Fri  == .. @@ .. .. .. ## .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..
Sat  == .. ## .. .. .. == .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..
Sun  == .. @@ .. .. .. == .. .. .. .. .. == .. .. .. .. .. == .. .. .. .. ..

     . is 5 starts in the hour, up to @ for 8

Busiest minute: 5 starts
  5 jobs at once, 5 times, first at Mon 2026-03-02 02:00: ingest orders, ingest web events, load staging, back up the warehouse, refresh sales model
...
To bring the busiest minute down to 1 start:
  line 6  0 * * * *  ->  1 * * * *   ingest web events
  line 7  0 2 * * *  ->  2 2 * * *   load staging
  line 8  0 2 * * *  ->  3 2 * * *   back up the warehouse
...
```

`spread` prints the crontab with those changes made and every other line left alone:

```
cron-calendar spread examples/warehouse.cron > spread.cron
```

`--tz` is the zone to work in, and `--from` is where to start. Without them it is this machine's
zone and now. Give `-` as the file to read stdin. `check` ends with exit code 1 if there is a line it
cannot read.

A job is called by its command. To give it a name, end the line with ` # name`. The shell
ignores that, so it is safe in a real crontab.

## What it reads

The usual five fields, with lists, ranges, steps and names (`MON`, `JAN`), `7` as well as `0` for Sunday,
and `@hourly`, `@daily`, `@weekly`, `@monthly` and `@yearly`. Comments and lines that set a
variable are skipped. A mistake gives you the field and what is wrong with it:

```
$ cron-calendar explain "0 17-9 * * *"
hour: the range 17-9 runs backwards
```

The rule that catches people: `0 0 13 * 5` is not Friday the 13th. When day of month and day of
week are both filled in, either one is enough, so that runs on every 13th and on every Friday. Cron
decides "filled in" by whether the field starts with a `*`. So `0 0 */2 * 5` needs both to
match. I do the same.

## When the clocks change

I follow what Vixie cron does, which depends on the job:

- A job at a fixed time runs once a day whatever happens. If its time is skipped, it runs at
  the moment the clocks jump. If its time happens twice, it runs the first time.
- A job with a `*` in its minute or hour field goes by the clock on the wall. What is skipped is
  skipped, and what is repeated runs twice. So an hourly job keeps running every hour.

Your scheduler may do something else. Many of the ones that borrow cron's syntax do.

## How the spreading works

It counts job starts in each minute of one week. Then it places the jobs one at a time, those
with the least room to move first, and gives each the nearest minute that fewer
jobs start in. A job never leaves its hour, so it runs exactly as often as before. If the
result would be worse than what you had, it suggests nothing.

It only knows when jobs start. It has no idea how long they take, or that one has to finish before
another begins. If staging has to load before the model refreshes, check that yourself.

## Tests

The one that matters most makes up 1,200 schedules and compares each one's runs with a slow
version that walks a clock minute by minute for a week. Six of the eight weeks have a clock
change in them, in London, Sydney, Santiago and Lord Howe Island, where the clocks move by half an
hour. Another makes up 150 crontabs and checks that spreading never makes the busiest minute busier.

## Limits

- No seconds, no year field, and none of the extras from Quartz such as `L`, `W`, `#` and `?`.
- `@reboot` is reported as an error, because it has no time.
- `CRON_TZ` and `TZ` lines are skipped like any other variable. Use `--tz`.
- A system crontab has a user name between the schedule and the command. Here it counts as
  part of the command.
- Moving `*/15 2 * * *` gives `3-59/15 2 * * *`, which no longer starts with a `*`, so on the two
  nights the clocks change it follows the other rule.
- The pile-ups are for the week you ask about. Something that runs on the 1st only shows in a
  week with a 1st in it.
- Time zones come from the `Intl` data in your Node, so they are as current as that is.
- The tests run on the TypeScript directly, which needs Node 22.18 or newer.

## Licence

MIT
