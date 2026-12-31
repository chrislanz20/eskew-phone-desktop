// What Electron itself says of a page, at every moment of a load. Read only: nothing of the app is in here.
const { app, BrowserWindow, WebContentsView } = require("electron"), http = require("http"), path = require("path");
const MSG = path.join(__dirname, "../../assets/cases-message.html"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let mode = "ok"; const held = [];
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  const s = http.createServer((q, r) => { const ok = () => { r.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }); r.end(`<title>${q.url}</title>case page ${q.url}`); }; if (mode === "down") return q.socket.destroy(); if (mode === "held") return void held.push(ok); ok(); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r)); const O = `http://127.0.0.1:${s.address().port}`, short = (u) => String(u).replace(O, "CASES").replace(/^file:.*\//, "file:/");
  const win = new BrowserWindow({ width: 900, height: 600 }); let wc, log = [];
  const says = (when) => { const h = wc.navigationHistory, i = h.getActiveIndex(); let f; try { f = wc.mainFrame.url; } catch (e) { f = "threw " + e.message; }
    console.log(`  ${when.padEnd(52)} frame ${JSON.stringify(short(f))} getURL ${JSON.stringify(short(wc.getURL()))} active ${i}/${h.length()} ${JSON.stringify(short(h.getEntryAtIndex(i)?.url))} loading ${wc.isLoading()} main ${wc.isLoadingMainFrame()} crashed ${wc.isCrashed()}`); };
  const fresh = () => { if (wc) wc.close(); const v = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } }); win.contentView.addChildView(v); v.setBounds({ x: 0, y: 0, width: 800, height: 500 }); wc = v.webContents;
    for (const n of ["did-start-loading", "did-stop-loading", "did-start-navigation", "did-navigate", "did-fail-load", "did-fail-provisional-load", "render-process-gone", "did-finish-load"]) wc.on(n, (e, a, b, c, d) => says(`  on ${n}${n === "did-start-navigation" ? " " + short(e.url) : n.includes("fail") ? ` ${a} ${short(c)} main ${d}` : ""}`));
    wc.on("will-navigate", (e) => { says(`  on will-navigate ${short(e.url)}`); if (e.url.startsWith("eskewapp:")) e.preventDefault(); }); };
  const go = (u) => void wc.loadURL(O + u).catch(() => {}), msg = () => void wc.loadFile(MSG, { search: "offline" }).catch(() => {}), let_ = () => held.splice(0).forEach((f) => f());
  const part = async (name, f) => { console.log(`\n## ${name}`); held.length = 0; mode = "ok"; await f(); };
  const onMsg = async () => { fresh(); mode = "down"; go("/a"); await sleep(1500); msg(); await sleep(1500); says("the message is there"); };
  await part("nothing yet, a load that waits, stop", async () => { fresh(); says("new view"); mode = "held"; go("/a"); says("right after loadURL"); await sleep(800); says("waiting"); wc.stop(); says("right after stop"); await sleep(500); says("later"); });
  await part("a case page, another one waits, stop", async () => { fresh(); go("/a"); await sleep(1000); says("there"); mode = "held"; go("/b"); await sleep(800); says("waiting"); wc.stop(); await sleep(500); says("stopped"); });
  await part("a case page, the next one fails, then the message", async () => { fresh(); go("/a"); await sleep(1000); mode = "down"; go("/b"); await sleep(1500); says("failed, no message yet"); msg(); says("right after loadFile"); await sleep(1500); says("the message is there"); });
  await part("the message, a try waits, stop (review 33)", async () => { await onMsg(); mode = "held"; go("/a"); says("right after loadURL"); await sleep(4500); says("waiting"); wc.stop(); says("right after stop"); await sleep(500); says("later"); });
  await part("the message, a try waits, and the page's own retry link meanwhile", async () => { await onMsg(); mode = "held"; go("/a"); await sleep(800); await wc.mainFrame.executeJavaScript("location.href = 'eskewapp://retry'; 1"); await sleep(800); says("after the link was refused"); let_(); await sleep(1200); says("the server answers now: did the load live?"); });
  await part("the message, its retry link with nothing loading", async () => { await onMsg(); mode = "ok"; await wc.mainFrame.executeJavaScript("location.href = 'eskewapp://retry'; 1"); await sleep(800); says("after"); });
  await part("the message, a script of the app while a try waits", async () => { await onMsg(); mode = "held"; go("/a"); await sleep(500); const t = Date.now(); const v = await Promise.race([wc.mainFrame.executeJavaScript("document.title"), sleep(3000).then(() => "no answer")]); console.log(`  the page's own script ran: ${v} after ${Date.now() - t} ms`); let_(); await sleep(1000); says("and the load lived"); });
  await part("the message, a try fails", async () => { await onMsg(); go("/a"); await sleep(1500); says("failed again"); });
  await part("the message, a try works, back", async () => { await onMsg(); mode = "ok"; go("/a"); await sleep(1200); says("there"); console.log("  history", wc.navigationHistory.getAllEntries().map((e) => short(e.url)).join(" | ")); wc.navigationHistory.goBack(); says("right after goBack"); await sleep(1200); says("after goBack"); });
  await part("the message crashes", async () => { await onMsg(); wc.forcefullyCrashRenderer(); await sleep(1500); says("crashed"); mode = "held"; go("/a"); await sleep(500); says("a load waits"); wc.stop(); await sleep(500); says("stopped"); });
  await part("a try waits behind the message, and the message is loaded again (too slow)", async () => { await onMsg(); mode = "held"; go("/a"); await sleep(500); msg(); says("right after loadFile"); await sleep(1500); says("there"); });
  await part("the message, a load of a download", async () => { await onMsg(); mode = "ok"; });
  app.exit(0);
}).catch((e) => { console.log("STOPPED", e); app.exit(1); });
