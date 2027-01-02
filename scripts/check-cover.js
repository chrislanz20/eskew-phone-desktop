// Run: npm run check:cover [-- --seed 7] [-- --days 4000] [-- --dist <a folder with other compiled rules>]
// The app's real window code (dist/one-shell.js) on stand-in pages and a made-up clock.
// Somebody types, or changes a switch that only the page's own "leave?" warning knows
// about, at any moment, before, during and after every step, on the phone, on
// Cases and on second windows, while they quit, restart, reset, sign out, reload, open
// other cases and close windows, and pages hang, load slowly, fail and crash, and calls
// come in. After EVERY step:
//   K  no typed word is ever gone unless the person was shown that page's unsaved
//      question after typing it, and didn't say no to it
//   G  the app never ends over a call the person wasn't told about
//   P  a call takes the cover off the phone at once, and the app stays
//   B  a cover always starts its own page, which has "Go back" within 5 seconds; and
//      pressed, it gives the page back; and it lies on its page, never under it
//   O  while everything that would end is covered, nothing new opens or loads: no Cases,
//      no second window, no link; and once the question is answered and the app stays, Cases comes
//   C  a live call is never dropped by a page that loads again
//   E  an end the app made itself is no crash: only two real ones within 30 seconds close a window
//   M  a page that crashed is mended once nothing is about to end, every window of them
//   A  a button of the phone bar counts only for the call it was drawn for, and nothing on that bar
//      sends the phone page anywhere while all is covered
//   D  what a person presses while all is covered does nothing, then or later
//   H  while Cases isn't shown (signed out), nothing a case page does reaches the person: no window
//      (asked for then, or a moment before), no notice or question, no link, no download, no box, no
//      sound, and no page records; what was open comes back with the next sign-in, late windows too. Nor what it left on
//      the screen: its right-click menu is closed and a press in it does nothing, and its own question,
//      Print and file picker are nobody's to answer
//   S  somebody who only ever says yes gets there
//   W  the bar says what is true: ringing, on a call, offline, loading, "isn't saved", "not responding", each for
//      exactly as long as it is so, whatever becomes of the page it is about
//   Y  a page or a cover that starts loading never keeps the keyboard it took from where the person is typing
//   N  a no leaves the keyboard in the window and on the page where they had it when they were asked, while that page is on the screen (V)
//   V  the page with the keyboard is on the screen: by where the pages lie, whatever the app thinks, and at every tick
//   T  "Cases didn't load" is never a dead end: Cases, that page or a load with an end to it is always there, Try
//      again always tries and never stops a try, its words are true, Back goes somewhere, and once the internet is
//      back so is Cases
// A hundred and forty days are written out: the orders the reviews found, and what a sweep for more like them did. Then every
// command in src/commands.ts is pressed under every cover there is.
"use strict";
const path = require("path"), Module = require("module"), { EventEmitter } = require("events");
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : d; };
const NO_TABLE = !require("fs").existsSync(path.join(path.resolve(arg("dist", path.join(__dirname, "..", "dist"))), "commands.js"));
let finished = false; process.on("exit", () => { if (!finished) { console.log("BROKEN it stopped before the end"); process.exitCode = 1; } }); // a day that waits for ever ends node, and node says 0
const DIST = path.resolve(arg("dist", path.join(__dirname, "..", "dist"))), DAYS = +arg("days", 4000), FIRST = +arg("seed", 1), STEPS = 45;

// ---- a clock of our own ------------------------------------------------------
const soon = setImmediate, T = { now: 1e9, n: 0, list: new Map() };
Date.now = () => T.now;
global.setTimeout = (f, ms = 0) => { const id = { n: ++T.n, ref() {}, unref() {} }; T.list.set(id, { at: T.now + ms, n: T.n, f }); return id; };
global.clearTimeout = global.clearInterval = (id) => void T.list.delete(id);
global.setInterval = (f, ms) => { const id = { n: ++T.n }; const go = () => { T.list.set(id, { at: T.now + ms, n: ++T.n, f: () => { go(); f(); } }); }; go(); return id; };
const quiet = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => soon(r)); };
async function pass(ms) {
  await quiet(); day?.wasNo(); day?.keysSeen();
  const end = T.now + ms;
  for (;;) {
    let next = null;
    for (const [id, t] of T.list) if (t.at <= end && (!next || t.at < next[1].at || (t.at === next[1].at && t.n < next[1].n))) next = [id, t];
    if (!next) break;
    T.now = Math.max(T.now, next[1].at); T.list.delete(next[0]); next[1].f(); await quiet(); day?.keysSeen();
  }
  T.now = end; await quiet();
}

// ---- stand-ins for Electron ----------------------------------------------------
let day = null, focused = null, focusedWindow = null;
class Contents extends EventEmitter {
  constructor(prefs = {}) {
    super(); this.setMaxListeners(0);
    this.on("unresponsive", () => (this.told = true)); this.on("responsive", () => (this.told = false)); // Electron says both
    this.ipc = new EventEmitter(); this.url = ""; this.words = []; this.times = this.presses = 0; this.loading = false; this.pictures = false; this.hung = false; this.waiting = []; this.nav = 0; this.guard = false;
    this.leaves = prefs.focusOnNavigation === false; this.cover = /shell-preload/.test(prefs.preload || "") && !!prefs.sandbox; this.loads = 0;
    this.session = { setPreloads() {} }; this.zoomLevel = 0;
    this.list = []; this.at = -1; // where it has been, as Electron keeps it: an address that failed is in it too
    this.navigationHistory = { canGoBack: () => this.at > 0, canGoForward: () => this.at < this.list.length - 1, length: () => this.list.length, getActiveIndex: () => this.at, getEntryAtIndex: (i) => this.list[i], goBack: () => this.travels(-1), goForward: () => this.travels(1),
      removeEntryAtIndex: (i) => { if (i === this.at || !this.list[i]) return false; this.list.splice(i, 1); if (i < this.at) this.at--; return true; } };
    // What Electron answers (measured on Windows, Dec 30): the page that is there, while another one loads and after stop(); the
    // address that failed, once it failed; of a page that crashed nothing, and "" as soon as it loads again.
    this.mainFrame = { get url() { const c = this.of; if (c.crashed && !c.again) throw new Error("Render frame was disposed before WebFrameMain could be accessed"); return c.crashed ? "" : c.getURL(); }, of: this, executeJavaScript: (js) => (/window\.open/.test(js) ? this.mainScript(js) : new Promise((r) => this.whenAwake(() => r(/hasChildNodes/.test(js) && !this.mainFrame.url && !this.written)))) };
  }
  setAudioMuted(on) { this.muted = on; }
  /** Something a person can work on: a page of the case site, or a window another page wrote into, which has no address (seen on Windows). */
  get holds() { return this.url.startsWith("https:") || !!this.written; }
  /** A voice note. The app gives the microphone (one-shell.ts), and the page says when it let go of it (cases-preload.ts). */
  records(itself = true) { if (this === day.phone || this.gone || this.crashed || this.hung || !this.url.startsWith("https:") || (day.shell.may && !day.shell.may("case-permission"))) return; seen.recorded++; this.listening = true; day.shell.micGiven?.(this, itself); }
  stopsRecording() { if (!this.listening || this.hung) return; this.listening = false; day.shell.micOver?.(this); }
  /** Every Cases window shares one process: a question or Print open in one of them holds them all up. */
  get hung() { return this.stuck || (!this.cover && !!day?.holds(this)); } set hung(on) { this.stuck = on; }
  executeJavaScript() { return new Promise((r) => this.whenAwake(() => r(`the words on ${day.name(this)}`))); } // edit-menu.ts reads what is under the mouse
  copy() { day.copied++; } cut() { this.changed(); day.copied++; } selectAll() {} paste() { this.changed(); }
  /** Cut or Paste in its right-click menu: words of this person, like typing. (The app's own message page has no box.) */
  changed() { if (this.cover || this.gone || this.crashed || !this.holds) return; if (day.covered(this)) day.failed = new Broken("D", `pasted on ${day.name(this)} under its cover`); this.words.push({ id: `pasted ${++day.word}`, shown: new Set() }); this.times++; this.presses++; }
  isDestroyed() { return !!this.gone; } isCrashed() { return !!this.crashed && !this.again; } isFocused() { return focused === this; }
  isLoadingMainFrame() { return this.loading; } isLoading() { return this.loading; }
  getURL() { return this.url.startsWith("chrome-error:") && this.list[this.at] ? this.list[this.at].url : this.url; }
  /** A page arrived, or failed. `to`: the place in the list it was on, for Back and Forward. */
  lands(url, to) { const i = to ? this.list.indexOf(to) : -1; if (i >= 0) this.at = i; else if (this.list[this.at]?.url !== url) { this.list.splice(this.at + 1, Infinity, { url }); this.at++; } }
  travels(by) { const to = this.list[this.at + by]; if (to) void this.goes(to.url, true, to); }
  /** The script of "Cases didn't load" itself (assets/cases-message.html), with the little of a browser it needs. */
  runsMessage() {
    const nav = this.nav, live = () => nav === this.nav && !this.gone && !this.crashed, on = { title: {}, words: {}, wait: {}, retry: { addEventListener: (_n, f) => (this.tries = f) } }, me = this; this.wait = on.wait;
    this.tries = () => void this.goes("eskewapp://retry", false); // up to 94fd43c it was a link
    const window = { dispatchEvent: (e) => { if (e.type === "eskew:try" && day.shell.casesTry?.(this, e.detail)) return false; return true; } }; // cases-preload.ts
    new Function("document", "location", "window", "CustomEvent", "setTimeout", "setInterval", MESSAGE)({ getElementById: (id) => on[id] }, { search: "?" + this.shows, set href(u) { void me.goes(u, false); } }, window, class { constructor(type, o) { Object.assign(this, { type }, o); } },
      (f, ms) => setTimeout(() => live() && f(), ms), (f, ms) => { const id = setInterval(() => (live() ? f() : clearInterval(id)), ms); });
  }
  getUserAgent() { return "test"; } setUserAgent() {} setWindowOpenHandler(f) { this.opens = f; } insertCSS() { return Promise.resolve(); }
  focus() { if (this.gone || focused === this) return; focused = this; this.emit("focus"); }
  /** The page that arrives gets the keyboard, seen or not, if its window is in front (measured on a Mac and on Windows,
      Dec 31; Electron's ReadyToCommitNavigation). A view with focusOnNavigation: false is left out. */
  takesKeys() {
    const w = focusedWindow; if (this.leaves || !day || this.gone || !w || w.gone || focused === this || !(w.webContents === this || w.contentView.children.some((v) => v.webContents === this))) return;
    const pageOf = (c) => (!c?.cover ? c : day.pages().find((p) => day.coverOf(p) === c)), had = focused, from = pageOf(had), to = pageOf(this), meant = day.shell?.lastFocused === "phone" ? day.phone : day.cases;
    seen.tookKeys++; this.focus();
    if (focused === this && had && !had.gone && from && from !== to && w === day.win && day.windowOf(from) === w && to !== meant && (from !== day.phone || day.shell.isPhoneOnScreen())) // nobody types on a phone panel that is closed
      day.failed = new Broken("Y", `${this.cover ? "the cover on " : ""}${day.name(to)} starts loading, and the keyboard is gone from ${day.name(from)}`);
  }
  whenAwake(f) { if (this.hung) this.waiting.push(f); else f(); }
  /** What typing-preload.ts answers: nothing about pictures still coming. */
  send(channel, ...a) {
    if (this.gone || this.crashed) return;
    if (channel === "shell:state" && this.card && a[0] && a[0].n !== this.shown) return void setTimeout(() => !this.gone && !this.crashed && day.shell.press("text-drawn", (this.shown = a[0].n)), day.r() * 40); // note.html
    if (channel === "shell:state") return this === day.win.webContents ? day.sees(a[0]) : undefined; // the top of the panel and the card of a text get their own
    if (channel === "bar:ask") return day.askedOfThePhone(a[0]);
    if (channel === "cases:calls-to-file") return this.whenAwake(() => (day.shell.mayFile ? day.shell.mayFile() : !day.shell.may || day.shell.may("calls-to-file")) && this.clicked()); // cases-preload.ts
    if (!this.url) return; // a window still waiting for its page has nobody in it to answer (seen on Windows), nor has one another page wrote into (Electron 45, measured Dec 31)
    if (channel !== "typing:look") return;
    const nav = this.nav;
    setTimeout(() => this.whenAwake(() => nav === this.nav && !this.gone && this.ipc.emit(a[0], {}, this.answer(a.length < 2 || a[1]))), day.r() * 40);
  }
  /** The app itself pressed something on this page. */
  clicked() { this.clicks = (this.clicks || 0) + 1; if (day.covered(this)) day.failed = new Broken("D", `Calls to file clicked on ${day.name(this)} under its cover`); }
  replaceMisspelling() { this.changed(); }
  /** `page`: its own warning is asked too. Only that one knows a switch, and it says yes for a live call. */
  answer(page) { const own = page && this.warns(); return this.words.some((w) => !w.press) || own ? `${this.nav} ${this.times}${own ? ` ${this.presses}` : ""}` : ""; }
  warns() { return (this.guard && this.words.length > 0) || (this === day.phone && !!day.call); }
  mainScript(js) { const u = /window\.open\((".*?")/.exec(js); if (u && this.opens(({ url: JSON.parse(u[1]) })).action === "allow") day.second(true); return Promise.resolve(); }
  /** The same for the older way (df408b8): Electron holds it until the last picture is in. */
  executeJavaScriptInIsolatedWorld(_w, [{ code }]) {
    if (!/marks/.test(code)) return Promise.resolve();
    return new Promise((r) => { const go = () => (this.pictures ? (this.whenLoaded ??= []).push(go) : this.whenAwake(() => r([...this.words.map((w) => w.id), ...(this.guard && this.words.length && /if \(true\)/.test(code) ? ["asks"] : [])]))); go(); });
  }
  loadFile(file, o = {}) { this.loads++; this.drawn = /panel\.html|note\.html/.test(file); this.card = /note\.html/.test(file); this.shown = null; this.shows = o.search; if (this.cover) { this.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false, url: "file://" + file }); setTimeout(() => this.takesKeys(), 1); return Promise.resolve(); } if (o.search === "stopped") day.saysStopped(); return this.goes("file://" + file, true); }
  loadURL(url) { return this.goes(url, true); }
  reload() { const at = this.getURL(); return this.goes(this === day.phone && at.startsWith("file:") ? PHONE + "/calls" : at, true); } reloadIgnoringCache() { return this.reload(); }
  /** One trip, as the browser engine makes it. */
  goes(url, byApp, to) {
    if (!byApp) { let no = false; this.emit("will-navigate", { url, preventDefault: () => (no = true) }); if (no) { if (this.trip?.sent && this.trip.byApp) { this.trip = null; this.loading = false; this.stopped(); } return Promise.resolve(); } } // refused, and still what was on its way is off (measured on Windows)
    if (!url.startsWith("file:") && day.lock() && day.locked.has(this)) day.failed = new Broken("O", `${day.name(this)} loads ${url} while everything is covered`);
    const inCall = this === day.phone && !!day.call; // Reload pressed in a call is today's own: only the page's warning asks
    const mine = (this.trip = { byApp, url }), go = () => {
      if (this.trip !== mine || this.gone) return;
      if (this.warns() && !this.hung) { let ok = false; this.emit("will-prevent-unload", { preventDefault: () => (ok = true) }); if (!ok) { this.trip = null; return; } }
      if (inCall && (this.hung || !day.call)) { day.call = null; day.untold = true; /* it couldn't say so: the app is told by the next page */ this.asToday = true; } // a page that hangs has no warning
      if (!byApp || to) this.leftByPage = this.words.slice(); // a link on the page itself, as in any browser
      const dead = this.isCrashed(); this.loading = mine.sent = true; this.again = !!this.crashed; // the one before is off without a word
      if (dead) this.takesKeys(); // then it takes it first
      this.emit("did-start-loading"); this.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false, url });
      const file = url.startsWith("file:"), how = file ? 0.5 : day.online ? 0.9 : day.offline ? 0.25 : this.crashed ? 0.5 : day.r();
      if ((day.neverArrives && !file) || how < 0.1) return; // the app's own page is on the disk: it always comes // the site never answers
      setTimeout(() => {
        if (this.trip !== mine || this.gone) return;
        if (how < 0.2) { this.loading = false; this.trip = null; this.emit("did-fail-load", {}, -3, "", url, true); return this.stopped(); } // it was a download
        if (how < 0.27) { const mark = this.listening || this.marked; this.replaced(); this.marked = mark; this.lands(url, to); this.url = "chrome-error://x"; // the error page can't say that it let go of the microphone: it is still taken for recording
          this.crashed = false; this.loading = false; this.trip = null; this.emit("did-fail-load", {}, -105, "", url, true); return this.stopped(); }
        this.takesKeys(); this.replaced(); this.lands(url, to); this.url = url; this.crashed = false; this.trip = null; this.loading = this.pictures = true; this.emit("did-navigate", {}, url); if (url.includes("cases-message")) this.runsMessage();
        this.emit("dom-ready");
        setTimeout(() => { if (this.trip || this.gone) return; this.loading = this.pictures = false; (this.whenLoaded || []).splice(0).forEach((f) => f()); this.stopped(); }, day.r() < 0.4 ? 20000 : 50);
      }, file ? 20 : day.slow());
    };
    setTimeout(go, byApp && this.hung ? 1000 : 5);
    return Promise.resolve();
  }
  stop() { if (this.trip) { this.trip = null; this.loading = false; } this.stopped(); }
  stopped() { this.emit("did-stop-loading"); }
  /** Everything on the page is gone. */
  replaced(own) { own ||= this.asToday; if (this === day.phone && day.call && !own) throw (day.failed = new Broken("C", "the phone page is loaded again and the call is gone")); const by = this.leftByPage || []; this.leftByPage = null; this.asToday = false; if (!own) day.lost(this, this.words.filter((w) => !by.includes(w))); this.words = []; this.written = false; if (this.listening && !day.shell.casesShown) seen.cutOff++; this.listening = this.marked = false; this.times = this.presses = 0; this.nav++; this.hung = false; this.waiting = []; }
  /** A Cases window that a script opened shares the process: ending it ends them all. A link's has its own (`apart`). */
  forcefullyCrashRenderer() { if (this === day.phone || this.cover) return this.dies(); if (!this.hung && (day.shell.casesShown || !(day.locksOne() || day.pages().some((p) => (p.listening || p.marked) && p.apart === this.apart)))) throw (day.failed = new Broken("R", "every Cases window is restarted, and Cases was answering again")); seen.killed++; for (const p of day.pages()) if (p !== day.phone && !p.crashed && p.apart === this.apart) p.dies(false, true); }
  getOSProcessId() { return this.gone || this.crashed ? 0 : this === day.phone ? 1 : this.cover ? 2 : this.apart ? 4 : 3; }
  endsOthers() { for (const w of day.children) if (w.from === this && !w.gone) w.destroy(); }
  dies(own, ours) { if (!ours) { if (T.now - this.realAt < 30000) day.doubled = true; this.realAt = T.now; } this.endsOthers(); day.boxLoses(this); this.replaced(own); this.crashed = true; this.again = false; this.trip = null; this.loading = this.pictures = false; this.emit("render-process-gone", {}, { reason: "crashed" }); }
  close() { if (this.gone) return; this.endsOthers(); day?.boxLoses(this); if (!this.cover && !day.over) day.lost(this, this.words); this.gone = true; if (focused === this) focused = null; }
}
class View extends EventEmitter {
  constructor(o = {}) { super(); this.children = []; this.b = { x: 0, y: 0, width: 0, height: 0 }; this.on_ = true; if (o.webPreferences) this.webContents = new Contents(o.webPreferences); }
  // A place that is given but is undefined is 0, the very bottom (measured on a Mac, Dec 30). Only no place at all is the top.
  addChildView(v, ...at) { this.children = this.children.filter((x) => x !== v); this.children.splice(at.length ? at[0] ?? 0 : this.children.length, 0, v); }
  removeChildView(v) { this.children = this.children.filter((x) => x !== v); }
  setBounds(b) { this.b = b; this.emit("bounds-changed"); } getBounds() { return this.b; }
  setVisible(on) { this.on_ = on; if (!on && focused === this.webContents) focused = null; } setBackgroundColor() {} setBorderRadius() {}
}
class Window extends EventEmitter {
  static all = [];
  constructor(prefs = {}) { super(); Window.all.push(this); this.up = prefs.show !== false; this.contentView = new View(); this.webContents = new Contents(prefs); this.webContents.cover = false; }
  static getFocusedWindow() { return focusedWindow; } static fromWebContents() { return null; }
  isDestroyed() { return !!this.gone; } isMinimized() { return false; } isVisible() { return this.up; } isFocused() { return focusedWindow === this; } isFullScreen() { return false; }
  isEnabled() { return !this.boxed && (day.box_?.on !== this || !!day.box_.second); } getContentBounds() { return { x: 0, y: 0, width: 1400, height: 900 }; } removeMenu() {} // boxed: a file picker or the print box locks it
  getContentSize() { return [1400, 900]; } setTitleBarOverlay() {} hide() { this.up = false; if (focusedWindow === this) { focused = null; this.toMain(); } } toMain() { focusedWindow = day.win; day.win.emit("focus"); } showInactive() { this.up = true; } show() { this.up = true; focusedWindow = this; } focus() { this.show(); if (this !== day.win) this.webContents.focus(); this.emit("focus"); } close() { let no = false; this.emit("close", { preventDefault: () => (no = true) }); if (!no) this.destroy(); }
  loadFile() { return Promise.resolve(); }
  destroy() { if (this.gone) return; this.gone = true; this.webContents.close(); if (focusedWindow === this) this.toMain(); this.emit("closed"); }
}
const nothing = { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {}, setPreloads() {}, webRequest: { onBeforeRequest() {}, onHeadersReceived() {} }, on() {} };
const electron = {
  app: { getVersion: () => "1", getPath: () => "/", isPackaged: false, on() {}, getName: () => "x", setPath() {} }, BrowserWindow: Window, WebContentsView: View, Notification: class { static isSupported() { return false; } },
  nativeTheme: { shouldUseHighContrastColors: true }, screen: { getCursorScreenPoint: () => ({ x: -9, y: -9 }) }, systemPreferences: { getAnimationSettings: () => ({ shouldRenderRichAnimation: false }) }, session: { fromPartition: () => nothing }, shell: { openExternal: () => { day.outside = (day.outside || 0) + 1; return Promise.resolve(); } }, Menu: { buildFromTemplate: (items) => ({ items, popup() { if (day.menu) day.menu.up = false; day.menu = Object.assign(this, { up: true, of: day.clickedOn }); }, closePopup() { this.up = false; } }) },
  clipboard: { writeText: async () => void day.copied++ }, webContents: { getFocusedWebContents: () => focused }, dialog: { showMessageBox: (win, o) => day.drawsQuestion(win, o) }, ipcMain: new EventEmitter(),
};
const load = Module._load;
Module._load = (name, ...a) => (name === "electron" ? electron : /[/\\]?logger$/.test(name) ? { log: { info() {}, warn() {}, error() {} } } : /chrome$/.test(name) ? { openInChrome() { day.outside = (day.outside || 0) + 1; } } : load(name, ...a));
const { OneShell } = require(path.join(DIST, "one-shell.js"));
const MESSAGE = /<script>([^]*)<\/script>/.exec(require("fs").readFileSync(path.join(DIST, "..", "assets", "cases-message.html"), "utf8"))[1];

