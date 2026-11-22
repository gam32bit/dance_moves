// Smoke check for the built app. Run with:  npm run check
// (which builds first, so type errors fail it too).
//
// Checks that dist/ is complete: the page loads its own scripts and styles, the
// PWA manifest and service worker are there, and every clip and poster the
// seeder will offer actually exists. A missing file here is a blank tile or a
// failed seed on the phone, where there are no devtools to see why.
//
// It does NOT check behaviour on a real phone (camera, audio, screen lock,
// storage limits). Those still need a check on the device.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dist = new URL("../dist/", import.meta.url).pathname;
const problems = [];
const need = (rel, why) => {
  if (!existsSync(join(dist, rel))) problems.push(`missing ${rel} (${why})`);
};

// 1. The page and what it loads.
need("index.html", "the app itself");
const html = existsSync(join(dist, "index.html")) ? readFileSync(join(dist, "index.html"), "utf8") : "";
for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (/^(https?:|data:|#)/.test(ref)) continue;
  const rel = ref.replace(/^\.?\//, "").replace(/^[^/]*\/(?=assets\/)/, ""); // tolerate a VITE_BASE prefix
  need(rel, "referenced by index.html");
}

// 2. PWA plumbing.
need("sw.js", "service worker, needed for offline use");
let manifest = null;
try {
  manifest = JSON.parse(readFileSync(join(dist, "manifest.webmanifest"), "utf8"));
} catch (err) {
  problems.push(`manifest.webmanifest missing or not valid JSON (${err.message})`);
}
for (const icon of manifest?.icons ?? []) need(icon.src.replace(/^\.?\//, ""), "manifest icon");

// 3. Bundled clips the seeder offers.
let clips = [];
try {
  clips = JSON.parse(readFileSync(join(dist, "clips/index.json"), "utf8"));
} catch (err) {
  problems.push(`clips/index.json missing or not valid JSON (${err.message})`);
}
const seen = new Set();
for (const entry of clips) {
  need(join("clips", entry.clip), `video for ${entry.defaultName}`);
  if (entry.poster) need(join("clips", entry.poster), `poster for ${entry.defaultName}`);
  if (seen.has(entry.clip)) problems.push(`clips/index.json lists ${entry.clip} twice`);
  seen.add(entry.clip);
}

if (problems.length) {
  console.error(`Smoke check FAILED (${problems.length}):`);
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log(`Smoke check passed: page assets, manifest, service worker, and ${clips.length} clips with posters.`);
