const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const directory = __dirname;
// A repository checkout has src/ and the Pages files together. Also support
// the original workspace, where the Pages checkout sits next to the sources.
const inRepo = path.basename(directory) === "src";
const outputRoot = path.resolve(directory, inRepo ? ".." : "../..", "outputs");
const checkout = path.resolve(directory, inRepo ? ".." : "../go-travel-github");
const file = (name) => fs.readFileSync(path.join(directory, name), "utf8");
const hosted = process.argv[2] === "--github-pages";
const experience = process.argv[2] === "--experience";
const sha256 = (contents) => createHash("sha256").update(contents).digest("hex");
const styles = ["styles.css", "category-ui.css", "itinerary-ui.css", "cover-ui.css", "ai-ui.css", "ledger-home.css", "settlement-ui.css", "spending-stats.css", "receipt-ui.css", "receipt-batch.css"].map(file).join("\n");
const artwork = [
  ["__TRIP_COVER_DATA__", "trip-cover"],
  ["__AI_EMPTY_ART__", "ai-cat"]
].map(([placeholder, name]) => {
  const contents = fs.readFileSync(path.join(directory, `${name}.webp`));
  return {placeholder, path: `assets/${name}.${sha256(contents).slice(0, 12)}.webp`, contents};
});
const release = JSON.stringify(JSON.parse(file("release.json")));
const scripts = ["ledger.js", "ledger-storage.js", "categories.js", "xlsx.js", "itinerary.js", "restaurants.js", "cover.js", "receipts.js", "xlsx-receipts.js", "receipt-editor.js", "backup.js", "exchange.js", "settings.js", "ai-client.js", "ai-settings.js", "ai-history.js", "ai-images.js", "receipt-recognizer.js", "ai-chat.js", "receipt-match.js", "receipt-batch.js", "settlement-view.js", "spending-stats.js", "app.js", "updates.js"]
  .flatMap(name => {
    if (experience && name === "ledger-storage.js") return [file("field/sample.js")];
    if (experience && name === "updates.js") return [];
    if (name === "app.js") {
      const modules = ["answers", "person", "postcard", "budget", "duplicates", "review", "payments", "settlement-card", "itinerary-badge", "experience"];
      if (experience) modules.push("workshop");
      return modules.map(mod => file(`field/${mod}.js`)).concat(file(name));
    }
    return [file(name)];
  }).join("\n;\n");
const runtime = artwork.reduce((source, asset) => source.replace(asset.placeholder,
  () => hosted ? asset.path : `data:image/webp;base64,${asset.contents.toString("base64")}`), scripts);
const fieldStyles = ["experience", "handcraft", "itinerary-badge", "exchange", "person", "budget", "duplicates", "review", "payments"];
if (!experience) fieldStyles.push("production");
const localStyles = [styles, ...fieldStyles.map(mod=>file(`field/${mod}.css`))].join("\n");
const localRuntime = experience ? `(() => {
  const data = new Map();
  const localStorage = {getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,String(v)), removeItem: k => data.delete(k)};
  const sessionStorage = localStorage;
  ${runtime}
})();` : runtime;
const document = file("index.html")
  .replace("<!-- APP_STYLES -->", () => "<style>\n" + localStyles + "\n</style>")
  .replace("<!-- APP_RELEASE -->", () => `<script type="application/json" id="app-release">${release.replaceAll("<", "\\u003c")}</script>`)
  .replace("<!-- APP_SCRIPTS -->", () => "<script>\n" + localRuntime + "\n</script>");
if (experience) {
  const out = outputRoot;
  fs.mkdirSync(out, {recursive:true});
  const wrapped = file("field/showcase.html")
    .replace("/* EXPERIENCE_DOCUMENT */", () => JSON.stringify(document).replaceAll("<", "\\u003c"));
  fs.writeFileSync(path.join(out, "去旅行吧-体验版.html"), wrapped);
} else if (hosted) {
  if (/TripDemoScene|TripDemoBalance|globalThis\.TripWorkshop\s*=|id="preview-state"|试用示例凭证/.test(document)
      || !document.includes("qingji-trip-ledger-v1") || !document.includes("globalThis.TravelLedgerStorage = Object.freeze")) {
    throw new Error("Public build must use persistent storage and exclude the preview.");
  }
  const page = document.replace("</head>", `  <link rel="manifest" href="./manifest.webmanifest">
  <meta name="trip-release-feed" content="./release.json">
  <link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="去旅行吧">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">
  <script defer src="./register-offline.js"></script>
</head>`);
  const workerPath = path.join(checkout, "sw.js");
  const worker = fs.readFileSync(workerPath, "utf8");
  const assetList = /^const assets = (\[[\s\S]*?^\]);/m;
  const cacheVersion = /^(const cacheName = `\$\{cachePrefix\})[a-f0-9]+`;/m;
  const generatedArtwork = /^assets\/(?:trip-cover|ai-cat)\.[0-9a-f]{12}\.webp$/;
  const assets = JSON.parse(worker.match(assetList)[1]).filter((asset) => !generatedArtwork.test(asset.path));
  fs.mkdirSync(path.join(checkout, "assets"), {recursive: true});
  for (const asset of artwork) {
    fs.writeFileSync(path.join(checkout, asset.path), asset.contents);
    assets.push({path: asset.path, type: "image/webp", required: false});
  }
  for (const asset of assets) {
    const contents = asset.path === "./" ? page : fs.readFileSync(path.join(checkout, asset.path));
    asset.sha256 = sha256(contents);
  }
  const version = sha256(JSON.stringify(assets)).slice(0, 16);
  const nextWorker = worker.replace(assetList, `const assets = ${JSON.stringify(assets, null, 2)};`)
    .replace(cacheVersion, (_, prefix) => `${prefix}${version}\`;`);
  fs.writeFileSync(path.join(checkout, "index.html"), page);
  fs.writeFileSync(workerPath, nextWorker);
  fs.writeFileSync(path.join(checkout, "release.json"), `${release}\n`);
} else {
  fs.writeFileSync(process.argv[2] || path.join(directory, "preview.html"), document);
}
