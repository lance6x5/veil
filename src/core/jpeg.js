/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// JPEG: split into marker segments, describe the metadata ones, and clean
// by dropping segments. The compressed picture data is copied byte for byte.
import { concat, formatBytes, latin1, startsWith, u16be, utf8 } from "./bytes.js";
import { buildOrientationTiff, describeTiff, parseTiff } from "./exif.js";
import { finding, RemovedList, truncate } from "./findings.js";
import { iccFinding, readIcc } from "./icc.js";
import { describePhotoshop } from "./iptc.js";
import { describeXmp } from "./xmp.js";

/** @typedef {import("./findings.js").Finding} Finding */
/** @typedef {import("./findings.js").CleanOptions} CleanOptions */
/** @typedef {import("./findings.js").CleanResult} CleanResult */
/** @typedef {import("./findings.js").Inspection} Inspection */
/**
 * start/end: the segment's bytes in the file (end exclusive). For a scan
 * (SOS), end includes the entropy-coded data after the header.
 * payloadStart: first byte after the 2-byte length (= end for markers without one).
 * @typedef {{ marker: number, start: number, end: number, payloadStart: number, payloadEnd: number }} Segment
 */

const ID = {
  exif: "Exif\0\0",
  xmp: "http://ns.adobe.com/xap/1.0/\0",
  xmpExt: "http://ns.adobe.com/xmp/extension/\0",
  icc: "ICC_PROFILE\0",
  photoshop: "Photoshop 3.0\0",
  mpf: "MPF\0",
  jfif: "JFIF\0",
  jfxx: "JFXX\0",
  adobe: "Adobe",
};

export const isJpeg = (/** @type {Uint8Array} */ b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * @param {Uint8Array} b
 * @returns {{ segments: Segment[], trailer: Uint8Array, complete: boolean }}
 */
export function parseJpeg(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("Not a JPEG file");
  /** @type {Segment[]} */
  const segments = [{ marker: 0xd8, start: 0, end: 2, payloadStart: 2, payloadEnd: 2 }];
  let i = 2;
  let complete = false;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new Error(`Damaged JPEG: expected a marker at byte ${i}`);
    let j = i;
    while (j < b.length && b[j] === 0xff) j++; // fill bytes belong to the next marker
    if (j >= b.length) break;
    const m = b[j];
    if (m === 0xd9) {
      segments.push({ marker: m, start: i, end: j + 1, payloadStart: j + 1, payloadEnd: j + 1 });
      i = j + 1;
      complete = true;
      break;
    }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      segments.push({ marker: m, start: i, end: j + 1, payloadStart: j + 1, payloadEnd: j + 1 });
      i = j + 1;
      continue;
    }
    if (j + 3 > b.length) throw new Error("Damaged JPEG: cut short in a segment header");
    const len = u16be(b, j + 1);
    if (len < 2) throw new Error(`Damaged JPEG: bad segment length at byte ${j}`);
    const headerEnd = j + 1 + len;
    if (headerEnd > b.length) throw new Error("Damaged JPEG: a segment runs past the end of the file");
    let end = headerEnd;
    if (m === 0xda) {
      // Entropy-coded data runs to the next marker that isn't a stuffed
      // byte (FF 00) or a restart marker (FF D0-D7).
      let k = headerEnd;
      while (k < b.length) {
        if (b[k] === 0xff) {
          if (k + 1 >= b.length) { k = b.length; break; }
          const n = b[k + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { k += 2; continue; }
          break;
        }
        k++;
      }
      end = k;
    }
    segments.push({ marker: m, start: i, end, payloadStart: j + 3, payloadEnd: headerEnd });
    i = end;
  }
  return { segments, trailer: b.subarray(i), complete };
}

/** @param {Uint8Array} b @param {Segment} s */
const payloadOf = (b, s) => b.subarray(s.payloadStart, s.payloadEnd);

/**
 * What an APPn or COM segment is.
 * @param {number} marker @param {Uint8Array} p payload
 */
function classify(marker, p) {
  if (marker === 0xfe) return "com";
  if (marker === 0xe0) return startsWith(p, ID.jfif) ? "jfif" : startsWith(p, ID.jfxx) ? "jfxx" : "app";
  if (marker === 0xe1) return startsWith(p, ID.exif) ? "exif" : startsWith(p, ID.xmp) ? "xmp" : startsWith(p, ID.xmpExt) ? "xmp-ext" : "app";
  if (marker === 0xe2) return startsWith(p, ID.icc) ? "icc" : startsWith(p, ID.mpf) ? "mpf" : "app";
  if (marker === 0xed) return startsWith(p, ID.photoshop) ? "photoshop" : "app";
  if (marker === 0xee) return startsWith(p, ID.adobe) ? "adobe" : "app";
  if (marker >= 0xe0 && marker <= 0xef) return "app";
  return "image";
}

