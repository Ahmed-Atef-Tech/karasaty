// Builds release/Karasaty.exe — a single Windows program, no Node needed.
// Steps: web build → embed into the Go launcher → cross-compile → icon + version info.
// Run: npm run build:exe   (needs Go installed on the build machine only)
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import * as PE from "pe-library";
import * as ResEdit from "resedit";
import { buildIco } from "./icon-art.mjs";

const run = (cmd, opts = {}) => execSync(cmd, { stdio: "inherit", ...opts });
const version = JSON.parse(readFileSync("package.json", "utf8")).version;

// 1) web app
run("npm run build", { env: { ...process.env, BASE: "/" } });

// 2) embed it (the 13 MB CJK handwriting font is only fetched for Chinese/Japanese text)
rmSync("launcher/dist", { recursive: true, force: true });
cpSync("dist", "launcher/dist", {
  recursive: true,
  filter: (src) => !src.replace(/\\/g, "/").includes("/fonts/Xiaolai"),
});

// 3) cross-compile a GUI (no console window) Windows binary
mkdirSync("release", { recursive: true });
run('go build -trimpath -ldflags "-H=windowsgui -s -w" -o ../release/Karasaty.exe .', {
  cwd: "launcher",
  env: { ...process.env, GOOS: "windows", GOARCH: "amd64", CGO_ENABLED: "0" },
});

// 4) icon + version info (pure JS, no Wine needed)
const ico = await buildIco(sharp, [16, 24, 32, 48, 64, 128, 256]);
writeFileSync("release/karasaty.ico", ico);

const exe = PE.NtExecutable.from(readFileSync("release/Karasaty.exe"), { ignoreCert: true });
const res = PE.NtExecutableResource.from(exe);
const iconFile = ResEdit.Data.IconFile.from(ico);
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries, 1, 1033, iconFile.icons.map((i) => i.data),
);
const vi = ResEdit.Resource.VersionInfo.createEmpty();
const [maj, min, pat] = version.split(".").map(Number);
vi.setFileVersion(maj, min, pat, 0, 1033);
vi.setProductVersion(maj, min, pat, 0, 1033);
vi.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    FileDescription: "كراساتي — كراسات Excalidraw",
    ProductName: "كراساتي",
    OriginalFilename: "Karasaty.exe",
    InternalName: "Karasaty",
    LegalCopyright: "MIT",
    FileVersion: version,
    ProductVersion: version,
  },
);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
writeFileSync("release/Karasaty.exe", Buffer.from(exe.generate()));
rmSync("release/karasaty.ico");
console.log("✓ release/Karasaty.exe");
