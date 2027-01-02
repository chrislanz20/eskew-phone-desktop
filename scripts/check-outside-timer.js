// When may the sound of a made-up call be measured again (test/one-window/outside.js)? Only when the whole machine stood still.
"use strict";
const os = require("os"), { Worker } = require("worker_threads"), { start, machine, broken } = require("../test/one-window/outside.js");
let n = 0, bad = 0; const ok = (what, good, more = "") => { n++; if (!good) { bad++; console.log("WRONG", what, more); } };
const T = 1e12, good = { line: "connected/connected", longestGapMs: 0, lost: 0, madeUpMs: 0, muted: 0, packets: 750, paused: false, played: 1, seconds: 15, tracks: "live/live", gaps: [] };
const gap = { ...good, longestGapMs: 128, madeUpMs: 459, gaps: [[T + 600, 128]] }, froze = { from: T, to: T + 557, ms: 557, busy: 0.1, faults: 0 }, again = (h, ...s) => machine(h, s).again;
ok("a good round breaks nothing", !broken(good).length); ok("the gap of Jan 2, and the machine stood still: again", again(gap, froze));
ok("the outside timer ran on: red", !again(gap)); ok("it stood still at another moment: red", !again(gap, { ...froze, from: T - 5000, to: T - 4443 }) && !again(gap, { ...froze, from: T + 580, to: T + 1137 }));
ok("shorter than the gap: red", !again(gap, { ...froze, from: T + 450, ms: 107 })); ok("the cores were busy: red, whoever it was", !again(gap, { ...froze, busy: 0.5 }) && !again(gap, { ...froze, busy: 1 })); ok("it was read back from the disk: red", !again(gap, { ...froze, faults: 3 }));
ok("two gaps and only one of them is the machine's: red", !again({ ...gap, gaps: [[T + 600, 128], [T + 4000, 40]] }, froze)); ok("nobody knows when the gap was: red", !again({ ...gap, gaps: [] }, froze) && !again({ ...gap, longestGapMs: 300 }, froze));
for (const [k, v] of Object.entries({ lost: 1, line: "disconnected/connected", tracks: "ended/live", muted: 1, paused: true, packets: 600, played: 0.97, madeUpMs: 1500 })) { ok(`${k}: it is a limit`, broken({ ...good, [k]: v }).length === 1); ok(`a gap and ${k}: red, also when the machine stood still`, !again({ ...gap, [k]: v }, froze)); ok(`${k} without a gap: red`, !again({ ...good, [k]: v }, froze)); }
ok("the limits are what they were", !broken({ ...good, longestGapMs: 20, played: 0.971, madeUpMs: 1499, packets: 676 }).length && broken({ ...good, longestGapMs: 21, played: 0.97, madeUpMs: 1500, packets: 675 }).length === 4);
// The timer itself. Only a process that stands still can be made here (not on Windows), and a machine with every core busy.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const t = start(); await sleep(700); await t.ask(); await sleep(300); const quiet = await t.ask(); ok("it answers", quiet.late > 0 && quiet.late < 5000, JSON.stringify(quiet)); let seen = "";
  const stands = async (ms) => { await t.ask(); process.kill(t.pid, "SIGSTOP"); await sleep(ms); process.kill(t.pid, "SIGCONT"); await sleep(100); return (await t.ask()).stood.at(-1); };
  if (process.platform !== "win32") {
    const work = () => os.cpus().reduce((n, c) => [n[0] + c.times.idle, n[1] + c.times.idle + c.times.user + c.times.nice + c.times.sys], [0, 0]), rest = async () => { const a = work(); await sleep(300); const b = work(); return (b[0] - a[0]) / (b[1] - a[1]); };
    let s, calm = false; for (let i = 0; i < 8 && !(calm && s?.busy < 0.5); i++) { const before = await rest(); s = await stands(400); calm = before > 0.7 && (await rest()) > 0.7; ok("it stands still: seen, with how long", !!s && s.ms >= 380 && s.to - s.from >= 380, JSON.stringify(s)); }
    ok("stands still while the cores rest: that is a machine that stood still", !calm || s.busy < 0.5, JSON.stringify(s)); seen += calm ? `, at rest ${JSON.stringify(s)}` : ", at rest: NOT TRIED, this machine has other work";
    const all = Array.from({ length: os.cpus().length * 2 }, () => new Worker("const t = Date.now() + 2500; while (Date.now() < t);", { eval: true })); await sleep(900);
    s = await stands(400); ok("stands still while every core is busy: that is no machine that stood still", !!s && s.busy >= 0.5, JSON.stringify(s)); seen += `, busy ${JSON.stringify(s)}`; await Promise.all(all.map((w) => w.terminate()));
  }
  t.stop(); await sleep(200); const gone = await t.ask(); ok("the timer is gone: nothing is measured again", gone.late === null && !again(gap, ...gone.stood));
  console.log(bad ? `check-outside-timer: ${bad} of ${n} wrong` : `check-outside-timer: ${n} checks passed${seen}`); process.exit(bad ? 1 : 0);
})();