/** The readable identifier at the start of an unknown APPn segment. @param {Uint8Array} p */
function appId(p) {
  const nul = p.indexOf(0);
  const id = latin1(p, 0, Math.min(nul >= 0 ? nul : p.length, 32));
  return /^[\x20-\x7e]+$/.test(id) ? id : "";
}

/** Orientation from the first EXIF segment, 1 if none. @param {Uint8Array} b @param {Segment[]} segments */
function orientationOf(b, segments) {
  for (const s of segments) {
    if (s.marker !== 0xe1) continue;
    const p = payloadOf(b, s);
    if (classify(s.marker, p) !== "exif") continue;
    try {
      return describeTiff(parseTiff(p.subarray(6))).orientation;
    } catch {
      return 1;
    }
  }
  return 1;
}

/** @param {Uint8Array} b @returns {Inspection} */
export function inspectJpeg(b) {
  const { segments, trailer, complete } = parseJpeg(b);
  /** @type {Finding[]} */
  const findings = [];
  /** @type {Uint8Array[]} */
  const thumbnails = [];
  /** @type {string[]} */
  const warnings = [];
  /** @type {Uint8Array[]} */
  const icc = [];
  let orientation = 1;
  let sawExif = false;
  let extXmp = 0;
  for (const s of segments) {
    if (!(s.marker >= 0xe0 && s.marker <= 0xef) && s.marker !== 0xfe) continue;
    const p = payloadOf(b, s);
    const kind = classify(s.marker, p);
    switch (kind) {
      case "exif":
        try {
          const t = parseTiff(p.subarray(6));
          const d = describeTiff(t);
          findings.push(...d.findings);
          if (d.thumbnail) thumbnails.push(d.thumbnail);
          if (!sawExif) orientation = d.orientation;
          warnings.push(...t.warnings);
        } catch (err) {
          findings.push(finding("exif", "EXIF block", `${formatBytes(p.length)}, unreadable`, "medium", "EXIF"));
        }
        sawExif = true;
        break;
      case "xmp":
        findings.push(...describeXmp(utf8(p.subarray(ID.xmp.length))));
        break;
      case "xmp-ext":
        extXmp += p.length;
        break;
      case "icc":
        icc.push(p);
        break;
      case "mpf":
        findings.push(finding("mpf", "Extra pictures (MPF)", "An index of more images stored after this one, such as a preview, depth map or HDR layer", "medium", "JPEG"));
        break;
      case "photoshop":
        findings.push(...describePhotoshop(p.subarray(ID.photoshop.length)));
        break;
      case "com": {
        const raw = utf8(p);
        const t = (raw.includes("�") ? latin1(p) : raw).replace(/\0/g, "").trim();
        findings.push(finding("comment", "Comment", t ? truncate(t) : "(empty)", "medium", "JPEG comment"));
        break;
      }
      case "jfif":
        if (p.length >= 14 && p[12] * p[13] > 0) {
          findings.push(finding("thumbnail", "Embedded thumbnail", `${p[12]} × ${p[13]} px, in the JFIF header`, "medium", "JFIF"));
        }
        break;
      case "jfxx":
        findings.push(finding("thumbnail", "Embedded thumbnail", `${formatBytes(p.length)}, in a JFIF extension`, "medium", "JFIF"));
        break;
      case "app": {
        const id = appId(p);
        findings.push(finding("other-app", `Other app data (APP${s.marker - 0xe0})`, `${id ? `"${id}", ` : ""}${formatBytes(p.length)}`, "medium", "JPEG"));
        break;
      }
    }
  }
  if (extXmp) findings.push(finding("xmp", "Extended XMP", `${formatBytes(extXmp)} of extra XMP, often a depth map or hidden image`, "medium", "XMP"));
  if (icc.length) {
    // Each chunk: "ICC_PROFILE\0", sequence number, chunk count, data.
    const ordered = icc.slice().sort((x, y) => x[12] - y[12]).map((c) => c.subarray(14));
    const profile = concat(ordered);
    const { name, space } = readIcc(profile);
    findings.push(iccFinding(name, space, profile.length, "ICC"));
  }
  if (trailer.length) {
    findings.push(finding("trailer", "Data after the picture", `${formatBytes(trailer.length)} after the end of the image, such as a motion-photo video or extra images`, "medium", "JPEG"));
  }
  if (!complete) warnings.push("The file seems cut short: there's no end-of-image marker.");
  return { findings, orientation, thumbnails, warnings };
}

