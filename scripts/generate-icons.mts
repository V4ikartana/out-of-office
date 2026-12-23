/**
 * Renders the OOO mark (src/lib/brand-mark.ts) into the PNG icons the manifest and iOS need.
 * Run after changing the mark: `node scripts/generate-icons.mts`. Outputs are committed to public/icons/.
 */
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { markPaths } from "../src/lib/brand-mark.ts";

const CHARCOAL = "#0E1114";
const LIME = "#C6FF00";

/** The mark (D-041) on a full-bleed charcoal square, with a soft lime glow. `pad` is the safe-zone margin. */
function svg(pad: number, background: string): string {
  const s = 48 / (1 - 2 * pad);
  const o = -pad * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${o} ${o} ${s} ${s}">
  <defs><radialGradient id="g" cx="50%" cy="58%" r="50%"><stop offset="0" stop-color="${LIME}" stop-opacity="0.22"/><stop offset="1" stop-color="${LIME}" stop-opacity="0"/></radialGradient></defs>
  <rect x="${o}" y="${o}" width="${s}" height="${s}" fill="${background}"/>
  <ellipse cx="24" cy="30" rx="22" ry="18" fill="url(#g)"/>
  ${markPaths({ lime: LIME, cut: background })}
</svg>`;
}

const outputs = [
  { file: "icon-192.png", size: 192, pad: 0.08, bg: CHARCOAL },
  { file: "icon-512.png", size: 512, pad: 0.08, bg: CHARCOAL },
  // Maskable: launchers crop up to a circle of 80% diameter, so keep the mark inside the safe zone.
  { file: "icon-maskable-512.png", size: 512, pad: 0.2, bg: CHARCOAL },
  // iOS rounds corners itself and shows transparency as black: use an opaque background.
  { file: "apple-touch-icon.png", size: 180, pad: 0.12, bg: CHARCOAL },
];

const dir = new URL("../public/icons/", import.meta.url);
await mkdir(dir, { recursive: true });
for (const { file, size, pad, bg } of outputs) {
  await sharp(Buffer.from(svg(pad, bg))).resize(size, size).png({ compressionLevel: 9 }).toFile(new URL(file, dir).pathname);
  console.log(`✔ public/icons/${file} (${size}×${size})`);
}

// Browser tab icon: the mark alone, no burst, so it stays legible at 16px.
await writeFile(
  new URL("icon.svg", dir).pathname,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="10" fill="${CHARCOAL}"/>${markPaths({ lime: LIME, cut: CHARCOAL, burst: false })}</svg>\n`,
);
console.log("✔ public/icons/icon.svg");

// Legacy favicon.ico for browsers that ask for /favicon.ico directly: a 32×32 PNG inside an ICO wrapper.
const png32 = await sharp(Buffer.from(svg(0.06, CHARCOAL))).resize(32, 32).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // one image
header.writeUInt8(32, 6); // width
header.writeUInt8(32, 7); // height
header.writeUInt16LE(1, 10); // colour planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(png32.length, 14); // image size
header.writeUInt32LE(22, 18); // image offset
await writeFile(new URL("../src/app/favicon.ico", import.meta.url).pathname, Buffer.concat([header, png32]));
console.log("✔ src/app/favicon.ico (32×32)");
