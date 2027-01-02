// A timer outside the app and outside its pages: a process of its own that only looks at the clock. Test machines stand still
// now and then, all of them at once, and then the sound of a made-up call has a gap that the app didn't make. This says which.
//
//   Measured again: ONLY a gap, and only when this timer stood still too, for at least as long, while the machine did next to
//   nothing, and the WHOLE gap lies in that time (RETURNS). Any other limit broken, or any gap without that: red, at once.
//   It is the same before anything moves. And "again" is all of it: back in plain sight, settled, the same move, and every moment of that is heard.
//
// Can the app fool it? A busy app can: when it uses up every core, this timer waits as well. So the work of all cores in that
// time is counted, and when half of them or more were busy, no matter with what, it counts as the app's doing. The same when
// this process had to be read back from the disk, as after an app that took all memory. What is left is red, never "again".
"use strict";
const cp = require("child_process"), os = require("os");
const TICK = 10, FROZEN = 100, BUSY = 0.5;
/** Sound runs on for a while when everything stops, from the browser's own buffer, so a gap begins later than the standstill. That
    needs no number: a gap that begins after it is never the machine's. It ends when the first new sound is there, and that
    takes this long after the machine goes on. Measured on Jan 2 by stopping one process for 0.4 to 1 s and looking when the sound
    was back (the "stopped for" lines of prove-rules.js): 3 to 26 ms on Windows, 6 to 31 ms on a Mac. */
const RETURNS = 31;
/** So often a step may be measured again for a machine that stood still. */
const REPEATS = 2;

/** Two clocks that are this close went the same way. */
const BESIDE = 0.03;
/** Every limit for the sound of a call, and the ones that this round broke.
    "heard": what came out of our side's sound, held against what the caller sent by a sound clock of their own (sites.js). "played": our
    side's sound against the clock on the wall: above 97%, on Windows and on a Mac. For some hours on Jan 2 it was 90% on a Mac, for the
    sound clock of a GitHub Mac that is busy with itself runs slow, without the app too. Now no run begins before the Mac is at rest
    (rest.js), and at rest 0 of 366 rounds were under 98.4%. One that gets busy later ends the run (notReady), and that is never green. */
const share = (h) => h.madeUpMs / h.seconds / 1000;
const LIMITS = {
  gap: (h) => h.longestGapMs <= 20, lost: (h) => h.lost === 0, line: (h) => h.line === "connected/connected", tracks: (h) => h.tracks === "live/live",
  muted: (h) => h.muted === 0, paused: (h) => h.paused === false, packets: (h) => h.packets > h.seconds * 45, heard: (h) => h.heard > 0.97, played: (h) => h.played > 0.97, "second clock": (h) => h.heard <= 1 + BESIDE, "filled in": (h) => share(h) < 0.1,
};
/** More heard than was sent: then the second clock ran slow, and "heard" says nothing. No such round is ever green. */
const broken = (h) => Object.keys(LIMITS).filter((k) => !LIMITS[k](h));
/** The first seconds of a call, while its sound comes in: one silence, before the first sound, and no second one (97 calls up to Jan 2: never
    two). The sound card only starts then, so nothing is said about shares. All the rest is as ever: never muted, never stopped, nothing lost. */
const STARTING = ["gap", "played", "heard", "second clock", "filled in", "packets"];
const starts = (h) => broken(h).every((k) => STARTING.includes(k)) && h.gaps.length <= 1;

/** One line for each round, to be read afterwards. */
const speeds = (h) => `sound: heard ${h.heard} of what was sent; by the clock on the wall our clock ran at ${h.played}, the second one at ${h.secondClock}${h.twin ? `, beside it ${h.twin.played} and ${h.twin.secondClock}` : ""}`;

/** The second clock ran slow by itself, or a GitHub Mac is busy with itself: then the whole run is thrown away and started again from the beginning, and it is never green.
    The Mac: only when 97% or less was played by the clock on the wall and every other limit held (fewer packets come then too: the caller's
    clock is the same machine's), the call beside it in a bare Electron was just as short in that same round, and the machine was not at rest. */
const NOT_READY = "MACHINE NOT READY: this run is thrown away and starts again from the beginning. It never counts as green", AT_REST = 0.3;
function notReady(h, busy, win = process.platform === "win32") {
  const why = broken(h); if (why.join() === "second clock") return true;
  if (win || !why.includes("played") || why.some((k) => k !== "played" && k !== "packets")) return false;
  return !!h.twin && h.twin.seconds > 0 && Math.abs(h.twin.played - h.played) <= BESIDE && busy !== null && busy >= AT_REST;
}
/** The share of all cores at work in that time, from the note of the machine (trail). null: not known. */
function busyIn(file, from, to) { let all = []; try { all = require("fs").readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.at > from && l.at <= to + 1000); } catch { /* nothing known */ } return all.length ? +(all.reduce((n, l) => n + l.busy, 0) / all.length).toFixed(2) : null; }

