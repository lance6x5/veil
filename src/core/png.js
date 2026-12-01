/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// PNG: chunks are copied whole (with their CRCs) or dropped; nothing is
// recompressed or recomputed.
import { concat, formatBytes, latin1, put32be, startsWith, u16be, u32be, utf8 } from "./bytes.js";
import { crc32 } from "./crc32.js";
import { buildOrientationTiff, describeTiff, parseTiff } from "./exif.js";
import { finding, RemovedList, truncate } from "./findings.js";
import { iccFinding } from "./icc.js";
import { describeXmp } from "./xmp.js";

/** @typedef {import("./findings.js").Finding} Finding */
/** @typedef {import("./findings.js").CleanOptions} CleanOptions */
/** @typedef {import("./findings.js").CleanResult} CleanResult */
/** @typedef {import("./findings.js").Inspection} Inspection */
/** @typedef {{ type: string, start: number, end: number, data: Uint8Array, crcOk: boolean }} Chunk */

const SIGNATURE = "\x89PNG\r\n\x1a\n";
export const isPng = (/** @type {Uint8Array} */ b) => startsWith(b, SIGNATURE);

/** Always removed: text, EXIF and timestamp chunks. */
const METADATA = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME"]);
/** Standard chunks that only describe how to draw the image. */
const STANDARD = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP", "mDCV", "mDCv",
  "cLLI", "cLLi", "bKGD", "hIST", "pHYs", "sPLT", "acTL", "fcTL", "fdAT", "oFFs", "pCAL", "sCAL", "sTER", "gIFg",
]);

/**
 * @param {Uint8Array} b
 * @returns {{ chunks: Chunk[], trailer: Uint8Array, complete: boolean }}
 */
export function parsePng(b) {
  if (!isPng(b)) throw new Error("Not a PNG file");
  /** @type {Chunk[]} */
  const chunks = [];
  let i = 8;
  let complete = false;
  while (i + 12 <= b.length) {
    const len = u32be(b, i);
    const type = latin1(b, i + 4, i + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) throw new Error(`Damaged PNG: bad chunk type at byte ${i}`);
    const end = i + 12 + len;
    if (end > b.length) throw new Error(`Damaged PNG: chunk ${type} runs past the end of the file`);
    const crcOk = crc32(b.subarray(i + 4, i + 8 + len)) === u32be(b, i + 8 + len);
    chunks.push({ type, start: i, end, data: b.subarray(i + 8, i + 8 + len), crcOk });
    i = end;
    if (type === "IEND") {
      complete = true;
      break;
    }
  }
  return { chunks, trailer: b.subarray(i), complete };
}

/** @param {Uint8Array} d */
const nulAt = (d, from = 0) => {
  const k = d.indexOf(0, from);
  return k < 0 ? d.length : k;
};

/** Text chunk keywords people recognize. */
const TEXT_LABEL = /** @type {Record<string, string>} */ ({
  Title: "Title", Author: "Author", Description: "Description", Copyright: "Copyright",
  "Creation Time": "Date created", Software: "Software", Disclaimer: "Disclaimer",
  Warning: "Warning", Source: "Source device", Comment: "Comment",
});

/** @param {Uint8Array} b @returns {Inspection} */
export function inspectPng(b) {
  const { chunks, trailer, complete } = parsePng(b);
  /** @type {Finding[]} */
  const findings = [];
  /** @type {Uint8Array[]} */
  const thumbnails = [];
  /** @type {string[]} */
  const warnings = [];
  let orientation = 1;
  /** @param {string} keyword @param {string} text @param {string} source */
  const textFinding = (keyword, text, source) => {
    if (keyword === "XML:com.adobe.xmp") return findings.push(...describeXmp(text));
    if (/^Raw profile type (exif|APP1|xmp|iptc)/i.test(keyword)) {
      return findings.push(finding("exif", `Camera data stored as text ("${keyword}")`, "May include location, device and dates", "high", source));
    }
    const label = TEXT_LABEL[keyword] ?? `Text "${truncate(keyword, 40)}"`;
    const key = keyword === "Software" ? "software" : keyword === "Author" || keyword === "Copyright" ? "author" : keyword === "Creation Time" ? "date" : "comment";
    findings.push(finding(key, label, truncate(text) || "(empty)", "medium", source));
  };
  for (const c of chunks) {
    const d = c.data;
    if (!c.crcOk) warnings.push(`Chunk ${c.type} has a wrong checksum.`);
    switch (c.type) {
      case "tEXt": {
        const k = nulAt(d);
        textFinding(latin1(d, 0, k), latin1(d, k + 1), "PNG text");
        break;
      }
      case "zTXt": {
        const k = nulAt(d);
        textFinding(latin1(d, 0, k), `(compressed text, ${formatBytes(d.length - k - 2)})`, "PNG text");
        break;
      }
      case "iTXt": {
        const k = nulAt(d);
        const compressed = d[k + 1] === 1;
        const lang = nulAt(d, k + 3);
        const trans = nulAt(d, lang + 1);
        const body = d.subarray(trans + 1);
        textFinding(latin1(d, 0, k), compressed ? `(compressed text, ${formatBytes(body.length)})` : utf8(body), "PNG text");
        break;
      }
      case "eXIf":
        try {
          const t = parseTiff(d);
          const r = describeTiff(t);
          findings.push(...r.findings);
          if (r.thumbnail) thumbnails.push(r.thumbnail);
          orientation = r.orientation;
          warnings.push(...t.warnings);
        } catch {
          findings.push(finding("exif", "EXIF block", `${formatBytes(d.length)}, unreadable`, "medium", "EXIF"));
        }
        break;
      case "tIME":
        if (d.length >= 7) {
          const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
          findings.push(finding("date", "Last modified", `${u16be(d, 0)}-${p(d[2])}-${p(d[3])} ${p(d[4])}:${p(d[5])}:${p(d[6])} UTC`, "medium", "PNG"));
        }
        break;
      case "iCCP": {
        const k = nulAt(d);
        findings.push(iccFinding(latin1(d, 0, Math.min(k, 79)), "", d.length, "PNG"));
        break;
      }
      default:
        if (!STANDARD.has(c.type)) findings.push(otherChunk(c));
    }
  }
  if (trailer.length) findings.push(finding("trailer", "Data after the picture", `${formatBytes(trailer.length)} after the end of the image`, "medium", "PNG"));
  if (!complete) warnings.push("The file seems cut short: there's no IEND chunk.");
  return { findings, orientation, thumbnails, warnings };
}

