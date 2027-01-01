// What the Windows tests in this folder share: two made-up sites that remember who signed in, the installed app with
// its REAL data folder, and what somebody in front of the screen can see and press. Runs only on GitHub's own machines.
// Both site names lead to this machine (the hosts file), so an app that opened by itself is looked at from outside.
"use strict";
const cp = require("child_process"), fs = require("fs"), https = require("https"), path = require("path");
if (!process.env.GITHUB_ACTIONS || process.platform !== "win32") throw new Error("only on GitHub's Windows machines");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 8000) { const end = Date.now() + ms; let v; do { try { v = await f(); if (v) return v; } catch { /* again */ } await sleep(200); } while (Date.now() < end); return v; }
const results = [];
const ok = (name, pass, note = "") => { results.push({ name, pass: !!pass, note: String(note) }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${note !== "" ? `  [${note}]` : ""}`); return !!pass; };
const info = (m) => console.log(`      ${m}`);
const OUT = path.resolve(process.env.OUT || "windows-logs"); fs.mkdirSync(OUT, { recursive: true });

/** One PowerShell helper, the same for all: see screen.ps1. */
function screen(...args) {
  const r = cp.spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "screen.ps1"), ...args.map(String)], { encoding: "utf8", timeout: 90000 });
  if (r.stderr?.trim()) info(`screen ${args[0]}: ${r.stderr.trim().split("\n")[0]}`);
  try { return JSON.parse(r.stdout); } catch { return r.stdout?.trim() || null; }
}
let pictures = 0;
const shot = (name) => screen("shot", path.join(OUT, `${String(++pictures).padStart(2, "0")}-${name}.png`));

// ---- the two sites --------------------------------------------------------
const seen = []; // { at, site, what, ua, cookie, js, ls }
const STYLE = "<style>body{font:16px 'Segoe UI';margin:0;background:#f2f4f8;color:#111}header{background:#171b22;color:#fff;padding:18px 90px}main{padding:24px}button{font:inherit;padding:10px 18px}#said,#thread{font-size:20px;margin:16px 0}</style>";
/** Signed in = a cookie the page can't read, a cookie it can, and something in its own storage: all three must last. */
const LOGIN = (site) => `<!doctype html><meta charset=utf-8><title>${site === "phone" ? "Eskew Phone" : "Cases"}</title>${STYLE}<header>Sign in, ${site}</header><main><button id=in>Sign in</button></main><script>
window.signedIn = false; fetch("/here?page=login&ls=" + (localStorage.${site} || ""));
window.signIn = async () => { await fetch("/sign-in", { method: "POST" }); document.cookie = "${site}js=ana; max-age=34560000; path=/; secure; samesite=lax"; localStorage.${site} = "ana"; location.href = "/calls"; };
document.getElementById("in").onclick = signIn;</script>`;
const PAGE = (site) => `<!doctype html><meta charset=utf-8><title>${site === "phone" ? "Eskew Phone" : "Cases"}</title>${STYLE}<header>${site === "phone" ? "Phone" : "Cases"}, signed in as Ana</header>
<main><p>Everything here is made up.</p><div id=thread>No conversation is open</div><button id=call>Call 317 555 0100</button><div id=said></div></main><script>
window.signedIn = true; const $ = (i) => document.getElementById(i), d = window.eskewDesktop;
fetch("/here?page=in&ls=" + (localStorage.${site} || ""));
${site === "phone" ? `
if (d && d.phonePerson) { d.phonePerson("ana", null); setTimeout(() => d.phonePerson("ana", ${process.env.CASES !== "off"}), 150); }
window.__eskewDialReady = true;
// As the real page does it: the alert is the page's own, and a press on it goes to that conversation.
window.alertFor = (who, words) => { const n = new Notification("New message from " + who, { body: words, tag: who }); n.onclick = () => { try { window.focus(); } catch {} history.pushState(null, "", "/calls?tab=sms&thread=" + who); $("thread").textContent = "Conversation with " + who; n.close(); }; return new Promise((r) => { n.onshow = () => r("shown"); n.onerror = () => r("error"); setTimeout(() => r("nothing in 5 s"), 5000); }); };
// A press on Call asks for the microphone as the real one does, and says in words how that went. Nothing is ever dialled.
$("call").onclick = async () => {
  const t = performance.now(), r = { ua: navigator.userAgent }; window.call = null; $("said").textContent = "";
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true }); r.ok = true; r.label = s.getAudioTracks()[0].label; r.ms = Math.round(performance.now() - t);
    const c = new AudioContext(), a = c.createAnalyser(); await c.resume(); c.createMediaStreamSource(s).connect(a); // what it hears comes from another program, as a voice would
    const b = new Float32Array(a.fftSize); r.level = 0; for (let i = 0; i < 30; i++) { await new Promise((n) => setTimeout(n, 100)); a.getFloatTimeDomainData(b); r.level = Math.max(r.level, ...b.map(Math.abs)); }
    s.getTracks().forEach((x) => x.stop()); c.close(); $("said").textContent = "On the call";
  } catch (e) { r.ok = false; r.name = e.name; r.message = e.message; r.ms = Math.round(performance.now() - t); $("said").textContent = e.name === "NotAllowedError" ? "The microphone is blocked, so the call didn't start." : "No microphone, so the call didn't start."; }
  r.kinds = (await navigator.mediaDevices.enumerateDevices()).map((x) => x.kind); window.call = r;
};` : ""}</script>`;
async function sites() {
  const tls = { key: fs.readFileSync(process.env.SITE_KEY), cert: fs.readFileSync(process.env.SITE_CERT) };
  const server = https.createServer(tls, (req, res) => {
    const site = { "eskewphone.info": "phone", "www.eskewphone.info": "phone", "eskew-os.vercel.app": "cases" }[(req.headers.host || "").split(":")[0]];
    if (!site) { seen.push({ at: Date.now(), site: req.headers.host, what: req.url }); return res.writeHead(404).end(); }
    const u = new URL(req.url, "https://x"), cookie = req.headers.cookie || "", inside = cookie.includes(`${site}=ana`);
    if (u.pathname === "/sign-in") { res.writeHead(204, { "set-cookie": `${site}=ana; path=/; max-age=34560000; secure; httponly; samesite=lax` }); return res.end(); }
    if (u.pathname === "/here") { seen.push({ at: Date.now(), site, what: u.searchParams.get("page"), ls: u.searchParams.get("ls") === "ana", cookie: inside, js: cookie.includes(`${site}js=ana`), ua: req.headers["user-agent"] }); return res.writeHead(204).end(); }
    if (/\.\w+$/.test(u.pathname)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }); res.end(inside ? PAGE(site) : LOGIN(site));
  });
  await new Promise((r, j) => { server.on("error", j); server.listen(443, "0.0.0.0", r); });
  return server;
}
/** Signed in to the phone with the cases switched on: they come with the next start, as the box in front of them says. */
async function signInPhone(a, cases) {
  await until(() => a.in("eskewphone.info", "window.signedIn || typeof signIn === 'function'"), 30000); await a.in("eskewphone.info", "window.signedIn || signIn(); 1"); const good = await until(() => a.in("eskewphone.info", "window.signedIn && localStorage.phone === 'ana'"), 15000);
  if (!cases || (await until(() => a.in("eskew-os", "window.signedIn || typeof signIn === 'function'"), 12000))) return [a, good];
  a.main("E.app.quit()").catch(() => {}); await sleep(1200); a.letGo(); /* with a debugger in it an app never ends */ await until(() => a.gone, 20000); if (!a.gone) info("it did not end by itself"); await killApps(); a = await open(); await until(() => a.in("eskew-os", "window.signedIn || typeof signIn === 'function'"), 30000); await until(() => a.in("eskewphone.info", "window.signedIn"), 15000); return [a, good];
}
/** What the sites saw since then: signed in with all three, or not. */
const signedIn = (site, since) => { const x = seen.filter((s) => s.site === site && s.at >= since); return { visits: x.length, good: x.length > 0 && x.every((s) => s.what === "in" && s.ls && s.cookie && s.js), all: x.map((s) => `${s.what}${s.ls ? " storage" : ""}${s.cookie ? " cookie" : ""}${s.js ? " its-cookie" : ""} ${(s.ua.match(/EskewPhoneDesktop\/\S+/) || [s.ua.match(/Chrome\/\d+/)])[0]}`) }; };

// ---- the installed app ----------------------------------------------------
const PROGRAMS = path.join(process.env.LOCALAPPDATA, "Programs");
const exe = () => { for (const d of fs.existsSync(PROGRAMS) ? fs.readdirSync(PROGRAMS) : []) { const f = path.join(PROGRAMS, d, "Eskew Phone.exe"); if (fs.existsSync(f)) return f; } return null; };
const shortcut = path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Eskew Phone.lnk");
const install = (setup) => cp.spawnSync(setup, ["/S"], { timeout: 180000 }).status;
const killApps = async () => { cp.spawnSync("taskkill", ["/F", "/IM", "Eskew Phone.exe"]); await sleep(1500); };
/** Opened with a debugger, so that the test can press things in it. */
async function open(extra = []) {
  const a = { text: "", gone: false }; a.proc = cp.spawn(exe(), ["--inspect=127.0.0.1:0", ...extra], { stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [a.proc.stdout, a.proc.stderr]) s.on("data", (d) => { a.text += d; });
  a.proc.on("exit", () => { a.gone = true; });
  const at = await until(() => a.text.match(/Debugger listening on (ws:\S+)/)?.[1], 40000); if (!at) throw new Error("the app did not open: " + a.text.slice(-300));
  const ws = new WebSocket(at); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("no debugger")); });
  let n = 0; const waits = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); waits.get(d.id)?.(d); waits.delete(d.id); }; ws.onclose = () => { for (const w of waits.values()) w({ result: { exceptionDetails: { text: "closed" } } }); waits.clear(); };
  a.main = (expression) => new Promise((r, j) => { if (ws.readyState !== 1) return j(new Error("app closed")); const id = ++n; setTimeout(() => waits.delete(id) && j(new Error("no answer in 20 s")), 20000).unref(); waits.set(id, (d) => { const x = d.error ? { text: d.error.message } : d.result.exceptionDetails; x ? j(new Error(x.exception?.description || x.text)) : r(d.result.result.value); }); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } })); });
  a.letGo = () => ws.close();
  if (!(await until(() => a.main(`(() => { const from = process.getBuiltinModule("module").createRequire, e = from(process.execPath)("electron"); if (!e.app.isReady()) return false; globalThis.E = e; globalThis.R = from(e.app.getAppPath() + "/dist/main.js");
    globalThis.pages = () => e.BrowserWindow.getAllWindows().flatMap((w) => [w.webContents, ...w.contentView.children.map((v) => v.webContents)]).filter((w) => w && !w.isDestroyed());
    globalThis.at = (host) => pages().filter((w) => w.getURL().includes(host))[0]; return e.BrowserWindow.getAllWindows().length > 0; })()`), 30000))) throw new Error("the app did not get ready");
  a.in = (host, js) => a.main(`at(${JSON.stringify(host)}).mainFrame.executeJavaScript(${JSON.stringify(js)}, true)`);
  return a;
}
const finish = (name, server) => { fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify({ results, seen }, null, 1)); const bad = results.filter((r) => !r.pass); console.log(`\n${results.length - bad.length} of ${results.length} passed${bad.length ? "\nFAILED:\n  " + bad.map((b) => b.name).join("\n  ") : ""}`); server?.close(); process.exit(bad.length || !results.length ? 1 : 0); };
module.exports = { cp, fs, path, sleep, until, ok, info, OUT, screen, shot, sites, seen, signedIn, signInPhone, exe, shortcut, install, killApps, open, finish };
