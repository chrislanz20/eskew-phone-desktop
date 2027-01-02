// The made-up call alone, in two bare Electrons side by side (as the app and twin.js are), built in different ways: which sound clock of a
// GitHub Mac can be trusted? Jan 2: with two sound clocks in one page ours fell to a quarter of its speed after half a minute, in the app
// and beside it. Only by hand: test-one-window.yml, jobs = sound-trial.
//   node sound-trial.js <seconds for each way>
"use strict";
const http = require("http"), cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const none = { sinkId: { type: "none" } };
const WAYS = { "one clock, as on Jan 1": { one: true }, "one clock, its sound goes out": { one: true, loud: true }, "two clocks, silent": {}, "two clocks, ours goes out": { loud: true }, "theirs without a sound card": { far: none }, "theirs without a sound card, ours goes out": { far: none, loud: true }, "both without a sound card": { far: none, ours: none }, "one clock without a sound card": { one: true, ours: none } };
if (process.versions.electron && process.type === "browser") {
  const { app, BrowserWindow } = require("electron"), [at, how] = process.argv.slice(-2);
  app.whenReady().then(async () => {
    const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } }), js = (x) => w.webContents.executeJavaScript(x, true);
    await w.loadURL(at); console.log("LINE " + (await js(`line(${how})`))); await js("heard()");
    setInterval(async () => console.log("HEARD " + JSON.stringify(await js("heard()"))), 5000);
  });
} else {
  const { PHONE } = require("./sites.js"), secs = Number(process.argv[2] || 90), electron = require(path.join(__dirname, "..", "..", "node_modules", "electron"));
  const s = http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(PHONE("/calls", { on: true, who: "ana", readFails: false, speaks: false })); });
  s.listen(0, "127.0.0.1", async () => {
    for (const [name, how] of Object.entries(WAYS)) {
      const two = [0, 1].map(() => {
        const p = cp.spawn(electron, [__filename, `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), "sound-"))}`, "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--disable-features=WebRtcHideLocalIpsWithMdns", `http://127.0.0.1:${s.address().port}/calls`, JSON.stringify(how)], { stdio: ["ignore", "pipe", "ignore"] });
        let text = ""; p.stdout.on("data", (d) => (text += d)); return { p, rows: () => [...text.matchAll(/HEARD (.*)/g)].map((m) => JSON.parse(m[1])) };
      });
      await new Promise((r) => setTimeout(r, secs * 1000)); console.log(`\n${name}`);
      for (const { p, rows } of two) { p.kill(); const all = rows(); console.log(`  heard ${all.map((h) => h.heard).join(" ")}\n  wall  ${all.map((h) => h.played).join(" ")}\n  sent  ${all.map((h) => +(h.sentS / h.seconds).toFixed(3)).join(" ")}; gaps ${all.reduce((n, h) => n + h.gaps.length, 0)}, lost ${all.reduce((n, h) => n + h.lost, 0)}, filled in ${all.reduce((n, h) => n + h.madeUpMs, 0)} ms`); }
    }
    s.close(); process.exit(0);
  });
}
