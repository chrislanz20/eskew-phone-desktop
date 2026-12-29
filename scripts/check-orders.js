// Run: npm run check:orders [-- --old] [-- --seed 7] [-- --days 3000]
// Made-up days in every order: sign in, out, expired, another person, reads that
// are slow or fail, Call presses, a slow or broken case site, phone reloads, quit
// and start. The app's own rules (dist/case-rules.js) decide; after EVERY step:
//   A  nobody sees another person's cases, or any after Sign out
//   B  the phone page is loaded only by itself, never for a Call
//   C  a page with typing on it is never replaced without a yes
//   E  the same person signing in again finds their unsaved words
//   D  every Call press ends in a "Call ...?" on the screen, or the plain line
// --old plays the rules of 0d95439 (Dec 28) instead, and must break all four.
"use strict";
const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const OLD = process.argv.includes("--old");
const DAYS = arg("days", 3000), STEPS = 60;
const { CallWaiting, NOBODY, NO_PAGE, arrived, caseView, opened, ownerAtStart, ownerHears, ownerWiped, parseOwner, personLeft, settled, whenSlow, whenTyping } = OLD ? {} : require("../dist/case-rules.js");

const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const PEOPLE = ["ana", "bo", "cy"];
const HAS = { ana: true, bo: true, cy: false }; // whose switch is on

const OFTEN = ["signIn", "sameAgain", "signOut", "readOk", "wipeWorks", "openCase", "caseArrives", "caseFills", "type", "callPress", "phoneOpens"];

class Broken extends Error { constructor(rule, why) { super(`${rule}: ${why}`); this.rule = rule; } }

class Day {
  constructor(seed) {
    this.r = random(seed); this.now = 0; this.trail = [];
    this.disk = null;            // one-window.json
    this.login = null;           // whose case login is stored on this computer
    this.session = null;         // who is signed in to the phone (it outlives a restart)
    this.here = null;            // the last person who signed in, until Sign out is pressed
    this.presses = [];
  }
  one(list) { return list[Math.floor(this.r() * list.length)]; }

  // ---- the app -------------------------------------------------------------
  start(link) {
    this.kept = null; this.wiping = false; this.view = null; this.panelOpen = false; this.confirm = null; this.reads = []; this.web = { said: null, out: false };
    if (OLD) { this.on = this.disk === "on"; this.shell = this.on; }
    else {
      this.wait = new CallWaiting((p, id) => this.hand(p, id), () => this.lineShown(), () => this.now);
      this.owner = NOBODY; this.set(ownerAtStart(parseOwner(this.disk)));
      this.shell = this.owner.win;
    }
    this.phone = "loading"; this.loads = 1; this.byCall = 0;
    this.follow();
    if (link) this.press("link", true);
  }
  set(next) { if (next !== this.owner) { this.owner = next; this.disk = JSON.parse(JSON.stringify(next)); this.follow(); } if (this.owner.wipe) this.wiping = true; }
  shown() { return this.shell && !!this.view && this.view.shown; }
  follow() {
    if (!this.shell) { this.view = null; return; }
    const want = OLD ? (this.view || this.on ? "show" : "none") : caseView(this.owner);
    if (want === "none") this.view = null;
    else {
      if (!this.view) this.view = { typed: null, page: OLD ? null : opened(NO_PAGE), message: false, at: this.now, arrived: false };
      this.view.shown = want === "show";
      if (this.view.shown && this.login === null) this.login = this.here ?? this.session; // they sign in to Cases
    }
  }
  hears(person, cases) {
    if (OLD) { if (person === null) this.on = false; else if (cases !== null) this.on = cases; this.disk = this.on ? "on" : null; return; }
    const left = personLeft(this.owner, person);
    this.set(ownerHears(this.owner, person, cases));
    if (left) this.wait.drop();
  }

