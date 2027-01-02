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

// Where things sit, at every size a window can have. The phone page always has a real size, Cases is never
// squeezed or moved by it, and the phone bar is never covered.
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
for (let w = 700; w <= 2600; w += 7) for (const h of [520, 640, 720, 800, 982, 1400]) {
  const shut = r.layout(w, h, "closed"), open = r.layout(w, h, "open"), wide = r.layout(w, h, "wide");
  const line = { x: 0, y: h - r.LINE_H, width: w, height: r.LINE_H }, card = { x: open.frame.x + 10, y: open.frame.y + 10, width: open.frame.width - 20, height: open.frame.height - 20 };
  eq(shut.cases, { x: 0, y: 40, width: w, height: h - 40 - r.LINE_H }, "Cases has all between the two bars");
  eq([open.cases, wide.cases], [shut.cases, shut.cases], "and the phone never moves it");
  eq([open.phone.width, open.phone.height > 360, open.phone.height <= 720], [400, true, true], "a real size");
  eq([shut.phone.x >= w, shut.phone.width, shut.phone.height], [true, open.phone.width, open.phone.height], "closed: beside the window, at the very size it opens with");
  assert(inside(card, open.cases) && inside(open.phone, card) && open.phone.y - card.y === r.HEAD_H, "the panel lies over Cases, with its own top");
  eq(wide.phone, { x: 0, y: 40, width: w, height: h - 40 }, "wide");
  for (const at of [shut, open]) assert(at.note.x >= -10 && apart({ ...at.note, width: at.note.width - 10, height: at.note.height - 10 }, line), "the card of a new text is above the bar");
  const seen = (n) => ({ x: n.x + 10, y: n.y + 10, width: n.width - 20, height: n.height - 20 });
  if (w >= 820) assert(apart(seen(open.note), card), `beside the open panel at ${w}`);
  eq([shut.free, open.free], [true, apart(open.note, card)], `over the whole panel it is not free: ${w}x${h}`);
  // A call's card: just so high, in the corner, no top of its own. One that is higher than the window ends at the top bar.
  for (const high of [120, 276, 366, 605, 3000]) {
    const at = r.layout(w, h, "open", { card: high, about: true }), box = seen(at.frame), max = h - 40 - r.LINE_H - 2 * 12 - 2;
    eq([at.phone.width, at.phone.height, at.cases], [400, Math.min(high, max), shut.cases], "just as high as it is");
    assert(inside(at.phone, box) && inside(box, at.cases) && at.phone.y - box.y === 1 && box.y + box.height === h - r.LINE_H - 12, "in the corner, just above the bar");
    if (w >= 820 || box.y - 40 >= 200) assert(at.free, `beside it or above it, there is room: ${w}x${h} ${high}`);
    eq(at.free, apart(at.note, box) && inside(seen(at.note), at.cases), `free is what it says, and then a text never lies on Answer: ${w}x${h} ${high}`);
  }
  eq(r.layout(w, h, "closed", { card: 300 }), shut, "closed is closed");
  eq(r.layout(w, h, "wide", { card: 300 }), wide, "and the full page the full page");
}

