/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Small byte helpers shared by the parsers and cleaners.

/** @param {Uint8Array[]} parts */
export function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Bytes as Latin-1 text (one char per byte). @param {Uint8Array} b @param {number} [start] @param {number} [end] */
export function latin1(b, start = 0, end = b.length) {
  let s = "";
  for (let i = start; i < end && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

const utf8Decoder = new TextDecoder("utf-8");
/** @param {Uint8Array} b */
export function utf8(b) {
  return utf8Decoder.decode(b);
}

/** @param {string} s */
export function ascii(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Does `b` hold the Latin-1 string `sig` at `at`? @param {Uint8Array} b @param {string} sig @param {number} [at] */
export function startsWith(b, sig, at = 0) {
  if (at + sig.length > b.length) return false;
  for (let i = 0; i < sig.length; i++) if (b[at + i] !== sig.charCodeAt(i)) return false;
  return true;
}

/** @param {Uint8Array} b @param {number} i */
export const u16be = (b, i) => (b[i] << 8) | b[i + 1];
/** @param {Uint8Array} b @param {number} i */
export const u32be = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
/** @param {Uint8Array} b @param {number} i */
export const u32le = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

/** @param {Uint8Array} b @param {number} i @param {number} v */
export function put32be(b, i, v) {
  b[i] = v >>> 24; b[i + 1] = (v >>> 16) & 0xff; b[i + 2] = (v >>> 8) & 0xff; b[i + 3] = v & 0xff;
}
/** @param {Uint8Array} b @param {number} i @param {number} v */
export function put32le(b, i, v) {
  b[i] = v & 0xff; b[i + 1] = (v >>> 8) & 0xff; b[i + 2] = (v >>> 16) & 0xff; b[i + 3] = v >>> 24;
}

/** A byte count people can read: "512 bytes", "8.2 KB", "3.4 MB". @param {number} n */
export function formatBytes(n) {
  if (n < 1000) return `${n} byte${n === 1 ? "" : "s"}`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} KB`;
  return `${(n / 1_000_000).toFixed(1)} MB`;
}

/**
 * Width and height of a JPEG from its frame header, or null.
 * @param {Uint8Array} b
 * @returns {{ width: number, height: number } | null}
 */
export function jpegDimensions(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) return null;
    const len = u16be(b, i + 2);
    const isSof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (isSof && i + 9 <= b.length) return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    i += 2 + len;
  }
  return null;
}
