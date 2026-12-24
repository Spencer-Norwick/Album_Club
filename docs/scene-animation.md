# Living bar scene · VIS-19

The listening bar now keeps ambient artwork in registered layers instead of
moving rectangular source plates. The rules below cover the exterior landing
and the signed-in interior. All people, albums and props are fictional.

## Layer stack

### Exterior landing

The 1024 × 1536 scene fills `.art-view` with `prototype-exterior-base.png`.
Baked hard rain lines over the upper roof and facade were removed from that
plate; cool wet highlights, reflections and atmospheric fog remain.

1. `prototype-exterior-base.png` — clean scene plate at `z-index: 0`.
2. `.landing-shade` — vignette at `z-index: 1`, kept below effects so rain and
   lantern light do not get washed out.
3. `.exterior-lamp-fx` — a duplicate of the scene plate at `z-index: 2`, masked
   by `exterior-lamp-mask.png` and softly breathing on `lamp-flicker`.
4. `.scene-fx` — 56 pixel rain streaks and seven puddle rings at `z-index: 3`,
   clipped by `exterior-rain-mask.png`. The mask allows rain in the sky above
   the roof ridge, the side alley and the wet street, while leaving the roof
   and facade clear so no animated line cuts across the roofline.
5. `#noren-cloth` — three separate cloth panels plus static rod tabs at
   `z-index: 4`. Each panel is pinned at `transform-origin: 50% 0` and waves
   with its own duration and negative delay. The tabs never move, the cloth
   pixels never translate as one full-frame rectangle, and the gaps at the
   natural slits open and close like separate curtains.

Under reduced motion the rain, puddles and lamp overlay are hidden and all
three cloth panels snap to their unrotated resting position. If a noren piece
fails to load, only the rig hides; the base exterior and dialogue stay usable.

### Signed-in interior

The 1024 × 1536 approved plate remains at `#scene-art`. The live room adds:

1. `#scene-art` (`prototype-interior.png`) — static approved interior and
   fallback at `z-index: 0`.
2. `#sleeve-clear` (`bar-sleeve-clear.png`) — a feathered patch at `z-index: 1`
   over the original lower-left sleeve area. It restores the bar wood when
   the base plate is showing (missing sprite stage or failure fallback).
3. `#bar-empty-stage` (`bar-stage-empty.png`) — reconstructed room without a
   bartender or foreground sleeve at `z-index: 2`. It is used only while full
   motion is active.
4. `.window-rain` + `.interior-lamp-fx` at `z-index: 3` — 24 diagonal cyan
   streaks clipped to the four window panes by `interior-window-mask.png`, and
   a scene-aligned interior lamp duplicate masked by `interior-lamp-mask.png`.
5. `.bartender-stage` at `z-index: 4` — clipped at the foreground counter and
   driven by the eight-cell `bar-bartender-sheet.png` atlas. The cycle moves
   through glass cleaning, waiting with a blink, turning away for a record and
   making a drink. The atlas depicts the grandfatherly, silver-haired,
   long-bearded bartender from the parallel character update, not the earlier
   younger reference.
6. `#album-sleeve` (`bar-album-sleeve.png`) at `z-index: 5` — a complete blue
   sleeve sprite on the right-hand foreground counter.
7. `.cat-stage` at `z-index: 6` — the cat on the left-hand foreground counter,
   away from the record shelves. The 4 × 3 / 12-frame atlas in
   `bar-cat-sheet.png` cycles through sitting with tail waves and a blink,
   leaning into a full rear-raised stretch, lowering, and lying down with a
   tail sweep and slow blink. It is sized at 37% of the room width (35% on
   phones), roughly twice the whisky-glass height when seated, and grounded by
   a soft contact shadow. The sheet was restyled into chunky pixel clusters
   and reduced to 32 colours so its blocky fur, dark contour and lantern
   highlights match the room and bartender.

At 375 × 812 the counter strip containing the cat and sleeve sits above the
record dialogue. At 1280 × 800 the text panel occupies the left side and the
lamp/bookshelf/counter scene starts to its right, so neither prop is covered
by a text box, toolbar, motion control or menu.

