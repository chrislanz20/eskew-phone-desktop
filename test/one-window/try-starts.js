// TEMPORARY: which part of opening ends the app now and then?
const cp = require("child_process"), fs = require("fs"), path = require("path");
const dist = path.join(__dirname, "..", "..", "dist"), which = process.argv[2];
const env = { ...process.env, PLAIN: "1" };

const r = cp.spawnSync(process.execPath, [path.join(__dirname, "run.js"), "--out", "shots/try", "--only", "opens every time", "--starts", "200"], { encoding: "utf8", env, maxBuffer: 1e8 });
console.log(`=== ${which}\n` + r.stdout.split("\n").filter((l) => /PASS|FAIL/.test(l)).join("\n") + r.stderr);
