# At the listening bar · VIS-03

This applies to the signed-in home at `/`, with Simple reachable at `/simple`. Follow the
[approved paintings](concept-art/painterly-pixel/README.md), the
[living scene stack](scene-animation.md) and the exterior dialogue. Ambient
motion stays in registered layers; the approved static room remains the
failure fallback and reduced motion freezes the aged bartender and cat frames.
The guest can use the record immediately.

## Compose from the seat

- Start at 375 × 812. Frame the existing 1024 × 1536 interior at its natural
  ratio. Keep the rain at left, the bartender at right, the cat on the left
  end of the foreground bar counter and the blue album sleeve on the right end.
  Keep both props in the visible strip above the record dialogue so no text box
  covers them. The image is 390 px wide here. On a shorter phone, reduce
  the scale and trim some ceiling.
- Keep the small welcome and Menu above the room. Save feedback uses the
  welcome line so it cannot push the record into the bartender’s face.
- Anchor one double-edged dialogue at the foot of the scene. Put the week
  and date on its tab. Give the authenticated square sleeve about a third
  of the measure, with title, artist, selector and theme alongside. Use the
  existing club sleeve only as a fallback for a record. An empty week has
  no pretend sleeve.
- At 900 px and wider with an aspect ratio of at least 6:5, align the
  painting to the right at about 82dvh width and crop vertically. Extend the
  rainy window into shadow with a reflected CSS edge. Fade it before the second
  turntable. Keep the dialogue up to 550 px wide on the left and leave a clear
  gap before the room so the cat, sleeve, glass, brass tubes and bartender are
  never covered by the panel. At 1280 × 800 the counter props remain fully in
  view.

## Type and color