// ---- a day ---------------------------------------------------------------------
class Broken extends Error { constructor(rule, why) { super(`${rule}: ${why}`); this.rule = rule; } }
const random = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const seen = { noes: 0, noesInASecond: 0, tookKeys: 0, ended: 0, replaced: 0, typed: 0, switched: 0, askedForWhileCovered: 0, keysOnACover: 0, asked: 0, askedTwice: 0, callStoppedIt: 0, wentBack: 0, yesInARow: 0, pressedUnderACover: 0, lifted: 0, killed: 0, cameBack: 0, unseenSteps: 0, windowsWhileUnseen: 0, windowsFromAFrozenPage: 0, menus: 0, picked: 0, pickedUnseen: 0, boxes: 0, boxesCutOff: 0, answered: 0, recorded: 0, cutOff: 0, messages: 0, triesPressed: 0, wentBackOnIt: 0, backToCases: 0 };
const CASES = "https://eskew-os.vercel.app", PHONE = "https://eskewphone.info";

class Day {
  constructor(seed) { this.r = random(seed); this.trail = []; this.call = null; this.calls = 0; this.word = 0; Window.all = []; this.approved = false; this.box = null; this.children = []; this.copied = 0; this.menu = this.box_ = null; T.list.clear(); }
  slow() { const x = this.r(); return x < 0.5 ? 60 : x < 0.8 ? 3000 : 12000; }
  one(list) { return list[Math.floor(this.r() * list.length)]; }
  async open(off) {
    this.win = focusedWindow = new Window({});
    this.shell = new OneShell(this.win, {
      isCallActive: () => this.call !== null, phoneCall: () => (this.call ? (this.call.answered ? "call" : "ringing") : null), retryPhone: () => { this.phone.reload(); }, callNow: () => (this.call ? this.call.moves : null), closing: () => this.approved, dial: () => { this.dials = (this.dials || 0) + 1; }, showWindow: () => { this.before = this.keys(); this.win.focus(); }, bringToFront() {}, installUpdate: () => this.end("Restart now"),
      stay: () => { this.approved = false; this.leaving = null; },
      used: () => { if (this.approved && !this.goingDown) { this.approved = false; this.leaving = null; } },
      askInBox: (text) => new Promise((r) => { this.box = r; this.asks(text, "box"); }),
    });
    const press = this.shell.press.bind(this.shell); this.shell.press = (id, n) => { this.front(this.win); if (id !== "no") this.before = null; press(id, n); }; // the bar is in the main window: a click there brings it to the front
    this.phone = this.shell.phone.webContents; this.phone.url = PHONE + "/calls"; this.phone.nav = 1;
    this.phone.guard = this.r() < 0.6;
    this.phone.on("will-prevent-unload", (e) => this.shell.phoneMayGo && e.preventDefault()); // main.ts; else today's box about the call, and they stay
    // main.ts: a phone page that crashed, or that another one replaced, has no call any more. (Up to d2ac74d it cleared its own flag at a crash, and told the bar nothing.)
    const gone = () => { this.call = null; this.untold = false; this.shell.callChanged?.(); };
    this.phone.on("render-process-gone", gone); if (this.shell.callChanged) this.phone.on("did-navigate", gone);
    this.phone.on("did-fail-load", (_e, code) => { if (code === -3) return; this.shell.setPhoneStatus?.("offline");
      setTimeout(() => { const p = this.phone; if (p.trip || p.gone || !p.url.startsWith("chrome-error:")) return; p.url = "file:///connection-error.html"; p.emit("did-navigate", {}, p.url); }, 20); }); // main.ts puts its own page there
    if (!off) { this.shell.showCases("show"); this.found(); this.arrives(); } if (this.r() < 0.7) this.shell.setPanel("open");
    if (!off && this.r() < 0.6) this.second();
    await pass(100); this.trail = [];
  }
  /** The case page there is now, if any. */
  found() {
    this.casesView = this.win.contentView.children.find((v) => v !== this.shell.phone && !v.webContents.cover); const c = this.casesView?.webContents;
    if (c === this.cases) return; this.cases = c; if (c) c.guard = this.r() < 0.6;
  }
  /** The first case page, without the waiting. */
  arrives() { const c = this.cases; c.trip = null; c.lands(CASES + "/a"); c.url = CASES + "/a"; c.loading = false; c.emit("did-navigate", {}, c.url); c.stopped(); }
  /** `from`: the case page it is opened on. Electron ends it with that page, unless told it outlives it. */
  second(asked, from) { from ||= this.cases; const how = this.asksForWindow(from, asked); if (how) this.windowComes(from, how); }
  asksForWindow(from, asked) {
    if (!this.cases || this.cases.gone || from.hung || this.children.filter((w) => !w.gone).length > 2) return; // a page that hangs asks for nothing
    const how = from.opens({ url: CASES + "/second" }); if (asked || how.action === "allow") return how;
  }
  /** Electron makes the window after the page's process has answered: a moment later than it was allowed. */
  windowComes(from, how) {
    const w = new Window(how.overrideBrowserWindowOptions); w.webContents.url = CASES + "/second"; w.webContents.lands(CASES + "/second"); w.webContents.nav = 1; w.webContents.guard = this.r() < 0.6; if (this.r() < 0.15) { w.webContents.url = ""; w.webContents.written = true; seen.written = (seen.written || 0) + 1; }
    if (this.away(from)) seen.windowsWhileUnseen++;
    if (from.stuck) { w.webContents.hung = true; seen.windowsFromAFrozenPage++; } // the same process
    w.from = how.outlivesOpener ? null : from; this.children.push(w); from.emit("did-create-window", w); if (w.gone || !w.up) return; focusedWindow = w; w.webContents.focus(); w.emit("focus");
  }
  // ---- what a page leaves on the screen
  /** The right mouse button: the menu comes up once the page has said what is under it. */
  rightClick(p, params = {}) {
    if (this.away(p) || this.covered(p) || p.gone || p.crashed || !p.holds || this.windowOf(p).isEnabled() === false || T.now - (this.clickedAt ?? 0) < 200) return; this.finds_(p);
    this.before = null; this.front(this.windowOf(p)); p.focus(); p.emit("input-event", {}, { type: "mouseDown" }); this.clickedOn = p; this.clickedAt = T.now; seen.menus++;
    p.emit("context-menu", {}, { editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }, selectionText: "", isEditable: false, misspelledWord: "", dictionarySuggestions: [], linkURL: "", x: 1, y: 1, ...params });
  }
  /** One item of it, as Electron presses it. Closed by the app, a press may still be on its way: signed out, that does nothing. */
  pick(which) {
    const m = this.menu; if (!m || !(m.up || this.away(m.of))) return; const all = m.items.filter((i) => i.type !== "separator" && i.enabled !== false), i = which === undefined ? this.one(all) : all[which]; if (!i) return;
    const now = () => JSON.stringify([this.copied, this.outside, this.dials, this.pages().map((p) => [p.words.length, p.clicks])]), was = now(), unseen = this.away(m.of);
    m.up = false; seen.picked++; if (i.role && !i.click) focused?.[i.role]?.(); else i.click();
    if (unseen) { seen.pickedUnseen++; if (now() !== was) this.failed = new Broken("H", `"${i.label}" in the menu of somebody who signed out still works`); }
  }
  /** A page's own question or Print asks the app first; Print in the PDF viewer and a file picker don't. It is up `late` ms later. */
  opensBox(p, kind, late = 0) {
    if (!p || p === this.phone || p.gone || p.crashed || p.hung || this.box_ || !p.holds) return;
    if (/^(viewer|picker)$/.test(kind) && (this.away(p) || this.covered(p))) return; // those take a click on the page
    if (kind === "question" && this.shell.pageAsks) { // the app draws it, and answers the page itself
      const b = (this.box_ = { p, kind, nav: p.nav, on: null, late }), wakes = () => this.pages().forEach((x) => this.letsGo(x));
      return this.shell.pageAsks(p, true, "Delete it?", (yes) => { if (this.box_ === b) this.box_ = null; seen.answered++; if (yes && this.away(p)) this.failed = new Broken("H", "the question of somebody who signed out was answered with OK"); wakes(); });
    }
    if (/^(question|print)$/.test(kind) && this.shell.may && !(this.shell.mayBox ? this.shell.mayBox(p) : this.shell.may("case-box"))) return;
    const b = (this.box_ = { p, kind, nav: p.nav, on: null }), up = () => { if (this.box_ !== b) return; b.on = this.windowOf(p); seen.boxes++; };
    if (late) setTimeout(up, late); else up();
  }
  /** dialog.showMessageBox: on the screen a moment later; the app's own signal takes it away. */
  drawsQuestion(win, o) {
    const b = this.box_; b.second = !!win.boxed; return new Promise((r) => { // the box that locked the window first is the one that unlocks it
      const up = () => { if (this.box_ !== b || o.signal.aborted) return; b.on = win; seen.boxes++; }; b.press = () => r({ response: 0 });
      o.signal.addEventListener("abort", () => { if (this.box_ === b) this.box_ = null; r({ response: o.cancelId }); }); if (b.late) setTimeout(up, b.late); else up(); });
  }
  holds(p) { const b = this.box_; return !!b && b.kind !== "picker" && !b.dead && p !== this.phone && this.pages().includes(p); }
  locksOne() { return this.win.boxed || !!this.box_; }
  /** Its page is gone. The browser engine takes its question away; Print and the picker stay until somebody shuts them. */
  boxLoses(p) { const b = this.box_; if (!b || b.p !== p) return; b.dead = true; setTimeout(() => this.pages().forEach((x) => x !== p && this.letsGo(x)), 5); if (!this.shell.casesShown) seen.boxesCutOff++;
    if (b.kind === "question" && b.on && !b.press) p.deaf = true; // Electron 33 takes it away and never answers it: no page in there takes a click or a key again (measured on Windows)
    if (b.kind === "question" || !b.on || b.on.webContents === p) this.box_ = null; }
  /** OK, Print or Open is pressed in it. */
  boxPress() {
    const b = this.box_; if (!b?.on) return; if (b.press) return b.press(); this.box_ = null; if (b.dead) return;
    if (this.away(b.p)) return void (this.failed = new Broken("H", `the ${b.kind} of somebody who signed out was answered, and their page did it`));
    this.shell.boxOver?.(b.p); this.pages().forEach((p) => this.letsGo(p));
  }
  /** Signed out: the case pages are still there, and nobody sees them. */
  away(p) { return p !== this.phone && !this.shell.casesShown; }
  hidden() {
    if (this.shell.casesShown) { if (this.pages().some((p) => p.deaf)) throw new Broken("B", "a case page is there and takes no click and no key any more"); if (this.children.some((w) => !w.gone && !w.up)) throw new Broken("H", "a Cases window never came back"); return; }
    if (this.cases) seen.unseenSteps++;
    if (this.children.some((w) => !w.gone && w.up)) throw new Broken("H", "a Cases window is on the screen, and nobody is signed in");
    if (this.pages().some((p) => this.away(p) && !p.muted)) throw new Broken("H", "a case page can still be heard");
    const ear = this.pages().find((p) => this.away(p) && p.listening); if (ear) throw new Broken("H", `signed out, and ${this.name(ear)} is still recording`);
    if (this.menu?.up && this.away(this.menu.of)) throw new Broken("H", "the right-click menu of a case page is still up");
    if (this.box_?.on && !this.box_.dead) throw new Broken("H", `the ${this.box_.kind} of a case page is still open, and the page still listens to it`);
    if (/Cases|That page|That number|^Saved/.test(this.notice?.text || "")) throw new Broken("H", `signed out, and the bar says: ${this.notice.text}`);
  }
  pages() { return [this.phone, ...(this.cases ? [this.cases] : []), ...this.children.filter((w) => !w.gone).map((w) => w.webContents)].filter((p) => !p.gone); }
  windowOf(p) { if (p === this.phone && this.shell.lifted) return this.shell.lifted; return this.children.find((w) => w.webContents === p) || this.win; }
  /** Is anything lying over it? */
  covered(p) {
    const w = this.windowOf(p), all = w.contentView.children, own = all.findIndex((v) => v.webContents === p);
    const b = own < 0 ? { x: 0, y: 0, width: 1400, height: 900 } : all[own].b;
    return this.coversOn(all, own).some((v) => v.b.x <= b.x && v.b.y <= b.y && v.b.x + v.b.width >= b.x + b.width && v.b.y + v.b.height >= b.y + b.height);
  }
  /** The covers right above that page and under the next one: with the phone full size, a cover of its own lies over Cases too, and isn't Cases' own. */
  coversOn(all, own) { const next = all.findIndex((v, i) => i > own && !v.webContents.cover); return all.slice(own + 1, next < 0 ? undefined : next).filter((v) => v.on_ && v.webContents.cover && !v.webContents.drawn); }
  coverOf(p) { const all = this.windowOf(p).contentView.children; return this.coversOn(all, all.findIndex((v) => v.webContents === p))[0]?.webContents; }

  /** Click on it, then type a word: what gets there, gets there. */
  type(p) {
    if (this.away(p)) return; this.finds_(p);
    this.front(this.windowOf(p)); this.before = null; if (!this.covered(p) && !this.away(p) && !p.gone && !p.crashed) p.emit("input-event", {}, { type: "mouseDown" });
    if (!this.covered(p)) focused === p ? p.emit("focus") : p.focus(); // a click on a cover never reaches it
    this.key(p);
  }
  /** Keys go where the keyboard is; the page may have taken it for itself. */
  key(p) {
    if (this.away(p) || focused !== p || p.gone || p.crashed || !p.holds) { seen.keysOnACover++; return; }
    let no = false; p.emit("before-input-event", { preventDefault: () => (no = true) }, {}); if (no) { seen.keysOnACover++; return; }
    p.emit("input-event", {}, { type: "keyDown" });
    seen.typed++;
    p.words.push({ id: `word ${++this.word}`, shown: new Set() }); p.times++; p.presses++;
    if (!p.hung) this.shell.typing?.(p);
  }
  /** A switch pressed with the mouse: nothing is typed, only the page itself knows. */
  flip(p) {
    if (this.away(p) || !p.guard || this.covered(p) || p.gone || p.crashed || p.hung || !p.holds) return; this.finds_(p);
    this.before = null; this.front(this.windowOf(p)); p.focus(); p.emit("input-event", {}, { type: "mouseDown" });
    seen.switched++; p.presses++; p.words.push({ id: `switch ${++this.word}`, press: true, shown: new Set() });
  }
  name(p) { return p === this.phone ? "the phone" : p === this.cases ? "Cases" : "the second window"; }
  lost(p, words) { const w = words.find((x) => !x.shown.size); if (w) throw this.failed = new Broken("K", `${w.id} on ${this.name(p)} is gone, and nobody asked about it`); if (words.length) seen.replaced++; }

  // ---- what the person sees and presses
  /** The window they are in and the page there with the keyboard (its cover counts as the page). */
  keys() { const f = focused, p = !f?.cover ? f : this.pages().find((x) => this.coverOf(x) === f); return { w: focusedWindow, as: `${this.shell.casesShown} ${!!this.shell.lifted}`, p: this.pages().includes(p) && !this.away(p) && this.windowOf(p) === focusedWindow && (p !== this.phone || this.shell.isPhoneOnScreen()) ? p : null }; }
  /** Is any of it on the screen? Cases lies under the phone panel, and a closed panel lies beside the window. */
  shows(p) {
    const w = this.windowOf(p), all = w.contentView.children, i = all.findIndex((v) => v.webContents === p), a = all[i]?.b; if (i < 0) return w.up;
    return w.up && all[i].on_ && a.width > 0 && a.x < w.getContentSize()[0] && !all.slice(i + 1).some((v) => v.on_ && this.pages().includes(v.webContents) && v.b.x <= a.x && v.b.x + v.b.width >= a.x + a.width);
  }
  /** Rule V. (In a window that isn't in front nobody types: it is asked again as it comes to the front.) */
  keysSeen() {
    if (this.over || this.failed) return; const f = focused, p = !f?.cover ? f : this.pages().find((x) => this.coverOf(x) === f);
    if (this.pages().includes(p) && !p.gone && focusedWindow === this.windowOf(p) && !this.shows(p)) this.failed = new Broken("V", `the keyboard is on ${this.name(p)}, and that is not on the screen (panel ${this.shell.panel}, after ${this.trail.at(-1)})`);
  }
  /** A click brings its window to the front, and the window says so. */
  front(w) { if (focusedWindow === w) return; focusedWindow = w; w.emit("focus"); }
  /** Nobody clicks what they don't see: they open or narrow the phone first. */
  finds_(p) { if (!this.away(p) && !this.shows(p)) this.shell.setPanel("open"); }
  /** Rule N. Nothing they did themselves came in between. */
  wasNo() {
    const b = this.due, now = this.keys(); this.due = null; if (!b || this.over || b.w.gone || !b.w.up) return; seen.noes++; if (b.w !== this.win) seen.noesInASecond++;
    if (now.w !== b.w) throw new Broken("N", `they said no, and the keyboard is in ${now.w === this.win ? "the main window" : "the second window"}, not where they were`);
    if (b.as === now.as && b.p && !b.p.gone && !b.p.crashed && this.pages().includes(b.p) && !this.away(b.p) && this.shows(b.p) && now.p !== b.p) throw new Broken("N", `they said no, and the keyboard is ${now.p ? "on " + this.name(now.p) : "nowhere"}, not on ${this.name(b.p)}`);
  }
  saysStopped() { if (!this.doubled) this.failed = new Broken("E", "Cases stopped working, it says, and nothing crashed twice"); }
  sees(state) {
    const n = state.notice; this.notice = n; this.bar = state; if (/stopped working/.test(n?.text || "")) this.saysStopped();
    if (n?.tone === "ask" ? n.n === this.drawn : !this.drawn) return;
    if (this.drawn && !this.pressing) this.unsay(this.drawn); // taken away without an answer
    this.drawn = n?.tone === "ask" ? n.n : 0;
    if (this.drawn) this.asks(n.text, n.n);
  }
  /** `q`: which question it was. A no takes back only what that one showed. */
  unsay(q) { this.pages().forEach((p) => p.words.forEach((w) => w.shown.delete(q))); if (this.call?.told === q) this.call.told = false; }
  asks(text, q) {
    if (process.env.SAY) console.log(T.now - 1e9, "ASKS", text);
    seen.asked++; if (this.pressedYes) seen.askedTwice++;
    if (/on a call/.test(text) && this.call) this.call.told = q;
    if (!/typ|saved/i.test(text)) return;
    const about = /every Cases window/.test(text) ? this.pages().filter((p) => p !== this.phone) : /^Cases/.test(text) ? [this.cases].filter(Boolean) : /^The second/.test(text) ? this.pages().filter((p) => p !== this.phone && p !== this.cases) : /^Phone/.test(text) ? [this.phone] : this.pages();
    about.forEach((p) => p.words.forEach((w) => w.shown.add(q)));
  }
  /** Every page there is lies under a "Closing..." or "Signing out...": the app is asking them or already goes. */
  lock() {
    const all = this.pages().filter((p) => p !== this.phone || !this.call), kind = this.shell.going?.kind, end = kind && kind !== "leave" && !this.asking() && all.length && all.every((p) => /^(Closing|Signing)/.test(this.coverOf(p)?.shows || ""));
    this.locked = end ? new Set(all) : null; return !!end;
  }
  /** Somebody wants something new; while all is covered it must wait. */
  wants(what) {
    if (this.over) return;
    const was = this.lock(), had = this.pages().length; if (was) seen.askedForWhileCovered++;
    what(); this.found();
    if (was && this.lock() && this.pages().length > had) this.failed = new Broken("O", `${this.name(this.pages().at(-1))} opened while everything is covered`);
  }
  asking() { return this.box || this.notice?.tone === "ask"; }
  press(yes) {
    if (!this.asking()) return;
    this.pressedYes = yes;
    if (!yes) this.unsay(this.box ? "box" : this.notice.n);
    if (this.box) { const b = this.box; this.box = null; return b(yes); }
    if (!yes && !this.box) this.due = this.before; this.before = null;
    this.pressing = true; this.shell.press(yes ? "yes" : "no", this.notice.n); this.pressing = false;
  }
  forget() { this.pages().filter((p) => !this.covered(p)).forEach((p) => p.words.forEach((w) => w.shown.clear())); if (this.call) this.call.told = false; }

  /** `old`: how it was pressed before there was a gate (07d02be). */
  cmd(name, about, old) { if (this.shell.command) this.shell.command(name, about); else old(); }
  /** main.ts "eskew:before-sign-out". */
  pressSignOut() { return !this.shell.may || this.shell.may("sign-out") ? this.shell.okToSignOut() : Promise.resolve(false); }
  /** Sign out, the whole way. The yes reaches the phone page `stall` ms late: it hangs. preload.ts then asks whether that yes still stands. */
  async signsOut(stall = 0) {
    const nav = this.phone.nav, ok = await this.pressSignOut(); if (stall) await new Promise((r) => setTimeout(r, stall));
    if (!ok || this.over || nav !== this.phone.nav || this.phone.crashed || (this.shell.signOutStands && !this.shell.signOutStands())) return false;
    try { this.pages().slice(1).forEach((p) => this.lost(p, p.words)); } catch { return false; }
    this.shell.showCases("hide"); this.shell.signOutOver(); return true;
  }
  trayReload() { this.cmd("tray-reload", null, () => this.phone.reload()); }
  /** All that a press could have moved, on any page and off them. Where the keyboard is may change: a cover has it. */
  moved() {
    return JSON.stringify([this.dials, this.outside, this.shell.panel, this.win.contentView.children.length, this.children.length, this.notice?.n,
      ...[this.phone, this.cases, ...this.children.map((w) => w.webContents)].map((p) => p && [p.url, p.nav, p.trip ? 1 : 0, p.clicks, p.zoomLevel, !!p.gone, [...(p.waiting || [])].length])]);
  }
  /** Pressed while the app says all is covered: nothing moves, and what is being asked goes on. */
  pressedUnder(what, how) {
    if (!this.shell.locked) return how();
    const was = this.moved(), g = this.shell.going; how(); seen.pressedUnderACover++;
    if (this.moved() !== was || this.shell.going !== g) this.failed = new Broken("D", `${what} pressed while all is covered: ${was} -> ${this.moved()}${this.shell.going !== g ? ", and what was being asked is off" : ""}`);
  }

  // ---- ending the app, as main.ts does it
  end(yes, last) {
    this.pressedYes = false;
    void this.shell.okToEnd(yes, last).then((ok) => {
      if (!ok || this.over) return;
      const mine = (this.leaving = {}); this.approved = true;
      const go = () => {
        if (this.leaving !== mine || !this.approved) return;
        this.goingDown = this.over = true;
        try { this.pages().forEach((p) => this.lost(p, p.words)); } catch { return; }
        if (this.call && !this.call.told) this.failed = new Broken("G", "the app closed over a call nobody was told about");
        seen.ended++;
      };
      if (this.r() < 0.6) go(); else setTimeout(go, this.one([200, 3000])); // a Mac may need a moment
    }).catch((e) => (this.failed ??= e));
  }
  rings(answered) {
    if (!this.call && !answered) this.untold = false;
    const was = this.approved; this.before = null; // what rings is in the main window, and the keyboard stays there with it
    if (answered) { if (!this.call || this.call.answered) return; this.call = { ...this.call, answered: true, moves: ++this.calls, told: false }; }
    else { if (this.call) return; this.call = { answered: false, moves: ++this.calls, told: false }; this.shell.onRing(); }
    if (answered) this.shell.callChanged ? this.shell.callChanged() : this.shell.onRingOver();
    if (was) this.approved = false, this.leaving = null; // main.ts callMoved (df408b8)
    this.shell.callCameIn();
    if (was) this.forget();
    if (was) seen.callStoppedIt++;
    if (this.covered(this.phone)) this.failed = new Broken("P", "a call came in and the phone is still covered");
    if (this.approved) this.failed = new Broken("P", "a call came in and the app still goes");
  }
  /** Rule A, the phone bar: a call button counts only for the call it was drawn for, and nothing sends the page
      anywhere while it is covered. */
  askedOfThePhone(ask) {
    if (ask.call && ask.call !== this.line) this.failed = new Broken("A", `${ask.do} for the call ${ask.call}, and the call is ${this.line}`);
    if ((ask.do === "go" || ask.do === "thread") && this.shell.locked) this.failed = new Broken("A", `the page is sent to ${ask.to || ask.number} while all is covered`);
    if (ask.do !== "panel") seen.askedOfThePhone = (seen.askedOfThePhone || 0) + 1;
  }
  /** What the phone page says of itself now. */
  /** The page has said who is signed in (main.ts hands it on): without that nothing it says counts. */
  named() { this.shell.personIs?.("ana"); return true; }
  barSays() {
    this.named();
    this.line = this.call?.answered ? (this.line ||= `CA${++this.word}`) : null;
    this.shell.heardBar?.({ status: { text: "Available", more: "", tone: "ok" }, counts: { calls: 0, texts: 2, voicemail: 0, chat: 0 }, at: this.one(["calls", "texts", "voicemail", "chat", "more", "call"]), title: "x", asks: this.r() < 0.1, call: this.line && { id: this.line, name: "Pat Sample", seconds: 5 } }, this.phone.getURL());
  }
  steps() {
    const typed = this.one(this.pages()), child = this.children.find((w) => !w.gone), c = this.cases?.gone ? null : this.cases;
    return {
      type: () => this.type(typed), typeAgain: () => focused && this.pages().includes(focused) && this.key(focused),
      grab: () => { if (this.away(typed)) return; typed.focus(); this.key(typed); }, // a page that takes the keyboard for itself
      flip: () => this.flip(typed), flipAgain: () => this.flip(this.phone),
      casesOn: () => this.wants(() => { this.wantsCases = true; this.shell.showCases("show"); }),
      casesOff: () => { if (this.pages().some((p) => p !== this.phone && p.words.length)) return; this.wantsCases = false; this.shell.showCases("none"); this.found(); },
      save: () => { if (!typed.hung) typed.words = []; },
      quit: () => this.end("Close anyway", () => new Promise((r) => setTimeout(r, this.one([0, 700, 3000])))),
      restart: () => this.end("Restart now"), reset: () => this.end("Reset now", () => new Promise((r) => setTimeout(r, 400))),
      signOut: () => { void this.signsOut(this.one([0, 0, 0, 6000, 12000])).then((out) => { if (!out) return; this.pages().slice(1).forEach((p) => (p.words = [])); if (this.wantsCases !== false && this.r() < 0.6) this.shell.showCases("show"); }); },
      openLate: () => { const from = this.one(this.pages().filter((p) => p !== this.phone && !p.crashed && p.url.startsWith("https:"))), how = from && this.asksForWindow(from); if (how) setTimeout(() => this.over || from.gone || from.crashed || this.windowComes(from, how), this.one([5, 300, 3000])); }, // frozen meanwhile, it still comes: it was allowed before
      tryAgain: () => this.tryAgain(), barBack: () => this.steps_(-1), barForward: () => this.steps_(1), keyBack: () => this.steps_(-1, true), keyForward: () => this.steps_(1, true),
      goesOffline: () => { this.offline = true; }, isBack: () => { this.offline = false; },
      reload: () => { this.front(this.win); this.pressedUnder("the bar's Reload", () => this.shell.press("reload")); },
      trayReload: () => this.pressedUnder("the tray's Reload", () => this.trayReload()),
      callsToFile: () => this.pressedUnder("Calls to file", () => this.shell.press("calls-to-file")),
      reloadHere: () => { const fresh = this.r() < 0.5; this.pressedUnder("Reload", () => this.cmd(fresh ? "force-reload" : "reload", null, () => this.shell.reloadActive(fresh))); },
      openCase: () => { const to = `${CASES}/case-${++this.word}`; this.pressedUnder("Open case", () => this.cmd("open-case", to, () => void this.shell.openCase(to))); },
      link: () => this.wants(() => { // pressed the moment before the cover came down
        const p = this.one([c, child?.webContents].filter(Boolean)); if (!p || p.hung || p.crashed || !p.url.startsWith("https:") || (this.covered(p) && !this.lock())) return;
        const to = `${CASES}/link-${++this.word}`; this.shell.goingTo(p, to); p.goes(to, false); }),
      openSecond: () => this.wants(() => this.second(false, this.one(this.pages().filter((p) => p !== this.phone && !p.crashed && p.url.startsWith("https:"))))), closeSecond: () => { const up = this.children.filter((w) => !w.gone); if (up.length) this.one(up).close(); },
      hangs: () => { if (typed.hung) return; typed.hung = true; const nav = typed.nav; if (typed !== this.phone) setTimeout(() => typed.hung && nav === typed.nav && typed.emit("unresponsive"), 5000); },
      hangsAWhile: () => { // Cases stops answering, somebody presses Reload or Yes, and at some moment it comes back
        const c = this.cases; if (!c || c.gone || c.hung || c.crashed || !c.url.startsWith("https:")) return;
        const nav = c.nav; c.hung = true; c.emit("unresponsive"); let t = this.r() * 4000;
        setTimeout(() => { if (this.over || nav !== c.nav || c.gone) return; if (this.asking() && this.r() < 0.5) this.press(true); else this.steps().reload(); }, t);
        setTimeout(() => this.over || c.gone || nav !== c.nav || this.wake(c), t + this.r() * 4000); },
      wakes: () => this.wake(typed), crash: () => { if (typed !== this.phone) typed.dies(true); },
      crashAll: () => this.pages().forEach((p) => p !== this.phone && p.dies(true)),
      boxOpens: () => { this.win.boxed = true; }, boxCloses: () => { this.win.boxed = false; },
      rightClick: () => this.rightClick(typed, this.one([{}, { linkURL: "https://example.com/x" }, { selectionText: "some words" }, { isEditable: true, misspelledWord: "teh", dictionarySuggestions: ["the"] }])), pick: () => this.pick(),
      opensBox: () => this.opensBox(typed, this.one(["question", "print", "viewer", "picker"]), this.one([0, 0, 5, 40])), boxPress: () => this.boxPress(), records: () => typed.records(), stopsRecording: () => typed.stopsRecording(), shutsSmall: () => this.shell.lifted?.close(),
      ring: () => this.rings(false), answer: () => this.rings(true), hangUp: () => { const was = this.call; this.call = null; this.untold = false; this.shell.callChanged ? this.shell.callChanged() : was && this.shell.onCallActive(false); },
      yes: () => this.press(true), no: () => this.press(false),
      back: () => this.goBack(typed), panel: () => this.shell.press("phone"), wide: () => this.shell.press(this.shell.isWide() ? "narrow" : "wide"), barCrash: () => this.shell.ready(),
      barSays: () => this.barSays(), barQuiet: () => this.shell.heardBar?.(null), item: () => this.shell.press("item", this.one(["calls", "texts", "voicemail", "chat", "more", "nowhere"])), barKeys: () => this.cmd("bar-keys", null, () => {}),
      callButton: () => this.shell.press(`call-${this.one(["mute", "hold", "transfer", "notes", "end", "call", "answer"])}`, this.r() < 0.7 ? this.line : "CA0"),
      newText: () => this.named() && this.shell.newText?.({ name: "Pat Sample", words: "Running late", number: "+13175550100" }, this.phone.getURL()), textReply: () => this.shell.press(this.one(["text-reply", "text-later"]), this.r() < 0.8 ? this.shell.text?.page?.n : 0), blank: () => this.shell.press("blank"),
    };
  }
  /** What held a page up is gone: it does what waited, and Electron says that it answers again. */
  letsGo(p) { if (p === this.phone || p.hung || p.gone) return; p.waiting.splice(0).forEach((f) => f()); if (p.told) p.emit("responsive"); }
  wake(p) { if (!p.stuck) return; if (p === this.cases && this.shell.going?.page?.wc === p && !this.asking()) seen.cameBack++; p.hung = false; if (p.hung) return; p.waiting.splice(0).forEach((f) => f()); p.emit("responsive"); }
  goBack(p) {
    const cover = this.coverOf(p); if (!cover || !this.shell.goBackFrom) return;
    this.shell.goBackFrom(cover); seen.wentBack++;
    this.pages().forEach((x) => this.covered(x) || x.words.forEach((w) => w.shown.clear()));
    if (this.coverOf(p) === cover && !p.crashed) this.failed = new Broken("B", `"Go back" was pressed and ${this.name(p)} is still covered`);
  }
  /** What the bar says of the phone page and of Cases, against what is so. */
  honest() {
    if (this.over || !this.bar) return;
    this.found();
    const { phone, loading, notice: n } = this.bar, wrong = (what) => { throw new Broken("W", what); };
    const is = this.phone.crashed || !this.phone.url.startsWith(PHONE) ? "offline" : this.call ? (this.call.answered ? "call" : "ringing") : new URL(this.phone.url).pathname === "/login" ? "signin" : "ok";
    if (phone !== is && !this.untold && !(is === "signin" && phone === "ok")) wrong(`the button says "${phone}", and it is "${is}"`); // a sign-in page counts after a second and a half
    if (loading !== (!!this.shell.casesShown && !!this.cases?.loading)) wrong(`the loading line is ${loading ? "there, and nothing loads" : "gone, and Cases still loads"}`);
    if (/on a call/.test(n?.text) && !this.call && !this.untold) wrong(`"${n.text}" and there is no call`);
    if (/ has something that isn't saved/.test(n?.text) && this.shell.going?.page?.wc.crashed) wrong(`"${n.text}" and that page crashed`);
    if (/isn't answering/.test(n?.text) && !this.pages().some((p) => p.hung || p.written)) this.slowSince ??= T.now; else this.slowSince = null;
    if (this.slowSince !== null && T.now - this.slowSince > 200) wrong(`"${n.text}" and every page answers`);
    if (/not responding/.test(n?.text) && this.cases && !this.cases.hung) this.awakeSince ??= T.now; else this.awakeSince = null; // Electron says so a moment after what held it up is gone
    if (this.awakeSince !== null && T.now - this.awakeSince > 200) wrong(`"${n.text}" and it answers again`);
  }
  /** What somebody looking for Cases finds: Cases, "Cases didn't load", or neither. */
  finds() { const c = this.cases; return !c || c.gone ? "" : c.crashed ? "white" : c.url.startsWith("https:") ? "cases" : c.url.includes("cases-message") ? "message" : "white"; }
  /** "Cases didn't load" and everything on the way to it and from it. */
  neverStuck() {
    const c = this.cases, is = this.finds(), wrong = (what) => { throw new Broken("T", what); }, since = (key, on, ms, of) => { const was = this.when[key]; if (!on) return delete this.when[key], false; if (!was || was.of !== of) this.when[key] = { of, at: T.now }; return T.now - this.when[key].at > ms; };
    this.when ??= {};
    if (this.over || !is || this.met !== c) { this.when = {}; this.met = c; if (this.over || !is) return; }
    const still = !this.shell.locked && !c.hung;
    if (since("white", still && is === "white" && !c.trip, 1000)) wrong("a white page, and nothing loads");
    if (since("endless", still && is !== "cases" && !!c.trip, 27000, c.trip)) wrong("it loads without an end, and nobody says so");
    if (!c.trip && c.list.some((e, i) => (e.url === c.list[i + 1]?.url && !c.crashed) || (e.url.startsWith("file:") && i !== c.at))) wrong(`Back and Forward go to a page that isn't one: ${c.list.map((e) => e.url.split("/").pop())}`);
    if (is !== "message") return;
    if (this.saw !== c.nav) { this.saw = c.nav; seen.messages++; }
    const says = c.wait?.textContent || "", trying = !!c.trip && c.trip.url.startsWith("https:");
    if (since("says trying", still && /Trying now/.test(says) && !trying, 1100)) wrong("it says Trying now, and nothing is tried");
    if (since("says wait", still && !/Trying now/.test(says) && trying, 1100)) wrong(`it says "${says}", and a try is on its way`);
    if (since("says nothing", still && !says && c.shows !== "stopped", 1100)) wrong("it says nothing about trying again");
  }
  /** Try again is pressed. */
  tryAgain() {
    const c = this.cases; if (this.finds() !== "message" || this.covered(c) || this.away(c) || c.hung || this.shell.locked) return;
    const was = c.trip?.sent && c.trip.url.startsWith("https:") ? c.trip : null; seen.triesPressed++; c.tries();
    if (!c.trip) throw new Broken("T", was ? "Try again stopped the try that was on its way" : "Try again was pressed, and nothing is tried");
    if (was && c.trip !== was) throw new Broken("T", "Try again stopped the try that was on its way, and began another");
  }
  /** Back and Forward in the bar, when the bar shows them; from the keyboard, always. */
  steps_(by, key) {
    const c = this.cases, name = by < 0 ? "back" : "forward"; if (!c || c.gone || c.crashed || c.hung || !this.shell.casesShown || (!key && !this.bar?.[by < 0 ? "canBack" : "canForward"])) return;
    const from = c.getURL(), was = c.trip, message = this.finds() === "message"; if (key) { this.front(this.win); if (this.covered(c)) return; this.finds_(c); c.focus(); this.shell.travel(by); } else this.shell.press(name);
    if (message && c.trip !== was) throw new Broken("T", `${name} on "Cases didn't load", which the bar says can't be`);
    if (c.trip && c.trip !== was && c.trip.url === from) throw new Broken("T", `${name} is pressed, and it is the same page again`);
  }
  check() {
    if (this.failed) throw this.failed;
    this.wasNo(); this.keysSeen(); if (this.failed) throw this.failed; this.honest(); this.neverStuck();
    for (const p of this.shell.allPages?.() || []) if (p.why?.size && !this.away(p.wc) && !p.wc.gone && !this.covered(p.wc)) throw new Broken("B", `the cover on ${this.name(p.wc)} lies under it: nobody can see it or press it, and a click reaches the page`);
    // A box that locks the window never keeps anybody from Answer and End, and the phone comes home after it.
    const view = this.shell.phone, homes = Window.all.filter((w) => !w.gone && w.contentView.children.includes(view)), away = homes[0] !== this.win, should = !!this.call && !this.win.isEnabled();
    if (homes.length !== 1) throw new Broken("L", `the phone page is in ${homes.length} windows`);
    if (away === should || (away && this.untold)) this.awry = 0;
    if (away !== this.wasAway || should !== this.wasLocked) { this.wasAway = away; this.wasLocked = should; this.awry = 0; } // it moved, or the box went, since: each is a new wait
    else if (T.now - (this.awry ||= T.now) > 1000) throw new Broken("L", should ? "a call, the window is locked, and nobody can press Answer or End" : "the phone page never came back");
    if (away) seen.lifted++;
    this.lock(); this.found(); this.hidden();
    const down = !this.over && !this.shell.locked && !this.asking() && this.pages().find((p) => p !== this.phone && p.crashed && !p.trip);
    if (down) { if (this.down !== down) { this.down = down; this.downAt = T.now; } else if (T.now - this.downAt > 1000) throw new Broken("M", `${this.name(down)} crashed and stays that way`); } else this.down = null;
    if (!this.locked && !this.shell.locked && !this.over && !this.asking() && this.wantsCases && !this.cases) { if (this.owed ? T.now - this.owed > 1000 : ((this.owed = T.now), false)) throw new Broken("O", "Cases was turned on and never came"); } else this.owed = 0;
    for (const p of this.pages()) {
      if (this.away(p)) continue; // unseen: whatever covers it stays as it is
      const c = this.coverOf(p);
      if (c && p.coverLoads !== undefined && !p.wasCovered && c.loads === p.coverLoads) throw new Broken("B", "a cover came up without its page");
      p.wasCovered = !!c; if (c) p.coverLoads = c.loads;
    }
  }
  async step(name, ms) { if (process.env.SAY) console.log(T.now - 1e9, name, ms, this.pages().map((p) => `${this.name(p)}${this.covered(p) ? " covered" : ""} ${p.words.map((w) => w.id + (w.shown.size ? "+" : ""))}`).join(" | ")); this.trail.push(name); const asked = this.before, had = this.keys(); this.steps()[name](); await quiet(); this.check(); await pass(ms); this.check(); if (asked && this.before === asked && (this.keys().w !== had.w || this.keys().p !== had.p)) this.before = null; /* they went somewhere else meanwhile */ }
  async live() {
    await this.open((this.wantsCases = this.r() < 0.75) === false);
    const OFTEN = ["type", "type", "typeAgain", "typeAgain", "flip", "quit", "restart", "reset", "ring", "answer", "hangUp", "reload", "openCase", "closeSecond", "yes", "yes", "yes", "openSecond", "openLate", "signOut", "tryAgain", "rightClick", "pick", "opensBox", "boxPress"];
    for (let i = 0; i < STEPS && !this.over; i++) await this.step(this.one([...Object.keys(this.steps()), ...OFTEN, ...OFTEN]), this.one([0, 5, 30, 55, 80, 300, 1000, 1600, 6000, 26000]));
    if (this.over) return;
    // Nobody touches anything but Yes: the app must close.
    this.steps().hangUp(); this.boxPress(); this.win.boxed = false; this.pages().forEach((p) => this.wake(p)); this.before = null; if (this.asking()) this.press(false);
    // The internet is good from now on: Cases comes by itself, or, where the page says nothing of trying, by one press.
    this.offline = false; this.online = true; if (this.finds() && !this.shell.casesShown) this.shell.showCases("show"); await pass(100); if (this.finds() === "message") seen.backToCases++;
    const presses = () => { if (!this.over && this.finds() && !this.shell.casesShown) this.shell.showCases("show"); /* somebody signs in */ if (!this.over && this.finds() === "message" && this.cases.shows === "stopped") this.tryAgain(); };
    for (let i = 0; i < 3; i++) { presses(); await pass(10000); this.check(); } this.before = null; if (this.asking()) { this.press(false); await pass(1); } /* one of before that only came now */
    for (let i = 0; i < 4 && this.finds() && this.finds() !== "cases"; i++) { presses(); await pass(10000); this.check(); } this.online = false;
    if (this.over) return;
    if (this.finds() && this.finds() !== "cases") throw new Broken("T", `the internet is back for a minute, and Cases is not: ${this.finds()}`);
    this.trail.push("quits for good"); this.end("Close anyway");
    for (let i = 0; i < 6 && !this.over; i++) { await pass(5000); this.check(); this.press(true); }
    await pass(5000); this.check();
    if (!this.over) throw new Broken("S", "yes, every time, and the app is still there");
    seen.yesInARow++;
  }
}

/** Every way the phone page can go, with each thing the bar can say of it. */
const GOES = {
  "crashes": (d) => d.phone.dies(true), "crashes and loads again": async (d) => { d.phone.dies(true); await pass(50); d.phone.url = PHONE + "/calls"; d.phone.reload(); await pass(5000); },
  "loads again by itself": async (d) => { d.phone.guard = false; d.phone.trip = null; d.phone.replaced(true); d.phone.url = PHONE + "/calls"; d.phone.crashed = false; d.phone.emit("did-navigate", {}, d.phone.url); await pass(100); },
  "loads again and the site is down": async (d) => { d.phone.replaced(true); d.phone.url = "chrome-error://x"; d.phone.emit("did-fail-load", {}, -105, "", PHONE + "/calls", true); await pass(100); },
  "is the app's own page for no connection": async (d) => { d.phone.replaced(true); d.phone.url = "file:///connection-error.html"; d.shell.setPhoneStatus?.("offline"); d.phone.emit("did-navigate", {}, d.phone.url); await pass(100); },
};
/** The three orders of the ninth review, two each of the tenth, eleventh and twelfth. */
const WRITTEN = {
  "Cases hangs while quitting, words typed on the phone meanwhile": async (d) => { d.r = () => 0.9; await d.open(); d.shell.setPanel("open"); d.cases.hung = true; d.end("Close anyway"); await pass(700); d.type(d.phone); d.type(d.phone); await pass(500); d.wake(d.cases); await pass(9000); },
  "a second window reloads slowly, typing goes on before the new page is there": async (d) => { d.r = () => 0.9; await d.open(); d.second(); const w = d.children[0], p = w.webContents; p.guard = false; d.type(p); d.cmd("reload", null, () => d.shell.reloadActive(false)); await pass(200); d.press(true); await pass(300); d.type(p); d.type(p); await pass(14000); },
  "a picture is still loading, words typed after the question": async (d) => { d.r = () => 0.3; await d.open(); d.phone.loading = d.phone.pictures = true; d.type(d.phone); d.end("Close anyway"); await pass(1700); d.type(d.phone); d.press(true); await pass(4000); if (!d.over && !d.asking()) throw new Broken("K", "nothing was asked"); },
  ...Object.fromEntries(Object.entries(GOES).flatMap(([goes, how]) => ["ringing", "a call"].map((what) => [`${what}, the phone panel closed, and the phone page ${goes}`, async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("closed"); d.rings(false); if (what === "a call") d.rings(true); d.shell.setPanel("closed"); await pass(500); d.check();
    await how(d); d.check(); await pass(5000); d.check(); d.steps().hangUp(); await pass(500); d.check(); d.rings(false); await pass(500); d.check(); }]))),
  ...Object.fromEntries([["ends", (d) => d.steps().hangUp()], ["dies with its page", (d) => d.phone.dies(true)]].map(([goes, how]) => [`Quit asks about the call, and the call ${goes}`, async (d) => {
    d.r = () => 0.5; await d.open(); d.rings(false); d.rings(true); await pass(300); d.end("Close anyway"); await pass(3000); if (!/on a call/.test(d.notice?.text)) throw new Broken("W", "it never asked");
    how(d); await pass(1000); d.check(); if (!d.asking()) throw new Broken("W", "the question went by itself"); d.press(true); await pass(5000); d.check(); if (!d.over) throw new Broken("S", "yes, and the app is still there"); }])),
  "Reload asks about words on the phone, and the phone page crashes": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.type(d.phone); d.trayReload(); await pass(3000); if (!/^Phone has something/.test(d.notice?.text)) throw new Broken("W", "it never asked"); d.phone.dies(true); await pass(10); d.check(); },
  "Quit asks about words in Cases, and Cases crashes": async (d) => {
    d.r = () => 0.5; await d.open(); d.phone.guard = false; d.type(d.cases); d.end("Close anyway"); await pass(3000); if (!/isn't saved/.test(d.notice?.text)) throw new Broken("W", "it never asked"); d.cases.dies(true); await pass(3000); d.check();
    if (/isn't saved/.test(d.notice?.text)) throw new Broken("W", `it still says: ${d.notice.text}`); },
  "Cases hangs, Reload, it answers, yes to that, and it hangs again: it asks again before anything is lost": async (d) => {
    d.r = () => 0.5; await d.open(); d.type(d.cases); const c = d.cases; c.hung = true; c.emit("unresponsive"); await pass(3000); d.press(false); await pass(100); d.cmd("bar-reload", null, () => d.shell.press("reload")); await pass(3000);
    d.wake(c); await pass(100); if (!/answering again/.test(d.notice?.text)) throw new Broken("W", `it says: ${d.notice?.text}`);
    const mild = d.notice.n; c.hung = true; c.emit("unresponsive"); d.shell.press("yes", mild); await pass(100); if (!/not responding/.test(d.notice?.text) || d.notice.n === mild) throw new Broken("K", "a press on the words before counts for the new ones");
    d.wake(c); await pass(100); c.hung = true; d.press(true); c.emit("unresponsive"); await pass(6000); d.check(); if (c.crashed || !/not responding/.test(d.notice?.text)) throw new Broken("K", `every Cases window restarted, or it never asked: ${d.notice?.text}`); },
  "Quit asks about a page that isn't answering, and it was only slow": async (d) => {
    d.r = () => 0.5; await d.open(); const c = d.cases; c.hung = true; d.end("Close anyway"); await pass(4000); if (!/isn't answering/.test(d.notice?.text)) throw new Broken("W", "it never asked"); d.wake(c); await pass(300);
    if (/isn't answering/.test(d.notice?.text)) throw new Broken("W", `it still says: ${d.notice.text}`); },
  "Cases is loading, and crashes": async (d) => { d.r = () => 0.9; await d.open(); d.shell.loadCases(CASES + "/b"); await pass(1000); d.check(); d.cases.dies(true); d.check(); await pass(100); d.check(); },
  "Cases hangs, Reload, and it answers again before anybody says yes": async (d) => {
    d.r = () => 0.5; await d.open(); const c = d.cases; c.hung = true; c.emit("unresponsive"); await pass(3000); d.press(false); await pass(100); d.cmd("bar-reload", null, () => d.shell.press("reload")); await pass(3000); if (!/not responding/.test(d.notice?.text)) throw new Broken("W", "it never asked");
    d.wake(c); await pass(100); d.check(); },
  "a switch in the phone, nothing typed, then quit": async (d) => { d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.flip(d.phone); d.end("Close anyway"); await pass(4000); if (!d.over && !d.asking()) throw new Broken("K", "nothing was asked"); },
  "Reset, Cases is turned on while the cache clears, a note is typed there": async (d) => { d.r = () => 0.5; await d.open(true); d.end("Reset now", () => new Promise((r) => setTimeout(r, 9000))); await pass(1000); d.wants(() => d.shell.showCases("show")); await pass(4000); if (d.cases) { d.type(d.cases); d.type(d.cases); } await pass(9000); },
  "Sign out asks, Reload on the phone, a call is answered, Sign out is cancelled": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.type(d.cases); d.cases.hung = true; void d.shell.okToSignOut(); await pass(300);
    focusedWindow = d.win; d.phone.focus(); d.cmd("reload", null, () => d.shell.reloadActive(false)); await pass(100); d.rings(false); d.rings(true); await pass(3000); d.press(false); await pass(3000); d.press(true); await pass(9000); },
  "Cases is slow, Sign out, then Reload from the tray": async (d) => {
    d.r = () => 0.5; await d.open(); d.cases.hung = true; const out = d.shell.okToSignOut(); await pass(400);
    d.pressedUnder("the tray's Reload", () => d.trayReload()); const nav = d.phone.nav; await pass(1000); d.check();
    if (d.phone.nav !== nav || d.shell.going?.kind !== "out") throw new Broken("D", "the phone loaded again and nobody checks Cases any more");
    d.wake(d.cases); await pass(3000); if ((await out) !== true) throw new Broken("D", "Sign out never got its answer"); },
  "a second window is slow, Quit, then Calls to file on the phone bar": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.second(); d.children[0].webContents.hung = true; d.type(d.phone); d.end("Close anyway"); await pass(400);
    d.pressedUnder("Calls to file", () => d.shell.press("calls-to-file")); await pass(1000); d.check(); },
  "Calls to file, Cases is too busy to hear it, then Quit": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.cases.hung = true; d.shell.press("calls-to-file"); await pass(200); d.type(d.phone); d.end("Close anyway"); await pass(400);
    d.wake(d.cases); await pass(3000); d.check(); if (d.cases.clicks) throw new Broken("D", "it was kept, and clicked under the cover"); },
  "Calls to file, Cases is too busy to hear it, Quit, No, and only then it wakes": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.cases.hung = true; d.shell.press("calls-to-file"); await pass(200); d.type(d.phone); d.end("Close anyway"); await pass(6000);
    if (!d.asking()) throw new Broken("D", "it never asked"); d.press(false); await pass(500); d.wake(d.cases); await pass(3000); d.check(); if (d.cases.clicks) throw new Broken("D", "it was kept until the cover was off");
    d.shell.press("calls-to-file"); await pass(100); if (d.cases.clicks !== 1) throw new Broken("D", "pressed again it does nothing"); },
  "Sign out with no case page open, the phone's own sign-out fails, pressed again": async (d) => {
    d.r = () => 0.5; await d.open(true); if ((await d.pressSignOut()) !== true) throw new Broken("D", "the first press got no yes");
    if (d.shell.locked) throw new Broken("D", "nothing is covered, and everything pressed is dropped");
    if ((await d.pressSignOut()) !== true) throw new Broken("D", "the second press does nothing");
    const late = d.signsOut(6000); await pass(7000); if (!(await late)) throw new Broken("D", "nothing was ever covered, and the yes counts for nothing"); },
  "Sign out over a case page, the phone's own sign-out fails, pressed again": async (d) => {
    d.r = () => 0.5; await d.open(); for (const n of ["first", "second"]) { const go = d.pressSignOut(); await pass(3000); if ((await go) !== true) throw new Broken("D", `the ${n} press got no yes`); } },
  "Quit, and a Sign out pressed before the cover is heard late": async (d) => {
    d.r = () => 0.5; await d.open(); d.cases.hung = true; d.end("Close anyway"); await pass(300); const g = d.shell.going; const go = d.pressSignOut(); await pass(10);
    if (d.shell.going !== g || (await go) !== false) throw new Broken("D", "it took the place of Quit"); },
  "a file picker is open in Cases, a call rings, is answered, and ends": async (d) => {
    d.r = () => 0.5; await d.open(); d.win.boxed = true; d.rings(false); await pass(1500); d.check(); d.rings(true); await pass(1500); d.check(); d.win.boxed = false; await pass(1500); d.check(); d.win.boxed = true; await pass(1500); d.check(); d.steps().hangUp(); await pass(1500); d.check(); },
  "a third window opened from the second, a note in it, and the second is closed": async (d) => {
    d.r = () => 0.5; await d.open(); if (!d.children.length) d.second(); const two = d.children[0]; d.second(false, two.webContents); const three = d.children.at(-1); if (three === two) throw new Broken("K", "no third window"); d.type(three.webContents);
    two.close(); await pass(3000); d.check(); if (!two.gone || three.gone || !three.webContents.words.length) throw new Broken("K", "closing one closed another");
    three.close(); await pass(1000); if (!d.asking()) throw new Broken("K", "it didn't ask about its own words"); d.press(false); await pass(1000); d.end("Close anyway"); await pass(3000); if (!d.asking()) throw new Broken("K", "quit didn't ask"); d.press(false); await pass(1000); if (three.gone) throw new Broken("K", "Keep didn't keep it"); },
  // The window has no address of its own: another page opened it and wrote into it.
  ...Object.fromEntries([["its own X", (d, w) => w.close()], ["Quit", (d) => d.end("Close anyway")], ["the restart for an update", (d) => d.end("Restart now")], ["Sign out", (d) => void d.pressSignOut()], ["Reload", (d, w) => { focusedWindow = w; w.webContents.focus(); d.cmd("reload", null, () => d.shell.reloadActive(false)); }]].map(([how, go]) => [`a note in a window another page wrote into, and ${how}: it asks`, async (d) => {
    d.r = () => 0.5; await d.open(); if (!d.children.length) d.second(); const w = d.children[0], p = w.webContents; p.url = ""; p.written = true; p.guard = false; await pass(300); d.type(p); if (!p.words.length) throw new Broken("K", "nothing was typed: this proves nothing");
    go(d, w); await pass(3000); if (!d.asking()) throw new Broken("K", "nothing was asked"); d.press(false); await pass(1500); d.check(); if (w.gone || !p.words.length) throw new Broken("K", "it stays, and its words are gone"); }])),
  "a second window still waits for its page: its X closes it at once, and Quit asks nothing": async (d) => {
    d.r = () => 0.5; await d.open(); if (!d.children.length) d.second(); d.second(); const [one, two] = d.children; one.webContents.url = two.webContents.url = ""; await pass(300);
    one.close(); await pass(300); if (!one.gone || d.asking()) throw new Broken("K", "an empty window doesn't close at once"); let went = null; void d.shell.okToSignOut().then((ok) => (went = ok)); await pass(1000); if (went !== true || d.asking()) throw new Broken("K", "an empty window holds up Sign out"); },
  "a second window is asked for by an address that isn't the case site's own": async (d) => {
    d.r = () => 0.5; await d.open(); for (const url of [`blob:${CASES}/1`, "blob:https://example.com/1", "blob:null/1", "about:blank", "", "data:text/html,x", "javascript:1", "file:///x", "about:srcdoc", `view-source:${CASES}/`]) if (d.cases.opens({ url }).action !== "deny") throw new Broken("K", `it opens a window for ${url}, and then refuses its page`); },
  "Cases stops answering while a second window has a note: Keep waiting, then Reload": async (d) => {
    d.r = () => 0.5; await d.open(); if (!d.children.length) d.second(); const two = d.children[0]; two.webContents.guard = false; d.type(two.webContents);
    d.cases.hung = true; d.cases.emit("unresponsive"); await pass(3000); if (!d.asking()) throw new Broken("K", "nothing was asked");
    d.press(false); await pass(1000); if (two.webContents.crashed || !two.webContents.words.length) throw new Broken("K", "Keep waiting, and the other window lost its words");
    d.cmd("bar-reload", null, () => d.shell.press("reload")); await pass(3000); if (!d.asking()) throw new Broken("K", "Reload on a page that isn't answering asked nothing");
    d.press(true); await pass(3000); d.check(); },
  ...Object.fromEntries([["the bar", false], ["the app's own question", true]].flatMap(([where, own]) => [["nothing unsaved", 0], ["a note in the second window", 2], ["a note in Cases", 1]].map(([what, note]) => [`Cases hangs, Reload from ${where}, it comes back while it is asked, ${what}: a normal Reload`, async (d) => {
    d.r = () => 0.5; await d.open(); if (!d.children.length) d.second(); const c = d.cases, two = d.children[0].webContents; if (note) d.type(note === 1 ? c : two);
    c.hung = true; c.emit("unresponsive"); await pass(3000); if (!d.asking()) throw new Broken("R", "the app asked nothing");
    if (own) d.press(true); else { d.press(false); await pass(1000); d.cmd("bar-reload", null, () => d.shell.press("reload")); }
    const was = [c.nav, two.nav]; await pass(1300); d.wake(c); await pass(300); d.check(); await pass(700);
    if (note === 1) { if (c.nav !== was[0] || !/^Cases has something/.test(d.notice?.text)) throw new Broken("R", `its own note, and it asked: ${d.notice?.text}`); d.press(true); await pass(700); } else if (d.asking()) throw new Broken("R", `it asked: ${d.notice?.text}`);
    await pass(3000); d.check(); if (c.nav !== was[0] + 1 || two.nav !== was[1] || (note === 2 && !two.words.length)) throw new Broken("R", `Cases loaded ${c.nav - was[0]} times, the second window ${two.nav - was[1]}`); }]))),
  "Cases hangs, comes back while the app's own first look goes on: nothing at all": async (d) => {
    d.r = () => 0.5; await d.open(); const c = d.cases, nav = c.nav; c.hung = true; c.emit("unresponsive"); await pass(700); d.wake(c); await pass(4000); d.check(); if (c.nav !== nav || d.asking() || d.covered(c)) throw new Broken("R", "something was loaded, asked or left covered"); },
  "Cases hangs, Reload, Keep waiting after it came back: nothing is loaded": async (d) => {
    d.r = () => 0.5; await d.open(); const c = d.cases, nav = c.nav; c.hung = true; c.emit("unresponsive"); await pass(3000); d.press(false); await pass(100); d.cmd("bar-reload", null, () => d.shell.press("reload")); await pass(3000); if (!d.asking()) throw new Broken("R", "nothing was asked"); d.wake(c); await pass(500); d.press(false); await pass(4000); d.check(); if (c.nav !== nav) throw new Broken("R", "it was loaded anyway"); },
  "a call in the small window, and the app is told to quit": async (d) => {
    d.r = () => 0.5; await d.open(); d.rings(false); d.rings(true); d.win.boxed = true; await pass(1500); d.type(d.phone); d.end("Close anyway"); await pass(3000); if (!d.asking()) throw new Broken("G", "nothing was asked"); d.press(false); await pass(1500); d.check(); if (d.covered(d.phone)) throw new Broken("P", "it is still covered"); },
  "signed out, and only then a case page asks for a window, a link, a call": async (d) => {
    d.r = () => 0.5; await d.open(); const n = d.children.length, all = [d.cases, ...d.children.map((w) => w.webContents)]; d.shell.showCases("hide"); await pass(500);
    const was = [d.outside, d.dials, d.shell.panel].join();
    for (const p of all) {
      d.second(false, p);
      for (const url of ["https://example.com/", "tel:3175550100", "tel:911", PHONE + "/calls"]) { p.opens({ url }); p.goes(url, false); p.emit("will-redirect", { isMainFrame: true, url, preventDefault() {} }); d.shell.callLink(url); }
      p.emit("unresponsive"); p.emit("responsive");
    }
    d.shell.noPhoneItem(); await pass(500); d.check();
    if (d.children.length !== n) throw new Broken("H", "a window was opened"); if ([d.outside, d.dials, d.shell.panel].join() !== was) throw new Broken("H", "a link was followed");
    d.shell.showCases("show"); await pass(500); d.check(); d.second(false, d.cases); if (d.children.length !== n + 1) throw new Broken("H", "signed in again, and no window opens"); },
  "a window is allowed, then Sign out, then it is made: it waits for the next sign-in": async (d) => {
    d.r = () => 0.5; await d.open(); const n = d.children.length, how = d.asksForWindow(d.cases); d.shell.showCases("hide"); await pass(10); d.windowComes(d.cases, how); d.check(); await pass(3000); d.check();
    const w = d.children.at(-1); if (d.children.length !== n + 1 || w.gone) throw new Broken("H", "it was thrown away"); d.shell.showCases("show"); await pass(100); d.check(); if (!w.up || w.webContents.muted) throw new Broken("H", "it never came back"); },
  "a window is allowed, then Cases is taken away, then it is made: it goes too": async (d) => {
    d.r = () => 0.5; await d.open(); const from = d.cases, how = d.asksForWindow(from); d.shell.showCases("none"); d.windowComes(from, how); await pass(100); d.check(); if (d.children.some((w) => !w.gone)) throw new Broken("H", "it is kept for somebody else"); },
  "a second window crashes twice, a case page never loads, nobody is signed in": async (d) => {
    d.r = () => 0.5; await d.open(); const two = d.children[0].webContents; d.shell.showCases("hide"); two.dies(true); await pass(5000); d.check(); two.dies(true); await pass(1000); d.check();
    d.neverArrives = true; d.cases.goes(CASES + "/slow", false); await pass(60000); d.check(); },
  ...Object.fromEntries([["a note", {}, 1], ["a link", { linkURL: "https://example.com/x" }, 3], ["words picked out", { selectionText: "some words" }, 2], ["a text box", { isEditable: true, misspelledWord: "teh", dictionarySuggestions: ["the"] }, 5]].map(([on, what, many]) => [`right-click on ${on}, Sign out, and only then an item is pressed`, async (d) => {
    d.r = () => 0.5; await d.open(); const two = d.children[0].webContents;
    for (const p of [d.cases, two]) for (let i = 0; i < many; i++) {
      d.rightClick(p, what); await pass(300); if (!d.menu?.up || d.menu.of !== p) throw new Broken("H", "no menu came up");
      d.shell.showCases("hide"); await quiet(); d.check(); d.pick(i); await pass(300); d.check(); d.shell.showCases("show"); await pass(300); d.check();
      // Signed in, the same item does what it says.
      d.rightClick(p, what); await pass(300); const was = JSON.stringify([d.copied, d.outside, p.words.length, p.clicks]), it = d.menu.items.filter((x) => x.type !== "separator")[i]; d.pick(i); await pass(10);
      if (it.label !== "Select All" && JSON.stringify([d.copied, d.outside, p.words.length, p.clicks]) === was) throw new Broken("H", `signed in, and "${it.label}" does nothing`); p.words = [];
    }
    d.rightClick(d.cases, what); d.shell.showCases("hide"); await pass(500); d.check(); }])),
  "right-click on the phone, Cases goes: the phone's menu is left alone": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.rightClick(d.phone); await pass(300); d.shell.showCases("hide"); await pass(100); if (!d.menu?.up) throw new Broken("H", "it was closed"); d.pick(0); if (!d.copied) throw new Broken("H", "and Copy Text does nothing"); },
  "right-click in a case note, Quit, and only then Paste: the cover has the keyboard": async (d) => {
    d.r = () => 0.5; await d.open(); d.rightClick(d.cases, { isEditable: true }); await pass(300); d.children.forEach((w) => (w.webContents.guard = false)); d.cases.hung = true; d.end("Close anyway"); await pass(500); if (!d.covered(d.cases)) throw new Broken("D", "nothing is covered"); d.pick(2); await pass(100); d.check(); if (d.cases.words.length) throw new Broken("D", "it was pasted"); },
  "the phone isn't answering and the app asks, a word is pasted from a menu that was up before, a yes": async (d) => {
    d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); d.phone.guard = false; d.rightClick(d.phone, { isEditable: true }); await pass(300); d.phone.hung = true; d.end("Close anyway"); await pass(4000); if (!d.asking()) throw new Broken("K", "nothing was asked"); d.pick(2); await pass(100); if (!d.phone.words.length) throw new Broken("K", "nothing was pasted"); d.press(true); await pass(6000); d.check(); if (!d.asking()) throw new Broken("K", "it didn't ask again"); },
  ...Object.fromEntries(["question", "print", "viewer", "picker"].flatMap((kind) => [["Cases", 0], ["the second window", 1]].map(([where, i]) => [`the ${kind} of ${where} is open, Sign out, and only then it is answered`, async (d) => {
    d.r = () => 0.5; await d.open(); const p = [d.cases, d.children[0].webContents][i];
    d.opensBox(p, kind); await pass(300); d.check(); d.boxPress(); await pass(300); d.check(); if (p.crashed || p.nav !== [1, 1][i] && p.trip) throw new Broken("H", "signed in, and it cost them the page");
    d.opensBox(p, kind); await pass(300); d.shell.showCases("hide"); await quiet(); d.check(); d.boxPress(); await pass(20000); d.check(); d.shell.showCases("show"); await pass(20000); d.check(); if (d.cases.crashed || d.children[0].webContents.crashed) throw new Broken("M", "a window never came back"); }]))),
  ...Object.fromEntries(["question", "print"].map((kind) => [`the ${kind} of a case page is allowed, then Sign out, then it comes up`, async (d) => {
    d.r = () => 0.5; await d.open(); d.opensBox(d.cases, kind, 40); await pass(10); d.shell.showCases("hide"); await pass(100); d.check(); d.boxPress(); await pass(3000); d.check(); }])),
  "a note is typed, a question is open, Sign out and in again: the same page, with the note, and the answer was Cancel": async (d) => {
    d.r = () => 0.5; await d.open(); d.type(d.cases); const was = d.cases.nav, two = d.children[0].webContents.nav; d.opensBox(d.cases, "question"); await pass(300); if (!d.box_?.on) throw new Broken("H", "nothing was asked"); d.shell.showCases("hide"); await pass(3000); d.check(); d.shell.showCases("show"); await pass(3000); d.check(); if (d.box_ || d.cases.nav !== was || d.children[0].webContents.nav !== two || !d.cases.words.length) throw new Broken("K", "the question took the page with it"); },
  "a file picker is open, the page asks on top of it, Sign out: both reach nothing. The picker closed first: the page stays": async (d) => {
    for (const closed of [false, true]) { day = d = new Day(1); d.r = () => 0.5; await d.open(); const was = d.cases.nav; d.win.boxed = true; d.opensBox(d.cases, "question"); await pass(300); if (closed) d.win.boxed = false; d.shell.showCases("hide"); if (d.box_ || !!d.cases.crashed === closed) throw new Broken("H", closed ? "loaded again for nothing" : "the picker still has its page"); d.win.boxed = false; await pass(3000); d.shell.showCases("show"); await pass(3000); d.check(); if ((d.cases.nav === was) !== closed) throw new Broken("H", "not the page it should be"); } },
  "a question stays open for minutes: nobody says that the page isn't answering": async (d) => {
    d.r = () => 0.5; await d.open(); for (const p of [d.cases, d.children[0].webContents]) { d.opensBox(p, "question"); await pass(300); d.cases.emit("unresponsive"); d.children[0].webContents.emit("unresponsive"); await pass(60000); if (d.asking()) throw new Broken("Q", "it says so"); d.cases.emit("responsive"); d.boxPress(); await pass(100); d.check(); } },
  // Which ends within 30 seconds, and whether both Cases windows are open after the last one.
  ...Object.fromEntries([["ours, ours", true], ["ours, ours, ours", true], ["ours, real", true], ["real, ours", true], ["reload, reload", true], ["reload, ours, real", true], ["real, real", false], ["real, ours, real", false], ["real, reload, real", false]].map(([ends, open]) => [`Cases ends within 30 seconds: ${ends}. ${open ? "Both windows open again" : "They say that it stopped working"}`, async (d) => {
    d.r = () => 0.5; await d.open(); const from = T.now, two = d.children[0], up = () => [d.cases.url.startsWith(CASES) && !d.cases.crashed, !two.gone && !two.webContents.crashed].join();
    for (const how of ends.split(", ")) {
      if (up() !== "true,true") throw new Broken("E", `before the last one already: ${up()}`); const was = d.cases.nav;
      if (how === "ours") { d.opensBox(d.cases, "picker"); await pass(100); d.shell.showCases("hide"); d.box_ = null; await pass(100); d.shell.showCases("show"); }
      if (how === "reload") { d.cases.hung = two.webContents.hung = true; d.cases.emit("unresponsive"); await pass(1500); if (!d.asking()) throw new Broken("E", "it never asked"); d.press(true); }
      if (how === "real") [d.cases, two.webContents].forEach((p) => p.dies(true));
      await pass(6000); d.check(); if (d.cases.nav === was) throw new Broken("E", `${how}: nothing ended`); }
    if (T.now - from > 29000) throw new Broken("E", "that took too long to prove anything"); if (up() !== `${open},${open}`) throw new Broken("E", `Cases and the second window are open: ${up()}`); }])),
  "a second window is dead when the app ends the others: that end is not its own, and its next real crash counts": async (d) => {
    d.r = () => 0.5; await d.open(); const two = d.children[0]; d.neverArrives = true; two.webContents.dies(true); await pass(500); d.neverArrives = false; d.opensBox(d.cases, "picker"); await pass(100); d.shell.showCases("hide"); d.box_ = null; await pass(100); d.shell.showCases("show");
    void two.webContents.reload(); await pass(6000); d.check(); if (two.gone || two.webContents.crashed) throw new Broken("E", "it is not open"); two.webContents.dies(true); await pass(1000); if (!two.gone) throw new Broken("E", "two real crashes, and nobody counted"); },
  // Which of the two pages has a box open at Sign out. Every boxed one is ended, once; a plain one in a process of its own stays as it was.
  ...Object.fromEntries([[true, true, true], [true, true, false], [true, false, true], [false, true, true]].map(([one, other, apart]) => [`Sign out over a picker in ${[one && "the main window", other && "the second"].filter(Boolean).join(" and ")}, ${apart ? "two processes" : "one process"}: only what has to end is ended, and two real crashes count in each`, async (d) => {
    d.r = () => 0.5; await d.open(); const two = d.children[0], wc = two.webContents, was = [d.cases.nav, wc.nav], ends = [0, 0]; if (apart) wc.apart = true; [d.cases, wc].forEach((p, i) => p.on("render-process-gone", () => ends[i]++));
    const plain = !one ? d.cases : !other ? wc : null; if (plain) d.type(plain); if (other) d.opensBox(wc, "picker"); if (one) d.win.boxed = true; await pass(100); d.shell.showCases("hide"); d.check(); await pass(100);
    if (ends.join() !== [+one, +other].join()) throw new Broken("H", `a picker is open in ${[one, other]}, and these pages were ended: ${ends}`); d.win.boxed = false; d.box_ = null; d.shell.showCases("show"); await pass(6000); d.check();
    if (plain && (plain.nav !== was[+(plain === wc)] || !plain.words.length)) throw new Broken("K", "the plain page isn't as it was"); if (d.cases.crashed || two.gone || wc.crashed) throw new Broken("M", "they are not both open again"); if (plain) plain.words = [];
    const real = async (p) => { const all = apart ? [p] : [d.cases, wc]; all.forEach((x) => x.dies(true)); await pass(6000); d.check(); if (all.some((x) => x.crashed || x.gone) || !d.cases.url.startsWith(CASES)) throw new Broken("E", "one real crash, and it is not open again"); all.forEach((x) => x.dies(true)); await pass(6000); };
    await real(wc); if (!two.gone) throw new Broken("E", "the second window: two real crashes, and nobody counted"); if (apart) await real(d.cases); if (d.cases.url.startsWith(CASES)) throw new Broken("E", "the main window: two real crashes, and nobody counted"); }])),
  // A voice note at Sign out: which of the two pages records right then. That one is ended; the other, or one that recorded before, keeps its words.
  ...Object.fromEntries([["is", "is", true], ["is", "was", true], ["was", "is", true], ["is", "is", false], ["was", "was", false]].map(([one, other, apart]) => [`Sign out: the main window ${one} recording and the second ${other}, ${apart ? "two processes" : "one process"}`, async (d) => {
    d.r = () => 0.5; await d.open(); const all = [d.cases, d.children[0].webContents], how = [one, other], was = all.map((p) => p.nav); if (apart) all[1].apart = true;
    all.forEach((p, i) => { p.records(); p.stopsRecording(); if (how[i] === "is") p.records(); else d.type(p); }); await pass(100); d.shell.showCases("hide"); await pass(6000); d.check(); d.shell.showCases("show"); await pass(6000); d.check();
    all.forEach((p, i) => { if (p.crashed || p.gone) throw new Broken("M", `${d.name(p)} is not open again`); if (how[i] === "was" && (p.nav !== was[i] || !p.words.length)) throw new Broken("K", `${d.name(p)} isn't as it was`); if (how[i] === "is" && p.nav === was[i]) throw new Broken("H", `${d.name(p)} still has its recording`); }); }])),
  "a frame inside a case page got the microphone, and the page itself let go of its own: Sign out ends it": async (d) => {
    d.r = () => 0.5; await d.open(); d.cases.records(false); d.cases.records(); d.cases.stopsRecording(); d.cases.listening = true; d.shell.showCases("hide"); await pass(3000); d.check(); },
  // Sign out is allowed, the phone page hangs before it hears so, "Go back" is pressed and a note typed: they stay, and so does the note.
  ...Object.fromEntries(["a recording", "a recording begun after it", "a file picker", "a file picker opened after it", "Print", "Print in the PDF viewer", "a question", "nothing"].map((what) => [`Sign out is allowed, the phone hangs, Go back, a note, ${what} open: the note stays`, async (d) => {
    d.r = () => 0.5; await d.open(); const c = d.cases, nav = c.nav; if (what === "a recording") c.records(); if (what === "a file picker") d.opensBox(c, "picker");
    const out = d.signsOut(9000); await pass(5000); if (!d.covered(c)) throw new Broken("O", "it isn't covered"); d.goBack(c); await pass(100); d.type(c); const note = c.words.at(-1); if (!note) throw new Broken("B", "nothing can be typed after Go back");
    if (what === "a recording begun after it") c.records(); const box = { "a file picker opened after it": "picker", Print: "print", "Print in the PDF viewer": "viewer", "a question": "question" }[what]; if (box) d.opensBox(c, box);
    await pass(9000); d.check(); if (await out) throw new Broken("O", "Go back was pressed, and they are signed out"); if (c.nav !== nav || c.crashed || !c.words.includes(note) || !d.shell.casesShown) throw new Broken("K", "the note is gone");
    d.boxPress(); c.stopsRecording(); c.words = []; await pass(1000); if (!(await Promise.race([d.signsOut(), pass(3000).then(() => false)]))) throw new Broken("D", "Sign out pressed again does nothing"); await pass(3000); d.check(); }])),
  "Sign out is allowed over a recording, the phone hangs, nobody goes back: it is still signed out": async (d) => {
    d.r = () => 0.5; await d.open(); d.cases.records(); const out = d.signsOut(12000); await pass(20000); if (!(await out) || d.shell.casesShown) throw new Broken("O", "they are still signed in"); d.check(); },
  "Sign out is allowed, the phone hangs, Go back, a note, Sign out again: the first yes is not the answer to the second question": async (d) => {
    d.r = () => 0.5; await d.open(); d.cases.records(); const first = d.signsOut(9000), nav = d.cases.nav; await pass(5000); d.goBack(d.cases); await pass(100); d.type(d.cases); void d.pressSignOut(); await pass(1000); if (!d.asking()) throw new Broken("D", "the note was not asked about"); await pass(6000); d.check(); if ((await first) || d.cases.nav !== nav || !d.asking()) throw new Broken("K", "the note is gone, and the question was still open"); },
  "Sign out is allowed, the phone hangs, Quit and Keep it open, a note: it stays": async (d) => {
    d.r = () => 0.5; await d.open(); d.type(d.phone); d.cases.records(); const out = d.signsOut(9000), nav = d.cases.nav; await pass(3000); d.end("Close anyway"); await pass(1000); if (!d.asking()) throw new Broken("D", "Quit never asked"); d.press(false); await pass(300); d.type(d.cases); await pass(9000); d.check(); if ((await out) || d.cases.nav !== nav) throw new Broken("K", "the note is gone"); },
  "nothing is open on a case page, Sign out: the pages stay as they are": async (d) => {
    d.r = () => 0.5; await d.open(); const was = [d.cases.nav, d.children[0].webContents.nav].join(); d.opensBox(d.cases, "question"); await pass(100); d.boxPress(); await pass(100); d.shell.showCases("hide"); await pass(3000); d.shell.showCases("show"); await pass(3000); d.check(); if ([d.cases.nav, d.children[0].webContents.nav].join() !== was) throw new Broken("R", "they were loaded again for nothing"); },
  "Calls to file, Cases is too busy to hear it, Sign out, signed in again, and only then it wakes": async (d) => {
    d.r = () => 0.5; await d.open(); d.cases.hung = true; d.shell.press("calls-to-file"); await pass(200); d.shell.showCases("hide"); await pass(500); d.shell.showCases("show"); await pass(500); d.wake(d.cases); await pass(500); d.check(); if (d.cases.clicks) throw new Broken("H", "it was kept for whoever came next"); },
  "a window is allowed, its page freezes, Sign out, then it is made": async (d) => {
    d.r = () => 0.5; await d.open(); const n = d.children.length, how = d.asksForWindow(d.cases); d.cases.hung = true; await pass(50); d.shell.showCases("hide"); await pass(10); d.windowComes(d.cases, how); await pass(3000); d.check(); if (d.children.length !== n + 1) throw new Broken("H", "it was thrown away"); d.shell.showCases("show"); await pass(100); d.check(); },
  "two windows crash while the app is quitting, and it stays": async (d) => {
    d.r = () => 0.5; await d.open(); d.second(); d.second(); d.type(d.phone); d.cases.hung = true; d.end("Close anyway"); await pass(300);
    d.children.forEach((w) => w.webContents.dies(true)); await pass(3000); d.wake(d.cases); d.press(false); await pass(100); d.check(); await pass(9000); },
  "Cases hangs, Reload, a yes, and a second window that was allowed before comes only now: nobody can type on it": async (d) => {
    d.r = () => 0.5; await d.open(); d.children.splice(0).forEach((w) => w.destroy()); const how = d.asksForWindow(d.cases); d.cases.hung = true; d.cases.emit("unresponsive"); await pass(1500); if (!d.asking()) throw new Broken("K", "nothing was asked: this proves nothing");
    d.press(true); await pass(50); d.windowComes(d.cases, how); const w = d.children[0]; if (!w) throw new Broken("K", "no window came: this proves nothing"); d.type(w.webContents); await pass(5000); d.check(); d.over = true; },
  // Review 34: whatever comes first in a fresh app, and wherever they are, its cover lies on its page.
  ...Object.fromEntries(Object.entries({
    "Quit": (d) => d.end("Close anyway"), "the restart for an update": (d) => d.end("Restart now"), "Sign out": (d) => void d.pressSignOut(),
    "Reload": (d) => d.shell.press("reload"), "a link on the page": (d, p) => void p.goes(CASES + "/other", false),
  }).flatMap(([how, go]) => ["Cases", "the phone beside it", "the phone, all of the window", "the second window"].map((where) => [`the first cover there is: ${how}, somebody in ${where}`, async (d) => {
    d.r = () => 0.5; await d.open(); d.children.splice(0).forEach((w) => w.destroy()); d.neverArrives = true;
    if (/phone/.test(where)) d.shell.setPanel(/all/.test(where) ? "wide" : "open", { focus: true }); else d.shell.setPanel("closed"); if (/second/.test(where)) d.second();
    const p = /phone/.test(where) ? d.phone : /second/.test(where) ? d.children[0].webContents : d.cases, on = how === "a link on the page" && p === d.phone ? d.cases : p;
    for (const x of d.pages()) x.hung = how !== "a link on the page" && x !== on; // so that nothing is over at once
    go(d, on); await pass(400); if (!d.pages().some((x) => d.coverOf(x))) { for (const x of d.shell.allPages?.() || []) if (x.why?.size) throw new Broken("B", `the cover on ${d.name(x.wc)} lies under it`); throw new Broken("B", "nothing is covered: this proves nothing"); }
    d.check(); d.over = true; }]))),
  // Review 34: what loads by itself never keeps the keyboard; what the person opened has it.
  ...Object.fromEntries([
    ["Cases goes to another page", "phone", (d) => void d.cases.goes(CASES + "/other", false)], ["Cases crashes", "phone", (d) => d.cases.dies(true)], ["Cases doesn't load", "phone", (d) => { d.offline = true; d.cases.reload(); }],
    ["the phone page loads itself again", "cases", (d) => void d.phone.goes(PHONE + "/calls", false)], ["the phone page crashes", "cases", (d) => { d.phone.dies(true); d.phone.reload(); }], ["Quit asks", "phone", (d) => d.end("Close anyway")], ["Quit asks", "cases", (d) => d.end("Close anyway")],
  ].map(([what, where, go]) => [`somebody types in ${where === "phone" ? "the phone" : "Cases"}, and ${what}: the keyboard stays there`, async (d) => {
    d.r = () => 0.5; await d.open(); d.children.splice(0).forEach((w) => w.destroy()); d.online = true; d.shell.setPanel(where === "phone" ? "open" : "closed"); const p = d[where]; await pass(300); focusedWindow = d.win; d.type(p); if (!p.isFocused()) throw new Broken("Y", "they never had it: this proves nothing");
    if (what.startsWith("Quit")) p.guard = true; go(d); await pass(1500); if (d.failed) throw d.failed; if (!p.isFocused()) throw new Broken("Y", "somebody else has it"); d.check(); d.over = true; }])),
  "Open case on the phone, a note in Cases, Keep it: all is as it was": async (d) => { for (const panel of ["open", "wide"]) { d.r = () => 0.5; if (panel === "open") await d.open(); d.children.splice(0).forEach((w) => w.destroy()); d.type(d.cases); d.shell.setPanel(panel); focusedWindow = d.win; d.phone.focus(); const was = d.cases.url; void d.shell.openCase(`${CASES}/case-${panel}`); await pass(1000); if (!d.asking()) throw new Broken("N", "nothing was asked: this proves nothing"); d.press(false); await pass(1000); if (!d.phone.isFocused() || d.shell.panel !== panel || d.cases.url !== was) throw new Broken("N", `they kept it: the phone was ${panel} and is ${d.shell.panel}, it ${d.phone.isFocused() ? "has" : "lost"} the keyboard`); } d.over = true; },
  ...Object.fromEntries(["Keep it", "the question goes by itself"].map((how) => [`Open case on the phone, wide, a click in the case note during the question, ${how}: the keyboard is on the phone`, async (d) => {
    d.r = () => 0.5; await d.open(); d.children.splice(0).forEach((w) => w.destroy()); d.type(d.cases); d.shell.setPanel("wide", { focus: true }); focusedWindow = d.win; void d.shell.openCase(`${CASES}/case-9`); await pass(1000);
    if (!d.asking() || d.shell.panel !== "open") throw new Broken("V", "nothing was asked: this proves nothing"); d.type(d.cases); if (how === "Keep it") d.press(false); else d.shell.stop(); await pass(1000);
    if (d.shell.panel !== "wide" || !d.phone.isFocused()) throw new Broken("V", `the phone is ${d.shell.panel} and ${d.phone.isFocused() ? "has" : "hasn't"} the keyboard`); d.over = true; }])),
  "Open case on the phone, a yes, and the phone made full size while they decide: the keyboard is on the phone": async (d) => {
    d.r = () => 0.5; await d.open(); d.children.splice(0).forEach((w) => w.destroy()); d.type(d.cases); d.shell.setPanel("open", { focus: true }); focusedWindow = d.win; void d.shell.openCase(`${CASES}/case-9`); await pass(1000);
    if (!d.asking()) throw new Broken("V", "nothing was asked: this proves nothing"); d.shell.press("wide"); d.press(true); await pass(9000); if (d.cases.url !== `${CASES}/case-9`) throw new Broken("V", "the case never came: this proves nothing"); if (d.shell.panel !== "wide" || !d.phone.isFocused()) throw new Broken("V", "the keyboard is in a case nobody sees"); d.over = true; },
  "typing in the second window, Quit asks in the main one, Keep it open: they are back in it": async (d) => { d.r = () => 0.5; await d.open(); if (!d.children.length) d.second(); const w = d.children[0]; d.type(w.webContents); d.end("Close anyway"); await pass(1000); if (!d.asking() || focusedWindow !== d.win) throw new Broken("N", "it never asked: this proves nothing"); d.press(false); await pass(1000); if (focusedWindow !== w || !w.webContents.isFocused()) throw new Broken("N", "the keyboard stays in the main window"); d.over = true; },
  "Open case on the phone: the case has the keyboard, while it loads and after": async (d) => { d.r = () => 0.5; await d.open(); d.children.splice(0).forEach((w) => w.destroy()); d.online = true; d.shell.setPanel("open"); focusedWindow = d.win; d.phone.focus(); void d.shell.openCase(CASES + "/case-9"); await pass(1000); if (!d.coverOf(d.cases)?.isFocused()) throw new Broken("Y", "it loads, and the keyboard isn't on its cover"); await pass(8000); if (d.cases.url !== CASES + "/case-9" || !d.cases.isFocused()) throw new Broken("Y", "the case they opened never got it"); d.check(); d.over = true; },
};
/** "Cases didn't load": every way to get there, everything a person can do there, and the internet back or not. Every
    row ends with Cases, by itself or by one press of Try again, and is looked at every second on the way (rule T). */
