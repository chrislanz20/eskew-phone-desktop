// Old build next to new build, both of the same source and version: what the updater reads and what is packed.
//   node compare.js <old checkout> <new checkout> <out file>   (run it from the new checkout's folder)
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), zlib = require("zlib"), cp = require("child_process");
const [old, neu, outFile] = process.argv.slice(2).map((p) => path.resolve(p));
const req = require("module").createRequire(path.join(old, "package.json")); // today's own reader
const yaml = req("js-yaml"), asar = req("@electron/asar");
const say = []; let bad = 0; const line = (ok, t) => { if (ok === false) bad++; say.push(`${ok === false ? "DIFFERENT " : ok ? "same      " : "          "} ${t}`); };
const sha = (b, a = "sha256", e = "hex") => crypto.createHash(a).update(b).digest(e);
const top = (d) => fs.readdirSync(path.join(d, "out")).filter((f) => fs.statSync(path.join(d, "out", f)).isFile() && !/^builder-/.test(f)).sort();
const a = top(old), b = top(neu); line(a.join() === b.join(), `file names made: ${b.join(", ")}${a.join() === b.join() ? "" : "  OLD: " + a.join(", ")}`);
for (const d of [old, neu]) for (const f of top(d)) line(null, `${d === old ? "old" : "new"} ${f} ${fs.statSync(path.join(d, "out", f)).size}`);
for (const yml of b.filter((f) => /^latest.*yml$/.test(f))) {
  const [x, y] = [old, neu].map((d) => yaml.load(fs.readFileSync(path.join(d, "out", yml), "utf8")));
  const shape = (o) => JSON.stringify(o, (k, v) => (["sha512", "size", "releaseDate", "blockMapSize"].includes(k) ? typeof v : v));
  line(shape(x) === shape(y), `${yml} fields: ${shape(y)}${shape(x) === shape(y) ? "" : "  OLD: " + shape(x)}`);
  for (const f of y.files) { const body = fs.readFileSync([f.url, f.url.replace("Eskew-Phone", "Eskew Phone")].map((n) => path.join(neu, "out", n)).find(fs.existsSync)); line(sha(body, "sha512", "base64") === f.sha512 && body.length === f.size, `${yml}: ${f.url} is the file it describes (sha512, size)`); }
  line(y.files.some((f) => f.url === y.path && f.sha512 === y.sha512), `${yml}: path and sha512 name one of its files`);
}
for (const m of b.filter((f) => f.endsWith(".blockmap"))) {
  const [x, y] = [old, neu].map((d) => { const f = path.join(d, "out", m); return fs.existsSync(f) ? JSON.parse(zlib.unzipSync(fs.readFileSync(f))) : null; });
  const total = y.files.reduce((t, f) => t + f.sizes.reduce((p, c) => p + c, 0), 0), size = fs.statSync(path.join(neu, "out", m.slice(0, -9))).size;
  line(!!x && x.version === y.version && Object.keys(x).join() === Object.keys(y).join() && x.files.map((f) => f.name).join() === y.files.map((f) => f.name).join(), `${m}: version ${y.version}, parts ${y.files.map((f) => f.name)}`);
  line(total === size, `${m}: covers the whole file (${total} of ${size})`);
  const u = req("electron-updater/out/differentialDownloader/downloadPlanBuilder.js"), ops = u.computeOperations(x, y, console);
  const again = ops.filter((o) => o.kind === 1).reduce((t, o) => t + o.end - o.start, 0); line(null, `${m}: today's reader plans it, ${again} of ${size} bytes to fetch`);
}
const appDir = (d) => { const o = path.join(d, "out"); return path.join(o, fs.readdirSync(o).find((f) => /^(win-unpacked|mac-arm64)$/.test(f))); };
function walk(dir, at = "") { return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => { const p = path.join(at, e.name); if (e.isSymbolicLink()) return [[p, "link " + fs.readlinkSync(path.join(dir, p))]]; if (e.isDirectory()) return walk(dir, p); return [[p, sha(fs.readFileSync(path.join(dir, p)))]]; }); }
function lists(name, X, Y) {
  const x = new Map(X), y = new Map(Y), gone = [...x.keys()].filter((k) => !y.has(k)), more = [...y.keys()].filter((k) => !x.has(k)), other = [...x.keys()].filter((k) => y.has(k) && y.get(k) !== x.get(k));
  line(!gone.length && !more.length, `${name}: ${x.size} old, ${y.size} new; gone: ${gone.join(", ") || "none"}; added: ${more.join(", ") || "none"}`);
  line(null, `${name}: same name, other contents: ${other.join(", ") || "none"}`);
}
const [da, db] = [appDir(old), appDir(neu)]; lists("app folder", walk(da), walk(db));
const res = (d) => (process.platform === "darwin" ? path.join(d, "Eskew Phone.app/Contents/Resources") : path.join(d, "resources"));
const inside = (d) => { const f = path.join(res(d), "app.asar"); return asar.listPackage(f, {}).filter((p) => { const s = asar.statFile(f, p.replace(/^[\\/]/, "")); return !s.files; }).map((p) => [p, sha(asar.extractFile(f, p.replace(/^[\\/]/, "")))]); };
lists("app.asar", inside(da), inside(db));
const flat = (l) => l.map(([p, h]) => [p.replace(/^.*node_modules[\\/]/, "node_modules/").replace(/\\/g, "/"), h]).sort((x, y) => (x[0] + x[1] < y[0] + y[1] ? -1 : 1));
const [fa, fb] = [inside(da), inside(db)].map(flat); line(JSON.stringify(fa) === JSON.stringify(fb), `app.asar, wherever each part's folder sits: ${fb.length} files, names and contents`);
const yml = [da, db].map((d) => fs.readFileSync(path.join(res(d), "app-update.yml"), "utf8")); line(yml[0] === yml[1], `app-update.yml: ${JSON.stringify(yml[1])}${yml[0] === yml[1] ? "" : " OLD " + JSON.stringify(yml[0])}`);
if (process.platform === "win32") for (const what of ["VersionInfo | Select-Object ProductName,ProductVersion,FileVersion,FileDescription,CompanyName,LegalCopyright,OriginalFilename,InternalName"]) {
  const ask = (f) => cp.execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item '${f}').${what} | ConvertTo-Json -Compress; Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Icon]::ExtractAssociatedIcon('${f}').ToBitmap(); $s=New-Object IO.MemoryStream; $i.Save($s,'Png'); (Get-FileHash -InputStream ([IO.MemoryStream]::new($s.ToArray()))).Hash; (Get-AuthenticodeSignature '${f}').Status`], { encoding: "utf8" }).trim().replace(/\s+/g, " ");
  for (const [n, f] of [["app", "win-unpacked/Eskew Phone.exe"], ["installer", b.find((f) => f.endsWith(".exe"))]]) { const [x, y] = [old, neu].map((d) => ask(path.join(d, "out", f))); line(x === y, `${n} details, icon, signature: ${y}${x === y ? "" : "  OLD: " + x}`); }
} else {
  const [x, y] = [da, db].map((d) => JSON.parse(cp.execFileSync("plutil", ["-convert", "json", "-o", "-", path.join(d, "Eskew Phone.app/Contents/Info.plist")], { encoding: "utf8" })));
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) line(false, `Info.plist ${k}: OLD ${JSON.stringify(x[k])} NEW ${JSON.stringify(y[k])}`);
  line(null, `Info.plist: ${Object.keys(y).length} entries, id ${y.CFBundleIdentifier}`);
}
fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, say.join("\n") + "\n"); console.log(say.join("\n") + `\n${bad} different`);
