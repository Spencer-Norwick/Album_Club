# Painterly pixel-art direction

Status: direction approved. Three core concept pieces establish the interior,
exterior and bartender cast member. These are visual-development paintings,
not final layered backgrounds or engine-ready sprite atlases.

This direction supersedes the denser 3D-oriented first concept art and the
low-poly PS1 reference board. The intended finish is an illustrative,
low-resolution 2D pixel-art painting with first-person scene framing.

## Selected images

`01-bar-seat-style-test.png` — 1024 × 1536 portrait PNG showing the view from a
seat at the bar. It was generated with the built-in image-generation tool,
first as a fresh generation and then refined by editing that generated image
with the four user-supplied pixel-art examples as style references.

`02-rainy-exterior-close.png` — 1024 × 1536 portrait PNG showing the close
first-person approach to the front door of the same listening bar on a rainy
night. It includes the timber façade, tiled roofs, warm upstairs room, record
window, oxblood noren with the record-groove crest, paper lantern, bicycle,
plant pot, wet reflections and falling rain. The sign marks are deliberately
abstract so no garbled lettering is baked into the background.

`03-bartender-pose-sheet.png` — 1536 × 1024 landscape PNG character plate.
It contains five drawings of the same bartender: a large hero waist-up study,
a full-body neutral view, and four bottom-row animation poses (neutral idle,
soft blink, welcoming nod with a hand on the counter, and looking down while
polishing the glass). This plate is for identity and pose direction. It is
not a transparent, frame-registered production sprite sheet.

The fresh generation before refinement was too uniformly orange and clean.
The selected refinement adds cooler rain light, deeper teal and indigo
shadows, dithering, and denser pixel clusters.

## What the four supplied references establish

1. Rainy dark-teal storefront: rich rainy-night atmosphere, warm window light,
   textured foliage, and an illustrated rather than polygonal finish.
2. Moonlit Japanese alley: visible pixel clusters, indigo-and-peach palette,
   strong warm light pools against cool shadow.
3. Daytime Japanese shopfront: clean shape simplification and color blocking,
   without needing photorealism or low-poly geometry.
4. Rainy neon city street: rain streaks and wet reflections built from short
   pixel dashes, plus small hot accents against blue.

The four attachments were used only as style references. None is an edit
target and none was composited into the selected image.

## Working art-direction rules

- Medium: low-resolution illustrative 2D pixel art, as if painted on a small
  logical canvas and enlarged with crisp pixels.
- Detail: readable large shapes with stepped shading, compact pixel clusters,
  and limited dithering. Rich atmosphere comes from color and light placement.
- Palette: cool midnight blue, teal-black, aubergine and walnut base. Warm
  amber, peach and cream appear in lanterns, windows, glass and reflected pools.
  A small oxblood or cyan accent carries the strongest color contrast.
- First-person POV: the scene is composed from the guest's position, with the
  counter or doorway anchoring the foreground. It is a 2D illustration of that
  viewpoint rather than a 3D game render.
- Interface: no baked interface or readable menu lettering in the concept
  image. Production labels should be accessible HTML positioned over the decor.

## Final refinement prompt

The selected image is the result of applying this prompt to the base image,
with the five images in this order: base edit target, dark rainy storefront,
moonlit alley, daytime shopfront, rainy neon street.

