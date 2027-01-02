// A timer outside the app and outside its pages: a process of its own that only looks at the clock. Test machines stand still
// now and then, all of them at once, and then the sound of a made-up call has a gap that the app didn't make. This says which.
//
//   Measured again: ONLY a gap, and only when this timer stood still too, at that moment, at least as long as the gap, while the
//   machine did next to nothing. Any other limit broken, or any gap without that: red, at once.
//
// Can the app fool it? A busy app can: when it uses up every core, this timer waits as well. So the work of all cores in that
// time is counted, and when half of them or more were busy, no matter with what, it counts as the app's doing. The same when
// this process had to be read back from the disk, as after an app that took all memory. What is left is red, never "again".
"use strict";
const cp = require("child_process"), os = require("os");
const TICK = 10, FROZEN = 100, BUSY = 0.5, LATE = 300;
/** So often a step may be measured again for a machine that stood still, and so many tries has a call that nothing was done to yet. */
const REPEATS = 2, TRIES = 3;

/** Every limit for the sound of a call, and the ones that this round broke. */
const share = (h) => h.madeUpMs / h.seconds / 1000;
const LIMITS = {
  gap: (h) => h.longestGapMs <= 20, lost: (h) => h.lost === 0, line: (h) => h.line === "connected/connected", tracks: (h) => h.tracks === "live/live",
  muted: (h) => h.muted === 0, paused: (h) => h.paused === false, packets: (h) => h.packets > h.seconds * 45, played: (h) => h.played > 0.97, "filled in": (h) => share(h) < 0.1,
};
const broken = (h) => Object.keys(LIMITS).filter((k) => !LIMITS[k](h));

/** Was it the machine? `h.gaps`: [when it ended, how long] of each gap; `stood`: when this timer stood still. */
function machine(h, stood) {
  const why = broken(h), gaps = (h.gaps || []).filter(([, ms]) => ms > 20);
  if (why.join() !== "gap") return { again: false, why: `${why.join(", ")} broken: never measured again` };
  if (!gaps.length || Math.max(...gaps.map(([, ms]) => ms)) < h.longestGapMs) return { again: false, why: "nobody knows when the gap was" };
  for (const [to, ms] of gaps) {
    const then = stood.filter((s) => s.from <= to - ms + 20 && s.to >= to - ms - LATE && s.to <= to + 20), s = then.find((x) => x.ms >= ms && x.busy < BUSY && x.faults === 0);
    if (!s) return { again: false, why: `a gap of ${ms} ms, and the outside timer ${then.length ? "stood still, but " + then.map((x) => `${x.ms} ms, ${Math.round(x.busy * 100)}% busy, ${x.faults} read back`).join("; ") : "ran on"}` };
  }
  return { again: true, why: "the whole machine stood still at that moment" };
}

/** Starts the timer. ask(): the longest it was late since the last time, and when it stood still in the last minute. */
function start() {
  const p = cp.fork(__filename, ["--timer"], { stdio: "ignore" }), waits = []; let gone = false;
  p.on("message", (m) => waits.shift()?.(m)); p.on("error", () => {}); p.on("exit", () => { gone = true; for (const w of waits.splice(0)) w({ late: null, stood: [] }); });
  return { pid: p.pid, stop: () => p.kill(), ask: () => new Promise((r) => { if (gone) return r({ late: null, stood: [] }); waits.push(r); p.send("ask", () => {}); }) };
}

if (require.main === module && process.argv[2] === "--timer") {
  const cores = os.cpus().length, work = () => os.cpus().reduce((n, c) => n + c.times.user + c.times.nice + c.times.sys + c.times.irq, 0), read = () => process.resourceUsage().majorPageFault;
  let at = performance.now(), wall = Date.now(), did = work(), faults = read(), late = 0, stood = [];
  setInterval(() => {
    const now = performance.now(), w = Date.now(), ms = now - at, d = work(), f = read();
    late = Math.max(late, ms);
    if (ms >= FROZEN) stood.push({ from: wall, to: w, ms: Math.round(ms), busy: +((d - did) / ms / cores).toFixed(2), faults: f - faults });
    at = now; wall = w; did = d; faults = f;
  }, TICK);
  process.on("message", () => { stood = stood.filter((s) => s.to > Date.now() - 60000); process.send({ late: Math.round(late), stood }); late = 0; });
  process.on("disconnect", () => process.exit());
}
module.exports = { start, machine, broken, share, REPEATS, TRIES };
