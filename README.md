<!-- Veil · © 2026 Silverlight DevTech. All rights reserved. -->
# Veil

Veil shows and removes the hidden details in your photos before you share them: GPS location, phone or camera make and model, lens, serial numbers, dates, editing software, embedded thumbnails, XMP, IPTC and comments.

It runs entirely on your device. Photos are read into memory, cleaned there, and never uploaded. The app makes no network requests while you use it (its Content Security Policy allows only its own files), uses no CDN and has no dependencies. Its fonts are stored in the app folder.

## Run it

- **Use it online:** https://lance6x5.github.io/veil/ (it still runs entirely in your browser; nothing is uploaded).
- **Windows:** double-click `start.cmd`. It uses Node.js if installed, otherwise the PowerShell server built into Windows.
- **Mac or Linux:** double-click `start.command` (or run `./start.command`).
- **Any system with Node 22+:** `node scripts/serve.mjs --open`

The local server listens on http://localhost:5183/ for this computer only. Use `--port=NNNN` to pick another port. After the first visit, a service worker keeps the app working offline.

Opening `index.html` straight from the folder doesn't work: browsers block ES modules on `file://`.

## How to use

1. Drop photos on the page, or choose **Choose photos** (many at once is fine).
2. For each photo, Veil lists what it found, in plain language ("Location: 41.8800° N, 87.6300° W"). Risky items (location, serial numbers, owner names) are marked **Risky** and summarized at the top of each photo. Each item says whether the cleaned copy has it **Removed** (shown with a black redaction bar), **Kept** or **Still there**.
3. Each photo is cleaned straight away and then read again. **Verified clean** means nothing is left except what the options keep. Otherwise Veil lists what remains and why.
4. Download each photo (`name-clean.jpg`) or **Download all as zip**.

### Options

- **Keep the color profile** (on by default). An ICC profile tells apps how to show colors; it holds no personal details.
- **Keep the rotation** (on by default). Cameras often store a photo sideways with an EXIF "turn it when shown" flag. If a photo's orientation isn't 1 (upright), the cleaned JPEG gets a new 32-byte EXIF block that holds only the Orientation tag (PNG: a new eXIf chunk with only that tag), so it isn't shown sideways. Turn it off to remove that too; the photo may then appear rotated.

## Exactly what is removed and kept

Nothing is re-encoded. Veil copies the picture data byte for byte, so quality and pixels don't change.

**JPEG**

| Removed | Kept |
|---|---|
| APP1 EXIF (all of it: device, serials, dates, GPS, maker notes, thumbnail) | Picture data: DQT, SOF, DHT, DRI, SOS and the compressed scan data |
| APP1 XMP and extended XMP | APP0 JFIF header (its thumbnail, if any, is dropped) |
| APP13 Photoshop / IPTC | APP2 ICC profile (option) |
| COM comments | APP14 Adobe (color-transform flags decoders need; no personal data) |
| APP2 MPF (index of extra pictures) and every other APPn | A new minimal EXIF with only Orientation, when needed (option) |
| Anything after the end-of-image marker (motion-photo videos, extra images) | |

**PNG**

| Removed | Kept |
|---|---|
| tEXt, iTXt, zTXt (text, XMP), eXIf, tIME | IHDR, PLTE, IDAT, IEND, tRNS and other standard chunks |
| Unknown ancillary chunks, such as caBX (Content Credentials) | iCCP (option), sRGB, gAMA, cHRM, pHYs |
| Anything after IEND | A new eXIf with only Orientation, when needed (option) |

Chunks are copied whole with their original CRCs; only a new eXIf chunk gets a newly computed CRC.

**WebP**

| Removed | Kept |
|---|---|
| EXIF and XMP chunks | VP8, VP8L, ALPH, ANIM, ANMF |
| Unknown chunks | ICCP (option) |
| | VP8X, with its EXIF and XMP flags (and ICC flag, if removed) cleared |

The RIFF size is rewritten to match.

**Not cleaned:** HEIC/HEIF, AVIF, GIF, TIFF, camera RAW, BMP and others are recognized and reported as not supported. For HEIC, export as JPEG first.

**Zip downloads** are store-only (photos are already compressed) and every entry is dated 1980-01-01, so the zip doesn't record when you cleaned.

## Test

```sh
node --test "tests/unit/*.test.js"   # unit tests (npm test does the same)
node scripts/typecheck.mjs           # type check, using the TypeScript inside VS Code
node scripts/test-browser.mjs        # headless Chrome or Edge
```

The unit tests build JPEG, PNG and WebP files byte by byte (EXIF in both byte orders, GPS, XMP, IPTC, COM, ICC, text chunks, odd-sized RIFF chunks) and check that the parser reads the right values, the cleaner removes them, the picture bytes are unchanged, orientation is kept, CRCs and sizes stay valid, and zips round-trip.

The browser tests serve the app under `/veil/` (like GitHub Pages) and check that cleaned files decode to identical pixels, that the rotation still applies, the whole page flow on desktop and phone sizes, accessibility basics, the service worker scope, and that there are no 404s, no outside requests and no console errors.

## Files

```
index.html              the page (CSP: self only)
src/app/main.js         page logic
src/core/               parsers and cleaners (no DOM): exif, jpeg, png, webp, xmp, iptc, icc, zip, scrub
src/ui/styles.css       design tokens and styles (see DESIGN.md)
fonts/                  Special Elite and Nunito Sans (see THIRD-PARTY-NOTICES.md)
sw.js, manifest.webmanifest, icon.svg   offline support and install
scripts/                serve.mjs, serve.ps1, typecheck.mjs, test-browser.mjs
tests/unit/             node --test suites
tests/browser/          headless browser suites
tests/fixtures/build.js byte-level builders for test files
```

All URLs in the app are relative, so it works from any folder or sub-path. `.nojekyll` tells GitHub Pages to serve the files as they are.

© 2026 Silverlight DevTech. All rights reserved. See LICENSE.
