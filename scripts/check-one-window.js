// Run: npm run check:one-window
// The rules of the one-window app, in plain node. The real app is driven by
// test/one-window/run.js.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const r = require("../dist/one-window.js");
let n = 0;
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const phone = "https://eskewphone.info", cases = "https://eskew-os.vercel.app";

// Whose cases (every order of events: scripts/check-orders.js).
const o = require("../dist/case-rules.js");
eq(o.parseOwner(null), o.NOBODY, "no file: today's app");
for (const odd of [{ on: true }, { who: 5, out: false, wipe: false, win: true }, { who: "a", win: "yes" }, []]) {
  const s = o.ownerAtStart(o.parseOwner(odd));
  eq([s.who, s.win, s.wipe, o.caseView(s)], [null, false, true, "none"], "an odd file: nobody's, and the login is cleared");
}
eq(o.ownerHears(o.NOBODY, "a", null), o.NOBODY, "somebody without the switch: nothing is written or cleared");
const never = o.ownerHears(o.NOBODY, "a", false);
eq([never.who, never.wipe, never.win, o.caseView(never)], [null, false, false, "none"], "switch off from the start: nothing kept, nothing cleared");
// A saved name is never enough: only the phone's own yes, since this start.
const saved = o.ownerAtStart(o.parseOwner({ who: "a", out: false, wipe: false, win: true, live: true }));
eq([o.caseView(saved), o.caseView(o.ownerHears(saved, "a", null)), o.caseView(o.ownerHears(saved, "a", true))], ["none", "none", "show"]);
const offNow = o.ownerHears(o.ownerHears(saved, "a", true), "a", false);
eq([o.caseView(offNow), o.caseView(o.ownerHears(offNow, "a", true)), o.ownerHears(offNow, "a", true).win], ["none", "none", true], "off at once; on again at the next start");
// A page that is on the screen stays; the message only when nothing came up.
const up = o.arrived();
eq([o.whenSlow(o.opened(o.NO_PAGE), true), o.whenSlow(o.opened(up), false), o.whenSlow(up, false), o.whenSlow(up, true)], ["message", "stop", "nothing", "message"]);
eq([o.whenTyping(up), o.whenTyping(o.opened(up)), o.whenTyping(o.opened(o.NO_PAGE))], ["nothing", "stop", "nothing"]);

// Where things sit, at every width a window can have. The phone page always has
// a real size, and nothing is ever left uncovered.
for (let w = 700; w <= 2600; w += 7) {
  const shut = r.layout(w, 800, "closed"), open = r.layout(w, 800, "open"), wide = r.layout(w, 800, "wide");
  eq(shut.cases.width, w, "closed: Cases fills it");
  assert(shut.phone.x >= w && shut.phone.width === 400 && shut.phone.height === 760);
  eq(open.phone.x + open.phone.width, w, "open: against the right edge");
  eq(open.cases.width, w < 1000 ? w : w - 400, "beside it, or over it under 1000");
  eq(wide.phone, { x: 0, y: 40, width: w, height: 760 }, "wide");
  eq(wide.cases, open.cases, "wide and back moves nothing");
}

// RULE 5: dialing ends in the phone site; 911 and friends never leave as a link.
for (const bad of ["eskewphone://dial?number=911", "eskewphone://dial?number=933", "tel:911", "tel:+911", "tel:9%2011", "tel:112", "tel:*67", `${phone}/calls?dial=911`, "eskewphone://dial", "eskewphone://hangup"]) {
  eq(r.routeFromCases(bad).to, "cannot-dial", bad);
}
eq(r.routeFromCases("eskewphone://dial?number=3175550100&name=Pat").to, "dial");
eq(r.routeFromCases("tel:(317)%20555-0100").to, "dial");
eq(r.routeFromCases(`${phone}/calls?dial=3175550100`).to, "dial");
eq(r.routeFromCases("eskewphone://open").to, "panel");

