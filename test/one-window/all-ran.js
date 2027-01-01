// Did every test really run? A run that is cut off is NOT FINISHED, never passed.
//
//   node test/one-window/all-ran.js <folder> 100 125 150 rules=rules-1+rules-2
//
// Each word is one whole list; after "=" are the folders it was split over. Every
// name must have run in exactly one of them, each folder must have come to its end,
// and none may be red. Each folder holds the ran.json its run wrote as it went.
"use strict";
const fs = require("fs");
const path = require("path");
const [where, ...lists] = process.argv.slice(2);
if (!lists.length) throw new Error("say which lists");
const only = { starts: ["opens every time"] }; // this one is a single test, forty times
const shared = ["layout"]; // opens the app that the tests after it use, so every share of a list runs it (run.js --part)
let bad = 0;
for (const list of lists) {
  const [name, dirs] = list.split("=");
  const parts = (dirs || name).split("+").map((d) => {
    try { return { d, ...JSON.parse(fs.readFileSync(path.join(where, d, "ran.json"), "utf8")) }; } catch { return { d, all: [], ran: [], red: [], finished: false, none: true }; }
  });
  const all = only[name] || parts.find((p) => p.all.length)?.all || [];
  const ran = parts.flatMap((p) => p.ran);
  const missing = all.filter((t) => !ran.includes(t)), twice = [...new Set(ran.filter((t, i) => ran.indexOf(t) !== i && !shared.includes(t)))], strange = ran.filter((t) => !all.includes(t));
  const other = parts.filter((p) => !p.none && !only[name] && JSON.stringify(p.all) !== JSON.stringify(all)).map((p) => p.d);
  const cut = parts.filter((p) => !p.finished).map((p) => p.d + (p.none ? " (nothing there)" : "")), red = parts.flatMap((p) => p.red);
  const done = all.length > 0 && !missing.length && !cut.length;
  const good = done && !twice.length && !strange.length && !other.length && !red.length;
  if (!good) bad++;
  console.log(`${!done ? "NOT FINISHED" : good ? "ALL RAN, ALL GREEN" : "RED"}  ${name}: ${all.length - missing.length} of ${all.length}`);
  for (const [what, names] of [["cut off", cut], ["did not run", missing], ["ran more than once", twice], ["not on the list", strange], ["has another list", other], ["red", red]]) if (names.length) console.log(`  ${what}: ${names.join(" | ")}`);
}
process.exit(bad ? 1 : 0);
