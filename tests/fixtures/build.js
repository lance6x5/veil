/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Builds test files byte by byte: TIFF/EXIF blocks in either byte order,
// JPEG segments, PNG chunks and WebP RIFF chunks. Used by the Node unit
// tests and the browser tests alike (plain Uint8Array, no Node APIs).
import { ascii, concat, put32be, put32le } from "../../src/core/bytes.js";
import { crc32 } from "../../src/core/crc32.js";

/** @typedef {{ tag: number, type: number, value: string | number[] | Uint8Array }} TagSpec */

const SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];

/** @param {TagSpec} t */
function countOf(t) {
  if (t.type === 2) return /** @type {string} */ (t.value).length + 1;
  if (t.type === 5 || t.type === 10) return /** @type {number[]} */ (t.value).length / 2;
  return t.value.length;
}

/**
 * A TIFF structure as found in EXIF. Rationals are given as flat
 * [numerator, denominator, ...] lists.
 * @param {{ le?: boolean, ifd0?: TagSpec[], exif?: TagSpec[], gps?: TagSpec[], thumbnail?: Uint8Array | null }} spec
 */
export function buildTiff({ le = false, ifd0 = [], exif = [], gps = [], thumbnail = null }) {
  const PTR = 0; // placeholder, filled after layout
  const i0 = ifd0.slice();
  if (exif.length) i0.push({ tag: 0x8769, type: 4, value: [PTR] });
  if (gps.length) i0.push({ tag: 0x8825, type: 4, value: [PTR] });
  /** @type {TagSpec[] | null} */
  const i1 = thumbnail
    ? [{ tag: 0x0103, type: 3, value: [6] }, { tag: 0x0201, type: 4, value: [PTR] }, { tag: 0x0202, type: 4, value: [thumbnail.length] }]
    : null;
  /** @type {{ name: string, tags: TagSpec[] }[]} */
  const ifds = [{ name: "ifd0", tags: i0 }];
  if (exif.length) ifds.push({ name: "exif", tags: exif });
  if (gps.length) ifds.push({ name: "gps", tags: gps });
  if (i1) ifds.push({ name: "ifd1", tags: i1 });
  for (const ifd of ifds) ifd.tags.sort((a, b) => a.tag - b.tag);

  // Layout: each IFD followed by its out-of-line values; thumbnail last.
  let offset = 8;
  /** @type {Record<string, number>} */
  const at = {};
  /** @type {Map<TagSpec, number>} */
  const dataAt = new Map();
  for (const ifd of ifds) {
    at[ifd.name] = offset;
    offset += 2 + ifd.tags.length * 12 + 4;
    for (const t of ifd.tags) {
      const size = SIZE[t.type] * countOf(t);
      if (size > 4) {
        dataAt.set(t, offset);
        offset += size + (size & 1);
      }
    }
  }
  const thumbAt = offset;
  if (thumbnail) offset += thumbnail.length;
  for (const t of i0) {
    if (t.tag === 0x8769) t.value = [at.exif];
    if (t.tag === 0x8825) t.value = [at.gps];
  }
  if (i1) i1[1].value = [thumbAt];

  const b = new Uint8Array(offset);
  const dv = new DataView(b.buffer);
  b.set(le ? [0x49, 0x49] : [0x4d, 0x4d]);
  dv.setUint16(2, 42, le);
  dv.setUint32(4, 8, le);
  /** @param {TagSpec} t @param {number} p */
  const writeValue = (t, p) => {
    if (t.type === 2) b.set(ascii(/** @type {string} */ (t.value) + "\0"), p);
    else if (t.value instanceof Uint8Array) b.set(t.value, p);
    else {
      const v = /** @type {number[]} */ (t.value);
      for (let k = 0; k < v.length; k++) {
        if (t.type === 1 || t.type === 7) b[p + k] = v[k];
        else if (t.type === 3) dv.setUint16(p + k * 2, v[k], le);
        else if (t.type === 4 || t.type === 5) dv.setUint32(p + k * 4, v[k], le);
        else if (t.type === 9 || t.type === 10) dv.setInt32(p + k * 4, v[k], le);
      }
    }
  };
  ifds.forEach((ifd, n) => {
    const p = at[ifd.name];
    dv.setUint16(p, ifd.tags.length, le);
    ifd.tags.forEach((t, k) => {
      const e = p + 2 + k * 12;
      dv.setUint16(e, t.tag, le);
      dv.setUint16(e + 2, t.type, le);
      dv.setUint32(e + 4, countOf(t), le);
      const d = dataAt.get(t);
      if (d !== undefined) {
        dv.setUint32(e + 8, d, le);
        writeValue(t, d);
      } else {
        writeValue(t, e + 8);
      }
    });
    // IFD0 links to IFD1 (the thumbnail directory).
    const next = ifd.name === "ifd0" && i1 ? at.ifd1 : 0;
    dv.setUint32(p + 2 + ifd.tags.length * 12, next, le);
    void n;
  });
  if (thumbnail) b.set(thumbnail, thumbAt);
  return b;
}