```text
Use case: stylized-concept
Asset type: refinement of the corrected portrait pixel-art concept piece
Input images: Image 1 is the edit target and composition to preserve. Images 2 through 5 are style references only: Image 2 for rainy teal-and-amber pixel mood and texture, Image 3 for indigo-and-peach nighttime pixel clusters, Image 4 for clean color blocking in a Japanese storefront, and Image 5 for vibrant rainy-city reflections.
Primary request: Keep the exact subject, composition, vertical framing, bartender identity and pose, counter objects, turntable, amplifier, plant, paper lanterns, rainy window, menu-board silhouette, shelves, and low-resolution pixel-art medium of Image 1. Rework only the color palette and rendering finish so it feels closer to the attached low-resolution illustrative pixel-art paintings.
Changes to make:
1. Palette: pull the image away from the uniform saturated orange-brown glow. Make the room predominantly cool rainy-night teal, deep midnight blue, aubergine and dark walnut. Keep amber and orange light concentrated in the lantern cores, the two valve tubes, the glass, and selective reflected pools on the counter and wood. Let cool cyan-blue rain light spill from the left window across the left side of the counter, shelf edges, record sleeve and a rim of the bartender's shoulder. Keep one restrained oxblood/red accent.
2. Rendering finish: make the surfaces feel more hand-painted in pixels and less like clean, smooth game tiles. Use slightly finer, more varied pixel clusters, stepped shading, short clusters of dithering at light falloffs, richer grain in the wood, more tactile foliage and fabric, and textured shadow areas. Preserve simplicity and readable silhouettes; add subtle painterly pixel richness rather than high-resolution detail.
3. Contrast: deepen the cool shadows, soften the overwhelming orange cast, and let the warm light feel like small inviting islands against the teal-blue night. Keep the lanterns warm cream-orange rather than neon orange.
4. Keep the pixel grid crisp and visible across the entire image. No readable text on the board. No UI.
Constraints: Preserve Image 1's pixel-art level, portrait layout, bartender, and all main objects. Only refine palette, contrast, pixel texture, and lighting richness. Stay a low-resolution illustrative 2D pixel-art painting. Avoid photorealistic rendering, high-resolution HD-2D finish, low-poly 3D, smooth gradients, anti-aliased vector shapes, neon cyberpunk excess, dense unreadable clutter, or adding new characters.
Avoid: all-brown monochrome orange cast, flat clean tile look, vector-perfect icons, realistic volumetric glow, photographic textures, legible lettering, logos, watermark, UI overlays.
```

## Rainy exterior prompt

Used with the built-in image-generation tool. References were the approved
interior as the primary style anchor and the four user-supplied pixel-art
examples as secondary finish references. They were references only, not edit
targets.

```text
Use case: stylized-concept
Asset type: original portrait pixel-art landing background for Album Club, vertical 2:3 composition
Input images: Image 1 is the approved interior bar concept and the primary style anchor for pixel density, palette balance, dithering and finish. Images 2 through 5 are additional style references: dark rainy teal storefront, moonlit indigo-and-peach alley, bright Japanese shopfront shape simplification, and bold rainy-city reflections. All five images are references only, not edit targets. Create an entirely original exterior.
Primary request: The rainy nighttime exterior of Album Club, an intimate Japanese listening bar. First-person view from the narrow alley just outside its front door, with warm light spilling out into the wet blue night and inviting the guest inside.
Scene/backdrop: A quiet narrow backstreet at night in steady rain. A modest, characterful two-storey timber-and-plaster building fills most of the portrait frame, with a recessed warm entrance slightly right of center near the lower middle. The doorway is dark timber with frosted glass panels glowing amber and cream from inside. A short deep oxblood-red noren curtain hangs across the top of the doorway, painted in simple stepped pixel folds, with a small abstract cream record-groove crest at its center. A warm cream-orange paper lantern hangs beside the entrance. Above or beside the door is a small vertical wooden sign with short pale pixel marks only, no readable writing. On the left, a timber lattice window glows warm and shows just a suggestion of wooden shelves, a dark record sleeve and a simple vintage speaker grille inside. A potted leafy plant and a dark bicycle wheel or slim rain chain add quiet life without clutter. Wet dark stone pavement occupies the bottom fifth, broken by shallow puddles that reflect the doorway and lantern as short horizontal amber, cream and oxblood pixel dashes. Thin rain streaks fall in cool cyan, slate blue and occasional pale amber pixels. Neighboring buildings recede into deep blue-teal shadow, with utility poles and overhead wires etched simply against a dark rainy sky. No cars, no foreground people.
Style/medium: Low-resolution illustrative 2D pixel-art painting, as if drawn on a native canvas about 190 to 230 pixels wide by 270 to 330 pixels tall and enlarged with crisp visible pixel blocks. Deliberate compact pixel clusters, stepped color shading, subtle limited dithering at light falloffs and in wet reflections. Rich painterly atmosphere through color and light placement, not high-resolution detail. Hand-crafted retro pixel-art background with the same finish and pixel scale as Image 1 and the supplied examples. Not modern HD-2D, not a digital painting with a pixel filter, not photoreal, not low-poly 3D.
Composition/framing: Vertical 2:3 portrait, guest eye-level just outside the door. Strong readable building silhouette, doorway and lantern as the focal point slightly right of center. Rain and rooflines lead the eye inward. Leave a calm darker area of wet pavement along the bottom middle where a simple entry prompt or small UI card could later sit. No website UI, no browser chrome, no mockup frame.
Lighting/mood: Cool rainy night dominates in deep midnight blue, teal-black, aubergine and wet slate. Warm amber, burnt orange and cream light forms small inviting islands at the doorway, lantern and upper window. Restrained oxblood-red noren accent. Cyan-blue rain highlights and puddle reflections echo the left window light in Image 1. Quiet, intimate, nostalgic, welcoming, slightly mysterious. Glows are painted as simple stepped halos and limited dithering, not realistic bloom or volumetric beams.
Color palette: Midnight blue #0D1826, deep teal-black #12303A, aubergine shadow #251D33, wet slate #274253, dark walnut #382326, oxblood #6A2430, burnt orange #D46A36, warm amber #F0A94C, cream highlight #F6E3B2, muted teal #2D6670, rain cyan #4BAFC3. Limited harmonious palette, roughly 24 to 32 colors.
Materials/textures: Wood grain as short stepped pixel strokes, foliage as compact moss/olive/teal clusters, lantern paper as warm pixel bands, rain as scattered thin vertical dashes, puddles and reflections as horizontal braided pixel dashes and small dither patterns. No photographic or noisy micro-textures.
Constraints: Original design. No legible text, logos, watermarks, UI overlays, people in the foreground, modern cars, or neon signage. Keep architecture grounded and understated. The pixel grid must be consistent across the whole image. The building should clearly belong to the same warm wood, brass, oxblood and teal-blue world as the approved interior.
Avoid: photorealistic 3D, high-poly render, low-poly PS1 geometry, PS1 screenshots, HD-2D glossy bloom, modern 4K concept-art detail, smooth airbrushed gradients, anti-aliased vector shapes, blurry soft focus, giant Minecraft pixels, modern sleek nightclub, bright daylight, neon cyberpunk overload, dense unreadable clutter, crisp readable lettering, mockup frame.
```

