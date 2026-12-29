# Offline recap · WRAP-01

`recap.mjs` turns an Album Club JSON export into one private, self-contained
HTML file. Open it directly from disk. It needs no account, server, hosting,
upload, third-party dependency, external font, image request or network
connection. The generated page carries a restrictive Content Security Policy
with `default-src 'none'` and `connect-src 'none'`.

The fictional full-year output is committed as
[`recap-demo.html`](recap-demo.html). Open that file in a browser to review the
complete local demo without running the app or a web server.

## Generate a recap

Use Node 24.2 or newer and a version 3 owner or permitted member JSON export:

```sh
node recap.mjs fixtures/recap/full-year.json --out recap.html
```

Open `recap.html` directly in a browser. On macOS, for example:

```sh
open recap.html
```

Optional initial filters generate the same self-contained file with a starting
album, week or date window. The filters remain interactive after it opens.

| Option | Result |
| --- | --- |
| `--out <file>` | HTML output path. The default is `<export>-recap.html` beside the input. |
| `--album <text>` | Initial case-insensitive album or artist contains filter. |
| `--week <number>` | Initial pick occurrence by campaign week. |
| `--from <YYYY-MM-DD>` | Inclusive initial start date. |
| `--to <YYYY-MM-DD>` | Inclusive initial end date. |
| `--timezone <IANA>` | Timezone used for event date boundaries and displayed event times. The default is `UTC`. |
| `--help` | Print command usage. |

Example for a midyear view in a named timezone:

```sh
node recap.mjs fixtures/recap/full-year.json \
  --from 2027-01-01 --to 2027-06-30 \
  --timezone America/Los_Angeles --out midyear.html
```

Event timestamps are converted with the timezone selected when the file is
generated. Regenerate the file to change that timezone. The browser filters do
not guess the viewer's timezone, so counts remain deterministic when the file
is shared with another reviewer.

## What the recap shows

The recap separates **current contributions** from **recorded activity**.

Current contributions come from the saved rows in the export:

- album picks, one per pick occurrence
- saved reactions
- nonempty favorite tracks
- currently linked private photo references
- current cover records

Activity comes from the append-only version 3 events. Each source event counts
once:

| Event action | Report category |
| --- | --- |
| `created` | Contribution |
| `updated` | Edit |
| `removed` | Removal |
| `clicked` | Link click |
| `replaced` | Contribution for a new pick occurrence, edit for other entities |

The original event categories explain the counts visibly in the activity
ledger. A reaction created once and then edited twice therefore contributes one
reaction and counts as one recorded contribution plus two edits. It remains one
current reaction. A field change to the same entity in one event still counts
once.

Album listening-link, Spotify and Apple Music opens are **clicks**, never
listens or plays. The report reserves a separate “Listens” card that always
says “Not tracked”. Album Club cannot know whether a destination opened, began
playing or completed. Retried request IDs are already deduplicated by the
Worker. A second deliberate click has a new event and remains a separate click.

A removed photo reference disappears from current contributions and remains
only in the activity ledger as a removal with its week and actor. The recap
does not reconstruct the removed caption or credit.

Repeat picks stay separate. The album filter lists pick occurrences by week,
the current-record cards render one card per occurrence, and activity groups by
the source event's week and pick reference. Two weeks with the same title are
never collapsed into one album row.

## Album and date filtering

Album choices and text filters match the current pick's title or artist. An
album filter applies to events with that pick's week. Club-wide monthly theme
events have no single album, so they appear under “All albums” and in a date
window but not under one album selection. Weekly selector events likewise
appear when that week is selected, not when an unrelated album title is
searched.

Dates are inclusive in the selected timezone.

- Current saved contributions use the scheduled date of their campaign week.
- Recorded activity uses the event's `occurredAt` timestamp converted to the
  selected timezone.
- A theme or assignment event can occur on a date different from an album
  week. It remains in the activity date window where it happened.

An event at `2027-06-30T23:30:00.000Z` is June 30 in UTC and July 1 in
`Asia/Tokyo`. The fixture suite checks this boundary.

## Coverage gaps