/** Degrees as an EXIF rational triple. @param {number} deg */
export function dmsRational(deg) {
  const d = Math.floor(deg);
  const mFloat = (deg - d) * 60;
  const m = Math.floor(mFloat);
  const s = Math.round((mFloat - m) * 60 * 1000);
  return [d, 1, m, 1, s, 1000];
}

/** A rich EXIF block: device, serials, dates, GPS (Chicago), orientation. @param {{ le?: boolean, orientation?: number, thumbnail?: Uint8Array | null }} [o] */
export function sampleExif({ le = false, orientation = 6, thumbnail = null } = {}) {
  return buildTiff({
    le,
    thumbnail,
    ifd0: [
      { tag: 0x010f, type: 2, value: "Acme" },
      { tag: 0x0110, type: 2, value: "Phone 15 Pro" },
      { tag: 0x0112, type: 3, value: [orientation] },
      { tag: 0x0131, type: 2, value: "PhotoFixer 2.1" },
      { tag: 0x0132, type: 2, value: "2026:03:04 10:11:12" },
      { tag: 0x013b, type: 2, value: "Jane Example" },
    ],
    exif: [
      { tag: 0x829a, type: 5, value: [1, 120] },
      { tag: 0x829d, type: 5, value: [18, 10] },
      { tag: 0x8827, type: 3, value: [100] },
      { tag: 0x9003, type: 2, value: "2026:03:04 09:08:07" },
      { tag: 0xa431, type: 2, value: "SN-12345678" },
      { tag: 0xa434, type: 2, value: "Wide 24mm f/1.8" },
      { tag: 0xa435, type: 2, value: "LENS-0042" },
      { tag: 0x927c, type: 7, value: new Uint8Array(40).fill(7) },
    ],
    gps: [
      { tag: 0x0000, type: 1, value: [2, 3, 0, 0] },
      { tag: 0x0001, type: 2, value: "N" },
      { tag: 0x0002, type: 5, value: dmsRational(41.88) },
      { tag: 0x0003, type: 2, value: "W" },
      { tag: 0x0004, type: 5, value: dmsRational(87.63) },
      { tag: 0x0006, type: 5, value: [181, 1] },
    ],
  });
}

/** A JPEG marker segment. @param {number} marker @param {Uint8Array} payload */
export function segment(marker, payload) {
  const len = payload.length + 2;
  return concat([new Uint8Array([0xff, marker, len >> 8, len & 0xff]), payload]);
}

export const app1Exif = (/** @type {Uint8Array} */ tiff) => segment(0xe1, concat([ascii("Exif\0\0"), tiff]));
export const app1Xmp = (/** @type {string} */ xml) => segment(0xe1, concat([ascii("http://ns.adobe.com/xap/1.0/\0"), new TextEncoder().encode(xml)]));
export const com = (/** @type {string} */ text) => segment(0xfe, new TextEncoder().encode(text));
export const app2Icc = (/** @type {Uint8Array} */ profile) => segment(0xe2, concat([ascii("ICC_PROFILE\0"), new Uint8Array([1, 1]), profile]));
/** JFIF header, optionally with an n×n thumbnail. @param {number} [thumb] */
export function app0Jfif(thumb = 0) {
  const p = concat([ascii("JFIF\0"), new Uint8Array([1, 2, 1, 0, 72, 0, 72, thumb, thumb]), new Uint8Array(thumb * thumb * 3).fill(0x80)]);
  return segment(0xe0, p);
}

