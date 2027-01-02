// Before the tests on a GitHub Mac: wait until the machine is at rest. A new one is busy with itself for its first minutes (Jan 2: its
// search program read every file and had most of the cores, and now and then everything stood still for a moment, the sound of a made-up
// call too). Ten seconds in a row with less than 30% of the cores at work, and then the tests begin. Not in 5 minutes: then there is no run at all.
"use strict";
const os = require("os"), { NOT_READY, AT_REST: CALM } = require("./outside.js"), ROW = 10, MOST = 300;
const cores = () => os.cpus().reduce((a, c) => { const t = c.times, all = t.user + t.nice + t.sys + t.irq + t.idle; return [a[0] + all - t.idle, a[1] + all]; }, [0, 0]);
let was = cores(), calm = 0, secs = 0;
const look = setInterval(() => {
  const now = cores(), busy = (now[0] - was[0]) / Math.max(1, now[1] - was[1]); was = now; secs++;
  calm = busy < CALM ? calm + 1 : 0;
  if (calm < ROW && secs < MOST) return;
  clearInterval(look); if (calm >= ROW) return void console.log(`at rest after ${secs} s`);
  console.log(`${NOT_READY}. Still busy after ${secs} s: ${Math.round(busy * 100)}% of the cores`); process.exit(3);
}, 1000);