const LANDS = {
  "offline": async (d) => { await d.open(); d.offline = true; d.shell.press("reload"); },
  "too slow": async (d) => { await d.open(); d.offline = true; d.shell.press("reload"); await pass(2000); d.neverArrives = true; await pass(45000); },
  "stopped working": async (d) => { await d.open(); d.online = true; d.cases.dies(true); await pass(3000); d.cases.dies(true); },
  "first start, no internet": async (d) => { await d.open(true); d.offline = true; d.shell.showCases("show"); d.found(); },
  "first start, too slow": async (d) => { await d.open(true); d.neverArrives = true; d.shell.showCases("show"); d.found(); await pass(26000); },
};
/** A window that doesn't answer holds a question up long enough to press Go back on it. */
const heldUp = async (d, asks) => { d.second(false, d.children.find((w) => !w.gone)?.webContents); const w = d.children.at(-1); if (w) w.webContents.hung = true; else d.phone.hung = true; asks(); await pass(700); d.goBack(d.cases); (w?.webContents.hung ? w.webContents : d.phone).hung = false; if (w && !w.gone) { w.webContents.words = []; w.destroy(); } await pass(100); if (d.asking()) d.press(false); };
const THERE = {
  "nothing, it waits": () => {}, "Try again": (d) => d.tryAgain(), "Try again, twice": async (d) => { d.tryAgain(); await pass(30); d.tryAgain(); },
  "Reload in the bar": (d) => d.shell.press("reload"), "Reload from the keyboard": (d) => { focusedWindow = d.win; d.cases.focus(); d.shell.reloadActive(false); },
  "Reload, it is slow, Go back": async (d) => { const was = d.neverArrives; d.neverArrives = true; d.shell.press("reload"); await pass(5000); if (!d.coverOf(d.cases)) throw new Broken("T", "no cover: this proves nothing"); d.goBack(d.cases); d.neverArrives = was; await pass(100); if (d.finds() !== "message") throw new Broken("T", `Go back, and it is ${d.finds()}`); },
  "Reload again and again, Go back": async (d) => { const was = d.neverArrives; d.neverArrives = true; for (let i = 0; i < 3; i++) { d.shell.press("reload"); await pass(6000); d.goBack(d.cases); await pass(200); } d.neverArrives = was; },
  "Sign out, Go back": (d) => heldUp(d, () => void d.shell.okToSignOut()), "an update restarts it, Go back": (d) => heldUp(d, () => void d.shell.okToEnd("Restart now")),
  "Sign out, and in again": async (d) => { d.shell.showCases("hide"); await pass(40000); d.shell.showCases("show"); }, "Sign out, and somebody else signs in": async (d) => { d.shell.showCases("none"); await pass(5000); d.shell.showCases("show"); d.found(); },
  "Back and Forward": async (d) => { for (const key of [false, true]) for (const by of [-1, 1]) { d.steps_(by, key); await pass(300); d.check(); } },
  "the phone wide, and back": async (d) => { d.shell.press("wide"); await pass(20000); d.shell.press("narrow"); }, "a second Cases window comes and goes": async (d) => { d.windowComes(d.cases, { outlivesOpener: true }); await pass(20000); d.children.at(-1).destroy(); },
  "a case from the phone": (d) => void d.shell.openCase(d.asked = CASES + "/case-77"), "a case from the phone, Go back": async (d) => { const was = d.neverArrives; d.neverArrives = true; void d.shell.openCase(CASES + "/case-77"); await pass(6000); d.goBack(d.cases); d.neverArrives = was; },
  "a case from the phone, too slow": async (d) => { const was = d.neverArrives; d.neverArrives = true; void d.shell.openCase(d.asked = CASES + "/case-77"); await pass(26000); d.neverArrives = was; }, "a file from the phone": async (d) => { const r = d.r, off = d.offline, on = d.online, never = d.neverArrives; d.offline = d.online = d.neverArrives = false; d.r = () => 0.15; void d.shell.openCase(CASES + "/file.pdf"); await pass(4000); d.r = r; d.offline = off; d.online = on; d.neverArrives = never; },
  "that page crashes": (d) => d.cases.dies(true), "that page crashes, Reload, Go back": async (d) => { const was = d.neverArrives; d.neverArrives = true; d.cases.dies(true); await pass(300); d.shell.press("reload"); await pass(6000); d.goBack(d.cases); d.neverArrives = was; await pass(200); if (!/message|cases/.test(d.finds())) throw new Broken("T", `Go back, and it is ${d.finds()}`); },
  "Calls to file": async (d) => { d.shell.noPhoneItem(); await pass(100); if (d.finds() === "message" && /Sign in/.test(d.notice?.text)) throw new Broken("T", `it says: ${d.notice.text}`); },
};
async function message(run) {
  let bad = 0, n = 0; const wrong = {};
  for (const [way, lands] of Object.entries(LANDS)) for (const [what, does] of Object.entries(THERE)) for (const back of [true, false]) {
    n++; const row = `${way} x ${what} x the internet is ${back ? "back" : "still gone"}`;
    const on = (d) => { d.neverArrives = d.offline = false; d.online = true; };
    const ok = await run(row, 1, async (d) => {
      const looks = async (s) => { for (let i = 0; i < s; i++) { await pass(1000); d.check(); } };
      d.r = () => 0.5; await lands(d); for (let i = 0; i < 9 && d.finds() !== "message"; i++) await looks(1); await looks(1); if (d.finds() !== "message") throw new Broken("T", `it never got there: ${d.finds()}`);
      if (back) on(d); else { d.online = false; d.offline = !d.neverArrives; }
      await does(d); await looks(60); if (!d.asking() || d.press(false)) await looks(1);
      if (!back) { if (d.finds() !== "message") throw new Broken("T", `no internet, and it is ${d.finds()}`); if (!d.cases.trip) d.tryAgain(); await looks(2); on(d); await looks(60); }
      if (d.finds() === "message" && d.cases.shows === "stopped") { d.tryAgain(); await looks(5); }
      if (d.finds() !== "cases") throw new Broken("T", `the internet is back, and it is ${d.finds()}`);
      if (d.asked && d.cases.url !== d.asked) throw new Broken("T", `they asked for ${d.asked}, and it is ${d.cases.url}`);
      d.over = true;
    });
    if (!ok) { bad++; (wrong[day.failed?.message || Object.values(run.broke).flat().at(-1).split("\n")[0].split(": ").slice(1).join(": ")] ??= []).push(row); }
  }
  for (const [why, rows] of Object.entries(wrong)) console.log(`BROKEN ${rows.length} rows, ${why}\n         ${process.env.ALL ? rows.join("\n         ") : rows[0]}`);
  console.log(`${bad ? "BROKEN" : "ok    "} "Cases didn't load", every way in, everything done there, internet or not: ${n} rows, ${bad} wrong`);
  return bad;
}
/** Every command in the table, under every cover. "works" must leave the question alone too. */
const COVERS = {
  "Sign out": async (d) => { d.cases.hung = true; void d.shell.okToSignOut(); await pass(400); },
  "Quit": async (d) => { d.cases.hung = true; d.end("Close anyway"); await pass(400); },
  "Quit, with Cases turned on meanwhile": async (d) => { d.shell.showCases("none"); d.cases = null; d.phone.hung = true; d.end("Close anyway"); await pass(400); d.shell.showCases("show"); },
  "Quit, with a crashed page waiting for its repair": async (d) => { d.second(); d.cases.hung = true; d.end("Close anyway"); await pass(400); d.children[0].webContents.dies(true); await pass(10); },
};
const ABOUT = (d, name) => ({ zoom: 0.5, "open-case": CASES + "/other", "case-link": "https://example.com/", "phone-link": "https://example.com/", dial: { number: "3175550100" }, "go-back": d.coverOf(d.cases || d.phone), "phone-item": null, "case-phone-item": d.cases, "case-tell": ["made up"], item: "texts", "call-button": ["mute", "CA1"], "text-reply": 1, "text-later": 1 })[name];
async function table(run) {
  let COMMANDS, FROM_CASES; try { ({ COMMANDS, FROM_CASES = new Set() } = require(path.join(DIST, "commands.js"))); } catch { return console.log("BROKEN no table of commands"), 1; }
  let bad = 0, n = 0;
  for (const [under, cover] of Object.entries(COVERS)) for (const [name, how] of Object.entries(COMMANDS)) {
    n++;
    const ok = await run(`${name} under ${under}`, 1, async (d) => {
      d.r = () => 0.5; await d.open(); d.shell.setPanel("open"); await cover(d); focusedWindow = d.win; d.phone.focus();
      if (!d.shell.locked) throw new Broken("D", "nothing is covered: this proves nothing");
      const g = d.shell.going, may = d.shell.may(name);
      if (may !== (!(FROM_CASES.has(name) && !d.shell.casesShown) && (how === "works" || (how === "drop-quit" && under === "Sign out")))) throw new Broken("D", `the gate says ${may}`);
      if (!may) {
        d.pressedUnder(name, () => d.shell.command(name, ABOUT(d, name))); if (d.failed) throw d.failed;
        const kept = [d.dials, d.outside, d.cases?.clicks, d.shell.panel].join(); // nor when the covers come off
        const loads = []; for (const p of d.pages()) p.on("did-start-navigation", (e) => loads.push([p, e.url]));
        d.wake(d.phone); d.cases && d.wake(d.cases); d.shell.stop(); await pass(4000);
        if (kept !== [d.dials, d.outside, d.cases?.clicks, d.shell.panel].join() || loads.some(([p, u]) => p === d.phone || u.endsWith("/other") || (p === d.cases))) throw new Broken("D", `it came later: ${loads.map((l) => l[1])}`);
      } else if (name !== "go-back") { d.shell.command(name, ABOUT(d, name)); if (d.shell.going !== g || !d.shell.locked) throw new Broken("D", "what was being asked is off"); }
      else { d.shell.command(name, ABOUT(d, name)); if (d.shell.going) throw new Broken("D", "Go back did nothing"); }
      d.over = true;
    });
    if (!ok) bad++;
  }
  // And with nothing covered, signed out: what comes from a case page is dropped, the rest works.
  for (const name of Object.keys(COMMANDS)) {
    n++;
    if (!(await run(`${name}, signed out`, 1, async (d) => { d.r = () => 0.5; await d.open(); d.shell.showCases("hide"); await pass(100); if (d.shell.may(name) === FROM_CASES.has(name)) throw new Broken("H", `the gate says ${!FROM_CASES.has(name)}`); d.over = true; }))) bad++;
  }
  console.log(`${bad ? "BROKEN" : "ok    "} every command under every cover: ${n} presses, ${bad} wrong`);
  return bad;
}
(async () => {
  const broke = {};
  const run = async (name, seed, how) => { day = new Day(seed); focused = null; try { await how(day); day.check(); } catch (e) { const b = e instanceof Broken ? e : day.failed instanceof Broken ? day.failed : null; if (!b) throw e; (broke[b.rule] ??= []).push(`${name}: ${b.message}\n     ${day.trail.slice(-9).join(" > ")}`); return false; } finally { day.over = true; } return true; };
  process.on("unhandledRejection", (e) => { if (!(e instanceof Broken)) { console.error(e); process.exit(2); } });
  for (const [name, how] of Object.entries(WRITTEN)) console.log(`${(await run(name, 1, how)) ? "ok    " : "BROKEN"} ${name}`);
  await table(run); run.broke = broke; await message(run);
  for (let s = FIRST; s < FIRST + DAYS; s++) await run(`seed ${s}`, s, (d) => d.live());
  const n = Object.values(broke).reduce((a, b) => a + b.length, 0) + (NO_TABLE ? 1 : 0);
  for (const [rule, list] of Object.entries(broke).sort()) console.log(`BROKEN ${rule}, ${list.length} days. First: ${list[0]}`);
  if (process.env.ALL) for (const l of Object.values(broke).flat()) console.log("- " + l.replace("\n", process.env.ALL === "2" ? " <<" : "\n").split("\n")[0]);
  console.log(`check-cover: ${Object.keys(WRITTEN).length} written days and ${DAYS} days of ${STEPS} steps, ${n} broken. ${JSON.stringify(seen)}`);
  finished = true;
  process.exit(n ? 1 : 0);
})();