/** APP13 with IPTC city, by-line and caption. */
export function app13Iptc() {
  const enc = new TextEncoder();
  /** @param {number} ds @param {string} v */
  const dataset = (ds, v) => {
    const d = enc.encode(v);
    return concat([new Uint8Array([0x1c, 2, ds, d.length >> 8, d.length & 0xff]), d]);
  };
  const iptc = concat([dataset(90, "Chicago"), dataset(80, "Jane Example"), dataset(120, "At the lake")]);
  const size = new Uint8Array(4);
  put32be(size, 0, iptc.length);
  const res = concat([ascii("8BIM"), new Uint8Array([0x04, 0x04, 0, 0]), size, iptc, new Uint8Array(iptc.length & 1)]);
  return segment(0xed, concat([ascii("Photoshop 3.0\0"), res]));
}

/** A minimal ICC profile with a "desc" tag. @param {string} [name] */
export function iccProfile(name = "Test RGB") {
  const desc = concat([ascii("desc"), new Uint8Array(4), new Uint8Array(4), ascii(name + "\0"), new Uint8Array(3)]);
  put32be(desc, 8, name.length + 1);
  const size = 132 + 12 + desc.length;
  const p = new Uint8Array(size);
  put32be(p, 0, size);
  p.set(ascii("mntr"), 12);
  p.set(ascii("RGB "), 16);
  p.set(ascii("XYZ "), 20);
  p.set(ascii("acsp"), 36);
  put32be(p, 128, 1);
  p.set(ascii("desc"), 132);
  put32be(p, 136, 144);
  put32be(p, 140, desc.length);
  p.set(desc, 144);
  return p;
}