  // ---- calls ---------------------------------------------------------------
  press(how, cold) {
    const p = { how, end: null };
    if (!this.shell) return; // switch off: live's own way, not touched here
    for (const q of this.presses) if (!q.end) q.end = "a newer press";
    this.presses.push(p);
    if (OLD) {
      if (!cold) this.panelOpen = true; // 0d95439 never opened it on a cold start
      if (this.phone === "ready") this.ask(p);
      else { this.phone = "loading"; if (!cold) this.byCall++; this.after = p; }
      return;
    }
    this.panelOpen = true;
    return this.wait.press(p);
  }
  async hand(p) { if (this.phone !== "ready" || this.r() < 0.1) return false; this.panelOpen = true; this.ask(p); return true; }
  ask(p) { p.end = this.panelOpen || !this.shown() ? "asked" : "asked where nobody sees it"; }
  lineShown() { for (const p of this.presses) if (!p.end) p.end = "the plain line"; }

  // ---- the phone site (what lib/desktop-cases.ts promises) -------------------
  /** The dashboard, or the sign-in form, learns who is in. */
  signedIn(person) {
    const kept = this.kept; this.kept = null;
    this.session = this.here = person;
    if (!OLD) this.hears(person, null);
    if (kept && kept.who === person && !OLD) { seen.wordsBack++; if (this.view !== kept.view || !this.view.shown || this.view.typed !== person) throw new Broken("E", "their unsaved words are gone"); }
    this.web = { said: person, out: false };
    this.reads.push({ person, web: this.web });
  }
  readBack(how) {
    const read = this.reads.shift();
    if (!read || how === "fails" || read.web !== this.web || this.web.out) return;
    this.hears(read.person, HAS[read.person]);
  }

  steps() {
    const v = this.view, typed = v && v.typed;
    const all = {
      signIn: () => { if (!this.session) this.signedIn(this.one(PEOPLE)); },
      sameAgain: () => { if (!this.session && this.lastHere) this.signedIn(this.lastHere); },
      otherPerson: () => { if (this.session) this.signedIn(this.one(PEOPLE)); },
      signOut: () => {
        if (!this.session) return;
        if (!OLD && this.shown() && typed && this.r() < 0.4) return; // "Keep it open"
        this.lastHere = this.session; this.session = this.here = null; this.web.out = true;
        const v0 = typed ? v : null; this.hears(null, null); this.kept = v0 && { who: v0.typed, view: v0 }; if (this.phone === "ready") this.phone = "sign-in";
      },
      expire: () => { if (!this.session) return; this.lastHere = this.session; this.session = null; this.web = { said: null, out: false }; if (this.phone === "ready") this.phone = "sign-in"; },
      readOk: () => this.readBack("ok"),
      readFails: () => this.readBack("fails"),
      readAgain: () => { if (this.session && this.phone === "ready") this.reads.push({ person: this.session, web: this.web }); },
      callPress: () => this.shown() && this.press("case page"),
      callLink: () => this.press("link"),
      phoneOpens: () => { if (this.phone === "loading" || (this.phone === "sign-in" && this.session)) this.phoneIsUp(); },
      phoneReloads: () => { this.phone = "loading"; this.loads++; },
      phoneOffline: () => { this.phone = "offline"; },
      phoneBack: () => { if (this.phone === "offline") this.phone = "loading"; },
      openCase: () => { if (!this.shown() || typed && this.r() < 0.5) return; if (typed) v.typed = null; v.at = this.now; v.arrived = false; if (!OLD) v.page = opened(v.page); v.message = false; },
      caseArrives: () => { if (!v || v.arrived || v.message) return; if (typed) throw new Broken("C", "another page took the place of one with typing"); v.arrived = true; v.empty = this.r() < 0.2; if (!OLD) v.page = arrived(); v.real = true; },
      caseFills: () => { if (v) v.empty = false; },
      caseFinishes: () => { if (v && v.arrived && !OLD) v.page = settled(v.page); if (v && v.arrived) v.at = Infinity; },
      caseFails: () => { if (!v || v.arrived || v.message) return; if (typed) throw new Broken("C", "a failed page took the place of one with typing"); v.message = true; v.real = false; if (!OLD) v.page = NO_PAGE; },
      type: () => { if (!this.shown() || v.message || !v.real || v.empty) return; if (!OLD && whenTyping(v.page) === "stop") { v.page = settled(v.page); v.arrived = true; v.at = Infinity; } v.typed = this.here; },
      saved: () => { if (this.shown()) v.typed = null; },
      wipeWorks: () => { if (this.wiping) { this.wiping = false; this.login = null; this.ended = false; this.set(ownerWiped(this.owner)); this.follow(); } },
      wipeFails: () => { this.wiping = false; },
      panelShut: () => { if (!this.presses.some((p) => !p.end)) this.panelOpen = false; },
      quiet: () => { // the window is rebuilt when nothing would be lost
        const want = OLD ? this.on : this.owner.win;
        if (want === this.shell || typed || (!OLD && (this.wait.waiting || this.owner.wipe))) return;
        this.shell = want; this.view = null; this.phone = "loading"; this.loads++; this.follow();
      },
      quit: () => { // quit, an update, or a crash; what was typed goes with a yes
        this.presses.forEach((p) => p.end || (p.end = "the app closed"));
        if (!OLD && this.owner.out && this.login) this.ended = true; // that sign-in to Cases is over
        if (!OLD && this.owner.out && this.r() < 0.5) { this.set(ownerAtStart(this.owner)); this.login = null; this.ended = false; this.set(ownerWiped(this.owner)); }
        this.start(this.r() < 0.5);
      },
    };
    return all;
  }
  phoneIsUp() {
    this.phone = this.session ? "ready" : "sign-in";
    if (this.session) { if (!OLD) this.hears(this.session, null); this.here = this.session; this.web = { said: this.session, out: false }; this.reads.push({ person: this.session, web: this.web }); }
    if (OLD && this.after && this.phone === "ready") { this.ask(this.after); this.after = null; }
  }
  async pass(ms) {
    this.now += ms;
    const v = this.view;
    if (v && !v.message && this.now - v.at >= 25000) {
      v.at = Infinity;
      const what = OLD ? "message" : whenSlow(v.page, !!v.empty);
      if (what === "message") { if (v.typed) throw new Broken("C", "\"Cases isn't loading\" took the place of a page with typing"); v.message = true; v.real = false; if (!OLD) v.page = NO_PAGE; }
      if (what === "stop") { v.page = settled(v.page); v.arrived = true; }
    }
    if (!OLD) await this.wait.tick();
  }