Under reduced motion the window rain and lamp layers hide, and the room keeps
the static grandfatherly bartender in his cleaning frame, the right-side
sleeve and a static lying cat; noren panels on the exterior also settle. The
approved interior plate remains the failure fallback. If
`bar-bartender-sheet.png` fails, both the empty stage and bartender stage hide
so the baked approved bartender returns without duplication. If
`bar-stage-empty.png` fails, the animated bartender and empty stage both hide
for the same reason. If the interior artwork fails entirely, all interior
overlay layers hide and the dark gradient fallback and bar controls remain.

## Timing

| Layer | Animation | Duration | Notes |
| --- | --- | --- | --- |
| Noren left / centre / right | `noren-wave` | 5.4 / 6.2 / 5.8 s | Staggered negative delays; top edge pinned |
| Exterior rain | `rain-fall` | 1.02–2.32 s | 56 masked streaks, container-height travel |
| Puddle rings | `puddle-ring` | 2.8–3.6 s | Seven staggered street ripples |
| Exterior / interior lamps | `lamp-flicker` | 6.4 / 7.1 s | Opacity 0.32–0.70, soft irregular breathing |
| Window rain | `window-rain-fall` | 1.15–2.55 s | 24 pane-masked streaks; far layer uses 24 steps |
| Cat | `bar-cat-life` | 12 s | Discrete frame changes with `steps(1, end)` |
| Bartender | `bartender-duties` | 18 s | Four duties, two frames each, discrete pose changes |

All ambient motion uses transforms, opacity or background-position on small
layers. No WebGL, canvas runtime, third-party library, service or build
step was added.

## Generated art provenance

Generated with the built-in `image_gen` tool (no CLI fallback). The generated
files were then cleaned, alpha-thresholded, resized and, where noted, split
into registered layers with Pillow. The prompts below are the final prompt set
used for the delivered assets.

### Exterior scene plate

```text
Use case: precise-object-edit
Asset type: layered background plate for the Album Club rainy exterior scene
Input images: Image 1 is the edit target.
Primary request: Reduce baked-in static rain streaks that cut across the timber roofline, eaves, upper facade, lantern and doorway, while keeping the architecture and painterly pixel-art night scene otherwise unchanged. Remove only obvious hard vertical rain lines that visibly cross the roof tiles and building facade; keep natural wet highlights, roof texture, window glow, reflections and soft ambient atmosphere. Preserve the blank dark rectangular noren doorway recess and its rod tabs exactly so the separate cloth panels can sit over it.
Scene/backdrop: Same moody listening bar exterior at night: tiled timber roof, hanging ivy, warm upper and lower windows, small lanterns in the left window, oxblood doorway recess with empty noren area, large glowing right paper lantern, bicycle, potted shrub, wet cobblestone street, distant blue alley buildings and utility wires.
Style/medium: Exact same low-resolution illustrative 2D pixel-art painting as Image 1, crisp pixel clusters, stepped shading, subtle dithering, limited teal/indigo/amber palette.
Composition/framing: Exact same 2:3 portrait composition and geometry, all object positions unchanged, full-bleed.
Constraints: Only reduce the hard static rain lines crossing the roofline and facade; preserve the roof silhouette, tiles, wood beams, ivy, windows, noren recess, lanterns, bicycle, plant, wet ground reflections and overall darkness. The image must still read as a rainy night, with wet surfaces and cool atmospheric mist, and leave room for animated rain overlays. No roof texture smearing, no warped tiles, no changed camera angle. No readable text, logos, watermarks, UI or extra objects.
Avoid: hard white vertical streaks across the roof ridge, thick repeated rain lines over the upper window, blurred roof tiles, smeared woodwork, bright daylight, neon cyberpunk, photorealistic 3D, smooth gradients, text, watermark.
```

Saved to `public/prototype-exterior-base.png` after Pillow conversion to RGB.

### Empty bartender stage

