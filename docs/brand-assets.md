# Provider brand assets

The album-card service controls use unmodified artwork downloaded from the
providers' official resources on 2026-12-30. No custom provider lookalikes were
drawn, recolored in the linked state, or substituted.

## Spotify

- File: `public/brand/spotify-icon.svg`
- Official package:
  `https://developer.spotify.com/images/guidelines/design/2024-spotify-logo-icon.zip`
- Member extracted unchanged: `Primary_Logo_Green_RGB.svg`
- SHA-256:
  `ead72f82725038389cca09f439fdb7807640e122500c934f2500c7036bf40dbb`
- Guidelines:
  `https://developer.spotify.com/personal/documentation/design`

Spotify's design guidance permits the official icon at constrained sizes and
when linking to Spotify content. The control keeps the supplied green artwork
for a linked destination. The missing state applies grayscale and reduced
opacity in CSS as an unavailable affordance, and the accessible name and plus
mark distinguish it from the external link.

## Apple Music

- File: `public/brand/apple-music-icon.png`
- Official identity guidelines:
  `https://marketing.services.apple/apple-music-identity-guidelines`
- Official public catalog artwork lookup:
  `https://itunes.apple.com/lookup?id=1108187390&entity=software&country=us`
- Supplied PNG derivative from Apple's artwork CDN:
  `https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ef/cf/1e/efcf1ef2-c20a-0363-c9eb-4f1de6bad7ec/musicValkyrie-0-0-1x_U007epad-0-1-0-85-220.png/128x128.png`
- SHA-256:
  `f941cd28612c574da58df1113442ada872a0ecd44ef02f7e6fbe60268b9fda9f`

Apple's Apple Music Identity Guidelines allow the supplied default Apple Music
icon to link to music content within an app where a larger badge does not fit,
and direct developers not to create their own icon or alter the artwork. The
PNG is stored unmodified and displayed at its CSS icon size. As with Spotify,
only the missing, non-link state uses grayscale and reduced opacity plus an
accessible plus mark and explicit Add link name.