Coverage is disclosed above the reports instead of treating missing data as
zero.

- **Complete v3 owner export:** every scheduled week and the exported event
  stream are present.
- **Unknown earlier history:** `historyCoverage.unknownBefore` marks a gap before
  `coverageStart`. Recorded counts are lower bounds for the club's real history.
- **Restricted member export:** `visibleWeeks` is smaller than the campaign
  schedule. The recap names the hidden week ranges, shows how many events and
  write revisions are included, and reports only those weeks.
- **Missing write revisions:** a non-restricted v3 file with fewer write events
  than its exported revision is marked incomplete. The recap does not fill the
  missing activity.
- **Sequence gaps:** missing event sequence numbers present a separate warning.
  Numbers remain source identifiers and are not renumbered.
- **Legacy v2 export:** current rows still produce current contribution counts,
  pick cards and a current-state chart. Activity, edits, removals and clicks are
  shown as “Unknown”; no event history is invented. The file explicitly says
  that earlier activity cannot be reconstructed.

Interaction clicks advance the event sequence without incrementing the
campaign write revision. Revision comparisons therefore count non-click write
events. An owner export with events plus clicks is not mislabeled incomplete.

## Privacy and offline boundary

The generated HTML embeds only the compact recap model. It excludes:

- pick notes, reaction prose and favorite-track labels
- private photo captions and credits
- cover image bytes
- listening-link destinations and streaming-provider URLs
- credentials, keys and request bodies

It includes the club name, display names used for attribution, public album
title and artist, schedule dates, event timestamps, event types, stable event
and pick identifiers, aggregate counts and safe action summaries. A real recap
therefore still contains club information and should be treated as private.
Do not commit personal exports. This repository's demo and fixtures use only
fictional people, albums and activity.

The page's inline script reads its embedded JSON and updates the DOM. It does
not submit the filter form, write browser storage, use a network API or load
another file. Without JavaScript, the file states that interactive filters are
unavailable and still reports the initial current pick count.

The layout is responsive at 375 and 1280 px, uses semantic headings and form
labels, exposes a skip link, announces filter changes through a polite live
region, keeps controls at least 44 px high, uses visible focus outlines and
honors reduced-motion preferences. The charts also provide numeric labels and
accessible descriptions rather than relying on color alone.

## Fictional fixtures and demo maintenance

The samples live in `fixtures/recap/`:

| File | Purpose |
| --- | --- |
| `full-year.json` | Complete v3 owner season: 12 picks, 25 current reactions, 73 events and 66 write revisions across 2027. |
| `midyear.json` | Version 3 snapshot through June 30: 6 picks, 12 current reactions, 43 events and 38 write revisions. |
| `restricted.json` | Fictional member export with 4 readable weeks, 48 hidden weeks, 26 included events and 24 included write revisions. |
| `legacy-v2.json` | Version 2 current state with no event history. |

The full-year fixture includes a repeated album in two weeks, a reaction edited
twice, two favorite edits, a removed photo reference, explicit album and
provider clicks, a click at the UTC month boundary, a pick detail edit, a
selector change and a removed theme. The exact totals are fixed by the
generator and checked by the tests. The JSON samples are text-only recap inputs
and omit cover bytes so no artwork needs to be committed.

Regenerate the fixtures or committed demo after an intentional fixture change:

```sh
node tests/fixtures/recap/build-fixtures.mjs
node recap.mjs fixtures/recap/full-year.json --out docs/recap-demo.html
```

Try the legacy path locally without replacing the committed demo:

```sh
node recap.mjs fixtures/recap/legacy-v2.json --out /tmp/legacy-recap.html
open /tmp/legacy-recap.html
```

The dedicated coverage is in `tests/recap.test.mjs`. It checks exact midyear
and full-year totals, album and inclusive date filters, timezone boundaries,
one reaction edited twice, removed media remaining only in activity, repeat
picks, partial coverage, restricted and legacy exports, a real Worker owner and
restricted member export, deterministic output, private-content exclusion,
offline constraints and the CLI. Its Chrome check opens the generated HTML from
a local `file:` URL at 375 and 1280 px.