```text
Use case: precise-object-edit
Asset type: layered background plate for the Album Club listening-bar scene
Input images: Image 1 is the edit target and full-scene reference.
Primary request: Remove the bartender completely from the scene and reconstruct the empty background behind where he stood, so a separate animated character sprite layer can be placed in front. Keep the room, camera, layout, objects, lighting, pixel grid and painterly pixel-art finish unchanged.
Scene/backdrop: Preserve the rainy night window and streetlamp glow on the left, turntable and vinyl on the back counter, amplifier with two warm glowing vacuum tubes, full shelves of records across the back wall, wooden bar counter and amber reflections in the foreground, hanging paper lanterns, overhead chalkboard with abstract chalk marks, plants, and all woodwork.
Subject: No person, no bartender, no hands, no glass or cloth held by a person, no cat. Reconstruct empty shelves, wood panelling and a clean continuous back counter in the center-right area where the bartender used to be. Keep the small empty drinking glass on the foreground counter at the lower left of the back bar if it is part of the scene, but remove the glass and white towel from the character area.
Style/medium: Exact same low-resolution illustrative 2D pixel-art painting as Image 1, with crisp visible pixel blocks, compact pixel clusters, stepped shading, subtle dithering, limited teal/indigo/amber palette, and warm lantern lighting.
Composition/framing: Exact same 2:3 portrait framing and object positions; full-bleed scene with no frame.
Constraints: Only remove the bartender and reconstruct the obscured shelves/back counter behind him; preserve every other object, light, reflection and pixel-art detail. The final image must look like a complete finished background plate with nobody in it, not a blurred hole or blank patch. No readable text, logos, watermarks, UI, extra people, animals or props.
Avoid: person-shaped empty silhouette, blurry inpainting, seams, duplicated shelves, altered camera angle, photorealistic rendering, 3D render, smooth gradients, HD-2D gloss, text, watermark.
```

Saved to `public/bar-stage-empty.png` after the later sleeve-removal edit.

### Cat atlas

The first pass established the twelve poses; the delivered sheet was then
restyled from that atlas to match the chunky pixel blocks, palette and lantern
shading of the bartender and room.

```text
Use case: style-transfer
Asset type: transparent pixel-art character animation atlas for the Album Club listening-bar web scene
Input images: Image 1 is the 4-column by 3-row cat animation atlas edit target; preserve its exact cell layout, cat poses, facing direction, scale and transparent background. Image 2 is the grandfatherly bartender sprite atlas and the required pixel-art rendering style. Image 3 is the bar scene and required palette/lighting reference.
Primary request: Restyle the cat in every cell so it looks like it was painted by the same pixel artist as the bartender and room. Replace the current fine realistic fur and soft shading with deliberate low-resolution 2D pixel art: crisp visible square pixel clusters, hard stepped edges, compact dithering, blocky tabby markings, reduced detail and no smooth realistic gradients. The cat should read as a pretty, natural short-haired charcoal-and-russet tabby—not chibi and not cartoony—but built from the same chunky pixels and limited palette as the scene.
Color and shading: use deep indigo-teal shadow blocks, dark charcoal and burnt umber fur, muted warm rust midtones, and selective warm lantern-amber highlights on the head, back and tail, matching the bartender's lighting. Pale amber eye as a small crisp pixel. Add a clean dark pixel contour around the silhouette where it separates from the dark bar, and subtle stepped shadow pixels under the paws only. Do not add any rectangular shadow or background.
Layout to preserve exactly: 4 columns by 3 rows, 12 equal invisible cells, fully transparent background, no grid lines, labels, text or props. Row 1 sitting tail-wave and blink frames; row 2 sit-to-stretch with raised rear and lowering; row 3 settling and lying with tail sweep and closed-eye blink. Same cat proportions and complete silhouettes in every cell, same placement and scale as Image 1.
Style/medium: unmistakable pixel-art game sprite, large enough pixel clusters to match Image 2's crisp blocks, limited palette of roughly 16–24 colours, stepped shading and sparse ordered dithering only, no anti-aliased softness, no fine hair strands, no painterly fur texture, no HD polish.
Constraints: preserve all 12 poses and transparency from Image 1; change only the rendering style, pixel scale, palette and pixel-art lighting. No checkerboard, white background, extra cat, extra limbs, extra tail, clothing, accessories, text, watermark, photorealism or 3D render.
Avoid: realistic cat fur, fine brush texture, soft gradients, airbrushed shading, vector outlines, big anime eyes, chibi proportions, cute smile, glossy 3D, blurred edges, background scenery, text, grid lines.
```