// The phone bar takes only what the phone page says, and only when it is exactly as agreed.
const b = require("../dist/phone-bar.js");
const good = { status: { text: "Available", more: "Calls ring here.", tone: "ok" }, counts: { calls: 1, texts: 0, voicemail: 2, chat: 3 }, at: "texts", title: "Texts", call: { id: "CA1", name: "Pat Sample", seconds: 72, muted: false, held: true, canTransfer: true, canNotes: false }, asks: false };
eq(b.readBar(good), good, "what it says is what is drawn");
eq(b.readBar({ ...good, call: null, at: null, title: "" }), { ...good, call: null, at: null, title: "Phone" });
for (const odd of [undefined, null, 5, "x", {}, { ...good, status: null }, { ...good, status: { text: "" } }, { ...good, at: "settings" }, { ...good, counts: 0 }, { ...good, call: {} }, { ...good, call: { ...good.call, id: 7 } }]) eq(b.readBar(odd), null, `no word at all: ${JSON.stringify(odd)}`);
eq(b.readBar({ ...good, counts: { calls: -3, texts: "9", voicemail: NaN, chat: 2.9 } }).counts, { calls: 0, texts: 0, voicemail: 0, chat: 2 }, "a count is a whole number or nothing");
eq(b.readBar({ ...good, call: { ...good.call, name: "  Pat\n\u202eSample ", muted: 1 } }).call.name, "Pat Sample");
eq(b.readText({ name: "Pat Sample", words: "Running late", number: "+13175550100" }), { name: "Pat Sample", words: "Running late", number: "+13175550100" });
// The height of a call's card: a page that never heard of it, one that has none now, one that has.
eq(["card" in b.readBar(good), b.readBar({ ...good, card: null }).card, b.readBar({ ...good, card: 365.2 }).card], [false, null, 366]);
for (const odd of [0, -4, NaN, Infinity, 1e9, "300", {}]) eq(b.readBar({ ...good, card: odd }).card, null, `no height: ${odd}`);
eq(b.readText({ name: "Pat Sample", words: "Hi", number: "+13175550100", about: " Sample, Pat \n OWI " }), { name: "Pat Sample", words: "Hi", number: "+13175550100", about: "Sample, Pat OWI" });
eq(b.readText({ name: "Ana Sample", words: "Hi", number: "", chat: "a1-b2_c3" }), { name: "Ana Sample", words: "Hi", number: "", chat: "a1-b2_c3" }, "a message from somebody here");
for (const odd of ["", "../x", "a b", 7, "x".repeat(81)]) eq(b.readText({ name: "Ana", words: "Hi", number: "", chat: odd }), null, `no such chat: ${odd}`);
for (const odd of [null, {}, { name: "Pat", words: "x" }, { name: "Pat", words: "", number: "+1317" }, { name: "Pat", words: "x", number: "nobody" }]) eq(b.readText(odd), null);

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
// Nobody is signed in there, however the page came to it.
for (const [p, is] of [["/calls", true], ["/messages/x", true], ["", true], ["/login", false], ["/login?next=/calls", false], ["/Login", false], ["//login", false], ["/auth/confirm", false], ["/install", false], ["/terms", false]]) eq(r.isSignedInPhone(phone + p), is, "signed in: " + p);
for (const u of ["", "about:blank", "file:///x/connection-error.html", `${cases}/calls`, "chrome-error://chromewebdata/"]) eq(r.isSignedInPhone(u), false, "signed in: " + u);
for (const odd of ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "ms-word:ofe|u|x", "about:blank", "x"]) {
  eq(r.routeFromCases(odd).to, "nowhere", odd);
  eq(r.routeFromPhone(odd).to, "nowhere", odd);
}
for (const fake of ["https://eskew-os.vercel.app.evil.test/", "http://eskew-os.vercel.app/", "https://user@eskew-os.vercel.app/", "https://eskewphone.info.evil.test/calls"]) {
  eq(r.isCasesUrl(fake) || r.isPhoneUrl(fake), false, fake);
}
eq(r.routeFromPhone(`${cases}/matters/1`).to, "cases");

// ONE RULE for where a link goes, and every way of opening one asks it: a phone page that could
// ring never leaves for the browser, however its address is written.
for (const p of ["/", "/calls", "/Calls", "//calls", "/calls/9", "/login", "/auth/x", "/newpage", "/share/../calls"]) for (const site of [phone, "http://eskewphone.info", "https://www.eskewphone.info", "https://me@eskewphone.info", "https://eskewphone.info."]) {
  eq(["panel", "dial"].includes(r.routeFromCases(site + p).to), true, `from Cases: ${site}${p}`);
  eq(r.routeFromPhone(site + p).to, "nowhere", `from the phone: ${site}${p}`);
  eq([r.browserLink("cases", site + p), r.browserLink("phone", site + p)], [null, null], `right-click: ${site}${p}`);
  eq(r.redirectTarget(`${cases}/go`, site + p), site + p, "a case page that sends them to the phone: decided by the phone's address");
}
eq(r.browserLink("cases", `${phone}/calls?dial=3175550100`), null);
for (const u of [`${phone}/share/recording/x`, "https://example.com/court", "http://example.com/"]) for (const side of ["cases", "phone"]) eq(r.browserLink(side, u), u, u);
eq([r.browserLink("cases", `${cases}/matters/1`), r.browserLink("phone", `${cases}/matters/1`)], [`${cases}/matters/1`, `${cases}/matters/1`], "a case may be opened in Chrome");
for (const u of ["tel:3175550100", "eskewphone://dial?number=3175550100", "javascript:alert(1)", "file:///x", "x"]) eq(r.browserLink("cases", u), null, u);