Use the exterior’s double amber edge (#e4ac61 and #8d5b32) over midnight
blue. Keep the walnut reflections and teal window visible. Reserve oxblood
(#601f2e) for the week tab and the reaction beside Listen. Use cream
(#fff0ce) for text, amber for the artist and primary choice, and light
rain blue (#94d5dc) for secondary choices and tracks.

Use the system monospace stack for choices, week labels and attribution
in notes. Keep the album in bold Georgia (30 px at 375, 42 px on desktop).
Use 17–19 px Georgia for a selector’s line and 16 px sans-serif with 1.5
line height for reactions. Keep prose in sentence case.

## Motion and missing art

- Keep a small accessible **Reduce motion** switch at the top right of the
  exterior and beside Menu in the bar header, where its visible label may shorten
  to **Motion**; its accessible name remains Reduce motion. Give it a 44 px
  target and visible focus.
- Follow `prefers-reduced-motion` synchronously before first paint and when the
  device setting changes. Store an explicit lower-motion choice locally as
  `barMotion`; if that write fails, still apply it for the visit and announce
  that it could not be saved. If either source requests reduced motion, hide
  exterior rain and puddle loops, lamp flicker, window rain and floating
  boxes, stop noren sway and sequential choice delays, and show
  choices immediately. Keep the static room, the grandfatherly bartender in
  his cleaning frame, the right-side album sleeve and a static lying cat.
- Reuse `.art-view` and `.room` for failed scene images. Hide a failed exterior
  base, noren rig or interior painting and keep a dark gradient backdrop; a
  failed noren piece hides only the cloth rig, a failed cat sheet hides only
  the cat, and a failed bartender sheet or empty stage hides both character
  layers so the baked bartender is never duplicated.
  Never show a broken-image icon or long alt text over controls. Sign-in, key
  entry, album actions, the motion switch, Menu and **Full controls ↗** must stay
  usable.
- Preserve the full VIS-02 experience when motion is allowed. Keep the living
  scene in the existing DOM/CSS stack; do not add audio or a separate runtime.

## Actions and overflow

- Offer Listen only for a linked pick. Keep the member’s write or edit
  action next to it. Leave album maintenance secondary and respect weekly
  access. After the first reaction only the cover can change. With no pick,
  show who chooses and what happens next. Offer Add album when allowed.
- After the core record actions, show separate Spotify and Apple Music
  destinations when available and explicit missing states otherwise. A link
  opens in a new tab only when the Worker supplied a validated album URL.
  Missing provider text is not a dead link. Each provider row keeps its status
  on the left and its action on the right in both views: linked providers show
  **Open ↗**, and writers see **Add link** with an accessible **Add Spotify
  link** or **Add Apple Music link** name, including after reactions. This
  action fills only the empty provider slot and leaves the record and notes
  intact. Ordinary members still see no album editing controls. Selectors and
  owners keep **Edit album** until the first reaction, including manual
  provider overrides there.
- Club notes shows the count. Use native modal dialogs for notes and Menu.
  Keep Back to bar in view, support Escape and return focus to the opener.
  Menu holds the account, full club name, switcher, Full controls and Exit.
  Use labeled HTML controls with 44 px minimum targets and visible focus.
- Wrap long words and let text flow below the sleeve. Above 45 characters
  use the smaller title scale. Put multiline selector notes and notes over
  100 characters in an expandable disclosure. Let the document grow and
  scroll. Reserve at least 38% of the phone height for the scene and header.
  Only the open dialog needs its own scroll area. Preserve line breaks.
- Verify with fictional data. Run `PROTOTYPE_SCREENSHOT_DIR=/tmp/bar-review node --test tests/prototype.test.mjs`.
  Inspect empty, populated, saved, reloaded and long views at both widths.
  Check the last track and return control together after scrolling. Browser
  emulation leaves physical Safari and human review outstanding.

## Reaction, album and cover dialogs · VIS-12

- Keep each editor in the native modal `<dialog>`. Use the bar palette and
  frame: midnight blue with the double amber edge, an oxblood eyebrow tab,
  cream Georgia titles and body copy, amber field labels and primary action,
  and rain blue hints and secondary action. Typed values use 16 px sans-serif
  on a deep ink field; do not apply pixel treatment to entered text.
- **Write a reaction** or **Edit reaction** opens the reaction dialog and
  focuses **Your reaction** in one action from the current record. There is no
  intervening bartender prompt. Retain the existing reaction, favorite track,
  album metadata, listening link, selector note and cover fields and limits.
- Editable album dialogs begin with an optional midnight-and-amber **Find a
  release** block containing the shared **Artist** and **Album** fields.
  These are the same inputs used for manual save and search, so a provider
  failure never requires retyping. Either field may be used alone. A single
  Search action sends escaped structured MusicBrainz clauses. Results are
  album groups with a canonical cover thumbnail, title, artist, year, type,
  track count and edition details. Groups with multiple pressings show an
  **Other editions** picker. Selecting an album or changing that picker fills
  the shared fields and moves focus to Album for immediate editing. The
  original artwork-bearing official edition leads each group. Check Cover Art
  Archive after selection, state plainly whether artwork is ready, missing or
  unavailable, and keep the typed fields through failures. Editing selected
  metadata retains its chosen artwork. Starting a new search clears the prior
  selection so stale artwork cannot attach. An explicit manual cover file
  takes precedence.
- Selecting an edition loads a compact **Selected edition** preview below the
  search status. Show its ordered tracks and disc headings, track count,
  normalized durations and available provider links. A newer selection
  cancels the late preview from an older one. The saved record shows the same
  streaming group and an open, vertically scrollable tracklist disclosure.
  Below the album fields, selectors and owners can enter optional Spotify or
  Apple Music album links. Keep an existing MusicBrainz link when the manual
  input is blank, and label manual overrides clearly. Reject non-album,
  insecure or off-provider URLs with the returned message while preserving all
  typed values.
- While saving, the primary button reads **Saving…**, the form is busy and
  repeated submits are ignored. A failed save keeps every entered value in
  place, shows an alert and enables a retry. A successful save refreshes the
  bar and focuses the equivalent action: **Edit reaction**, **Edit album** or
  **Change cover**. Cancel, Escape and native dismissal restore the opener
  when it still exists.
- After the first reaction, hide **Edit album** and retain **Change cover**.
  Let the dialog scroll inside the viewport on a short phone screen so the
  Save and Cancel actions remain reachable at 375 × 480. Touch targets stay
  at least 44 px and focus remains visibly amber. Keep manual upload available
  and optional. The locked dialog may also offer
  **Find Cover Art Archive artwork** using the existing MusicBrainz search,
  but only an explicitly
  selected MusicBrainz edition can supply its CAA image; fallback-provider
  rows are never offered. Search, selection and Cancel do not change the
  record, and **Save cover** writes only the image. A manual file takes
  precedence. Keyboard submission returns focus to **Change cover**.
- The reaction dialog keeps **Your reaction** first. If the selected edition
  has imported tracks, add an optional **Choose from this tracklist** select
  above **Favorite track**. Choosing fills the ordinary favorite input with a
  readable label such as `Disc 2 · 1. After the Rain`; editing the input
  clears the select and keeps free text. With no tracklist, unavailable
  tracks or legacy history, show only the existing free-text favorite field
  and say that it still works. Persist the chosen label or free text in the
  existing `track` value so save, edit, reload, Club notes and exports remain
  compatible.
- On a saved tracklist, show a circular heart and a rounded-square star for
  every track. Hearts allow several selections per member. The star reflects
  the single existing `reactions.track` favorite: choosing a different star
  moves it, and choosing the same star clears it. If the member has no
  reaction yet, the star opens **Your reaction** with that favorite
  preselected instead of creating blank prose. State **Hearts are shared with
  club members** above the editable controls. Accessible names explicitly say
  **with a heart** and **single favorite star**. Keep both glyphs visibly
  distinct and at least 44 px even with the Bar's shared button styles.
- Show each liker's initials in their stable member hue with a small heart role
  marker; favorites use the square member badge with a star marker. Group the
  badges with accessible wording such as **Liked by Listener B and Listener
  C**. Native buttons retain keyboard focus after the tracklist redraws and
  announce the full track label, including its disc when the release spans
  multiple discs. On a phone, controls and attribution wrap without
  horizontal overflow.
- If an edition edit removes a liked track, show its stored label under
  **Not on this edition** with the existing likers and an unlike button for
  the current member. Do not silently drop the heart or attach it to a
  different track. A replacement pick occurrence starts with no hearts from
  the old occurrence.
- Automated checks run in headless Chrome with fictional data. Real iPhone
  keyboard behavior and the 30-second human trial tracked by UX-01 remain
  separate outstanding checks.

## Previous pick · VIS-14

- In the signed-in Bar, find the greatest week in `visibleWeeks` that is less
  than the current selected week. If that week has a pick, show one
  **Previous pick** details action with the secondary record links. It has no
  navigation arrow and is hidden on the first visible week, when the earlier
  visible week has no pick, or when that week is not visible.
- Opening the action is local UI state only. It opens a native modal in the same
  double-edged midnight-and-amber frame and leaves `state.week`, the URL, the
  current record, and all edit targets untouched. Offer no album, cover, or
  reaction editing controls in the previous-record dialog. Open Week in Simple carries the earlier
  week through VIS-15 and rechecks access in the journal.
- Show the previous week and date, sleeve, title, artist, selector, theme,
  selector’s note when present, an accessible **Listen ↗** link only when the
  pick has one, and the attributed Club notes. Long prose and unbroken titles
  wrap. **Back to this week** stays in the sticky dialog heading and returns
  focus to the Previous pick action; Escape does the same.
- Use `/club.jpg` until a listed cover loads, never request a cover for a week
  missing from `club.covers`, and discard late responses after close, rerender,
  or a club switch. Missing covers and listening links need no placeholder
  action.
- Keep the artwork square, tilted and free of pixelated image rendering. The
  main and previous covers explicitly use automatic image rendering so the
  pixel-art scene treatment does not make their edges jagged.
- Other Bar modes can inspect the main displayed week through
  `#app[data-viewed-week]` or `article.bar-frame[data-week]`. While the previous
  record is present, `#previous-record[data-week]` identifies its week and the
  dialog’s native `open` state reports whether it is being viewed; the main
  attributes stay on the authorized current week.

## Week navigation · VIS-21

- Put one compact matched **Previous**, current-week and **Next** row at the
  top of the album card in both Bar and Simple, before the artwork. The row is
  capped at 440 px and centers the two equal-direction controls around the
  current oxblood/butter week tab. Each target shows its week number and its
  accessible name includes the date. Disable the missing direction at a
  boundary and label it **No earlier accessible week** or **No later
  accessible week**.
- Moving weeks updates the main displayed week, selected week query and live
  announcement. Focus remains on the same direction control for repeated
  moves, or moves to the album heading when that direction reaches a boundary.
  Hidden weeks in membership gaps are skipped and never rendered or requested.
- The row contains the only Previous/Next chevrons. Bar's **Previous pick**
  details action and Simple's static previous-pick card have no arrow. The Bar
  dialog still leaves the selected week and URL unchanged and returns focus to
  its details action. Simple reaches the earlier full card and History with the
  top Previous control. An open editor keeps its draft: changing weeks does not
  re-render or discard it.
