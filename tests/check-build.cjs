"use strict";

// Build in isolation so a stale tracked file fails instead of being overwritten.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");

const repo = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "qulvxingba-"));
const read = (root, name) => fs.readFileSync(path.join(root, name));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
try {
  fs.cpSync(path.join(repo, "src"), path.join(temp, "src"), {recursive:true});
  for (const name of ["sw.js", "manifest.webmanifest", "register-offline.js",
    "icon-180.png", "icon-192.png", "icon-512.png"]) {
    fs.copyFileSync(path.join(repo, name), path.join(temp, name));
  }
  const build = flag => execFileSync(process.execPath, ["src/build.cjs", flag], {cwd:temp});
  build("--github-pages");
  const worker = read(temp, "sw.js").toString("utf8");
  const assets = JSON.parse(worker.match(/^const assets = (\[[\s\S]*?^\]);/m)[1]);
  assert.equal(assets[0].path, "./");
  const version = sha256(JSON.stringify(assets)).slice(0,16);
  assert.equal(worker.match(/^const cacheName = .*?([a-f0-9]{16})`;/m)[1], version);
  for (const {path:file, sha256:hash} of assets) {
    const name = file === "./" ? "index.html" : file;
    assert.equal(sha256(read(temp, name)), hash, "invalid offline digest for " + name);
    assert.doesNotMatch(name, /^(docs|src|tests)\//);
  }
  const generated = ["index.html", "release.json", "sw.js",
    ...fs.readdirSync(path.join(temp, "assets")).map(name => "assets/" + name)];
  for (const name of generated) {
    assert.ok(read(temp, name).equals(read(repo, name)), name + " is stale. Run npm run build.");
  }
  const page = read(temp, "index.html").toString("utf8");
  const retiredEntry = /new-common|common-pocket|expense-common|common-choice|公共开销袋/;
  assert.doesNotMatch(page, retiredEntry);
  const info = JSON.parse(read(temp, "release.json"));
  assert.deepEqual(JSON.parse(page.match(/id="app-release">(.+?)<\/script>/)[1]), info);
  assert.deepEqual(JSON.parse(read(repo, "src/release.json")), info);
  assert.ok(page.includes(read(repo, "src/ledger-storage.js").toString("utf8")));
  assert.ok(!/dali-sandbox|TripDemoScene|__TRIP_COVER_DATA__|__AI_EMPTY_ART__/.test(page));
  build("--experience");
  const demo = read(temp, "outputs/去旅行吧-体验版.html").toString("utf8");
  assert.doesNotMatch(demo, retiredEntry);
  // Both adapters expose the same interface. Only the real one signals other tabs.
  assert.ok(demo.includes("dali-sandbox") && demo.includes("state = validate(example())"));
  assert.ok(!/register-offline\.js|qingji-trip-ledger-change-v1/.test(demo));
  console.log("PASS v" + info.version + ": production rebuild, offline digests and isolated demo.");
} finally {
  fs.rmSync(temp, {recursive:true, force:true});
}