const tf = [true, false];
for (const callActive of tf) for (const typed of tf) {
  // RULE 4: closing asks when anything would be lost, and only then.
  eq(r.leaveQuestion({ callActive, typed }) === null, !callActive && !typed);
  eq(/isn't answering/.test(r.leaveQuestion({ callActive, typed, silent: true })), true, "a page that says nothing is asked about");
  for (const silent of tf) eq(/hangs up/.test(r.leaveQuestion({ callActive, typed, silent }) || ""), callActive, "in a call it says that closing hangs up");
}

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

const src0 = (f) => fs.readFileSync(path.join(__dirname, "../src", f), "utf8");
// "CASES DIDN'T LOAD": the page is asked whether it is there, nobody remembers it; and Try again is not a link, which
// would stop a load that is on its way (measured on Windows).
{
  const s = src0("one-shell.ts"), page = fs.readFileSync(path.join(__dirname, "../assets/cases-message.html"), "utf8"), pre = src0("cases-preload.ts");
  eq([/showingMessage|onMessage\s*=|messageUp\s*=/.test(s), (s.match(/casesFrame\(\)\?\.startsWith\("file:"\)/g) || []).length], [false, 1], "one question, asked of the page");
  eq([/href|eskewapp:/.test(page), /eskewapp:\/\/retry/.test(s)], [false, false], "Try again is no link");
  eq((pre.match(/cases:try/g) || []).length, 1); eq(/if \(location\.protocol === "file:"\) \{[^}]*"eskew:try"/.test(pre), true, "only the app's own page can ask for a try");
}
// ONE CALL STATE (phone-call.ts): what the page said last, and when.
{
  const { PhoneCall } = require("../dist/phone-call.js"); let t = 1e6; const c = new PhoneCall(90000, () => t), says = () => `${c.now} ${c.active}`;
  eq(says(), "null false"); c.heard(true); c.ring(); eq(says(), "ringing true"); c.ringOver(); eq(says(), "call true", "answered");
  c.gone(); eq(says(), "null false", "its page is gone"); eq(c.heard(false), false, "and a late no changes nothing"); eq(says(), "null false");
  c.heard(true); t += 60000; eq(c.heard(true), true, "still"); t += 60000; eq(says(), "call true", "the page said so a minute ago"); t += 30000; eq(says(), "null false", "nothing for 90 seconds, or a night asleep");
  c.ring(); eq(says(), "ringing false", "a ring from a page that never says it talks: it rings, and holds nothing back"); t += 90000; eq(says(), "null false");
  c.heard(true); c.ring(); c.heard(false); eq(says(), "null false", "over is over, for the ring too");
}
// And nobody has a copy of it: the shell asks, main.ts tells it only that something is another way now.
eq([/phoneStatus =|casesLoading|callActiveFlag/.test(src0("one-shell.ts") + src0("main.ts")), src0("main.ts").split("new PhoneCall(").length - 1], [false, 1]);

// RULE 2: the ring path never moves the keyboard.
const src = fs.readFileSync(path.join(__dirname, "../src/one-shell.ts"), "utf8");
const ring = src.slice(src.indexOf("  onRing(): void {"), src.indexOf("  /** Something about the call"));
assert(ring.length > 50 && !/focus/.test(ring), "onRing must not touch focus"); n++;
// Electron takes "undefined" for place 0, the very bottom: a view is put at a place that is counted, or at none at all (the top).
const puts = [...src.matchAll(/\.addChildView\(([^;]*)\);/g)].map((m) => m[1]);
assert(puts.length >= 4 && puts.every((p) => /^[\w.]+(, (0|p\.host\.children\.findIndex\(\(v\) => v === p\.view\) \+ 1))?$/.test(p)), "a view may be put under everything: " + puts.join(" | ")); n++;
// Both sites keep the locks today's app has.
const main = fs.readFileSync(path.join(__dirname, "../src/main.ts"), "utf8");
for (const s of [src, main]) assert(!/nodeIntegration: true|contextIsolation: false|sandbox: false|webSecurity: false|allowRunningInsecureContent/.test(s)); n++;
// And no view takes the keyboard because it loads.
assert((src.match(/new WebContentsView\(/g) || []).length === 4 && (src.match(/\.\.\.LEAVES_THE_KEYBOARD/g) || []).length === 4 && (main.match(/\.\.\.LEAVES_THE_KEYBOARD/g) || []).length === 1, "the phone, Cases, the covers, the panel's top, a new text and the bar: none takes the keyboard by loading"); n++;
assert(/ LEAVES_THE_KEYBOARD: Electron\.WebPreferences = \{ focusOnNavigation: false \};/.test(src) && /webPreferences: \{ \.\.\.this\.casesPrefs\(\), focusOnNavigation: true \}/.test(src), "and a second Cases window, which has nothing else in it, does"); n++;

// ONE GATE: every way to press something asks it, by a name in the table (commands.ts).
// scripts/check-cover.js presses every name under every cover; this finds a way around it.
const { COMMANDS, NO_GATE, FROM_CASES } = require("../dist/commands.js");
const read = (f) => fs.readFileSync(path.join(__dirname, "../src", f), "utf8").replace(/^\s*\/\/.*$/gm, "");
// What the phone page says goes with where it says it (one-shell.ts counts).
eq([/ipcRenderer\.send\("bar:say", bar, location\.href\)/, /ipcRenderer\.invoke\("bar:new-text", text, location\.href\)/].map((x) => x.test(read("phone-preload.ts"))), [true, true], "each word says where it was said");
eq(/one\?\.personIs\(person\);\s+setOwner\(/.test(read("main.ts")), true, "the phone's side hears each word about the person");
const asked = (body) => [...body.matchAll(/\b(?:one|this|current)\??\.(?:command|may)\("([^"]+)"|\b(?:press|may)\("([^"]+)"/g)].map((m) => m[1] || m[2]);
const gated = (what, body) => {
  const names = asked(body);
  assert(names.length || /one\??\.(press|callLink|mayFile|noPhoneItem|mayBox|pageAsks)\(/.test(body), `${what} acts without asking the gate`);
  for (const name of names) assert(name in COMMANDS, `${what}: "${name}" is not in the table`);
  n++;
};
const M = read("main.ts"), S = read("one-shell.ts"), E = read("edit-menu.ts"), T = read("tray.ts");
const heard = M.split(/(?=ipcMain\.(?:on|handle)\()/).slice(1);
eq(heard.length, M.match(/ipcMain\.(on|handle)/g).length, "main.ts's messages were found");
for (const h of heard) {
  const channel = /^ipcMain\.\w+\(\s*"([^"]+)"/.exec(h)[1], body = h.slice(0, h.search(/\n  \}?\);|\n  \);|\);\n/) + 1);
  if (!NO_GATE[channel]) gated(`the message ${channel}`, body);
}
const tray = /createTray\(\{([\s\S]*?)\n  \}\);/.exec(M)[1].split(/\n(?=    \w+:)/).slice(1);
eq(tray.length, 7, "the tray's items were found");
for (const t of tray) { const name = `tray ${t.trim().split(":")[0]}`; if (!NO_GATE[name]) gated(name, t); }
for (const c of T.match(/click: .*/g)) { assert(/handlers!\.on|showAboutPanel/.test(c), `tray.ts acts by itself: ${c}`); n++; }
const view = E.slice(E.indexOf("function oneWindowView"), E.indexOf("export function installApplicationMenu")), items = view.match(/\{ (?:label|role).*/g);
eq(items.length > 10, true, "the View menu was found");
for (const i of items) if (!/role: "togglefullscreen"/.test(i)) gated(`the menu's ${i}`, i);
// The right-click menu: ONE wrapper asks at the moment any item is pressed. No list of items that need it.
eq(/items\.length === 0 \|\| !may\("menu"\) \|\| one\?\.whose\?\.\(\) !== whose\) return;\s+const menu = Menu\.buildFromTemplate\(one \? items\.map\(askingFirst\(one\)\) : items\);\s+one\?\.up\?\.\(menu\);\s+menu\.popup/.test(E), true, "asked before it comes up, every item wrapped, and the window knows which menu is up");
eq(/click: \(\) => \{\s+if \(!one\.may\("menu"\)\) return;\s+one\.used\(\);\s+act\(\);/.test(E) && !/\.\.\.item,[^}]*role/.test(E.slice(E.indexOf("function askingFirst"))), true, "and nothing of an item runs before it asked, the standard ones included");
eq([E, S, M, T].map((x) => x.split(".popup(").length - 1).join(), "1,0,0,0", "one place where a menu comes up");
// Cases leaves the screen: what a case page left open on it goes too, before anybody else can press it.
eq(/this\.casesShown = shown;\s+if \(was && !shown\) this\.clearScreen\(\);/.test(S), true, "in the same breath as Cases goes");
eq(/clearScreen\(\): void \{\s+this\.caseMenu\?\.closePopup\(\);\s+this\.caseMenu = null;\s+this\.filing = false;/.test(S), true, "the menu is closed, and a press still on its way is off");
eq(/filter\(\(p\) => p\.mic \|\| p\.box \|\| \(!this\.windowOf\(p\)\.isEnabled\(\) && \(!p\.question \|\| p\.question\.over\)\)\);\s+for \(const p of pages\) p\.question\?\.close\(\);[\s\S]{0,200}for \(const p of boxed\) if \(!p\.ended\) this\.endCases\(p\);/.test(S), true, "its question is closed; a print window or file picker that is open, or allowed a moment ago, has no page left to answer to");
// An end the app itself made is not a crash: one place makes it, one place asks whose it was. (The bar's own is no case page.)
eq([S.split("forcefullyCrashRenderer(").length - 1, /bar\.on\("unresponsive", \(\) => bar\.forcefullyCrashRenderer\(\)\)/.test(S), M.includes("forcefullyCrashRenderer("), S.split("this.endCases(").length - 1, S.split(".ended = ").length - 1], [2, true, false, 2, 2], "one place ends a case page: Sign out over a box, and Reload on a page that hangs");
eq(/getOSProcessId\(\);\s+if \(!pid\) return;\s+for \(const x of this\.allPages\(\)\) if \(x\.wc\.getOSProcessId\(\) === pid\) x\.ended = true;\s+p\.wc\.forcefullyCrashRenderer\(\);/.test(S), true, "every page of that process is marked first, and only those");
eq(/const ours = !!p\?\.ended;\s+if \(p\) p\.ended = false;[\s\S]{0,250}= !ours && Date\.now\(\) - last < 30000 \? again : open;\s+if \(!ours\) last = Date\.now\(\);/.test(S), true, "the mark counts once, always opens again, and starts no clock; a real crash keeps the 30 seconds");
// Ended with a question of Electron's own open, a page never takes a click or a key again: there are none of those.
const everyCases = (S.match(/webPreferences: (this\.casesPrefs\(\)|\{ \.\.\.this\.casesPrefs\(\), focusOnNavigation: true \})/g) || []).length; // the main view and a second window
eq([/disableDialogs: true/.test(S), everyCases, /own\.apply|window\.(alert|confirm)\b(?! = )/.test(read("cases-preload.ts"))], [true, 2, false], "a case page's alert and question are the app's own, in every Cases window");
eq(/end\(r\.response === 0 && this\.may\("case-box"\)\)/.test(S) && /p\.question\?\.close\(\);[^\n]*\n[^\n]*\n\s+\};\s+p\.wc\.on\("render-process-gone", \(\) => \{\s+fresh\(\)/.test(S), true, "OK asks again when it is pressed, and a page that is gone leaves no question behind");
eq([/up: \(menu\) => \(this\.caseMenu = menu\)/.test(S), /"notifications"/.test(S)], [true, false], "the window knows the menu of a case page, and Cases has no pop-ups to leave behind");
eq(/one\?\.command\(name, about\)/.test(M), true, "the app menu ends in the gate");

// Inside the window: what a press does is reached from the table of deeds, or right after asking.
const from = S.indexOf("  private readonly does:"), to = S.indexOf("\n  };", from), deeds = S.slice(from, to), rest = S.slice(0, from) + S.slice(to);
const OWN = { // calls between the deeds themselves, and what is not a press
  reloadCases: 1, reloadPhone: 1, step: 1, // Reload, Back and Forward on whichever has the keyboard
  goBackFrom: 1, // a cover that crashed
  askPhone: 3, // to say again what is so, once somebody is signed in again; whether the panel is on the screen, and before that which screen they asked for (showPhone)
  dropNote: 11, // the card of a text: it fades already and the next one comes, a call comes, or its page is gone; nobody is signed in to the phone, Cases leaves the screen, its time is up (with and without a fade), the mouse comes while it fades, it waited too long for a call, the bar under it goes, or it was never drawn
};
for (const deed of new Set([...deeds.matchAll(/this\.(?!deps|setPanel|isWide|panelNow|cardNow|notice|tell)(\w+)\(/g)].map((m) => m[1]))) {
  const calls = rest.split("\n").filter((l) => l.includes(`this.${deed}(`) && !/this\.may\("/.test(l));
  eq(calls.length, OWN[deed] || 0, `${deed} is called past the gate: ${calls.join(" | ")}`);
  eq(new RegExp(`\\n  (?:async )?${deed}\\(`).test(S), false, `${deed} can be called from outside`);
}
// "Unsaved" is asked about in two places: for what a person pressed, and before a panel that opened by itself closes again.
// What the app does by itself for the phone's upkeep never looks.
eq([(S.match(/\bunsaved\(/g) || []).length, /unsaved\(|typing:look/.test(M)], [2, false], "unsaved words never hold up the phone's own upkeep");
const alone = S.slice(S.indexOf("private closeWhenLeftAlone(): void {"), S.indexOf("/** Something about the call is another way now"));
eq([(alone.match(/\bunsaved\(/g) || []).length, /this\.deps\.phoneCall\(\) === null/.test(alone), (alone.match(/\bthis\.(?:setPanel|closeWhenLeftAlone)\(/g) || []).length], [1, true, 2], "the second only closes the panel, never while it rings");
eq(/const quiet = \(\): boolean => this\.deps\.phoneCall\(\) === null \|\| \(this\.deps\.phoneCall\(\) === "call" && !!this\.bar\?\.call && this\.openForNow && !worksOnIt\(\)\);/.test(alone), true, "and in an answered call only with its buttons on the phone bar, and while nobody works on the call's card");
eq(/const gone = \(\): boolean => this\.deps\.phoneCall\(\) === null && this\.bar\?\.card === null && this\.cardOnItsWay !== null;/.test(alone), true, "at once only after a call is over, and only when its card was all there was");
// Who is asked never depends on how an address starts, and a window opens only for what its own page may then be.
const W = fs.readFileSync(path.join(__dirname, "..", "src", "page-watch.ts"), "utf8");
eq([...W.matchAll(/startsWith\(|isCasesUrl|https?:|blob:/g)].map((m) => m[0]), [], "every page is asked about unsaved words, whatever its address is");
eq([...(S + M).matchAll(/["'`](blob|data|about|filesystem|javascript):/g)].map((m) => m[1]), ["about"], "one place names another kind of address: the empty tab that is refused");
eq((S.match(/if \(isCasesUrl\((?:e\.)?url\)\) \{/g) || []).length, 3, "a window opens, goes on and is remembered by the same test");
for (const side of ["cases", "phone"]) eq(S.includes(`browserLink("${side}", url)`), true, `the ${side} right-click menu asks where a link goes`);
eq((E.match(/openExternal\(/g) || []).length, 1, "the right-click menu opens a link in one place");
eq((S.match(/openExternal\(/g) || []).length, 1, "and the window in one place, which refuses a phone page by itself");
for (const f of ["deps.dial(", "deps.retryPhone(", "openInChrome("]) eq(rest.split(f).length, 1, `${f} past the gate`);
for (const [event, len] of [["will-navigate", 600], ["will-redirect", 250], ["will-prevent-unload", 250], ["app-command", 200], ['close"', 300]]) {
  const all = S.split(event.endsWith('"') ? `.on("${event}` : `.on("${event}"`).slice(1);
  eq(all.length > 0, true, event);
  for (const b of all) if (!/^, \(e\) => \{\s+if \(isPhoneUrl|^, \(\) => this\.putBack\(\)/.test(b)) gated(event, b.slice(0, len));
}
for (const b of S.split("setWindowOpenHandler(").slice(1)) assert(/this\.(command|may|followFromPhone)\(/.test(b.slice(0, 700)), "a new window past the gate"), n++;
// And no name in the table that nothing asks about: a gate taken out leaves one behind.
const all = new Set([...asked(M), ...asked(rest), ...asked(E)]), bar = /BAR_BUTTONS = new Set\(\[(.*?)\]/.exec(S)[1];
for (const name of Object.keys(COMMANDS)) eq(all.has(name) || bar.includes(`"${name}"`), true, `nothing asks the gate about "${name}"`);
// SIGNED OUT, NOTHING FROM A CASE PAGE REACHES THE PERSON: one rule, in may(), for every name in FROM_CASES.
for (const name of FROM_CASES) eq(name in COMMANDS, true, `"${name}" is not in the table`);
for (const name of Object.keys(COMMANDS)) if (/^case-/.test(name) && name !== "case-page") eq(FROM_CASES.has(name), true, `"${name}" comes from a case page`);
eq(/  may\(name: Command\): boolean \{\s+if \(!this\.casesShown && FROM_CASES\.has\(name\)\) \{/.test(S), true, "the gate looks at it first");
// Everything the app hears from a case page's own events: which can put something in front of the person, and the
// name each asks by. A new one has to be put here too.
const HEARD = {
  "did-start-loading": "", "did-stop-loading": "", "did-navigate": "", "did-navigate-in-page": "", "did-fail-load": "", "did-start-navigation": "", // the bar, which shows no case then, and the page's own cover
  "input-event": "", "before-input-event": "", focus: "", responsive: "", // take the keyboard or a question away
  "render-process-gone": "case-tell", unresponsive: "case-stuck", "will-navigate": "case-link", "will-redirect": "case-link", "will-prevent-unload": "leave-page",
  "did-create-window": "case-tell",
};
const part = (a, b) => S.slice(S.indexOf(a), S.indexOf(b, S.indexOf(a))), rules = part("  private setUpCases(", "  private followFromCases(");
const ears = [rules, part("  private pageIn(", "  /** From this moment"), part("  private mend(", "  /** THE way the Cases process")].join("\n");
eq([...new Set([...ears.matchAll(/\bwc\.on\("([^"]+)"/g)].map((m) => m[1]))].sort(), Object.keys(HEARD).sort(), "what is heard from a case page");
for (const name of new Set(Object.values(HEARD).filter(Boolean))) eq(ears.includes(`("${name}"`) && FROM_CASES.has(name), true, `${name} is asked there`);
eq([/this\.tell\(/.test(rules + part("  private async tooSlow(", "  private stayOnPage(")), /this\.tell\(/.test(part("  noPhoneItem(", "  private push("))], [false, false], "a notice from Cases past the gate");
eq(rest.split("this.tell(").length - 1, 4, "a link already asked about, a call that came in, and a download that began while Cases was shown (two)");
eq(/show: false,/.test(rules) && /if \(this\.casesShown\) child\.show\(\);/.test(rules), true, "a late window is only shown while Cases is");
eq(S.includes('(name) => this.may("case-menu") && this.may(name)'), true, "and on a case page it asks as Cases");
eq(/on\("will-download", \(e, item, wc\) => \{\s+if \(!current\?\.may\("case-download"\)\) return e\.preventDefault/.test(S), true, "a download asks first");
eq(/!ipcRenderer\.sendSync\("cases:may-box"\)/.test(read("cases-preload.ts")) && /!this\.may\("case-box"\)\) return false;\s+return \(p\.box = true\);/.test(S), true, "a page's own box asks first");

// ONE WAY TO THE PHONE: a person who asks for it goes through showPhone, which brings the window along.
// Every other place that opens the panel is on this list, with why it is no person asking.
const opens = S.split("\n").filter((l) => /setPanel\((?!"closed"\)|next)/.test(l)).map((l) => l.trim());
const NOBODY_ASKED = [
  /^if \(this\.panel === "wide"\) this\.setPanel\(this\.before\);$/, // smaller: Calls to file
  /^if \(wide\) this\.setPanel\(this\.before\);/, /^if \(wide && this\.panel === this\.before\) this\.setPanel\("wide"\);$/, // smaller: a case is wanted; and back as it was, they said no
  /^wide: /, /^this\.setPanel\(this\.before\);$/, // bigger and smaller, pressed on the open panel (wide, narrow)
  /^this\.setPanel\("open", \{ why: "by itself" \}\);$/, // showForNow
  /^this\.setPanel\(how, \{ focus: true, why: forCall && !theirs \? "for a call" : undefined \}\);$/, // showPhone itself
];
eq(NOBODY_ASKED.map((x) => opens.filter((l) => x.test(l)).length).join(), "1,1,1,1,1,1,1", "who opens the panel");
eq((S.match(/if \(this\.panel === "closed"\) this\.showForNow\(\);/g) || []).length + "," + (S.match(/showForNow\(/g) || []).length, "2,4", "by itself only for a ring, a signed-out phone, and a question on the phone page, and only when it was closed");
eq(/if \(this\.bar\?\.asks && !was\?\.asks && this\.panel === "closed"\) this\.showForNow\(\);/.test(S), true, "the question: once, when it comes up");
eq(opens.some((l) => !NOBODY_ASKED.some((x) => x.test(l))), false, "a person's way to the phone goes past showPhone");
eq((M.match(/\.setPanel\(/g) || []).length, 0, "main.ts opens the panel by itself");
eq([(M.match(/(?<![\w.])showWindow\(\)/g) || []).length, (M.match(/(?<![\w.])showWindow\(true\)/g) || []).length], [1, 1], "main.ts: bringToFront, and the Dock icon with the window there");
eq(/private showPhone\(how: Panel = [^)]*\)[^)]*\): void \{\s+this\.deps\.bringToFront\(\);\s+if \(first\) this\.askPhone\(first\);[^\n]*\s+const theirs = [^\n]*\s+this\.setPanel/.test(S), true, "showPhone brings the window, says where to, and only then opens the panel");
// EVERY place that shows or restores the main window says so first (comingUp). Not: today's app without the one window, and the very first time.
const shows = M.split("\n").map((l, i, all) => [l.trim(), all.slice(Math.max(0, i - 3), i).join("\n")]).filter(([l]) => /\b(win|mainWindow)\.(show|restore|showInactive)\(\);/.test(l)), guarded = shows.filter(([, before]) => /one\?\.comingUp\(\);/.test(before)).length;
eq([shows.length, guarded, (S.match(/this\.win\.(show|restore|showInactive)\(/g) || []).length, /onRing\(\): void \{[^}]*this\.comingUp\(\);/.test(S), M.indexOf("one?.onRing();") < M.indexOf("handleIncomingCall(win, info")], [8, 4, 0, true, true], "a place that brings the window up and does not say so first");
// WHAT LAY ON THE PAGE IS NOT READ ON THE WAY: nothing sends the page somewhere after the panel has opened for it.
eq(/this\.showPhone\([^)]*\);(?:(?!\n    ["\w-]+: )[\s\S])*?this\.askPhone\(/.test(deeds.replace(/else this\.askPhone\(ask\);/, "")), false, "a page is sent on after it was shown");
eq(/if \(first && one\) offerInPanel\(first\.req\);/.test(M), true, "a phone link that started the app opens Phone, with or without a number");
eq(M.split("offerInPanel(").length - 1, 2, "a Call goes through the gate: only the one that opened the app doesn't");

eq([/disableBlinkFeatures: "ScriptedSpeechRecognition,ScriptedSpeechSynthesis,DocumentPictureInPictureAPI"/.test(S), /onHeadersReceived\(\{ urls: \[`\$\{CASES_ORIGIN\}\/\*`\], types: \["mainFrame"\] \}[\s\S]{0,300}"picture-in-picture=\(\)"/.test(S), everyCases], [true, true, 2], "no case page listens for speech, speaks aloud, or puts a video in a window of its own");
// A yes to Sign out counts only if it still stands when the phone page hears it.
eq([/invoke\("eskew:before-sign-out"\)\.then\(\(yes\) => \(yes === true \? ipcRenderer\.sendSync\("eskew:sign-out-stands"\) : yes\)\)/.test(read("preload.ts")), /event\.returnValue = !one \|\| !fromPhone\(event\) \|\| one\.signOutStands\(\);/.test(M)], [true, true], "Go back takes the yes back");
// The microphone at Sign out: a page that has it is ended. The app marks it, and the page takes the mark off when every track is stopped.
eq(/if \(still\) current\?\.micGiven\(wc, details\.isMainFrame\);\s+callback\(still\);/.test(S), true, "marked before the page has it");
eq(/if \(p\?\.mic === "page"\) p\.mic = "";/.test(S) && /p\.stuck = p\.box = false;\s+p\.mic = "";/.test(S), true, "only the page itself takes it off, or another page in its place");
eq(/window\.addEventListener\(MIC_OVER, \(\) => ipcRenderer\.sendSync\("cases:mic-over"\)\);/.test(read("cases-preload.ts")), true, "the page waits until the app has heard it");
(async () => {
  // The page's own half, played on stand-ins of the browser's parts.
  let code = "", over = 0, no = null; const heard = {};
  class CustomEvent { constructor(type) { this.type = type; } }
  const win = { addEventListener: (k, f) => (heard[k] = f), dispatchEvent: (e) => { heard[e.type]?.(e); return true; }, print() {} };
  class MediaStreamTrack { constructor() { this.readyState = "live"; } stop() { this.readyState = "ended"; } clone() { return new MediaStreamTrack(); } }
  class MediaStream { constructor(t) { this.t = t; } getTracks() { return this.t; } clone() { return new MediaStream(this.t.map(() => new MediaStreamTrack())); } }
  class MediaDevices { async getUserMedia() { if (no) throw no; return new MediaStream([new MediaStreamTrack()]); } }
  class Navigator { get mediaDevices() { return devices; } webkitGetUserMedia() { throw new Error("goes past the count"); } } const devices = new MediaDevices(), nav = new Navigator();
  const vm = require("vm"), room = { window: win, CustomEvent, MediaStreamTrack, MediaStream, MediaDevices, Navigator, WeakSet, String };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../dist/cases-preload.js"), "utf8"), { window: win, location: { protocol: "https:" }, CustomEvent, exports: {}, require: () => ({ ipcRenderer: { on() {}, send() {}, sendSync: (c) => { if (c === "cases:mic-over") over++; return true; } }, webFrame: { executeJavaScript: (js) => (code = js) } }) });
  vm.runInNewContext(code, room); eq("eskew:try" in heard, false, "a case page can't ask for a try");
  const one = await devices.getUserMedia({ audio: true }); eq(over, 0, "recording: it says nothing");
  const [t] = one.getTracks(); t.stop(); t.stop(); eq(over, 1, "stopped: once, however often it is stopped");
  const a = await devices.getUserMedia({}), b = await devices.getUserMedia({}); a.getTracks()[0].stop(); eq(over, 1, "two notes, one stopped"); b.getTracks()[0].stop(); eq(over, 2, "and the other");
  const c = await devices.getUserMedia({}), copy = c.clone(), copy2 = c.getTracks()[0].clone(); c.getTracks()[0].stop(); copy.getTracks()[0].stop(); eq(over, 2, "a copy is still open"); copy2.stop(); eq(over, 3, "the last copy is stopped");
  const e = await devices.getUserMedia({}); no = new Error("denied"); await devices.getUserMedia({}).catch((x) => eq(x, no, "a refusal is the browser's own")); eq(over, 3, "refused while another records"); no = null;
  const asks = devices.getUserMedia({}); e.getTracks()[0].stop(); eq(over, 3, "stopped while the next one is on its way"); (await asks).getTracks()[0].stop(); eq(over, 4);
  const old = await new Promise((y, x) => nav.webkitGetUserMedia({}, y, x)); eq(over, 4, "the old way counts too"); old.getTracks()[0].stop(); eq(over, 5);
  // The black-screen check, itself, on every answer a picture of the page can give (measured hidden on a Mac, Electron 33 and 45).
  const js = fs.readFileSync(path.join(__dirname, "../dist/main.js"), "utf8"), from = js.indexOf("async function looksBlack(win) {");
  const looksBlack = new Function("phonePage", js.slice(from, js.indexOf("\n}", from) + 2) + "; return looksBlack;")((w) => w);
  const picture = (w, h, bgra) => ({ getSize: () => ({ width: w, height: h }), toBitmap: () => Buffer.alloc(w * h * 4, Buffer.from(bgra)) }), says = (f) => looksBlack({ capturePage: f });
  eq(await says(async () => picture(800, 600, [32, 18, 11, 255])), true, "all dark"); eq(await says(async () => picture(800, 600, [255, 255, 255, 255])), false, "a white page");
  eq(await says(async () => picture(0, 0, [0])), true, "an empty picture, as 33 gave when the copy failed"); eq(await says(async () => { throw new Error("UnknownVizError"); }), true, "and what 45 says then");
  eq(await says(async () => { throw new Error("Current display surface not available for capture"); }), false, "nothing to take a picture of"); eq(await says(() => { throw new Error("Object has been destroyed"); }), false, "the page is gone");
  console.log(`check-one-window: ${n} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
