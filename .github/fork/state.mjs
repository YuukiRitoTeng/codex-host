// Build state shared with the registry Worker: release `cu-index`, asset `index.json`.
//   node state.mjs get                       print the whole index
//   node state.mjs status <version>          print one version's status, or "none"
//   node state.mjs set <version> <status> [entry.json]
// Statuses: building, ok, conflict, failed, upstream.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = process.env.GITHUB_REPOSITORY;
const TAG = "cu-index";

function gh(args, options = {}) {
  return execFileSync("gh", args, { encoding: "utf8", ...options });
}

function readIndex() {
  const dir = mkdtempSync(join(tmpdir(), "cu-index-"));
  try {
    gh(["release", "download", TAG, "--repo", repo, "--pattern", "index.json", "--dir", dir], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
  } catch {
    return { schema: 1, versions: {} };
  }
}

function writeIndex(index) {
  const dir = mkdtempSync(join(tmpdir(), "cu-index-"));
  const file = join(dir, "index.json");
  writeFileSync(file, `${JSON.stringify(index, null, 2)}\n`);
  try {
    gh(["release", "view", TAG, "--repo", repo], { stdio: "ignore" });
  } catch {
    gh([
      "release",
      "create",
      TAG,
      "--repo",
      repo,
      "--title",
      "Fork build index",
      "--notes",
      "Machine-readable state of the fork's computer use builds. Read by the registry Worker.",
      "--latest=false",
    ]);
  }
  gh(["release", "upload", TAG, file, "--repo", repo, "--clobber"]);
}

const [command, version, status, entryFile] = process.argv.slice(2);
const index = readIndex();
if (command === "get") {
  process.stdout.write(`${JSON.stringify(index, null, 2)}\n`);
} else if (command === "status") {
  process.stdout.write(`${index.versions[version]?.status ?? "none"}\n`);
} else if (command === "set") {
  if (!/^\d+\.\d+\.\d+$/u.test(version ?? "")) throw new Error(`bad version: ${version}`);
  if (!["building", "ok", "conflict", "failed", "upstream"].includes(status))
    throw new Error(`bad status: ${status}`);
  const extra = entryFile ? JSON.parse(readFileSync(entryFile, "utf8")) : {};
  index.versions[version] = { status, at: new Date().toISOString(), ...extra };
  index.updatedAt = new Date().toISOString();
  writeIndex(index);
  process.stdout.write(`${version} -> ${status}\n`);
} else {
  throw new Error("usage: state.mjs get | status <version> | set <version> <status> [entry.json]");
}
