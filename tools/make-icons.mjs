// Generates the app icon PNGs: the homepage brand mark (FontAwesome compass,
// same glyph as the "Trip Planner" hero badge) in white on the brand teal,
// rasterized with sharp (already a frontend dependency) — no new deps.
//
// Run from the repo root:  node tools/make-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

// Resolve sharp + the icon package from frontend/node_modules so the script
// works from a clean checkout without installing anything at repo root.
const req = createRequire(path.resolve("frontend/package.json"));
const sharp = req("sharp");
const { faCompass } = req("@fortawesome/free-solid-svg-icons");

const BG = "#0f766e"; // brand teal (matches --accent light)
const FG = "#ffffff";

// Build an SVG with the compass path centred on a full-bleed teal square.
// Full-bleed keeps it valid as a maskable PWA icon; the compass sits inside
// the maskable safe zone (~60% of the canvas).
function makeSvg() {
  const [w, h, , , pathData] = faCompass.icon;
  const d = Array.isArray(pathData) ? pathData.join(" ") : pathData;
  const glyph = 300; // compass size inside the 512 canvas (~59%)
  const scale = glyph / Math.max(w, h);
  const tx = (512 - w * scale) / 2;
  const ty = (512 - h * scale) / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">` +
    `<rect width="512" height="512" fill="${BG}"/>` +
    `<g transform="translate(${tx} ${ty}) scale(${scale})">` +
    `<path d="${d}" fill="${FG}"/>` +
    `</g></svg>`
  );
}

const out = path.resolve("frontend/public/icons");
fs.mkdirSync(out, { recursive: true });
const svg = Buffer.from(makeSvg());
for (const size of [192, 512]) {
  const buf = await sharp(svg).resize(size, size).png().toBuffer();
  fs.writeFileSync(path.join(out, `icon-${size}.png`), buf);
}
console.log("Icons written to", out);