/** @param {Chunk} c */
function otherChunk(c) {
  if (c.type === "caBX") return finding("other-chunk", "Content Credentials (C2PA)", `${formatBytes(c.data.length)}. An edit history that can name people and tools`, "medium", "PNG");
  return finding("other-chunk", `Other data chunk "${c.type}"`, formatBytes(c.data.length), "low", "PNG");
}

/**
 * Remove metadata chunks.
 * @param {Uint8Array} b @param {CleanOptions} [opts]
 * @returns {CleanResult}
 */
export function cleanPng(b, { keepIcc = true, keepOrientation = true } = {}) {
  const { chunks, trailer } = parsePng(b);
  let orientation = 1;
  const exifChunk = chunks.find((c) => c.type === "eXIf");
  if (exifChunk) {
    try {
      orientation = describeTiff(parseTiff(exifChunk.data)).orientation;
    } catch {}
  }
  let wroteOrientation = !(keepOrientation && orientation >= 2 && orientation <= 8);
  const removed = new RemovedList();
  /** @type {string[]} */
  const kept = [];
  /** @type {Uint8Array[]} */
  const out = [b.subarray(0, 8)];
  for (const c of chunks) {
    const raw = b.subarray(c.start, c.end);
    const ancillary = c.type.charCodeAt(0) >= 0x61; // lowercase first letter
    if (!wroteOrientation && (c.type === "IDAT" || c.type === "IEND")) {
      // eXIf must come before the image data.
      out.push(makeChunk("eXIf", buildOrientationTiff(orientation)));
      kept.push(`Rotation flag only (orientation ${orientation}), in a new eXIf chunk`);
      wroteOrientation = true;
    }
    if (METADATA.has(c.type)) {
      removed.add(c.type === "eXIf" ? "EXIF (eXIf chunk)" : c.type === "tIME" ? "Last-modified time (tIME)" : "Text chunks (tEXt, iTXt, zTXt)", raw.length);
    } else if (c.type === "iCCP") {
      if (keepIcc) {
        out.push(raw);
        kept.push("Color profile (iCCP)");
      } else {
        removed.add("Color profile (iCCP)", raw.length);
      }
    } else if (!STANDARD.has(c.type) && ancillary) {
      // Unknown ancillary chunks can be dropped without changing the picture.
      removed.add(c.type === "caBX" ? "Content Credentials (caBX)" : `Other data chunk "${c.type}"`, raw.length);
    } else {
      out.push(raw);
    }
  }
  if (trailer.length) removed.add("Data after the picture", trailer.length);
  return { bytes: concat(out), removed: removed.list(), kept };
}

/** A chunk with its length and CRC. @param {string} type @param {Uint8Array} data */
export function makeChunk(type, data) {
  const c = new Uint8Array(12 + data.length);
  put32be(c, 0, data.length);
  for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
  c.set(data, 8);
  put32be(c, 8 + data.length, crc32(c.subarray(4, 8 + data.length)));
  return c;
}

/** @param {Uint8Array} b @returns {string[]} */
export function checkPng(b) {
  try {
    const { chunks, trailer, complete } = parsePng(b);
    const problems = chunks.filter((c) => !c.crcOk).map((c) => `chunk ${c.type} has a wrong checksum`);
    if (!complete) problems.push("no IEND chunk");
    if (chunks[0]?.type !== "IHDR") problems.push("IHDR isn't first");
    if (trailer.length) problems.push("data after IEND");
    return problems;
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  }
}
