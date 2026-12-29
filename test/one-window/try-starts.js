// TEMPORARY: which part of opening makes the unpacked app die now and then?
const cp = require("child_process"), fs = require("fs"), path = require("path");
const dist = path.join(__dirname, "..", "..", "dist");
const TRY = [["as it is"], ["no focus before a page", "one-shell.js", "if (!wc.isDestroyed() && !wc.isFocused())", "if (!wc.isDestroyed() && !wc.isFocused() && wc.getURL())"],
  ["cases later", "main.js", "setOwner((0, case_rules_1.ownerHears)(owner, person, cases));", "setTimeout(() => setOwner((0, case_rules_1.ownerHears)(owner, person, cases)), 900);"], ["as it is, again"]];
for (const [name, file, from, to] of TRY) {
  const f = file && path.join(dist, file), good = f && fs.readFileSync(f, "utf8");
  if (f) { if (good.split(from).length !== 2) throw new Error("not once " + from); fs.writeFileSync(f, good.replace(from, to)); }
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, "run.js"), "--out", "shots/try", "--only", "opens every time", "--starts", "40"], { encoding: "utf8" });
  if (f) fs.writeFileSync(f, good);
  console.log(`\n=== ${name}\n` + r.stdout.split("\n").filter((l) => /PASS|FAIL/.test(l)).join("\n"));
}