/** Was it the machine? `h.gaps`: [when it began, when it ended, how long] of each gap; `stood`: when this timer stood still. */
function machine(h, stood) {
  const why = broken(h), gaps = (h.gaps || []).filter(([, , ms]) => ms > 20);
  if (why.join() !== "gap") return { again: false, why: `${why.join(", ")} broken: never measured again` };
  if (!gaps.length || Math.max(...gaps.map(([, , ms]) => ms)) < h.longestGapMs) return { again: false, why: "nobody knows when the gap was" };
  for (const [from, to, ms] of gaps) {
    const then = stood.filter((s) => from >= s.from && from <= s.to && to <= s.to + RETURNS), s = then.find((x) => x.ms >= ms && x.busy < BUSY && x.faults === 0);
    if (!s) return { again: false, why: `a gap of ${ms} ms, and the outside timer ${then.length ? "stood still, but " + then.map((x) => `${x.ms} ms, ${Math.round(x.busy * 100)}% busy, ${x.faults} read back`).join("; ") : "ran on"}` };
  }
  return { again: true, why: "the whole machine stood still at that moment" };
}

/** One round of a step, with its sound. `before`: back to where it starts. `move`: what is done to the call. `hear`: everything that
    was heard since the last time, with `outsideStood`, so no moment of the call falls between two rounds or two steps. `used`: how
    often each step was measured again. */
async function measured({ step, before, move, hear, used, tell }) {
  for (;;) {
    await before(); await move();
    const h = await hear(); if (!broken(h).length) return h;
    const m = machine(h, h.outsideStood), more = m.again && (used[step] ?? 0) < REPEATS;
    if (more) used[step] = (used[step] ?? 0) + 1;
    tell(`${more ? `MEASURED AGAIN (${used[step]} of ${REPEATS})` : "NOT MEASURED AGAIN"}  ${step}: ${m.why}; the page's timer ${h.slowestTimerMs} ms late, the outside timer ${h.outsideLateMs} ms  ${JSON.stringify(h)}`);
    if (!more) return h;
  }
}

/** Starts the timer. ask(): the longest it was late since the last time, and when it stood still in the last minute. */
function start() {
  const p = cp.fork(__filename, ["--timer"], { stdio: "ignore" }), waits = []; let gone = false;
  p.on("message", (m) => waits.shift()?.(m)); p.on("error", () => {}); p.on("exit", () => { gone = true; for (const w of waits.splice(0)) w({ late: null, stood: [] }); });
  return { pid: p.pid, stop: () => p.kill(), ask: () => new Promise((r) => { if (gone) return r({ late: null, stood: [] }); waits.push(r); p.send("ask", () => {}); }) };
}

/** What the machine itself was like, through a whole run: a line each second with the share of all cores at work, the memory left, how
    late this was, how long a small write to the disk took, and on a Mac who was at work when nearly all cores were. A red check prints the lines that stand out (slow), and changes nothing by it. */
function trail(file) { const p = cp.fork(__filename, ["--trail", file], { stdio: "ignore" }); p.on("error", () => {}); return { stop: () => p.kill() }; }
function slow(file, secs = 60) {
  let all = []; try { all = require("fs").readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { /* not there yet */ }
  const then = all.filter((l) => l.at > Date.now() - secs * 1000), most = (k) => Math.max(...then.map((l) => l[k]));
  if (!then.length) return "nothing known";
  const odd = then.filter((l) => l.late > 300 || l.disk > 300 || l.busy > 0.8 || l.top);
  return `last ${secs} s: cores ${Math.round(most("busy") * 100)}% at most, ${Math.min(...then.map((l) => l.free))} MB left at least, ${most("late")} ms late at most, a write to the disk ${most("disk")} ms at most${odd.length ? "; " + odd.slice(-12).map((l) => `${new Date(l.at).toISOString().slice(11, 19)} ${Math.round(l.busy * 100)}% ${l.free} MB late ${l.late} disk ${l.disk}${l.top ? " (before: " + l.top + ")" : ""}`).join(" | ") : ""}`;
}
if (require.main === module && process.argv[2] === "--trail") {
  const fs = require("fs"), file = process.argv[3], probe = file + ".probe", cores = () => os.cpus().reduce((a, c) => { const t = c.times, all = t.user + t.nice + t.sys + t.irq + t.idle; return [a[0] + all - t.idle, a[1] + all]; }, [0, 0]);
  let was = cores(), due = Date.now() + 1000;
  let top = null;
  const look = () => {
    const at = Date.now(), now = cores(), busy = (now[0] - was[0]) / Math.max(1, now[1] - was[1]); was = now;
    try { const f = fs.openSync(probe, "w"); fs.writeSync(f, Buffer.alloc(65536)); fs.fsyncSync(f); fs.closeSync(f); } catch { /* the next one */ }
    const disk = Date.now() - at; try { fs.appendFileSync(file, JSON.stringify({ at, busy: +busy.toFixed(2), free: Math.round(os.freemem() / 1048576), late: Math.max(0, at - due), disk, ...(top ? { top } : {}) }) + "\n"); } catch { /* the next one */ }
    top = null; if (busy > 0.8 && process.platform === "darwin") cp.execFile("/bin/ps", ["-Aceo", "pcpu=,comm=", "-r"], (e, said) => (top = e ? null : said.trim().split("\n").slice(0, 6).map((l) => l.trim().replace(/\s+/, "% ")).join(", "))); // in the next line
    due = Date.now() + 1000; setTimeout(look, 1000);
  };
  setTimeout(look, 1000); process.on("disconnect", () => process.exit());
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
module.exports = { start, trail, slow, machine, measured, broken, starts, notReady, busyIn, speeds, NOT_READY, AT_REST, share, REPEATS, RETURNS };