/** @type {Record<string, string>} */
const REMOVED_LABEL = {
  exif: "EXIF (camera, date, location, thumbnail)",
  xmp: "XMP metadata",
  "xmp-ext": "Extended XMP",
  icc: "Color profile (ICC)",
  mpf: "Extra pictures index (MPF)",
  photoshop: "Photoshop / IPTC data",
  com: "Comments",
  jfxx: "JFIF thumbnail extension",
  app: "Other app data",
};

/**
 * Remove metadata without re-encoding.
 * @param {Uint8Array} b @param {CleanOptions} [opts]
 * @returns {CleanResult}
 */
export function cleanJpeg(b, { keepIcc = true, keepOrientation = true } = {}) {
  const { segments, trailer } = parseJpeg(b);
  const removed = new RemovedList();
  /** @type {string[]} */
  const kept = [];
  /** @type {Uint8Array[]} */
  const out = [];
  let jfifAt = -1;
  let keptIcc = false;
  for (const s of segments) {
    const raw = b.subarray(s.start, s.end);
    if (!(s.marker >= 0xe0 && s.marker <= 0xef) && s.marker !== 0xfe) {
      out.push(raw);
      continue;
    }
    const p = payloadOf(b, s);
    const kind = classify(s.marker, p);
    if (kind === "jfif") {
      if (p.length > 14) {
        // Keep the 14-byte JFIF header, drop its thumbnail.
        const seg = new Uint8Array(2 + 2 + 14);
        seg.set([0xff, 0xe0, 0, 16]);
        seg.set(p.subarray(0, 14), 4);
        seg[16] = 0;
        seg[17] = 0;
        out.push(seg);
        removed.add("JFIF thumbnail", p.length - 14);
      } else {
        out.push(raw);
      }
      if (jfifAt < 0) jfifAt = out.length;
    } else if (kind === "icc" && keepIcc) {
      out.push(raw);
      keptIcc = true;
    } else if (kind === "adobe") {
      // Colour-transform flags the decoder needs; no personal data.
      out.push(raw);
    } else {
      removed.add(REMOVED_LABEL[kind] ?? "Other app data", raw.length);
    }
  }
  if (keptIcc) kept.push("Color profile (ICC)");
  if (trailer.length) removed.add("Data after the picture", trailer.length);

  const orientation = orientationOf(b, segments);
  if (keepOrientation && orientation >= 2 && orientation <= 8) {
    const tiff = buildOrientationTiff(orientation);
    const len = 2 + 6 + tiff.length;
    const seg = concat([new Uint8Array([0xff, 0xe1, len >> 8, len & 0xff]), new TextEncoder().encode(ID.exif), tiff]);
    // Right after SOI, or after the JFIF header if there is one.
    out.splice(jfifAt >= 0 ? jfifAt : 1, 0, seg);
    kept.push(`Rotation flag only (orientation ${orientation}), in a new 32-byte EXIF block`);
  }
  return { bytes: concat(out), removed: removed.list(), kept };
}

/**
 * Structure problems in a JPEG (used to check cleaned output).
 * @param {Uint8Array} b @returns {string[]}
 */
export function checkJpeg(b) {
  try {
    const { segments, trailer, complete } = parseJpeg(b);
    const problems = [];
    if (!complete) problems.push("no end-of-image marker");
    if (trailer.length) problems.push("data after the end of the image");
    if (!segments.some((s) => s.marker === 0xda)) problems.push("no image data");
    return problems;
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  }
}

/**
 * The bytes from the first frame header to the end of the image: what a
 * decoder actually draws. Cleaning must leave these unchanged.
 * @param {Uint8Array} b
 */
export function imageBytes(b) {
  const { segments } = parseJpeg(b);
  return concat(segments.filter((s) => classify(s.marker, payloadOf(b, s)) === "image" && s.marker !== 0xfe && s.marker !== 0xd8).map((s) => b.subarray(s.start, s.end)));
}
