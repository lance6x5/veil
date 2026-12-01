/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// ICC color profiles: read the color space and the profile's name.
import { formatBytes, latin1, u32be } from "./bytes.js";
import { finding } from "./findings.js";

/**
 * @param {Uint8Array} p the whole profile
 * @returns {{ name: string, space: string }}
 */
export function readIcc(p) {
  if (p.length < 132 || latin1(p, 36, 40) !== "acsp") return { name: "", space: "" };
  const space = latin1(p, 16, 20).trim();
  const count = u32be(p, 128);
  for (let i = 0; i < count && 132 + i * 12 + 12 <= p.length; i++) {
    const e = 132 + i * 12;
    if (latin1(p, e, e + 4) !== "desc") continue;
    const off = u32be(p, e + 4);
    const size = u32be(p, e + 8);
    if (off + size > p.length || size < 12) break;
    const type = latin1(p, off, off + 4);
    if (type === "desc") {
      const n = u32be(p, off + 8);
      return { name: latin1(p, off + 12, Math.min(off + 12 + n, off + size)).replace(/\0.*$/s, "").trim(), space };
    }
    if (type === "mluc" && size >= 28) {
      const len = u32be(p, off + 20);
      const at = off + u32be(p, off + 24);
      let s = "";
      for (let k = 0; k + 1 < len && at + k + 1 < p.length; k += 2) s += String.fromCharCode((p[at + k] << 8) | p[at + k + 1]);
      return { name: s.replace(/\0+$/, "").trim(), space };
    }
  }
  return { name: "", space };
}

/**
 * @param {string} name @param {string} space @param {number} size @param {string} source
 */
export function iccFinding(name, space, size, source) {
  const parts = [name || "Unnamed profile", space, formatBytes(size)].filter(Boolean);
  return finding("icc", "Color profile", `${parts.join(", ")}. Describes the photo's colors; holds no personal details`, "low", source);
}
