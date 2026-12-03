// Generates the PWA icons (run: npm run icons): an ink-navy notebook cover
// with the white school label and the red margin rule.
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";

const mark = (maskable) => {
  const s = maskable ? 0.72 : 0.86; // maskable icons need a safe zone
  return `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${maskable ? 0 : 108}" fill="#1f3a75"/>
  <g transform="translate(256 256) scale(${s}) translate(-256 -256)">
    <rect x="96" y="64" width="320" height="384" rx="14" fill="#2a4a8c"/>
    <rect x="380" y="64" width="36" height="384" fill="#16295a"/>
    <rect x="140" y="150" width="210" height="150" rx="10" fill="#fdfdfb"/>
    <rect x="152" y="162" width="186" height="126" rx="6" fill="none" stroke="#9fb0cf" stroke-width="4"/>
    <path d="M180 214 q30 -22 60 0 t60 0" fill="none" stroke="#1f3a75" stroke-width="12" stroke-linecap="round"/>
    <line x1="180" y1="256" x2="310" y2="256" stroke="#c9d4e1" stroke-width="6" stroke-linecap="round"/>
    <line x1="132" y1="64" x2="132" y2="448" stroke="#c8413b" stroke-width="6"/>
  </g>
</svg>`;
};

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon.svg", mark(false));
await sharp(Buffer.from(mark(false))).resize(192).png().toFile("public/icons/icon-192.png");
await sharp(Buffer.from(mark(false))).resize(512).png().toFile("public/icons/icon-512.png");
await sharp(Buffer.from(mark(true))).resize(512).png().toFile("public/icons/icon-maskable-512.png");
console.log("icons written to public/icons");
