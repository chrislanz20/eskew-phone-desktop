// Takes each of the hard rules out of the compiled app, one at a time, and
// checks that run.js notices. A test that still passes without its rule is no
// test. Works on dist/ only and puts every file back.
"use strict";
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const dist = path.join(__dirname, "..", "..", "dist");
const out = path.resolve(process.argv[2] || "shots/rules");
const RULES = [
  ["1 one ringer", "one-shell.js", /cancel: d\.resourceType === "mainFrame" \|\| d\.resourceType === "subFrame"/, "cancel: false", "one ringer, and dialing only in the phone", "and never inside a case page"],
  ["2 the keyboard stays", "one-shell.js", /this\.phoneStatus = "ringing";/, 'this.phoneStatus = "ringing"; this.setPanel("open", { focus: true });', "a ring never takes the keyboard", "ring: every letter landed in the case box"],
  ["3 no reload in a call", "one-window.js", /return !f\.callActive && !f\.typed;/, "return true;", "a ring never takes the keyboard|sound and wake during a call", "wake waits for a half-typed text"],
  ["4 ask before closing", "main.js", /if \(one && !closeApproved\) \{/, "if (false) {", "closing and updating ask first", "quit asks first"],
  ["5 dialing only in the phone", "one-shell.js", /case "cannot-dial":/, 'case "cannot-dial": electron_1.shell.openExternal(url);', "one ringer, and dialing only in the phone", "911 from a case link is never dialed or handed to the computer"],
  ["6 cases belong to one person", "case-rules.js", /if \(person === s\.who\)/, "if (s.who !== null)", "one person's cases are never another's", "somebody else, and their switch can't be read: no case page is left"],
  ["7 a Call never loads the phone", "main.js", /void waitingCall\.press\(req\);/, "loadAppUrl(mainWindow, (0, dial_link_1.dialPageUrl)(APP_URL, req));", "a Call waits for the phone", "phone still loading: Call opens the panel and loads nothing"],
  ["8 a page with typing stays", "case-rules.js", /if \(!s\.up\)/, "if (true)", "a slow picture changes nothing", "27 seconds later it is the same page with the same words"],
  ["9 nobody before the phone says who", "case-rules.js", /return s\.live \? "show" : "none";/, 'return "show";', "nobody's cases before the phone says who", "yesterday's person on file, nobody confirmed: no case page, and none asked for"],
  ["10 off is off at once", "case-rules.js", /if \(cases === null \|\| /, "if (cases !== true || ", "the switch, on and off", "off: Cases is gone at once, the phone has the window"],
  ["11 each window has its own warning", "one-shell.js", /const its = new case_rules_1\.Leaving\(\);/, "const its = this.leaving;", "a second case window keeps its own warning", "closed while the first one reloads: it asks"],
  ["12 heard before anything slow", "main.js", /event\.sender\.send\("eskew:sign-out-heard"\);/, "", "the first person to answer for typing is the person", "the app says it heard Sign out at once, however slow the case page is"],
];
let bad = 0;
RULES.forEach(([rule, file, from, to, only, mustFail], i) => {
  const f = path.join(dist, file);
  const good = fs.readFileSync(f, "utf8");
  if (good.split(from).length !== 2) throw new Error("not found once: " + from);
  const dir = path.join(out, String(i + 1));
  try {
    fs.writeFileSync(f, good.replace(from, to));
    cp.spawnSync(process.execPath, [path.join(__dirname, "run.js"), "--out", dir, "--only", only], { stdio: "ignore" });
  } finally {
    fs.writeFileSync(f, good);
  }
  const r = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8")).find((x) => x.name === mustFail);
  const caught = r && !r.pass;
  if (!caught) bad++;
  console.log(`${caught ? "CAUGHT" : "MISSED"}  rule ${rule} removed -> "${mustFail}" ${r ? (r.pass ? "still passed" : "failed") : "never ran"}`);
});
process.exit(bad ? 1 : 0);
