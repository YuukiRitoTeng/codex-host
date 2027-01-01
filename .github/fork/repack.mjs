// Rebuild one official platform package with the fork's app/ and launcher.
//   node repack.mjs <platform> <version> <shared-app-dir> <launcher-file> <driver-file> <out-dir> <download-base>
// Starts from the published @codexhost/cli-<platform>@<version> tarball so native modules,
// helper binaries and package metadata stay exactly as released. Writes the new tarball to
// <out-dir> and prints its npm `dist` entry as JSON.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const [platform, version, sharedApp, launcher, driverFile, outDir, downloadBase] =
  process.argv.slice(2);
if (platform !== "cli" && !/^(win32|darwin|linux)-(x64|arm64)$/u.test(platform ?? ""))
  throw new Error("bad platform");
if (!/^\d+\.\d+\.\d+$/u.test(version ?? "")) throw new Error("bad version");

const name = platform === "cli" ? "@codexhost/cli" : `@codexhost/cli-${platform}`;
const work = resolve(`repack-${platform}`);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(outDir, { recursive: true });

const run = (command, args, cwd = work) =>
  execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    shell: process.platform === "win32" && command === "npm",
  });

const official = run("npm", [
  "pack",
  `${name}@${version}`,
  "--registry=https://registry.npmjs.org/",
  "--json",
]);
const officialFile = JSON.parse(official)[0].filename;
run("tar", ["-xzf", officialFile]);
const pkg = join(work, "package");
const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
if (manifest.name !== name || manifest.version !== version)
  throw new Error(`unexpected package ${manifest.name}@${manifest.version}`);
if (platform === "cli") {
  const target = join(pkg, "bin", "codexhost.js");
  if (!existsSync(target)) throw new Error("official CLI entry moved");
  copyFileSync(resolve(launcher), target);
  chmodSync(target, 0o755);
} else {
  if (platform === "win32-x64") {
    const bundledDriver = resolve(driverFile);
    if (!existsSync(join(bundledDriver, "cua-driver.exe")))
      throw new Error(`verified Cua Driver files are missing: ${bundledDriver}`);
    manifest.files = [...new Set([...(manifest.files ?? []), "resources/cua-driver/**"])].sort();
    mkdirSync(join(pkg, "resources", "cua-driver"), { recursive: true });
    cpSync(bundledDriver, join(pkg, "resources", "cua-driver"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  }

  // Replace app/ with the fork's build but keep the parts the official packager adds per
  // platform: native modules, the Electron shell assets and the distribution metadata.
  const appRoot = resolve(sharedApp);
  const officialApp = join(pkg, "app");
  const preserved = [
    "codexhost-distribution.json",
    "desktop-shell",
    "desktop-shell-runtime.json",
    `web-modules/node_modules/@koromix/koffi-${platform}`,
    `web-modules/node_modules/node-pty/prebuilds/${platform}`,
  ];
  const stash = join(work, "preserved");
  for (const rel of preserved) {
    const source = join(officialApp, rel);
    if (existsSync(source))
      cpSync(source, join(stash, rel), { recursive: true, preserveTimestamps: true });
  }
  rmSync(officialApp, { recursive: true, force: true });
  cpSync(appRoot, officialApp, { recursive: true });
  for (const rel of preserved) {
    const kept = join(stash, rel);
    if (!existsSync(kept)) continue;
    rmSync(join(officialApp, rel), { recursive: true, force: true });
    cpSync(kept, join(officialApp, rel), { recursive: true, preserveTimestamps: true });
  }
  if (platform.startsWith("darwin")) {
    const helper = join(
      officialApp,
      "web-modules/node_modules/node-pty/prebuilds",
      platform,
      "spawn-helper",
    );
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
  for (const rel of ["host-runtime.mjs", "web-server.mjs", "plugins"]) {
    if (!existsSync(join(officialApp, rel))) throw new Error(`fork app is missing ${rel}`);
  }

  const exe = platform.startsWith("win32") ? "codexhost.exe" : "codexhost";
  const target = join(pkg, "bin", exe);
  if (!existsSync(target)) throw new Error(`official package has no bin/${exe}`);
  copyFileSync(resolve(launcher), target);
  chmodSync(target, 0o755);
}

const packed = JSON.parse(
  run("npm", ["pack", pkg, "--ignore-scripts", "--json", `--pack-destination=${resolve(outDir)}`]),
)[0];
const file = join(resolve(outDir), packed.filename);
if (platform === "win32-x64") {
  const contents = execFileSync("tar", ["-tzf", file], { encoding: "utf8" });
  for (const file of [
    "cua-driver.exe",
    "cua-driver-uia.exe",
    "cua_driver_sdk.dll",
    "cua_driver_node_runtime.node",
  ]) {
    if (!contents.split(/\r?\n/u).includes(`package/resources/cua-driver/${file}`))
      throw new Error(`packed npm package is missing Cua Driver dependency ${file}`);
  }
}
const bytes = readFileSync(file);
const entry = {
  name,
  version,
  tarball: `${downloadBase}/${packed.filename}`,
  integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
  shasum: createHash("sha1").update(bytes).digest("hex"),
  size: bytes.length,
  officialIntegrity: JSON.parse(official)[0].integrity,
};
process.stdout.write(`${JSON.stringify(entry)}\n`);
