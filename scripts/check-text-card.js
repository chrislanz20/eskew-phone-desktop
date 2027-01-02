// The card of a new text (src/text-card.ts), in its own code and timers, with a made-up page: one that is quick, slow (up to
// four seconds), never answers, or is gone for a while. First written days, then many made-up ones. Nothing here is real.
"use strict";
const path = require("path"), { mock } = require("node:test");
const real = (host) => { const { TextCard } = require(path.join(__dirname, "../dist/text-card.js")); const c = new TextCard(host); return { add: (t) => c.add(t), drawn: (n) => c.drawn(n), hold: (n, on) => c.hold(n, on), gone: () => c.gone(), ready: () => c.ready(), drop: () => c.drop(), settle: () => c.settle(), press: (n) => c.pressed(n), passes: () => c.is === "fading" }; };
const make = process.env.CARD ? require(process.env.CARD) : real; // another card, to compare
mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
const NOTE = 8000, DRAWN = 3000, FADE = 300, STEP = 10, flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function day() {
  const d = { call: false, away: false, mouse: false, slow: 0, never: false, dead: false, wrong: [], log: [] };
  const pg = { n: null, words: "", fades: false }; let life = 0, free = 0, was = "", since = 0, other = 0;
  const v = { up: false, setVisible(x) { this.up = x; }, webContents: { isFocused: () => false, isDestroyed: () => false } };
  const page = (s) => { // what assets/note.html does with it
    pg.words = s ? s.words : ""; pg.fades = !!(s && s.fades); if (!s) return;
    const next = pg.n !== s.n; pg.n = s.n; if (next) { const l = life; setTimeout(() => l === life && d.card.drawn(s.n), 5); if (d.mouse) setTimeout(() => l === life && d.card.hold(s.n, true), 6); }
  };
  d.pg = pg; d.v = v; d.asks = [];
  d.card = make({ make: () => v, place: () => d.card.settle(), seat: () => (d.call ? "waits" : d.away ? "later" : "here"), show: () => (v.up = true), mouseOn: () => d.mouse, nothingMoves: () => false, focusLast() {},
    send(_v, s) { // one thing after the other, as a page does it
      if (d.dead || (d.never && s)) return; const l = life; s = s && { ...s }; free = Math.max(free, Date.now()) + (s && !s.fades ? d.slow : 0); const at = free - Date.now(); if (at) setTimeout(() => l === life && page(s), at); else page(s);
    } }, v, d);
  d.text = (words) => { if (d.away) return; const a = { words, at: Date.now(), said: null }; d.asks.push(a); d.card.add({ name: "Pat Sample", words, number: "+13175550123" }).then((x) => { a.said = x; a.seen = v.up || d.call; }); };
  d.crash = (back) => { life++; free = 0; d.dead = true; Object.assign(pg, { n: null, words: "", fades: false }); d.card.gone(); setTimeout(() => { d.dead = false; d.card.ready(); }, back); };
  d.over = (on) => { d.mouse = on; if (v.up) d.card.hold(pg.n, on); };
  const say = (what) => d.wrong.includes(what) || d.wrong.push(what);
  d.held = false; // in this day a mouse may hold a card: then nothing says how long it stays
  d.pass = async (ms) => { for (let i = 0; i < ms; i += STEP) { mock.timers.tick(STEP); await flush();
    if (v.up && !d.card.passes() && (pg.fades || !pg.words)) say("nobody can see it, and it takes clicks");
    const now = v.up ? pg.words : ""; if (now !== was) { was = now; since = Date.now(); }
    if (now && !d.held && Date.now() - since > NOTE + DRAWN + FADE + 3 * STEP) say("it stays longer than its time and one drawing");
    for (const a of d.asks) { if (a.said === null && Date.now() - a.at > 2 * DRAWN + 3 * STEP) say("a text's page never hears whether it has a card"); if (a.said && !a.seen) say("it says that a text has a card, and there is none"); }
    d.asks = d.asks.filter((a) => a.said === null); } };
  /** Reply on what is to be seen now: whose text is that? */
  d.reply = () => d.card.press(pg.n)?.words ?? null;
  return d;
}