Saved to `public/bar-cat-sheet.png` (1024 × 768, 4 × 3 cells), with low
alpha noise cleared and a 32-colour palette reduction so its pixel clusters
match the room and bartender.

### Aged bartender duty atlas

This edit used the parallel old-man pose sheet and interior strictly as
read-only identity references; the earlier character sheet supplied only the
four-duty/two-frame layout and gestures.

```text
Use case: identity-preserve
Asset type: transparent pixel-art character animation atlas for the Album Club listening-bar interior
Input images: Image 1 is the 4-column by 2-row animation sheet and edit target whose layout, poses, actions, props and transparent background must stay intact. Image 2 is the approved older-bartender identity and style reference. Image 3 is the approved aged interior lighting and identity reference.
Primary request: Replace the bartender in every one of the eight cells of Image 1 with the exact grandfatherly Japanese bartender from Images 2 and 3, preserving every cell's pose, gestures, props, scale, placement and action.
Character identity and age: about 68–72 years old, gentle humble natural face with soft age lines and relaxed eyelids, mostly silver-gray hair swept back naturally with a little charcoal, thin round brass spectacles, and a long, full, neatly combed and shaped silver-gray beard and moustache reaching the upper chest. Dignified, understated and grandfatherly—not handsome-young, not rugged, not wild-bearded.
Outfit: keep the exact same cream collared shirt with rolled sleeves, dark indigo high-collared waistcoat, dark charcoal apron with brass details, exactly as the reference.
Layout and actions to preserve in the 4x2 grid on a truly transparent background with no grid lines, text, labels or background scenery:
- Column 1 top/bottom: cleaning a clear rocks glass with a white bar towel, mid-wipe and wipe-up frame.
- Column 2 top/bottom: facing forward with both hands resting on the unseen bar, open eyes and a calm natural blink frame.
- Column 3 top/bottom: seen from behind reaching toward a record shelf, and turning three-quarters back while holding a vinyl record ready for the turntable.
- Column 4 top/bottom: pouring amber liquor from a bottle into a mixing glass, and stirring the drink with a long spoon.
Style/medium: Exact same low-resolution painterly pixel-art look as Images 1–3, crisp compact pixel clusters, subtle dithering, limited deep teal/indigo/amber palette, warm lantern key light, subtle cool rainy-window rim light.
Constraints: Preserve the eight-cell arrangement, pose silhouettes and scale from Image 1; replace only the character identity and age across all cells with the same older man from Images 2–3. Anatomically correct hands. No counter, no background, no shadow outside the figures, no text, numbers, borders or checkerboard.
Avoid: younger man, short beard, dark hair, handsome polished features, chibi proportions, anime eyes, smooth gradients, 3D render, extra digits, extra limbs, changing outfit, cropped heads, grid lines, labels, watermark.
```

Saved to `public/bar-bartender-sheet.png` (1536 × 768, 4 × 2 cells), with low
alpha noise cleared and registered to the foreground counter clip.

### Empty stage without the left sleeve

