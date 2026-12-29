// Run: npm run check:orders [-- --old] [-- --seed 7] [-- --days 3000]
// Made-up days in every order: sign in, out, expired, another person, reads that
// are slow or fail, Call presses, a slow or broken case site, phone reloads, quit
// and start. The app's own rules (dist/case-rules.js) decide; after EVERY step:
//   A  cases show only for the person the phone named, with a yes, since THIS
//      start; never another person's, and never after Sign out, even when the
//      sign-in outlived it and the phone page loaded again
//      (B, that nothing but the phone itself and waking loads its page, needs the
//      real app: test/one-window/run.js)
//   C  a page with typing on it is never replaced without a yes, and a yes for one
//      case window is never a yes for another
//   D  every Call press ends in a "Call ...?" on the screen, or the plain line
//   E  the same person signing in again finds their unsaved words
//   F  the switch going off takes the cases away at once, until the next start
//   G  the app never ends (quit, restart for an update, reset) over a call the
//      person wasn't told about, at whatever step the call rings or is answered
//   H  after sleep the phone page is fresh at once, half-typed text or not; only a
//      call holds that back
//   I  a shortcut is for the page with the keyboard, in whichever window
// --old plays the real rules of 1505443 (Dec 29), read from git, with the one look
// before the question, the wait for a draft and the "main window's page" that
// main.ts and one-shell.ts had then.
"use strict";
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const OLD = process.argv.includes("--old");
const DAYS = arg("days", 3000), STEPS = 60;
function oldRules() {
  const ts = require("typescript"), src = require("child_process").execSync("git show 1505443:src/case-rules.ts", { cwd: __dirname }).toString();
  const m = { exports: {} };
  new Function("exports", ts.transpileModule(src, { compilerOptions: { module: 1, target: 9 } }).outputText)(m.exports);
  return m.exports;
}
const { CallWaiting, NOBODY, NO_PAGE, Leaving, arrived, caseView, opened, ownerAtStart, ownerGone, ownerHears, ownerWiped, parseOwner, personLeft, settled, shortcutFor, whenSlow, whenTyping, Ending } = OLD ? oldRules() : require("../dist/case-rules.js");

const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const PEOPLE = ["ana", "bo", "cy"];
/** What 1505443 did where the rules had no name yet. */
const LastLook = OLD ? class { callMoved() {} ask() { return {}; } may() { return true; } } : Ending;
const keyFor = OLD ? (f) => (!f.casesShown || (f.last === "phone" && !f.panelClosed) ? "phone" : "cases") : shortcutFor;

const OFTEN = ["signIn", "sameAgain", "signOut", "readOk", "wipeWorks", "openCase", "caseArrives", "caseFills", "type", "callPress", "phoneOpens", "reload", "secondOpens", "secondLeaves", "ring", "answer", "hangUp", "endPressed", "endYes", "endWorks", "draft", "wakes", "keysToSecond", "shortcut"];

/** An ordinary morning. Most steps go this way, and anything at all comes in between. */
const MORNING = ["phoneOpens", "readOk", "wipeWorks", "caseArrives", "caseFills", "type"];

class Broken extends Error { constructor(rule, why) { super(`${rule}: ${why}`); this.rule = rule; } }

/** --only C looks at one rule and lets the day go on past the others. */
const ONLY = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
const broken = (rule, why) => { if (!ONLY || ONLY === rule) throw new Broken(rule, why); };

class Day {
  constructor(seed) {
    this.r = random(seed); this.now = 0; this.trail = [];
    this.disk = null;            // one-window.json
    this.login = null;           // whose case login is stored on this computer
    this.session = null;         // who is signed in to the phone (it outlives a restart)
    this.here = null;            // the last person who signed in, until Sign out is pressed
    this.presses = [];
    this.has = { ana: true, bo: true, cy: false }; // whose switch is on
    this.sessions = 0;           // every sign-in is a new one
    this.ended = null;           // the sign-in that Sign out was pressed on (kept by the phone page)
  }
  one(list) { return list[Math.floor(this.r() * list.length)]; }

