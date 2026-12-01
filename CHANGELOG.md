# Changelog

## 0.1.3 — 2026-12-01
- Every version is now tagged on GitHub (v0.1.3 and on) and has a release, so the version history is easy to browse.

## 0.1.2 — 2026-11-30
- Fix: the offline copy's cache version now follows the app version, so installed copies pick up updates.

## 0.1.1 — 2026-11-30
- Published online at https://lance6x5.github.io/veil/ (GitHub Pages), as well as running from this folder.
- The source is kept on GitHub and synced automatically after every change.

## 0.1.0 — 2026-11-30
- First version: drop or choose many JPEG, PNG and WebP photos and see, in plain language, the hidden details inside them (location, device, lens, serial numbers, dates, software, thumbnails, XMP, IPTC, comments, color profile), with risky items flagged.
- Cleans each photo without re-encoding, then reads the result again and shows "Verified clean" (or what remains and why), with before and after sizes.
- Options to keep the color profile and the rotation flag (both on by default).
- Download each photo with a "-clean" name, or all of them as one zip.
- HEIC, AVIF, GIF, TIFF and RAW files are recognized and reported as not supported.
- Works offline after the first visit, and from any folder or sub-path (ready for GitHub Pages).
- Tooling: unit tests with byte-built test files, a type check, and headless-browser tests.
