/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// WebP: a RIFF container of chunks. Cleaning drops the EXIF and XMP chunks,
// then fixes the RIFF size and the flags in the VP8X header.
import { concat, formatBytes, latin1, put32le, startsWith, u32le, utf8 } from "./bytes.js";
import { describeTiff, parseTiff } from "./exif.js";
import { finding, RemovedList } from "./findings.js";
import { iccFinding, readIcc } from "./icc.js";
import { describeXmp } from "./xmp.js";

/** @typedef {import("./findings.js").Finding} Finding */
/** @typedef {import("./findings.js").CleanOptions} CleanOptions */
/** @typedef {import("./findings.js").CleanResult} CleanResult */
/** @typedef {import("./findings.js").Inspection} Inspection */
/** start/end include the 8-byte header and the pad byte. @typedef {{ type: string, start: number, end: number, data: Uint8Array }} RiffChunk */

export const FLAG = { icc: 0x20, alpha: 0x10, exif: 0x08, xmp: 0x04, animation: 0x02 };
const KNOWN = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP", "EXIF", "XMP "]);

export const isWebp = (/** @type {Uint8Array} */ b) => startsWith(b, "RIFF") && startsWith(b, "WEBP", 8);

/**
 * @param {Uint8Array} b
 * @returns {{ chunks: RiffChunk[], riffSize: number, trailer: Uint8Array }}
 */
export function parseWebp(b) {
  if (!isWebp(b)) throw new Error("Not a WebP file");
  const riffSize = u32le(b, 4);
  const end = Math.min(b.length, 8 + riffSize);
  /** @type {RiffChunk[]} */
  const chunks = [];
  let i = 12;
  while (i + 8 <= end) {
    const type = latin1(b, i, i + 4);
    const size = u32le(b, i + 4);
    const dataEnd = i + 8 + size;
    if (dataEnd > end) throw new Error(`Damaged WebP: chunk "${type.trim()}" runs past the end of the file`);
    const next = Math.min(end, dataEnd + (size & 1));
    chunks.push({ type, start: i, end: next, data: b.subarray(i + 8, dataEnd) });
    i = next;
  }
  return { chunks, riffSize, trailer: b.subarray(Math.max(i, end)) };
}

/** EXIF chunks hold TIFF data; some tools prefix "Exif\0\0". @param {Uint8Array} d */
const tiffOf = (d) => (startsWith(d, "Exif\0\0") ? d.subarray(6) : d);

/** @param {Uint8Array} b @returns {Inspection} */
export function inspectWebp(b) {
  const { chunks, trailer } = parseWebp(b);
  /** @type {Finding[]} */
  const findings = [];
  /** @type {Uint8Array[]} */
  const thumbnails = [];
  /** @type {string[]} */
  const warnings = [];
  let orientation = 1;
  for (const c of chunks) {
    switch (c.type) {
      case "EXIF":
        try {
          const t = parseTiff(tiffOf(c.data));
          const r = describeTiff(t);
          findings.push(...r.findings);
          if (r.thumbnail) thumbnails.push(r.thumbnail);
          orientation = r.orientation;
          warnings.push(...t.warnings);
        } catch {
          findings.push(finding("exif", "EXIF block", `${formatBytes(c.data.length)}, unreadable`, "medium", "EXIF"));
        }
        break;
      case "XMP ":
        findings.push(...describeXmp(utf8(c.data)));
        break;
      case "ICCP": {
        const { name, space } = readIcc(c.data);
        findings.push(iccFinding(name, space, c.data.length, "ICC"));
        break;
      }
      default:
        if (!KNOWN.has(c.type)) findings.push(finding("other-chunk", `Other data chunk "${c.type.trim()}"`, formatBytes(c.data.length), "low", "WebP"));
    }
  }
  if (trailer.length) findings.push(finding("trailer", "Data after the picture", `${formatBytes(trailer.length)} after the end of the image`, "medium", "WebP"));
  return { findings, orientation, thumbnails, warnings };
}

/**
 * @param {Uint8Array} b @param {CleanOptions} [opts]
 * @returns {CleanResult}
 */
export function cleanWebp(b, { keepIcc = true } = {}) {
  const { chunks, trailer } = parseWebp(b);
  const removed = new RemovedList();
  /** @type {string[]} */
  const kept = [];
  /** @type {Uint8Array[]} */
  const out = [];
  /** @type {Uint8Array | null} */
  let vp8x = null;
  for (const c of chunks) {
    const raw = b.subarray(c.start, c.end);
    if (c.type === "EXIF") removed.add("EXIF (camera, date, location, thumbnail)", raw.length);
    else if (c.type === "XMP ") removed.add("XMP metadata", raw.length);
    else if (c.type === "ICCP" && !keepIcc) removed.add("Color profile (ICCP)", raw.length);
    // Decoders skip unknown chunks, so dropping them can't change the picture.
    else if (!KNOWN.has(c.type)) removed.add(`Other data chunk "${c.type.trim()}"`, raw.length);
    else if (c.type === "VP8X") {
      vp8x = raw.slice(); // copied: its flags are edited below
      out.push(vp8x);
    } else {
      if (c.type === "ICCP") kept.push("Color profile (ICCP)");
      out.push(raw);
    }
  }
  if (trailer.length) removed.add("Data after the picture", trailer.length);
  if (vp8x && vp8x.length >= 9) {
    const has = (/** @type {string} */ t) => out.some((c) => latin1(c, 0, 4) === t);
    let flags = vp8x[8] & ~(FLAG.exif | FLAG.xmp);
    if (!has("ICCP")) flags &= ~FLAG.icc;
    vp8x[8] = flags;
  }
  const body = concat(out);
  const head = new Uint8Array(12);
  head.set([0x52, 0x49, 0x46, 0x46]); // RIFF
  put32le(head, 4, 4 + body.length);
  head.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  return { bytes: concat([head, body]), removed: removed.list(), kept };
}

/** @param {Uint8Array} b @returns {string[]} */
export function checkWebp(b) {
  try {
    const { chunks, riffSize, trailer } = parseWebp(b);
    const problems = [];
    if (riffSize !== b.length - 8) problems.push("RIFF size doesn't match the file");
    if (trailer.length) problems.push("data after the RIFF container");
    const vp8x = chunks.find((c) => c.type === "VP8X");
    if (vp8x) {
      const f = vp8x.data[0];
      const has = (/** @type {string} */ t) => chunks.some((c) => c.type === t);
      if (!!(f & FLAG.exif) !== has("EXIF")) problems.push("VP8X EXIF flag doesn't match the chunks");
      if (!!(f & FLAG.xmp) !== has("XMP ")) problems.push("VP8X XMP flag doesn't match the chunks");
      if (!!(f & FLAG.icc) !== has("ICCP")) problems.push("VP8X ICC flag doesn't match the chunks");
    }
    if (!chunks.some((c) => c.type === "VP8 " || c.type === "VP8L" || c.type === "ANMF")) problems.push("no image data");
    return problems;
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  }
}