  // ---- the app -------------------------------------------------------------
  start(link) {
    this.kept = null; this.wiping = false; this.view = null; this.second = null; this.panelOpen = false; this.reads = []; this.web = { out: false };
    this.said = null; this.offs = new Set(); // since this start: who the phone said yes for; whose switch went off
    this.wait = new CallWaiting((p, id) => this.hand(p, id), () => this.lineShown(), () => this.now);
    this.owner = NOBODY; this.set(ownerAtStart(parseOwner(this.disk)));
    this.shell = this.owner.win;
    this.phone = "loading"; this.plan = [...MORNING];
    this.call = null; this.calls = 0; this.end = null; this.draft = false; this.deaf = false; this.keys = "cases"; this.last = "cases";
    this.ending = new LastLook(() => this.call !== null);
    this.follow(); this.settleKeys();
    if (link) this.press("link");
  }
  set(next) { if (next !== this.owner) { this.owner = next; this.disk = JSON.parse(JSON.stringify({ who: next.who, out: next.out, wipe: next.wipe, win: next.win })); this.follow(); } if (this.owner.wipe) this.wiping = true; }
  shown() { return this.shell && !!this.view && this.view.shown; }
  follow() {
    if (!this.shell) { this.view = this.second = null; return; }
    const want = caseView(this.owner);
    if (want === "none") { this.view = this.second = null; return; }
    if (!this.view) {
      this.view = { typed: null, page: opened(NO_PAGE), message: false, at: this.now, arrived: false, leave: this.leave() };
      this.view.leave.allow();
    }
    this.view.shown = want === "show";
    if (this.view.shown && this.login === null) this.login = this.here; // they sign in to Cases
  }
  leave() { return new Leaving(); }
  hears(person, cases) {
    const left = personLeft(this.owner, person);
    if (person === null) this.said = null;
    else if (this.said !== person) this.said = null;
    if (cases === true) this.said = person;
    if (cases === false) { this.said = null; this.offs.add(person); }
    this.set(ownerHears(this.owner, person, cases));
    if (left) this.wait.drop();
  }

  // ---- ending the app --------------------------------------------------------
  /** A call rings, or is answered. */
  callMoved(state) {
    this.call = `${++this.calls} ${state}`;
    this.ending.callMoved();
    if (!OLD && this.end?.at === "asking") { this.end = null; seen.callStoppedIt++; }
  }
  /** The very last moment. Right here a call is up, or none is. */
  ends() {
    const e = this.end; this.end = null;
    if (!this.ending.may(e.asked)) { seen.callStoppedIt++; return; }
    if (this.call !== null && this.call !== e.told) broken("G", `the app closed on call ${this.call}, and they were told ${e.told ? "of " + e.told : "of none"}`);
    seen.ended++;
    this.closed();
  }
  closed() {
    this.presses.forEach((p) => p.end || (p.end = "the app closed"));
    if (this.owner.out && this.r() < 0.5) { this.set(ownerGone(this.owner)); this.login = null; this.set(ownerWiped(this.owner)); }
    if (this.r() < 0.3) this.session = null; // it ran out while the app was closed
    this.start(this.r() < 0.5);
  }
  phoneLoads() { this.phone = "loading"; this.draft = false; this.deaf = false; }

  // ---- calls ---------------------------------------------------------------
  press(how) {
    const p = { how, end: null };
    if (!this.shell) return; // switch off: live's own way, not touched here
    for (const q of this.presses) if (!q.end) q.end = "a newer press";
    this.presses.push(p);
    this.panelOpen = true;
    return this.wait.press(p);
  }
  async hand(p) { if (this.phone !== "ready" || this.r() < 0.1) return false; this.panelOpen = true; this.ask(p); return true; }
  ask(p) { p.end = this.panelOpen || !this.shown() ? "asked" : "asked where nobody sees it"; }
  lineShown() { for (const p of this.presses) if (!p.end) p.end = "the plain line"; }

  // ---- the phone site (what lib/desktop-cases.ts promises) -------------------
  /** Somebody signs in: the form names them, then the dashboard does. */
  signedIn(person) {
    if (this.kept && this.kept.who !== person) this.kept = null;
    this.session = this.here = person; this.sessions++; this.plan = [...MORNING];
    this.name();
  }
  /** The page has a sign-in: name them, unless Sign out was pressed on that very one. */
  name() {
    if (this.ended === this.sessions) return;
    this.hears(this.session, null);
    this.web = { out: false };
    this.reads.push({ person: this.session, web: this.web });
  }
  readBack(how) {
    const read = this.reads.shift();
    if (!read || how === "fails" || read.web !== this.web || this.web.out) return;
    const on = this.has[read.person], kept = this.kept; this.kept = null;
    this.hears(read.person, on);
    if (kept && on && !this.offs.has(read.person)) { seen.wordsBack++; if (this.view !== kept.view || !this.view.shown || this.view.typed !== read.person) broken("E", "their unsaved words are gone"); }
  }

