// The real thing: today's installed app finds, fetches and installs the new version by itself.
// Only the address of the feed is changed (to this machine). A test only.
//   node --experimental-websocket self-update.js <app program> <feed folder> <quit|button> <new version> <log folder>
"use strict";
const cp = require("child_process"), fs = require("fs"), http = require("http"), path = require("path"), os = require("os");
const [exe, feed, way, version, logs] = process.argv.slice(2);
const MAC = process.platform === "darwin";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(300); } }
const asked = [];
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://x").pathname.slice(1)), f = path.join(feed, path.basename(name));
  const range = req.headers.range || "";
  if (!fs.existsSync(f)) { asked.push(`404 ${name}`); res.writeHead(404); return res.end(); }
  const size = fs.statSync(f).size, parts = [...range.matchAll(/(\d+)-(\d*)/g)].map((m) => [+m[1], m[2] ? +m[2] : size - 1]);
  let sent = 0;
  if (!parts.length) { res.writeHead(200, { "content-length": size }); sent = size; res.end(fs.readFileSync(f)); }
  else {
    const body = fs.readFileSync(f), total = `/${size}`;
    if (parts.length === 1) { const [a, b] = parts[0]; sent = b - a + 1; res.writeHead(206, { "content-range": `bytes ${a}-${b}${total}`, "content-length": sent }); res.end(body.subarray(a, b + 1)); }
    else {
      const chunks = []; for (const [a, b] of parts) { chunks.push(Buffer.from(`\r\n--part\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${a}-${b}${total}\r\n\r\n`), body.subarray(a, b + 1)); sent += b - a + 1; }
      chunks.push(Buffer.from("\r\n--part--\r\n")); const all = Buffer.concat(chunks);
      res.writeHead(206, { "content-type": "multipart/byteranges; boundary=part", "content-length": all.length }); res.end(all);
    }
  }
  asked.push(`${parts.length ? 206 : 200} ${name} ${sent} bytes in ${parts.length || 1} part(s) of ${size}`);
});
const installed = () => { try { // what is on the disk now
  if (MAC) return cp.execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleShortVersionString", path.join(exe, "../../Info.plist")], { encoding: "utf8" }).trim();
  return cp.execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: "utf8" }).trim().replace(/^(\d+\.\d+\.\d+)\.0$/, "$1");
} catch { return "nothing there"; } };
const running = () => { try { return MAC ? +cp.execSync(`pgrep -f '${exe}' | wc -l`, { encoding: "utf8" }) : (cp.execSync('tasklist /FI "IMAGENAME eq Eskew Phone.exe" /NH', { encoding: "utf8" }).match(/Eskew Phone\.exe/g) || []).length; } catch { return 0; } };
(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/`, was = installed();
  let text = ""; const app = cp.spawn(exe, ["--inspect=0", ...(MAC ? ["--use-mock-keychain"] : [])], // the made-up certificate makes macOS ask for the keychain, with nobody there
    { stdio: ["ignore", "pipe", "pipe"] });
  app.stdout.on("data", (d) => (text += d)); app.stderr.on("data", (d) => (text += d));
  let gone = false; app.on("exit", () => (gone = true));
  const ws = new WebSocket(await until(() => text.match(/Debugger listening on (ws:\S+)/)?.[1], 40000));
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("no debugger")); });
  let n = 0; const waits = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waits.get(d.id)?.(d); waits.delete(d.id); }; ws.onclose = () => { for (const w of waits.values()) w({}); };
  const main = (expression) => new Promise((r) => { const id = ++n; setTimeout(() => { if (waits.delete(id)) { if (MAC) cp.spawnSync("screencapture", ["-x", path.join(logs, `no-answer-${Date.now()}.png`)], { timeout: 10000 }); r("ERROR no answer in 20 s"); } }, 20000).unref(); waits.set(id, (d) => r(d.result?.exceptionDetails ? "ERROR " + (d.result.exceptionDetails.exception?.description || d.result.exceptionDetails.text) : d.result?.result?.value)); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); });
  const from = `process.getBuiltinModule("module").createRequire`;
  const said = await until(async () => { const v = await main(`(() => { const e = ${from}(process.execPath)("electron"); if (!e.app.isReady()) return ""; globalThis.E = e; const r = globalThis.R = ${from}(e.app.getAppPath() + "/dist/main.js"); const u = globalThis.U = r("electron-updater").autoUpdater; globalThis.done = ""; ${MAC ? `globalThis.boxes = []; e.dialog.showMessageBox = (...a) => new Promise((ok) => { boxes.push(a[a.length - 1].message); globalThis.answerBox = ok; }); e.autoUpdater.on("update-downloaded", () => { globalThis.native = "ready"; }); e.autoUpdater.on("error", (x) => { globalThis.native = "error " + (x && x.message); });` : ""} u.on("update-downloaded", (i) => { done = i.version; }); u.on("error", (x) => { globalThis.err = String(x && x.stack); });
    globalThis.feedWas = process.getBuiltinModule("fs").readFileSync(process.getBuiltinModule("path").join(process.resourcesPath, "app-update.yml"), "utf8"); u.setFeedURL({ provider: "generic", url: ${JSON.stringify(url)} }); return "app " + e.app.getVersion(); })()`); return /^app /.test(v) ? v : (globalThis.last = v, ""); }, 20000);
  const got = said && (await until(async () => { const v = await main("done"); return /^ERROR/.test(v) ? "" : v; }, 90000)); // its own first look comes 10 s after it opens
  // Mac: the app's own "ready to install" box stops everything until somebody presses it. Later = Mac's own updater gets its time, then quit.
  const box = MAC && got ? await until(() => main("boxes.join()"), 5000) : "";
  const native = MAC && got && way === "quit" ? await until(() => main("globalThis.native || ''"), 90000) : "";
  const err = await main("globalThis.err || ''"), feedWas = await main("globalThis.feedWas");
  const t0 = Date.now();
  if (got) main(way === "quit" ? (MAC ? "answerBox({ response: 1 }); E.app.quit()" : "E.app.quit()") : MAC ? "answerBox({ response: 0 }); 1" : `R("./updater.js").installDownloadedUpdate()`).catch(() => {});
  await sleep(1500); ws.close();
  const now = got && (await until(() => { const v = installed(); return v === version && v; }, 90000));
  const secs = Math.round((Date.now() - t0) / 1000);
  await sleep(way === "quit" ? 3000 : 8000);
  const row = { way, was, said, got, now: installed(), secs, oldAppGone: gone, runningAfter: running(), err, box, native, asked, feedWas, last: globalThis.last };
  row.good = got === version && row.now === version && gone && (way === "quit" ? row.runningAfter === 0 : row.runningAfter > 0);
  fs.mkdirSync(logs, { recursive: true });
  const all = path.join(logs, "self-update.json"), rows = fs.existsSync(all) ? JSON.parse(fs.readFileSync(all)) : []; rows.push(row);
  fs.writeFileSync(all, JSON.stringify(rows, null, 1)); if (!row.good) fs.writeFileSync(path.join(logs, `app-${rows.length}.txt`), text);
  console.log(`self-update ${way} ${row.good ? "ok " : "BAD"} ${was} -> ${row.now} in ${secs}s, running after: ${row.runningAfter} ${err}${MAC ? ` box: ${box}; Mac's updater: ${native}` : ""}\n  ${asked.join("\n  ")}`);
  if (!gone) app.kill(); server.close(); process.exit(0);
})().catch((e) => { console.log("self-update BAD, could not run:", e.message); fs.mkdirSync(logs, { recursive: true }); fs.appendFileSync(path.join(logs, "self-update-errors.txt"), e.stack + "\n"); process.exit(0); });
