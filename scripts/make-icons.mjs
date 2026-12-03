// Generates the PWA icons (run: npm run icons).
// Windows picks the manifest icon closest to the size it needs, so the small
// sizes are shipped too — without them Edge squeezes the 192px cover down to
// a 24px taskbar slot and it turns to mush.
import sharp from "sharp";
import { mkdirSync, writeFileSync } from "node:fs";
import { mark, markSmall, artFor, buildIco } from "./icon-art.mjs";

const SIZES = [16, 32, 48, 64, 96, 128, 192, 512];

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon.svg", mark(false));
writeFileSync("public/icons/icon-small.svg", markSmall());

for (const s of SIZES) {
  await sharp(Buffer.from(artFor(s)), { density: 512 })
    .resize(s, s)
    .png()
    .toFile(`public/icons/icon-${s}.png`);
}
await sharp(Buffer.from(mark(true)), { density: 512 })
  .resize(512, 512)
  .png()
  .toFile("public/icons/icon-maskable-512.png");

writeFileSync("public/favicon.ico", await buildIco(sharp, [16, 24, 32, 48, 64, 128, 256]));

console.log(`icons written to public/icons (${SIZES.join(", ")})`);
