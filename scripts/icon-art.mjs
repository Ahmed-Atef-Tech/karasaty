// The Karasaty mark, in two cuts.
//
// `mark` is the full notebook cover: spine, label, handwriting, margin rule.
// It only holds together from about 64px up. Below that the strokes collapse
// into a smudge, which is why the taskbar icon looked like a blue blob — so
// `markSmall` restates the same idea (navy cover, white page, red margin)
// in three shapes that survive 16px.

export const mark = (maskable = false) => {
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

export const markSmall = () => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="#1f3a75"/>
  <rect x="120" y="96" width="272" height="320" rx="20" fill="#fdfdfb"/>
  <rect x="176" y="96" width="26" height="320" fill="#c8413b"/>
</svg>`;

/** The cut that reads best at this pixel size. */
export const artFor = (px) => (px < 64 ? markSmall() : mark(false));

/** Pack PNGs into a multi-size .ico. */
export async function buildIco(sharp, sizes) {
  const pngs = await Promise.all(
    sizes.map((s) =>
      sharp(Buffer.from(artFor(s)), { density: 512 }).resize(s, s).png().toBuffer(),
    ),
  );
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(s >= 256 ? 0 : s, e);
    header.writeUInt8(s >= 256 ? 0 : s, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(pngs[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([header, ...pngs]);
}
