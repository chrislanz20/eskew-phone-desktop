// Why does a page come 4 to 20 seconds late on a Windows test machine, about 1 time in 40? (Jan 2: 271 of 11721 first pages, in every
// test and every run, and never on a Mac.) This asks it of a bare Electron, without a line of the app in it: new processes, and in
// each of them new sessions, every one with one page from this same machine. Only by hand: test-one-window.yml, jobs = late-pages.
//   node late-pages.js <folder for the records> <how many rounds>
"use strict";
const path = require("path"), fs = require("fs"), os = require("os"), cp = require("child_process"), https = require("https");
const SESSIONS = 6, LATE = 3000;
if (process.versions.electron && process.type === "browser") {
  const { app, BrowserWindow } = require("electron"), at = process.argv.find((a) => a.startsWith("--page=")).slice(7);
  app.whenReady().then(async () => {
    const took = [];
    for (let i = 0; i < SESSIONS; i++) {
      const w = new BrowserWindow({ show: false, webPreferences: i ? { partition: "persist:p" + i } : {} });
      if (process.argv.includes("--cookies-first")) await w.webContents.session.cookies.get({}); // the session's own file is open before the page is asked for
      const t = Date.now();
      await w.loadURL(at).catch((e) => console.log("failed " + e.message)); took.push([t, Date.now() - t]);
    }
    console.log("TOOK " + JSON.stringify(took)); app.quit();
  });
} else {
  const out = path.resolve(process.argv[2] || "shots/late-pages"), rounds = Number(process.argv[3] || 60), electron = require(path.join(__dirname, "..", "..", "node_modules", "electron"));
  fs.mkdirSync(out, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "late-"));
  cp.execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "2", "-subj", "/CN=eskewphone.info"], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  const s = https.createServer({ key: fs.readFileSync(path.join(dir, "k.pem")), cert: fs.readFileSync(path.join(dir, "c.pem")) }, (q, r) => r.end("<title>p</title>hello"));
  s.listen(0, "127.0.0.1", async () => {
    const kinds = { "as it is": [], "no search for a proxy": ["--no-proxy-server"], "the cookie file first": ["--cookies-first", "--twice"] }, sum = {};
    for (let n = 0; n < rounds; n++) for (const [kind, more] of Object.entries(kinds)) {
      const home = fs.mkdtempSync(path.join(dir, "home-")), net = path.join(out, `net-${n}-${more.length}.json`), t0 = Date.now();
      const p = cp.spawn(electron, [__filename, `--user-data-dir=${home}`, `--log-net-log=${net}`, `--host-resolver-rules=MAP eskewphone.info 127.0.0.1:${s.address().port},MAP * ~NOTFOUND`, "--ignore-certificate-errors", "--page=https://eskewphone.info/", ...more], { stdio: ["ignore", "pipe", "ignore"] });
      let text = "", told = 0; p.stdout.on("data", (d) => { text += d; if (/TOOK/.test(text)) told ||= Date.now(); });
      const timer = setTimeout(() => p.kill(), 120000); await new Promise((r) => p.on("close", r)); clearTimeout(timer);
      const end = Date.now() - (told || Date.now()), took = JSON.parse(/TOOK (.*)/.exec(text)?.[1] ?? "[]"), x = (sum[kind] ??= { pages: 0, late: 0, longest: 0, slowEnds: 0, longestEnd: 0 });
      x.pages += took.length; x.late += took.filter(([, ms]) => ms > LATE).length; x.longest = Math.max(x.longest, ...took.map(([, ms]) => ms)); if (end > LATE) x.slowEnds++; x.longestEnd = Math.max(x.longestEnd, end);
      if (took.some(([, ms]) => ms > LATE) || end > LATE || !took.length) console.log(`round ${n}, ${kind}: started ${new Date(t0).toISOString()}, pages ${JSON.stringify(took.map(([, ms]) => ms))} ms, closed after ${end} ms, ${path.basename(net)}`); else fs.unlinkSync(net);
    }
    console.log(JSON.stringify(sum, null, 1)); s.close();
  });
}