export const SAMPLE_XMP =
  `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" ` +
  `xmp:CreatorTool="PhotoFixer 2.1" exif:GPSLatitude="41,52.8N" exif:GPSLongitude="87,37.8W">` +
  `<dc:creator><rdf:Seq><rdf:li>Jane Example</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

/**
 * The image part of a fake baseline JPEG: DQT, SOF0, DHT, SOS and
 * entropy-coded bytes with stuffed FF 00 and a restart marker. Not
 * decodable; it only has the right structure.
 */
export function fakeImageSegments() {
  const dqt = segment(0xdb, new Uint8Array(65).map((_, i) => (i ? i : 0)));
  const sof = segment(0xc0, new Uint8Array([8, 0, 16, 0, 16, 1, 1, 0x11, 0]));
  const dht = segment(0xc4, new Uint8Array(17 + 1).fill(0));
  const sos = segment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0]));
  const entropy = new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0x9a, 0xff, 0x00, 0xbc]);
  return concat([dqt, sof, dht, sos, entropy]);
}

/** SOI + segments + image + EOI (+ trailer). @param {Uint8Array[]} meta @param {Uint8Array} [image] @param {Uint8Array} [trailer] */
export function buildJpeg(meta, image = fakeImageSegments(), trailer = new Uint8Array(0)) {
  return concat([new Uint8Array([0xff, 0xd8]), ...meta, image, new Uint8Array([0xff, 0xd9]), trailer]);
}

/** Put metadata segments right after the SOI of a real JPEG. @param {Uint8Array} jpeg @param {Uint8Array[]} meta */
export function injectJpeg(jpeg, meta) {
  return concat([jpeg.subarray(0, 2), ...meta, jpeg.subarray(2)]);
}

/** A PNG chunk with length and CRC. @param {string} type @param {Uint8Array} data */
export function pngChunk(type, data) {
  const c = new Uint8Array(12 + data.length);
  put32be(c, 0, data.length);
  c.set(ascii(type), 4);
  c.set(data, 8);
  put32be(c, 8 + data.length, crc32(c.subarray(4, 8 + data.length)));
  return c;
}

export const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Insert chunks after IHDR of a real or fake PNG. @param {Uint8Array} png @param {Uint8Array[]} chunks */
export function injectPng(png, chunks) {
  const ihdrEnd = 8 + 12 + 13;
  return concat([png.subarray(0, ihdrEnd), ...chunks, png.subarray(ihdrEnd)]);
}

/** A structurally valid 1×1 PNG (the IDAT holds a stored zlib block). */
export function tinyPng() {
  const ihdr = new Uint8Array(13);
  put32be(ihdr, 0, 1);
  put32be(ihdr, 4, 1);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  // zlib: header, one stored block of the scanline [filter 0, r, g, b], adler32.
  const raw = new Uint8Array([0, 200, 100, 50]);
  let a = 1, b = 0;
  for (const x of raw) { a = (a + x) % 65521; b = (b + a) % 65521; }
  const z = concat([new Uint8Array([0x78, 0x01, 1, 4, 0, 0xfb, 0xff]), raw, new Uint8Array([b >> 8, b & 0xff, a >> 8, a & 0xff])]);
  return concat([PNG_SIGNATURE, pngChunk("IHDR", ihdr), pngChunk("IDAT", z), pngChunk("IEND", new Uint8Array(0))]);
}

/** tEXt data. @param {string} keyword @param {string} text */
export const textData = (keyword, text) => ascii(`${keyword}\0${text}`);
/** iTXt data, uncompressed UTF-8. @param {string} keyword @param {string} text */
export const itxtData = (keyword, text) => concat([ascii(`${keyword}\0\0\0\0\0`), new TextEncoder().encode(text)]);

/** A RIFF chunk with its pad byte. @param {string} type @param {Uint8Array} data */
export function riffChunk(type, data) {
  const c = new Uint8Array(8 + data.length + (data.length & 1));
  c.set(ascii(type), 0);
  put32le(c, 4, data.length);
  c.set(data, 8);
  return c;
}

/** RIFF/WEBP around chunks. @param {Uint8Array[]} chunks */
export function buildWebp(chunks) {
  const body = concat(chunks);
  const head = new Uint8Array(12);
  head.set(ascii("RIFF"));
  put32le(head, 4, 4 + body.length);
  head.set(ascii("WEBP"), 8);
  return concat([head, body]);
}

/** A VP8X chunk. @param {number} flags @param {number} w @param {number} h */
export function vp8x(flags, w, h) {
  const d = new Uint8Array(10);
  d[0] = flags;
  d[4] = (w - 1) & 0xff; d[5] = ((w - 1) >> 8) & 0xff; d[6] = ((w - 1) >> 16) & 0xff;
  d[7] = (h - 1) & 0xff; d[8] = ((h - 1) >> 8) & 0xff; d[9] = ((h - 1) >> 16) & 0xff;
  return riffChunk("VP8X", d);
}

/**
 * Turn a simple WebP (one VP8/VP8L chunk) into an extended one with extra chunks.
 * @param {Uint8Array} webp @param {{ exif?: Uint8Array, xmp?: string, icc?: Uint8Array }} extra @param {number} w @param {number} h
 */
export function extendWebp(webp, { exif, xmp, icc }, w, h) {
  // Already extended (e.g. an encoder that writes ALPH)? Keep its flags and chunks.
  const isExtended = webp[12] === 0x56 && webp[13] === 0x50 && webp[14] === 0x38 && webp[15] === 0x58; // "VP8X"
  const image = webp.subarray(isExtended ? 12 + 8 + 10 : 12);
  let flags = isExtended ? webp[20] : 0;
  if (icc) flags |= 0x20;
  if (exif) flags |= 0x08;
  if (xmp) flags |= 0x04;
  /** @type {Uint8Array[]} */
  const chunks = [vp8x(flags, w, h)];
  if (icc) chunks.push(riffChunk("ICCP", icc));
  chunks.push(image);
  if (exif) chunks.push(riffChunk("EXIF", exif));
  if (xmp) chunks.push(riffChunk("XMP ", new TextEncoder().encode(xmp)));
  return buildWebp(chunks);
}
