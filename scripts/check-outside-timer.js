// When may the sound of a made-up call be measured again (test/one-window/outside.js)? Only when the whole machine stood still.
"use strict";
const os = require("os"), { Worker } = require("worker_threads"), { start, trail, slow, machine, measured, broken, starts, notReady, busyIn, RETURNS } = require(process.env.OUTSIDE || "../test/one-window/outside.js");
let n = 0, bad = 0; const ok = (what, good, more = "") => { n++; if (!good) { bad++; console.log("WRONG", what, more); } };
const T = 1e12, good = { line: "connected/connected", longestGapMs: 0, lost: 0, madeUpMs: 0, muted: 0, packets: 750, paused: false, played: 1, heard: 1, seconds: 15, tracks: "live/live", gaps: [] };
const gap = { ...good, longestGapMs: 128, madeUpMs: 459, gaps: [[T + 440, T + 570, 128]] }, froze = { from: T, to: T + 557, ms: 557, busy: 0.1, faults: 0 }, again = (h, ...s) => machine(h, s).again;
ok("a good round breaks nothing", !broken(good).length); ok("the gap of Jan 2, and the machine stood still: again", again(gap, froze));
ok("the outside timer ran on: red", !again(gap)); ok("it stood still at another moment: red", !again(gap, { ...froze, from: T - 5000, to: T - 4443 }) && !again(gap, { ...froze, from: T + 450, to: T + 1007 }));
ok("shorter than the gap: red", !again(gap, { ...froze, from: T + 430, to: T + 557, ms: 127 })); ok("the cores were busy: red, whoever it was", !again(gap, { ...froze, busy: 0.5 }) && !again(gap, { ...froze, busy: 1 })); ok("it was read back from the disk: red", !again(gap, { ...froze, faults: 3 }));
ok("two gaps and only one of them is the machine's: red", !again({ ...gap, gaps: [[T + 440, T + 570, 128], [T + 4000, T + 4040, 40]] }, froze)); ok("nobody knows when the gap was: red", !again({ ...gap, gaps: [] }, froze) && !again({ ...gap, longestGapMs: 300 }, froze));
for (const [k, v] of Object.entries({ lost: 1, line: "disconnected/connected", tracks: "ended/live", muted: 1, paused: true, packets: 600, played: 0.97, heard: 0.97, madeUpMs: 1500 })) { ok(`${k}: it is a limit`, broken({ ...good, [k]: v }).length === 1); ok(`a gap and ${k}: red, also when the machine stood still`, !again({ ...gap, [k]: v }, froze)); ok(`${k} without a gap: red`, !again({ ...good, [k]: v }, froze)); }
// What the reviewer got through on Jan 2, with these very numbers.
const late = { ...good, longestGapMs: 40, madeUpMs: 40, gaps: [[1300, 1340, 40]] };
ok("the timer stood still from 900 to 1000 and the gap was from 1300 to 1340: red", !again(late, { from: 900, to: 1000, ms: 100, busy: 0, faults: 0 })); ok("nor when it ended a moment before the gap began", !again(late, { from: 1100, to: 1299, ms: 199, busy: 0, faults: 0 }));
ok("a gap that goes on after the machine does: red", !again({ ...gap, gaps: [[T + 440, T + 557 + RETURNS + 1, 128]] }, froze) && again({ ...gap, gaps: [[T + 440, T + 557 + RETURNS, 128]] }, froze)); ok("a gap that began before the machine stood still: red", !again({ ...gap, gaps: [[T - 1, T + 127, 128]] }, froze));
ok("the limits are what they were", !broken({ ...good, longestGapMs: 20, played: 0.971, heard: 0.971, madeUpMs: 1499, packets: 676 }).length && broken({ ...good, longestGapMs: 21, played: 0.97, heard: 0.97, madeUpMs: 1500, packets: 675 }).length === 5);
// Jan 2: our side's sound against what the caller sent, and against the clock on the wall: 97% for both, on Windows and on a Mac.
const our = { ...good, heard: 0.934, played: 0.933 }; // measured in a browser: our sound stopped for 300 ms of 4.5 s, no gap, nothing lost, nothing muted
ok("our sound stops for a moment: red", broken(our).join() === "heard,played"); ok("and never measured again", !again(our, froze));
ok("a slow sound clock, and all that was sent is heard: red at 97%, on a Mac too", broken({ ...good, played: 0.92 }).join() === "played" && broken({ ...good, played: 0.97 }).join() === "played" && !broken({ ...good, played: 0.971 }).length);
const slowMac = { ...good, played: 0.834, packets: 630, twin: { seconds: 15, played: 0.847 } }; // the round of Jan 2
ok("a short round, the call beside it just as short, the Mac not at rest: the run is thrown away, and it is red all the same", notReady(slowMac, 0.5, false) && broken(slowMac).length > 0);
ok("not when the Mac was at rest, or nobody knows", !notReady(slowMac, 0.29, false) && !notReady(slowMac, null, false)); ok("not when the call beside it went on, or there was none", !notReady({ ...slowMac, twin: { seconds: 15, played: 0.865 } }, 0.5, false) && !notReady({ ...slowMac, twin: { seconds: 0, played: 0 } }, 0.5, false) && !notReady({ ...slowMac, twin: undefined }, 0.5, false));
ok("the second clock ran slow by itself: thrown away, on both, at rest or not, and never green", [true, false].every((win) => [0, 0.5, null].every((busy) => notReady({ ...good, heard: 1.9 }, busy, win))) && broken({ ...good, heard: 1.9 }).join() === "second clock" && !broken({ ...good, heard: 1.03 }).length);
ok("the second clock ran slow and the call was harmed too: that is red, not thrown away", !["lost", "muted", "longestGapMs"].some((k) => notReady({ ...good, heard: 1.9, [k]: 30 }, 0.5, false)));
ok("not when anything else broke", !["lost", "muted", "longestGapMs"].some((k) => notReady({ ...slowMac, [k]: 30 }, 0.5, false)) && !notReady({ ...slowMac, heard: 0.9 }, 0.5, false)); ok("never on Windows, and never a round that was long enough", !notReady(slowMac, 0.5, true) && !notReady({ ...slowMac, packets: 750, played: 0.971 }, 0.5, false));
// The first seconds of a call: the sound card starts, and one silence comes before the first sound.
const first = { ...good, seconds: 2.9, played: 0.881, heard: 0.924, packets: 125, longestGapMs: 186, gaps: [[T, T + 186, 186]] }; // as they were on Jan 2
ok("the first seconds as they are: fine", starts(first) && starts(good)); ok("a second silence in them: red", !starts({ ...first, gaps: [...first.gaps, [T + 900, T + 1200, 300]] }));
ok("muted, stopped, lost or off the line in them: red", !Object.entries({ muted: 1, paused: true, lost: 1, line: "failed/connected", tracks: "ended/live" }).some(([k, v]) => starts({ ...first, [k]: v })));
// The timer itself. Only a process that stands still can be made here (not on Windows), and a machine with every core busy.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (sounds, step = "15 seconds parked") => { const did = [], used = {}, say = (x) => async () => void did.push(x); let i = 0; return measured({ step, used, tell() {}, before: say("plain sight"), move: say("move"), hear: async () => (did.push("hear"), sounds[Math.min(i++, sounds.length - 1)]) }).then((h) => ({ red: broken(h).length > 0, heard: i, did: did.join(), used: used[step] ?? 0 })); };
(async () => {
  if (!process.env.OUTSIDE) { const f = require("path").join(os.tmpdir(), `machine-${process.pid}.txt`), t = trail(f); await new Promise((r) => setTimeout(r, 3600)); t.stop(); const said = slow(f);
    ok("how busy it was in that time can be read from it", busyIn(f, 0, Date.now()) >= 0 && busyIn(f, 0, 1) === null);
    ok("the note of what the machine was like: a line each second, and it can be read back", require("fs").readFileSync(f, "utf8").trim().split("\n").length >= 2 && /cores \d+% at most, \d+ MB left at least, \d+ ms late at most, a write to the disk \d+ ms/.test(said), said); ok("and no file is no reason to stop", slow(f + "x") === "nothing known"); for (const x of [f, f + ".probe"]) require("fs").unlinkSync(x); }
  let c = await call([{ ...good, muted: 1 }, good, good], "the line is good before anything moves"); ok("muted once before anything moves, and then it is good: red, heard once", c.red && c.heard === 1, JSON.stringify(c));
  c = await call([{ ...good, heard: 0.941 }, good], "the line is good before anything moves"); ok("too little played before anything moves, and then it is good: red", c.red && c.heard === 1, JSON.stringify(c));
  const stood = { ...gap, outsideStood: [froze] }; c = await call([stood, good]); ok("the machine stood still: all of it again, from plain sight on", !c.red && c.used === 1 && c.did === "plain sight,move,hear,plain sight,move,hear", JSON.stringify(c));
  c = await call([stood]); ok("the machine stands still each time: twice again, then red", c.red && c.heard === 3 && c.used === 2, JSON.stringify(c)); c = await call([{ ...gap, outsideStood: [] }, good]); ok("a gap of the app's own, and then it is good: red, heard once", c.red && c.heard === 1, JSON.stringify(c));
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