let bad = 0, n = 0; const ok = (what, good, more = "") => { n++; if (!good) { bad++; console.log("WRONG", what, more); } };
const at = (d, end = "") => `${d.v.up ? "up" : "not up"} "${d.pg.words}" ${d.wrong.join()} ${end}`;
(async () => {
  let d = day(); d.text("one"); await d.pass(20); ok("a text: its card is up at once", d.v.up && d.pg.words === "one"); await d.pass(7900); ok("for its full time", d.v.up && !d.pg.fades); await d.pass(200); ok("it fades", d.pg.fades && d.card.passes()); await d.pass(300); ok("and is gone", !d.v.up && !d.pg.words);

  // The page stops drawing, and texts go on coming.
  d = day(); d.text("one"); await d.pass(1000); d.never = true; const said = [d.asks.length]; let gone = 0; const all = [];
  for (let i = 0; i < 6; i++) { d.text("more " + i); all.push(d.asks.at(-1)); for (let t = 0; t < 2000; t += 100) { await d.pass(100); if (!d.v.up && !gone) gone = i * 2000 + t + 100; } } await d.pass(4000);
  ok("no more drawings, six more texts two seconds apart: the first card goes three seconds after the first of them", gone >= 2900 && gone <= 3200, `${gone} ms`); ok("and none of them says it was shown", all.every((a) => a.said === false), all.map((a) => a.said).join()); ok("and nothing else is wrong", !d.wrong.length, at(d)); d.never = false; d.text("well again"); await d.pass(20); ok("drawn again: the next has its card", d.v.up && d.pg.words === "well again");

  // Each drawing takes 2.5 seconds.
  d = day(); d.slow = 2500; let first = 0, dark = 0; const seen = new Set();
  for (let i = 0; i < 6; i++) { d.text("slow " + i); for (let t = 0; t < 2000; t += 100) { await d.pass(100); if (d.v.up) { first ||= i * 2000 + t + 100; seen.add(d.pg.words); } else if (first) dark += 100; } } for (let t = 0; t < 5000; t += 100) { await d.pass(100); if (d.v.up) seen.add(d.pg.words); else dark += 100; }
  ok("slow drawings, six texts two seconds apart: the first drawn one is up", first >= 2400 && first <= 2700, `${first} ms`); ok("and there is a card all the time, the newest at the end", !dark && seen.has("slow 5") && seen.size >= 4, `${dark} ms without, ${[...seen].join()}`); ok("and nothing else is wrong", !d.wrong.length, at(d));

  d = day(); d.text("one"); await d.pass(1000); d.slow = 2000; d.text("two"); await d.pass(1000); ok("Reply while the next is being drawn: the one that is to be seen", d.reply() === "one" && !d.v.up); await d.pass(3000); ok("and it stays closed", !d.v.up && !d.pg.words, at(d));
  d = day(); d.text("one"); await d.pass(8100); d.slow = 2000; d.text("two"); await d.pass(400); ok("it fades and the next is slow: nothing there", !d.v.up); await d.pass(1700); ok("then the next", d.v.up && d.pg.words === "two" && !d.pg.fades, at(d));
  d = day(); d.text("one"); await d.pass(8100); d.card.hold(d.pg.n, false); await d.pass(400); ok("nothing stops a fade", !d.v.up && !d.wrong.length, at(d));
  d = day(); d.text("one"); await d.pass(6500); d.slow = 2000; d.text("two"); await d.pass(2100); ok("drawn late, just as the one before is over: no gap", d.v.up && d.pg.words === "two", at(d)); await d.pass(7700); ok("and its full time starts then", d.v.up && !d.pg.fades, at(d)); await d.pass(700); ok("and it goes", !d.v.up);
  d = day(); d.held = true; d.text("one"); await d.pass(50); d.mouse = true; await d.pass(15000); ok("under a mouse that never moved: it waits", d.v.up && !d.pg.fades); d.mouse = false; await d.pass(3500); ok("and goes once that is away", !d.v.up);
  d = day(); d.text("one"); await d.pass(1000); d.crash(500); await d.pass(20); ok("its page is gone: nothing there", !d.v.up && !d.wrong.length, at(d)); await d.pass(600); ok("and back with its words", d.v.up && d.pg.words === "one", at(d));
  d = day(); d.call = true; d.text("waits"); await d.pass(100); ok("a call: it waits, and no word of it is on a page", !d.v.up && !d.pg.words && !d.asks.length); d.call = false; d.card.settle(); await d.pass(20); ok("and comes after it", d.v.up && d.pg.words === "waits");
  d = day(); d.slow = 1000; d.text("for who was here"); await d.pass(500); d.card.drop(); await d.pass(3000); ok("signed out while it is drawn: no word of it stays", !d.v.up && !d.pg.words);

  d = day(); d.slow = 1000; d.text("one"); await d.pass(500); d.text("two"); d.away = true; await d.pass(4000); ok("the window is locked while two are on their way: both pages hear that there is no card", !d.asks.length && !d.wrong.length, at(d));

  let seed = 20270102; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x80000000), pick = (x) => x[Math.floor(rnd() * x.length)], kinds = {};
  const DAYS = Number(process.env.DAYS || 400); for (let k = 0; k < DAYS; k++) {
    d = day(); d.held = k % 3 === 0;
    for (let i = 0; i < 25; i++) {
      const what = pick(["text", "text", "burst", "slow", "slow", "quick", "never", "crash", "call", "no call", "moves", "out", "away", "back", "reply", ...(d.held ? ["mouse", "no mouse"] : [])]); d.log.push(what);
      if (what === "text") d.text("t" + i); else if (what === "burst") for (let j = 0; j < 5; j++) { d.text(`t${i}.${j}`); await d.pass(pick([10, 300, 1000, 2000, 2900])); }
      else if (what === "slow") d.slow = Math.floor(rnd() * 400) * 10; else if (what === "quick") { d.slow = 0; d.never = false; } else if (what === "never") d.never = true;
      else if (what === "crash") { if (!d.dead) d.crash(pick([100, 1000, 5000])); } else if (what === "call" || what === "no call") { d.call = what === "call"; d.card.settle(); } else if (what === "moves") d.card.settle();
      else if (what === "out") d.card.drop(); else if (what === "away" || what === "back") { d.away = what === "away"; d.card.settle(); }
      else if (what === "reply") { const w = d.pg.words, up = d.v.up && !d.card.passes(), got = d.reply(); if (got !== null && (!up || got !== w)) d.wrong.push("Reply opens another one than is to be seen"); } else d.over(what === "mouse");
      await d.pass(pick([10, 50, 200, 900, 3100, 8000]));
    }
    for (const w of d.wrong) { kinds[w] = (kinds[w] || 0) + 1; if (kinds[w] === 1) console.log("WRONG", w, "day", k, d.log.join(" ").slice(0, 300)); }
  }
  ok(`${DAYS} days of 25 turns`, !Object.keys(kinds).length, JSON.stringify(kinds));
  console.log(bad ? `check-text-card: ${bad} of ${n} wrong` : `check-text-card: ${n} checks and ${DAYS} days passed`); process.exit(bad ? 1 : 0);
})();
