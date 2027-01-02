// The same made-up call once more, in a bare Electron beside the app: no line of the app in it, nothing moves, nobody touches it. When
// the app's call stumbles and this one stumbles in the same moment, it wasn't the app. When this one goes on, it was. It decides nothing:
// run.js writes its numbers next to the app's own (TWIN=1, only in the "again" jobs of test-one-window.yml).
"use strict";
const path = require("path"), cp = require("child_process");
if (process.versions.electron && process.type === "browser") {
  const { app, BrowserWindow } = require("electron");
  app.whenReady().then(async () => {
    const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } }), js = (x) => w.webContents.executeJavaScript(x, true);
    await w.loadURL("https://eskewphone.info/calls"); console.log("LINE " + (await js("line()"))); await js("heard()");
    setInterval(async () => console.log("HEARD " + JSON.stringify({ to: Date.now(), ...(await js("heard()")) })), 1000);
  });
}
/** beside(from, to): what it heard in that time. */
exports.start = (args, home) => {
  const p = cp.spawn(require(path.join(__dirname, "..", "..", "node_modules", "electron")), [__filename, ...args.filter((a) => !/^--(user-data-dir|force-device)/.test(a)), "--user-data-dir=" + home], { stdio: ["ignore", "pipe", "ignore"] });
  let text = ""; const all = [];
  process.on("exit", () => p.kill()); // never left behind
  p.stdout.on("data", (d) => { const rows = (text += d).split("\n"); text = rows.pop(); for (const r of rows) if (r.startsWith("HEARD ")) all.push(JSON.parse(r.slice(6))); });
  return {
    stop: () => p.kill(),
    beside(from, to) {
      const then = all.filter((h) => h.to > from && h.to - h.seconds * 1000 < to), secs = then.reduce((n, h) => n + h.seconds, 0);
      return { seconds: +secs.toFixed(1), gaps: then.flatMap((h) => h.gaps), played: +(then.reduce((n, h) => n + h.played * h.seconds, 0) / (secs || 1)).toFixed(3), heard: +(then.reduce((n, h) => n + h.heard * h.seconds, 0) / (secs || 1)).toFixed(3), secondClock: +(then.reduce((n, h) => n + h.secondClock * h.seconds, 0) / (secs || 1)).toFixed(3), leastPlayedInOneSecond: Math.min(...then.map((h) => h.played)), slowestTimerMs: Math.max(...then.map((h) => h.slowestTimerMs)), madeUpMs: then.reduce((n, h) => n + h.madeUpMs, 0) };
    },
  };
};