  look() {
    if (this.shown()) {
      seen.stepsWithCases++;
      if (this.ended) throw new Broken("A", "a case login that ended with Sign out and a quit is still used");
      if (this.here === null) throw new Broken("A", "cases on screen after Sign out");
      else if (this.login !== null && this.login !== this.here) throw new Broken("A", `${this.here} sees the cases of ${this.login}`);
      if (this.view.typed && this.view.typed !== this.here) throw new Broken("A", `${this.here} sees what ${this.view.typed} typed`);
    }
    if (this.byCall) throw new Broken("B", "the phone page was loaded for a Call");
    const bad = this.presses.find((p) => p.end === "asked where nobody sees it");
    if (bad) throw new Broken("D", "the confirmation is off the screen");
  }
  async live(only) {
    // Most days begin with somebody who already works this way.
    if (this.r() < 0.8) { this.session = this.here = this.login = this.one(["ana", "bo"]); this.disk = OLD ? "on" : { who: this.here, out: false, wipe: false, win: true }; }
    this.start(this.r() < 0.3);
    for (let i = 0; i < STEPS; i++) {
      const all = this.steps(), name = this.one([...Object.keys(all), ...OFTEN, ...OFTEN]);
      this.trail.push(name);
      await all[name]();
      await this.pass(this.one([0, 300, 600, 3000, 26000, 70000]));
      await null; await null;
      this.look();
    }
    // The day ends: two quiet minutes answer every press.
    for (let i = 0; i < 4 && !OLD; i++) await this.pass(31000);
    const left = this.presses.find((p) => !p.end);
    if (left && !OLD) throw new Broken("D", "a Call press got no answer");
    for (const p of this.presses) ends[p.end] = (ends[p.end] || 0) + 1;
  }
}

const ends = {}, seen = { stepsWithCases: 0, wordsBack: 0 };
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
  console.log(`check-orders${OLD ? " (the rules of 0d95439)" : ""}: ${DAYS} days of ${STEPS} steps, ${n} broken. Call presses: ${JSON.stringify(ends)}. ${JSON.stringify(seen)}`);
  process.exit(n ? 1 : 0);
})();