```text
Use case: precise-object-edit
Asset type: background plate for the layered Album Club listening-bar scene
Input images: Image 1 is the 1024×1536 edit target, an empty bar room with no bartender.
Primary request: Remove the blue album sleeve lying on the lower-left foreground bar counter completely, and reconstruct the dark polished wooden bar surface, subtle warm amber reflections and blue window reflections behind where it sat. Keep the entire rest of the room exactly unchanged.
Scene/backdrop: Same rainy-night listening bar: left window and glowing lamp, turntable, amplifier with warm tubes, record shelves, chalkboard, hanging lanterns, small empty drinking glass on the foreground bar counter at center-left, wooden bar top extending across the bottom, and the dark panelled bar front below.
Subject: No album sleeve anywhere in this background plate, no sleeve-shaped dark rectangle, no floating sleeve, no bartender, no cat, no people or hands.
Style/medium: Exact same low-resolution illustrative 2D pixel-art painting with crisp visible pixel clusters, stepped shading, subtle dithering, rich teal/indigo/amber palette and warm lantern light.
Composition/framing: Exact same 2:3 portrait framing, same camera and all object positions except the sleeve is gone and the bar wood beneath is repaired.
Constraints: Only remove the lower-left album sleeve and rebuild the bar top/reflections behind it; keep window, turntable, amplifier, shelves, chalkboard, lanterns, glass, reflections and bar-front panelling unchanged. The repaired area must blend seamlessly with the wooden bar top and not look blurry, blank or smeared. No readable text, logos, watermarks, UI, extra props, cat or people.
Avoid: sleeve remnants, pale blue patch on lower-left bar, changed perspective, moved glass, altered room, photorealistic 3D render, smooth gradients, HD gloss, text, watermark.
```

Saved to `public/bar-stage-empty.png`. A feathered transparent crop of the
repaired wood over the old sleeve location became `public/bar-sleeve-clear.png`.

### Right-side album sleeve prop

```text
Use case: background-extraction
Asset type: transparent prop sprite for the Album Club listening-bar scene
Input images: Image 1 is the style and prop reference; extract the blue album sleeve lying on the lower-left bar counter as a complete standalone object, not the window or glass or bar.
Primary request: Produce a complete isolated pixel-art album sleeve matching the blue sleeve from Image 1: a square vinyl record cover seen foreshortened in shallow perspective as it lies flat on a bar, with muted ocean-blue cover art, a pale cream-gold abstract swirling cloud or mountain shape across the middle, a thin worn pale border, and the exact same painterly dithered pixel-art texture and lighting as Image 1.
Composition/framing: One single complete sleeve centered with generous transparent padding, viewed slightly from above at the same shallow perspective as the reference, all four corners and the full front cover visible—not cropped at any edge. No hand, no glass, no turntable, no counter surface, no cast shadow rectangle, no other sleeve.
Style/medium: Exact same low-resolution illustrative 2D pixel-art painting as Image 1, crisp compact pixel clusters, stepped shading, subtle dithering, limited teal/indigo/amber palette, subtle warm lantern light and cool window rim light.
Constraints: Genuinely transparent background with no checkerboard, no frame, no text, no logos, no lettering. A clean readable silhouette that can be positioned on the right side of the bar counter.
Avoid: cropped corners, rectangle of bar background around the sleeve, glass, hand, extra objects, text, watermark, photorealistic 3D render, smooth vector shape, drop shadow panel.
```

Saved to `public/bar-album-sleeve.png` after trimming transparent margins and
resizing to 720 px wide.

### Deterministic supporting assets

No image generation was used for these:

- `public/noren-left.png`, `public/noren-center.png`, `public/noren-right.png`,
  `public/noren-tabs.png` — cropped at the natural slits of the original
  `prototype-noren.png`; tabs stay fixed while cloth panels wave.
- `public/exterior-rain-mask.png` — polygon mask allowing rain only above the
  roof ridge, in the right alley and on the wet street.
- `public/exterior-lamp-mask.png`, `public/interior-lamp-mask.png` — feathered
  elliptical masks around the painted lanterns, window lamps and tubes.
- `public/interior-window-mask.png` — the four left-window panes with timber
  mullions excluded.

## Verification

Automated coverage lives in `tests/bar-life.test.mjs`, with existing motion and
prototype suites updated for the layered noren and rain. Headless Chrome
checks 375 × 812 and 1280 × 800, samples every Noren/rain/lamp/cat/bartender
keyframe, confirms the cat and sleeve positions and UI clearance, verifies
reduced motion, and blocks sprite and stage assets to test recoverable
fallbacks. Fresh screenshots are visual review evidence only; physical iPhone
Safari and independent human taste review remain separate checks.
