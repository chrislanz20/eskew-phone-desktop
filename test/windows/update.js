// An installed app finds, fetches and installs the next version by itself, with Ana signed in, and what is there afterwards.
// The only thing changed in the app is WHERE it looks for a new version: a folder on this machine, never the real place.
//   node test/windows/update.js <staff|both|next> <button|quit> <old setup> <folder with the new version> <new version>
//   staff = today's real 1.0.21, which has only the phone; both, next = an app that already had both in one window
"use strict";
const http = require("http");
const { fs, path, sleep, until, ok, info, screen, shot, sites, seen, signedIn, signInPhone, exe, shortcut, install, killApps, open, finish } = require("./lib.js");
const [kind, way, oldSetup, feed, version] = process.argv.slice(2), BOTH = kind !== "staff", NAME = "com.saveyatech.eskewphone.desktop";
(async () => {
  const server = await sites(), asked = [];
  const files = http.createServer((req, res) => {
    const f = path.join(feed, path.basename(decodeURIComponent(new URL(req.url, "http://x").pathname)));
    asked.push(`${fs.existsSync(f) ? "gave" : "has no"} ${path.basename(f)}`); if (!fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { "content-length": fs.statSync(f).size }); fs.createReadStream(f).pipe(res); // all of it: pieces of a file were tested on Dec 29
  }); await new Promise((r) => files.listen(0, "127.0.0.1", r));

  ok("the old version is installed", install(oldSetup) === 0 && !!exe(), exe()); await sleep(4000); await killApps();
  const was = screen("installed"), pin = screen("pin", shortcut); info(`before: ${JSON.stringify(was)}, pin ${JSON.stringify(pin)}, shortcut ${JSON.stringify(screen("aumid", shortcut))}`);
  ok("it is on the taskbar, as somebody pins it", pin?.length === 1, JSON.stringify(screen("pinned")));

  // ---- Ana signs in, and the update comes
  let from, [a, signed] = await signInPhone(await open(), BOTH); ok("Ana signs in to the phone", signed);
  if (BOTH) {
    ok("the cases are there", await until(() => a.in("eskew-os", "typeof signIn === 'function'"), 30000)); await a.in("eskew-os", "signIn(); 1");
    ok("Ana signs in to the cases", await until(() => a.in("eskew-os", "window.signedIn && localStorage.cases === 'ana'"), 15000));
  }
  await shot("old-signed-in"); info(`taskbar with the old one open: ${JSON.stringify(screen("taskbar"))}`);
  const said = await a.main(`(() => { const u = R("electron-updater").autoUpdater; globalThis.got = ""; globalThis.bad = ""; u.on("update-downloaded", (i) => { got = i.version; }); u.on("error", (e) => { bad = String(e && e.message); }); u.setFeedURL({ provider: "generic", url: "http://127.0.0.1:${files.address().port}/" }); return E.app.getVersion() + " on Electron " + process.versions.electron; })()`);
  info(`the old one is ${said}`); await a.main(`R("electron-updater").autoUpdater.checkForUpdates().then(() => 1)`).catch((e) => info(e.message));
  ok("it finds and fetches the new version by itself", (await until(() => a.main("got"), 120000)) === version, `${asked.join(", ")} ${await a.main("bad")}`);
  await sleep(1500); await shot("old-says-update");

  from = Date.now();
  if (way === "button") { // pressed where they see it
    let hit; if (BOTH) hit = await until(async () => { for (const i of [...Array(8).keys()]) if (await a.main(`(async () => { const w = pages()[${i}]; return !!w && w.getURL().includes("shell.html") && w.mainFrame.executeJavaScript("(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Restart now' && b.getClientRects().length); if (b) setTimeout(() => b.click(), 100); return !!b; })()", true); })()`).catch(() => false)) return true; return false; }, 10000);
    else hit = screen("box", "Restart Now", 15);
    ok("somebody presses Restart now", hit, JSON.stringify(hit));
  } else a.main("E.app.quit()").catch(() => {});
  await sleep(1200); a.letGo();
  ok("the old one is gone", await until(() => a.gone, 60000)); a.proc.kill();
  ok("the new version is what is installed", await until(() => JSON.stringify(screen("installed")) === JSON.stringify([version]), 120000), JSON.stringify(screen("installed")));

  // ---- It comes up
  await sleep(way === "quit" ? 6000 : 0);
  if (way === "quit") { ok("after Quit nothing opens by itself", screen("processes").length === 0); from = Date.now(); require("child_process").spawn("explorer.exe", [shortcut]); }
  const opens = await until(() => screen("windows").filter((w) => !w.min).length, 90000); ok(way === "quit" ? "the Start menu opens it" : "it opens again by itself", !!opens);
  const watch = async (name, boxes) => {
    let most = 0, asks = 0, programs = 0; for (const end = Date.now() + 25000; Date.now() < end; ) { const w = screen("windows"); most = Math.max(most, w.filter((x) => !x.box).length); asks = Math.max(asks, w.filter((x) => x.box).length); programs = Math.max(programs, screen("processes").length); await sleep(700); }
    ok(name, most === 1 && programs === 1 && asks === boxes, `${most} windows, ${asks} boxes, ${programs} apps: ${JSON.stringify(screen("windows"))}`);
  };
  await watch(`one window, one app, for 25 seconds${BOTH ? "" : ", and one box: your cases are ready"}`, BOTH ? 0 : 1);
  await shot("new-open");
  const visits = (site) => signedIn(site, from), phone = visits("phone"), cases = visits("cases");
  ok("the phone is still signed in", phone.good && phone.all.every((v) => v.includes(version)), phone.all.join("; "));
  if (BOTH) ok("the cases are still signed in", cases.good, cases.all.join("; "));
  let bar = screen("taskbar"); ok("one button on the taskbar: the pinned one is the open one", bar.length === 1 && /running window/.test(bar[0].name), JSON.stringify(bar));

  if (!BOTH) { // today's staff: one press, and the cases are beside the phone
    from = Date.now(); ok("somebody presses Open my cases", screen("box", "Open my cases", 10)); ok("it closes and opens again by itself, with the cases", await until(() => visits("cases").visits, 40000));
    await watch("one window, one app, no box any more", 0); const p = visits("phone"); ok("and the phone is still signed in", p.good, p.all.join("; ")); await shot("cases-beside-it");
  }

  // ---- Closed for good, and opened from the taskbar
  await sleep(3000); a = null; await closeIt(); from = Date.now();
  const pressed = screen("taskbar-press"); ok("a press on the taskbar pin opens it", !!pressed && !!(await until(() => screen("windows").length, 40000)), JSON.stringify([pressed, screen("pinned")]));
  await until(() => visits("phone").visits, 20000); await sleep(4000); const again = visits("phone"), againCases = visits("cases"); ok("and the phone is signed in there too", again.good, again.all.join("; "));
  if (BOTH) ok("and the cases", againCases.good, againCases.all.join("; "));
  bar = screen("taskbar"); ok("still one button on the taskbar", bar.length === 1, JSON.stringify(bar)); await shot("from-the-taskbar");

  // ---- Today's staff get cases for the first time: one sign-in, and it lasts.
  if (!BOTH) {
    await closeIt(); a = await open(); const there = await until(() => a.in("eskew-os", "typeof signIn === 'function' || window.signedIn"), 40000);
    ok("the cases come up beside the phone, and ask for their own sign-in once", there && (await a.in("eskew-os", "!window.signedIn"))); await a.in("eskew-os", "signIn(); 1"); await until(() => a.in("eskew-os", "window.signedIn"), 15000);
    await sleep(1500); a.main("E.app.quit()").catch(() => {}); await sleep(800); a.letGo(); await until(() => a.gone, 20000); await killApps(); from = Date.now();
    require("child_process").spawn("explorer.exe", [shortcut]); await until(() => visits("cases").visits, 40000); await sleep(4000);
    const p = visits("phone"), c = visits("cases"); ok("opened the next time, both are signed in", p.good && c.good, [...p.all, ...c.all].join("; ")); await shot("both-signed-in");
  }
  const s = screen("aumid", shortcut); ok("the Start menu entry leads to the app, under its own name", s?.id === NAME && s.to.toLowerCase() === exe().toLowerCase(), JSON.stringify(s));
  ok("one entry in Windows' list of apps", screen("installed").length === 1 && was.length === 1);
  info(`other addresses asked for: ${[...new Set(seen.filter((x) => !["phone", "cases"].includes(x.site)).map((x) => x.site))].join(", ") || "none"}`);
  await killApps(); files.close(); finish("update", server);

  /** Quit from outside, the way Windows itself asks an app to end, then make sure. What it kept is on the disk by then. */
  async function closeIt() { const w = screen("windows"); info(`closing: ${JSON.stringify(w)}`); await sleep(32000); /* Chromium writes sign-ins down within 30 s */ await killApps(); }
})().catch(async (e) => { ok("the test ran to its end", false, e.stack.split("\n").slice(0, 3).join(" ")); await shot("stopped").valueOf(); finish("update"); });