// RULE 1: no way to open the phone site a second time, from either side.
for (const p of ["", "/", "/calls", "/messages/x", "/login", "/team?x=1"]) {
  eq(["panel", "dial"].includes(r.routeFromCases(phone + p).to), true, "cases -> phone" + p);
  eq(r.routeFromPhone(phone + p).to, "nowhere", "phone -> phone" + p);
}
for (const odd of ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "ms-word:ofe|u|x", "about:blank", "x"]) {
  eq(r.routeFromCases(odd).to, "nowhere", odd);
  eq(r.routeFromPhone(odd).to, "nowhere", odd);
}
for (const fake of ["https://eskew-os.vercel.app.evil.test/", "http://eskew-os.vercel.app/", "https://user@eskew-os.vercel.app/", "https://eskewphone.info.evil.test/calls"]) {
  eq(r.isCasesUrl(fake) || r.isPhoneUrl(fake), false, fake);
}
eq(r.routeFromPhone(`${cases}/matters/1`).to, "cases");

const tf = [true, false];
for (const callActive of tf) for (const typed of tf) {
  // RULE 4: closing asks when anything would be lost, and only then.
  eq(r.leaveQuestion({ callActive, typed }) === null, !callActive && !typed);
}

// A yes is good for the call they were told about, and for no other.
let onCall = false;
const end = new o.Ending(() => onCall), quiet = end.ask();
eq([quiet.call, end.may(quiet)], [null, true], "no call: go");
onCall = true; end.callMoved();
eq(end.may(quiet), false, "a call began after the question");
const told = end.ask();
eq(end.may(told), true, "they were told it hangs up, and said yes");
end.callMoved();
eq(end.may(told), false, "answered, or another call, since they were told");
onCall = false;
eq(end.may(quiet), true, "over again: go");

// A shortcut is for the window with the keyboard.
for (const casesShown of tf) for (const panelClosed of tf) for (const last of ["cases", "phone"]) {
  eq(o.shortcutFor({ window: "second", casesShown, panelClosed, last }), "second");
  eq(o.shortcutFor({ window: "none", casesShown, panelClosed, last }), "none");
  eq(o.shortcutFor({ window: "main", casesShown, panelClosed, last }), casesShown && (panelClosed || last === "cases") ? "cases" : "phone");
}

// A phone page behind a closed panel is read on the first look, never left for later.
for (const read of tf) eq(o.phoneLook({ onScreen: true, read }), "picture", "on the screen: today's look");
eq([o.phoneLook({ onScreen: false, read: false }), o.phoneLook({ onScreen: false, read: true })], ["page", "later"]);

// Where a case page that leaves for another site ends up.
eq(r.redirectTarget(`${cases}/api/connect`, "https://login.example.com/x"), `${cases}/api/connect`);
eq(r.redirectTarget(`${cases}/f/1`, "https://a.supabase.co/storage/v1/x"), "https://a.supabase.co/storage/v1/x");

const have = new Set(["a.pdf", "a (1).pdf", "b"]);
eq(r.freeName("a.pdf", (x) => have.has(x)), "a (2).pdf");
eq(r.freeName("b", (x) => have.has(x)), "b (1)");
eq(r.freeName("..\\..\\x.exe", () => false).includes("\\"), false);

// RULE 2: the ring path never moves the keyboard.
const src = fs.readFileSync(path.join(__dirname, "../src/one-shell.ts"), "utf8");
const ring = src.slice(src.indexOf("  onRing(): void {"), src.indexOf("  onRingOver(): void {"));
assert(ring.length > 50 && !/focus/.test(ring), "onRing must not touch focus"); n++;
// Both sites keep the locks today's app has.
const main = fs.readFileSync(path.join(__dirname, "../src/main.ts"), "utf8");
for (const s of [src, main]) assert(!/nodeIntegration: true|contextIsolation: false|sandbox: false|webSecurity: false|allowRunningInsecureContent/.test(s)); n++;

console.log(`check-one-window: ${n} checks passed`);