## Bartender pose sheet prompt

Used with the built-in image-generation tool. References were the approved
interior for bartender identity, outfit, palette and finish, plus the four
user-supplied pixel-art examples as secondary finish references.

```text
Use case: stylized-concept
Asset type: character concept and animation pose sheet for the painterly pixel-art Album Club world, landscape 3:2 art plate
Input images: Image 1 is the approved interior bar concept: use it as the identity, outfit, palette and pixel-finish anchor for the bartender standing behind the counter. Images 2 through 5 are style references only for low-resolution pixel-art painting, stepped shading, dithering, silhouettes and atmospheric color. None is an edit target. Create an original character study of the same bartender shown in Image 1.
Primary request: The bartender of Album Club, shown as a clear visual-development and subtle-animation pose sheet: one large hero waist-up study, one full-body standing view, and four smaller waist-up animation key poses that establish how his idle sprite could move.
Subject: A dignified, warm, quietly attentive Japanese man in his early 50s. Lean build. Short swept-back salt-and-pepper hair with a little natural wave. Thin round brass spectacles. Neat short salt-and-pepper beard and moustache. Kind weathered eyes, gentle crow's feet, calm knowing half-smile. Dark indigo high-collared waistcoat over a cream collared shirt with sleeves rolled to the forearms. Charcoal apron tied at the waist with a small brass pin and a folded white bar towel tucked in. In the full-body view, dark trousers and soft brown shoes. He holds a clean wine glass and a white polishing cloth. He feels like the quiet proprietor of a beloved listening bar: observant, welcoming, grounded, never theatrical or servile.
Contents of the art plate, exactly five drawings of the same character: (1) Large three-quarter waist-up hero study on the upper left, looking slightly toward the viewer with a gentle welcome, one hand holding a glass and the other holding a white cloth. (2) Smaller full-body neutral standing view on the upper right, arms relaxed, glass and cloth held comfortably, complete figure visible down to shoes. (3) Along the bottom, four small waist-up animation key poses evenly spaced in one row, all the same scale and silhouette family: first, neutral idle facing viewer with cloth and glass at chest, eyes open; second, the same idle with a soft blink and tiny breathing lift; third, a slight welcoming nod with head tipped and free hand resting near a simple counter edge; fourth, looking down while gently polishing the glass with the cloth. Use only one row of four small poses, clean separation and no decorative boxes or grids.
Scene/backdrop: A flat, calm deep teal-indigo presentation backdrop, darker at the edges, with a restrained warm amber dither glow shaped loosely behind the hero bust only. A thin dark walnut horizontal baseline grounds the full-body figure. The bottom animation poses share a subtle darker band behind them. Background should stay quiet and never compete with the silhouettes.
Style/medium: The same low-resolution illustrative 2D pixel-art painting as Image 1 and the supplied examples. As if drawn on a small logical canvas about 240 by 160 pixels and enlarged with crisp visible pixel blocks. Deliberate compact pixel clusters, stepped shading, subtle dithering at warm-to-cool transitions, crisp readable silhouettes. Painstakingly simplified shapes. Hand-crafted retro pixel-art character art, not modern HD-2D, not photoreal, not low-poly 3D, not smooth vector, not generic anime.
Composition/framing: Wide landscape 3:2 model sheet. Large hero bust fills roughly the upper left half. Full-body figure stands tall on the upper right. Four smaller key-pose sprites run evenly along the lower quarter, each fully visible and not overlapping. Deliberate negative space between every drawing. No cropping of heads, hands or feet. No speech bubbles, labels, numbers, captions or arrows.
Lighting/mood: Warm amber key light from the viewer's upper left, like lantern light in the bar, with a calm cool cyan-blue rim light from the right suggesting rainy night outside. Deep teal-black and aubergine shadows. Warm natural skin tones mixed from the limited palette. Quiet, human, welcoming, nostalgic.
Color palette: Midnight blue #0D1826, deep teal-black #12303A, aubergine shadow #251D33, dark walnut #382326, oxblood #6A2430, burnt orange #D46A36, warm amber #F0A94C, cream highlight #F6E3B2, muted teal #2D6670, rain cyan #4BAFC3, charcoal #20242D, warm natural skin rendered in simple stepped clusters. Roughly 20 to 28 colors total.
Materials/textures: Hair and beard as compact salt-and-pepper pixel clusters, not individual strands. Spectacles as a couple of thin brass arcs and bright glints. Waistcoat as indigo blocks with simple button glints. Cream shirt and cloth with stepped warm-gray folds. Glass with two or three sharp highlight pixels. Apron and trousers as dark charcoal-teal blocks. Skin shading with clean stepped planes and light limited dithering. Keep pixel grid consistent across every drawing.
Constraints: Mature adult, culturally respectful and natural, no caricature. Exactly five drawings of the same person with the same face, hair, spectacles, beard, outfit and palette. Hands must be simple but anatomically plausible. Original character. No text, labels, logos, watermarks, UI or extra props. No extra people or extra poses. Not a 3D render.
Avoid: photorealistic rendering, high-poly or low-poly 3D, PS1 screenshot look, HD-2D glossy finish, smooth gradients, airbrushed shading, anti-aliased vector shapes, giant Minecraft or mosaic pixels, chibi proportions, generic anime schoolboy, samurai, ninja, pirate, Western cowboy, exaggerated bartender moustache, broad theatrical grin, duplicate faces, inconsistent outfits, extra fingers, malformed hands, floating limbs, cropped heads, garbled text, graphic-design captions, grid lines.
```

## Production notes and remaining art work

- Layered exterior and interior elements suitable for rain, noren, lantern,
  and parallax animation.
- A clean, transparent, frame-registered production sprite atlas built from the
  approved bartender poses, on one fixed pixel grid with exact canvas anchors.
- The pixel-art pieces are illustrations with pixel-style clusters. A
  production pipeline should establish the exact native pixel grid and palette
  before slicing backgrounds, sprites or animation frames.
- The menu board in the interior painting uses abstract marks. Menu labels,
  dialogue and interactive cards should be rendered as accessible HTML text.
