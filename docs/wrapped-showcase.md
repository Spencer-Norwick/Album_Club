# Wrapped showcase · WRAP-02

The alpha app includes a static, read-only year-end story at `/wrapped`.
It is built for a one-call demo: open the page, scroll, turn motion down if
needed, and select any sleeve to read its four reactions. It uses no keys,
API calls, D1 tables or production member data.

## The Lantern Room · 2026

Four fictional listeners take turns for twelve Mondays from September 7 to
November 23, 2026. The records are real and widely regarded as canonical
across hip hop, indie and alternative rock, folk, metal and art pop. The
members, selector notes, reactions and favorite-track picks are invented for
this demonstration.

| Week | Theme | Selector | Album | Artist |
| ---: | --- | --- | --- | --- |
| 01 | The canon | Alex | Illmatic | Nas |
| 02 | The canon | Maya | Blue | Joni Mitchell |
| 03 | The canon | Sam | Master of Puppets | Metallica |
| 04 | The canon | Jo | In Rainbows | Radiohead |
| 05 | Pressure | Alex | To Pimp a Butterfly | Kendrick Lamar |
| 06 | Pressure | Maya | Unknown Pleasures | Joy Division |
| 07 | Pressure | Sam | Homogenic | Björk |
| 08 | Pressure | Jo | Loveless | My Bloody Valentine |
| 09 | Close listening | Alex | Pink Moon | Nick Drake |
| 10 | Close listening | Maya | The Miseducation of Lauryn Hill | Lauryn Hill |
| 11 | Close listening | Sam | Carrie & Lowell | Sufjan Stevens |
| 12 | Close listening | Jo | Lateralus | Tool |

Each week has a real track list, a short selector note, and four attributed
reactions with favorite tracks. The result is 12 albums, 48 reactions and
1,777 words of fictional response.

## Demo path

1. Open `https://albumclub.norwick-spencer.workers.dev/wrapped` on the live
   alpha, `/wrapped` on the local demo, or `/wrapped.html` directly.
   The page links back to the club and Simple when the demo is over. This
   branch intentionally leaves the landed Bar and Simple files untouched so it
   does not overlap the alpha-shell work.
   In the live alpha, the active **EOY 2026 Album Club** is opted in through
   `campaign_tools`, so its Bar menu shows **Wrapped Demo ↗** for the owner,
   Justin and Nick. Other clubs and Simple do not show that link.
2. Scroll through the paper editorial opening, the season wheel, the mood map,
   and the pinned sleeve gallery. The album art streams past one record at a
   time, then gathers into a complete overhead grid.
3. Select any sleeve (in the hero contact sheet, wheel, mood map, profile cards,
   grid or full ledger) to open its week. The dialog shows the four reactions
   and lets you step between weeks.
4. Open **Read every reaction** at the end for all twelve weeks and all
   forty-eight notes.
5. Use **Motion** in the header to request reduced motion. The pinned gallery
   becomes a static grid and all charts and content appear immediately.

## What it shows

- A twelve-week club with enough past to feel lived-in: changing monthly
  themes, varied voices, a few four-way splits and one unanimous finale.
- Editorial rather than dashboard-like charts: a radial season wheel, a
  subjective mood map, a four-listener word-count plot, a favorite-track
  consensus matrix and a most-named-tracks ranking.
- A scroll-linked gallery with a complete reduced-motion/static fallback and
  a keyboard-accessible album dialog.
- No API or database backend changes. `public/wrapped-data.mjs` is the single
  source for the case study; `public/wrapped.mjs`, `public/wrapped.css` and
  `public/wrapped.html` render it. `/wrapped` is mapped to `/wrapped.html` in
  `worker.mjs` and `local.mjs`.

## Cover artwork

The twelve album covers were fetched on 2026-12-23 from public catalog
artwork endpoints (Apple iTunes Search API and Deezer API) at the project
owner's direction for this private alpha demonstration. They are the
property of their respective artists, labels and photographers and are not
original Album Club assets. Apple-sourced covers:
Nas, Joni Mitchell, Radiohead, Kendrick Lamar, Joy Division, My Bloody
Valentine, Lauryn Hill and Tool. Deezer-sourced covers: Metallica, Björk,
Nick Drake and Sufjan Stevens. The copies under `public/wrapped/covers/` are
700 px square JPEG derivatives saved for reliable local playback. Review
public distribution or broader campaign usage of the cover art separately.

## Verification

`tests/wrapped.test.mjs` checks:

- the complete real-album data, four fictional listeners, three themes,
  forty-eight attributed reactions, twelve local JPEG covers and computed
  recap metrics;
- Worker and local routing plus back-links to the club and Simple;
- headless Chrome at 375 × 812 and 1280 × 800: no horizontal overflow,
  animated wheel/map/word-count/chorus reveals, the streamed sleeve passing
  through to a complete overhead grid, album dialog focus and content;
- reduced-motion emulation: immediate content visibility and a non-sticky,
  complete static sleeve grid.

This document does not replace physical iPhone Safari visual review or a
rights review for the third-party cover images.