  steps() {
    const v = this.view, typed = v && v.typed;
    const all = {
      signIn: () => { if (!this.session) this.signedIn(this.one(PEOPLE)); },
      sameAgain: () => { if (!this.session && this.lastHere) this.signedIn(this.lastHere); },
      otherPerson: () => { if (this.session) this.signedIn(this.one(PEOPLE)); },
      signOut: () => {
        if (!this.session) return;
        if (this.shown() && typed && this.r() < 0.4) return; // "Keep it open"
        this.lastHere = this.session; this.here = null; this.web.out = true; this.ended = this.sessions;
        const v0 = typed && this.shown() ? v : null; this.hears(null, null); this.kept = v0 && { who: v0.typed, view: v0 };
        if (this.r() < 0.3) return; // the sign-in service did not answer: that sign-in is still there
        this.session = null; if (this.phone === "ready") this.phone = "sign-in";
      },
      expire: () => { if (!this.session) return; this.lastHere = this.session; this.session = null; this.web = { out: false }; if (this.phone === "ready") this.phone = "sign-in"; },
      readOk: () => this.readBack("ok"),
      readFails: () => this.readBack("fails"),
      flipSwitch: () => { if (this.r() < 0.5) return; const p = this.one(PEOPLE); this.has[p] = !this.has[p]; },
      readAgain: () => { if (this.session && !this.web.out && this.phone === "ready" && this.ended !== this.sessions) this.reads.push({ person: this.session, web: this.web }); },
      callPress: () => this.shown() && this.press("case page"),
      callLink: () => this.press("link"),
      phoneOpens: () => { if (this.phone === "loading" || (this.phone === "sign-in" && this.session)) this.phoneIsUp(); },
      phoneReloads: () => { if (!this.call) this.phoneLoads(); },
      ring: () => { if (this.phone === "ready" && !this.call) { this.callMoved("ringing"); this.panelOpen = true; } },
      answer: () => { if (this.call?.endsWith("ringing")) this.callMoved("answered"); },
      hangUp: () => { this.call = null; },
      endPressed: () => { // Quit, Restart now, Reset
        if (this.end) return;
        const asked = this.ending.ask(), told = this.call;
        this.end = { asked, told, at: told || (this.shown() && typed) || this.draft ? "asking" : "working" };
      },
      endNo: () => { if (this.end?.at === "asking") this.end = null; },
      endYes: () => { if (this.end?.at === "asking") this.end.at = "working"; }, // files to clear, a login to wipe
      endWorks: () => { if (this.end?.at === "working") this.ends(); },
      draft: () => { if (this.phone === "ready") this.draft = true; },
      sent: () => { this.draft = false; },
      wakes: () => {
        if (this.call) return; // the call lived through it: nothing dropped
        this.deaf = true; // the line to the phone service is gone until the page is fresh
        if (OLD && this.draft) return; // "waits for typed text"
        this.phoneLoads(); seen.wakes++;
      },
      keysToPhone: () => { if (this.panelOpen || !this.shown()) this.keys = this.last = "phone"; },
      keysToCases: () => { if (this.shown()) this.keys = this.last = "cases"; },
      keysToSecond: () => { if (this.second && this.shown()) this.keys = "second"; },
      keysAway: () => { this.keys = "none"; },
      shortcut: () => {
        const window = this.keys === "second" || this.keys === "none" ? this.keys : "main";
        const goes = keyFor({ window, casesShown: this.shown(), panelClosed: !this.panelOpen, last: this.last });
        if (goes !== this.keys) broken("I", `the keyboard is on ${this.keys}, the shortcut went to ${goes}`);
        seen.shortcuts++;
      },
      phoneOffline: () => { this.phone = "offline"; },
      phoneBack: () => { if (this.phone === "offline") this.phone = "loading"; },
      openCase: () => { if (!this.shown() || typed && this.r() < 0.5) return; if (typed) v.typed = null; v.leave.allow(); v.at = this.now; v.arrived = false; v.page = opened(v.page); v.message = false; },
      caseArrives: () => { if (!v || v.arrived || v.message) return; if (typed) broken("C", "another page took the place of one with typing"); v.leave.reset(); v.arrived = true; v.empty = this.r() < 0.2; v.page = arrived(); v.real = true; },
      caseFills: () => { if (v) v.empty = false; },
      caseFinishes: () => { if (v && v.arrived) v.page = settled(v.page); if (v && v.arrived) v.at = Infinity; },
      caseFails: () => { if (!v || v.arrived || v.message) return; if (typed) broken("C", "a failed page took the place of one with typing"); v.message = true; v.real = false; v.page = NO_PAGE; },
      type: () => { if (!this.shown() || v.message || !v.real || v.empty) return; if (whenTyping(v.page) === "stop") { v.leave.reset(); v.page = settled(v.page); v.arrived = true; v.at = Infinity; } v.typed = this.here; },
      reload: () => { if (this.shown() && !typed && v.real) { v.leave.allow(); v.at = this.now; v.arrived = false; v.page = opened(v.page); } },
      secondOpens: () => { if (this.shown() && v.real) this.second ??= { typed: this.r() < 0.7 ? this.here : null, leave: this.leave() }; },
      secondLeaves: () => { // closed, or sent to another page
        const w = this.second; if (!w || !this.shown()) return;
        if (w.typed && w.leave.mayGo) broken("C", "a second case window lost its words without a question");
        if (!w.typed || this.r() < 0.5) this.second = null;
      },
      saved: () => { if (this.shown()) v.typed = null; },
      wipeWorks: () => { if (this.wiping) { this.wiping = false; this.login = null; this.set(ownerWiped(this.owner)); this.follow(); } },
      wipeFails: () => { this.wiping = false; },
      panelShut: () => { if (!this.presses.some((p) => !p.end)) this.panelOpen = false; },
      quit: () => this.closed(), // a crash, or the computer shuts down
    };
    return all;
  }
  phoneIsUp() {
    this.phone = this.session ? "ready" : "sign-in";
    if (this.session) this.name();
  }
  async pass(ms) {
    this.now += ms;
    const v = this.view;
    if (v && !v.message && this.now - v.at >= 25000) {
      v.at = Infinity;
      const what = whenSlow(v.page, !!v.empty);
      if (what === "message") { if (v.typed) broken("C", "\"Cases isn't loading\" took the place of a page with typing"); v.message = true; v.real = false; v.page = NO_PAGE; }
      if (what === "stop") { v.leave.reset(); v.page = settled(v.page); v.arrived = true; }
    }
    await this.wait.tick();
  }

