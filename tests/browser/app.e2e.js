/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// Drives the real page: adds files through the file picker, checks the
// results, the options, the zip button, accessibility basics and the
// service worker. Injected by scripts/test-browser.mjs; resolves to results.
(async () => {
  /** @type {{ name: string, ok: boolean, detail?: string }[]} */
  const results = [];
  /** @param {string} name @param {unknown} ok @param {string} [detail] */
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, ...(detail ? { detail } : {}) });
  /** @param {() => unknown} cond */
  const until = async (cond, ms = 10000) => {
    const end = Date.now() + ms;
    while (!cond()) {
      if (Date.now() > end) return false;
      await new Promise((r) => setTimeout(r, 50));
    }
    return true;
  };
  const b = await import(new URL("tests/fixtures/build.js", location.href).href);

  // A real JPEG from a canvas, with location, serials, XMP and a comment added.
  const c = document.createElement("canvas");
  c.width = 40;
  c.height = 30;
  const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d"));
  ctx.fillStyle = "#00739F";
  ctx.fillRect(0, 0, 40, 30);
  const jpegBlob = /** @type {Blob} */ (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9)));
  const plainJpeg = new Uint8Array(await jpegBlob.arrayBuffer());
  const jpeg = b.injectJpeg(plainJpeg, [b.app1Exif(b.sampleExif({ orientation: 6, thumbnail: plainJpeg })), b.app1Xmp(b.SAMPLE_XMP), b.com("secret")]);
  const png = b.injectPng(b.tinyPng(), [b.pngChunk("tEXt", b.textData("Author", "Jane Example"))]);
  const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic\0\0\0\0mif1heic")]);

  const input = /** @type {HTMLInputElement} */ (document.getElementById("pick"));
  const dt = new DataTransfer();
  dt.items.add(new File([jpeg], "trip.jpg", { type: "image/jpeg" }));
  dt.items.add(new File([png], "shot.png", { type: "image/png" }));
  dt.items.add(new File([heic], "IMG_0001.HEIC", { type: "image/heic" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change"));

  const files = () => [...document.querySelectorAll("#results > li")];
  const status = /** @type {HTMLElement} */ (document.getElementById("status"));
  const ready = await until(() => files().length === 3 && /checked/.test(status.textContent ?? ""));
  check("three files are listed and summarized", ready, status.textContent ?? "");
  const [jpgEl, pngEl, heicEl] = files();
  const text = (/** @type {Element} */ el) => el.textContent ?? "";

  check("JPEG: location shown in plain language", /Location41\.8800° N, 87\.6300° W/.test(text(jpgEl).replace(/Risky/g, "")));
  check("JPEG: risky items are flagged", /Contains your location/.test(text(jpgEl)) && jpgEl.querySelectorAll(".risk-tag").length >= 3);
  check("JPEG: verified clean", /Verified clean/.test(text(jpgEl)));
  check("JPEG: embedded thumbnail is shown", !(/** @type {HTMLElement} */ (jpgEl.querySelector(".thumb"))).hidden);
  const link = /** @type {HTMLAnchorElement | null} */ (jpgEl.querySelector("a[download]"));
  check("JPEG: download is named -clean", link?.download === "trip-clean.jpg" && link.href.startsWith("blob:"), link?.download);
  check("JPEG: rotation flag kept and explained", /Kept: Rotation flag only \(orientation 6\)/.test(text(jpgEl)));
  check("JPEG: before and after sizes", /Before .* → after /.test(text(jpgEl)));
  check("PNG: verified clean", /Verified clean/.test(text(pngEl)) && /Author/.test(text(pngEl)));
  check("HEIC: recognized, not supported", /HEIC/.test(text(heicEl)) && /Not supported/.test(text(heicEl)) && !heicEl.querySelector("a[download]"));

  // Turning off "Keep the rotation" cleans again without the flag.
  const rot = /** @type {HTMLInputElement} */ (document.getElementById("keep-orientation"));
  rot.click();
  await until(() => !/Rotation flag only/.test(text(files()[0])));
  check("options re-clean every file", !/Rotation flag only/.test(text(files()[0])) && /Verified clean/.test(text(files()[0])));
  rot.click();

  // Zip download (the click mustn't throw; the browser saves it).
  let zipError = "";
  try {
    /** @type {HTMLButtonElement} */ (document.getElementById("zip")).click();
  } catch (err) {
    zipError = String(err);
  }
  await until(() => /Zip of 2 cleaned photos/.test(status.textContent ?? ""), 3000);
  check("zip of all cleaned photos", !zipError && /Zip of 2 cleaned photos/.test(status.textContent ?? ""), zipError || status.textContent || "");

  // Accessibility basics.
  const controls = [...document.querySelectorAll("button, a[href], input, summary, label.btn, label.check")].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  const small = controls.filter((el) => {
    const r = el.getBoundingClientRect();
    return el.tagName !== "INPUT" && r.height < 44;
  });
  check("touch targets are at least 44 px tall", small.length === 0, small.map((el) => `${el.tagName}.${el.className}:${el.getBoundingClientRect().height}`).join(", "));
  const unnamed = [...document.querySelectorAll("button, a[href], input")].filter((el) => {
    const label = el.getAttribute("aria-label") || el.textContent?.trim() || (el instanceof HTMLInputElement && el.labels?.length);
    return !label;
  });
  check("every control has a name", unnamed.length === 0, unnamed.map((el) => el.outerHTML.slice(0, 60)).join(", "));
  check("images have alt text", [...document.querySelectorAll("img")].every((img) => img.closest("[hidden]") || img.alt));
  check("results are in a live region", document.getElementById("status")?.getAttribute("role") === "status");
  check("each file is a labeled article", files().every((li) => {
    const id = li.querySelector("article")?.getAttribute("aria-labelledby");
    return id && document.getElementById(id)?.textContent;
  }));
  check("no horizontal scrolling", document.documentElement.scrollWidth <= window.innerWidth, `${document.documentElement.scrollWidth} > ${window.innerWidth}`);

  // Clear the list.
  /** @type {HTMLButtonElement} */ (document.getElementById("clear")).click();
  check("clear empties the list", files().length === 0 && /** @type {HTMLElement} */ (document.getElementById("results-section")).hidden);

  // Service worker, registered relative to the page (works under a sub-path).
  if ("serviceWorker" in navigator) {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 8000))]);
    const scope = /** @type {ServiceWorkerRegistration | null} */ (reg)?.scope ?? "";
    check("service worker scope is the app folder", scope === new URL("./", location.href).href, scope);
  }
  return results;
})();