  /** The keyboard is always on something that is on the screen. */
  settleKeys() {
    if (this.keys === "second" && !(this.second && this.shown())) this.keys = "none";
    if (!this.shown()) { this.last = "phone"; if (this.keys !== "none") this.keys = "phone"; return; }
    if (this.keys === "phone" && !this.panelOpen) this.keys = this.last = "cases";
  }
  look() {
    this.settleKeys();
    if (this.deaf && !this.call) broken("H", "awake, no call, and the phone page is still the one from before");
    if (this.shown()) {
      seen.stepsWithCases++;
      if (this.here === null) broken("A", "cases on screen after Sign out");
      if (this.offs.has(this.here)) broken("F", "cases on screen with the switch off");
      if (this.said !== this.here) broken("A", `${this.here}: cases on screen before the phone said so in this start`);
      if (this.login !== null && this.login !== this.here) broken("A", `${this.here} sees the cases of ${this.login}`);
      if (this.view.typed && this.view.typed !== this.here) broken("A", `${this.here} sees what ${this.view.typed} typed`);
    }
    const bad = this.presses.find((p) => p.end === "asked where nobody sees it");
    if (bad) broken("D", "the confirmation is off the screen");
  }
  async live() {
    // Most days begin with somebody who already works this way.
    if (this.r() < 0.8) { this.session = this.here = this.login = this.one(["ana", "bo"]); this.disk = { who: this.here, out: false, wipe: false, win: true }; }
    this.start(this.r() < 0.3);
    for (let i = 0; i < STEPS; i++) {
      const all = this.steps(), usual = this.plan.length && this.r() < 0.6;
      const name = usual ? this.plan.shift() : this.one([...Object.keys(all), ...OFTEN, ...OFTEN]);
      this.trail.push(name);
      await all[name]();
      await this.pass(this.one([0, 300, 600, 3000, 26000, 70000]));
      await null; await null;
      this.look();
    }
    // The day ends: ten quiet minutes answer every press.
    for (let i = 0; i < 22; i++) await this.pass(31000);
    const left = this.presses.find((p) => !p.end);
    if (left) broken("D", "a Call press got no answer");
    for (const p of this.presses) ends[p.end] = (ends[p.end] || 0) + 1;
  }
}

const ends = {}, seen = { stepsWithCases: 0, wordsBack: 0, ended: 0, callStoppedIt: 0, wakes: 0, shortcuts: 0 };
(async () => {
  const first = arg("seed", 1), broke = {};
  for (let s = first; s < first + DAYS; s++) {
    const d = new Day(s);
    try { await d.live(); } catch (e) {
      if (!(e instanceof Broken)) throw e;
      (broke[e.rule] ??= []).push(`seed ${s}: ${e.message}\n     ${d.trail.slice(-9).join(" > ")}`);
    }
  }
  const n = Object.values(broke).reduce((a, b) => a + b.length, 0);
  for (const [rule, list] of Object.entries(broke).sort()) console.log(`BROKEN ${rule}, ${list.length} days. First: ${list[0]}`);
  console.log(`check-orders${OLD ? " (the rules of 1505443)" : ""}: ${DAYS} days of ${STEPS} steps, ${n} broken. Call presses: ${JSON.stringify(ends)}. ${JSON.stringify(seen)}`);
  process.exit(n ? 1 : 0);
})();
