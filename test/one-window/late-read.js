// Where does the time go when a page comes late on a Windows test machine? Reads the network records (--log-net-log) that Chromium itself
// writes, of the app (jobs = late-app) or of a bare Electron (late-pages.js), and a witness outside both.
//   node late-read.js --witness <file>     makes a new small database file twice a second, as every new session does, and notes how long it took
//   node late-read.js <folder> <file>      a line for each page later than LATE, with what it waited for; the records of the others are deleted
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), LATE = 3000;

/** The longest stretch of each kind of wait inside [from, to], ms. */
function waits(events, from, to) {
  const open = new Map(), sum = {};
  for (const e of events) {
    const k = e.type + "/" + e.id;
    if (e.phase === 1) open.set(k, e.at);
    else if (e.phase === 2 && open.has(k)) { const ms = Math.min(e.at, to) - Math.max(open.get(k), from); open.delete(k); if (ms > 0) sum[e.type] = Math.max(sum[e.type] ?? 0, ms); }
  }
  return sum;
}
function read(file) {
  let t = fs.readFileSync(file, "utf8"), d; try { d = JSON.parse(t); } catch { d = JSON.parse(t.trimEnd().replace(/,$/, "") + "]}"); } // the app was ended hard
  const type = Object.fromEntries(Object.entries(d.constants.logEventTypes).map(([k, v]) => [v, k])), off = Number(d.constants.timeTickOffset);
  const events = d.events.map((e) => ({ at: Number(e.time) + off, type: type[e.type], id: e.source.id, phase: e.phase, url: e.params?.url, flags: e.params?.load_flags }));
  const out = [], begun = new Map();
  for (const e of events) {
    if (e.type !== "URL_REQUEST_START_JOB") continue;
    if (e.phase === 1 && /^https:/.test(e.url ?? "")) begun.set(e.id, e);
    else if (e.phase === 2 && begun.has(e.id)) { const b = begun.get(e.id); begun.delete(e.id); out.push({ url: b.url, from: b.at, ms: e.at - b.at, ...pick(waits(events, b.at, e.at)) }); }
  }
  return out;
}
const pick = (w) => ({ cookieFile: w.COOKIE_PERSISTENT_STORE_LOAD ?? 0, proxy: w.PAC_FILE_DECIDER ?? 0, connect: w.SSL_CONNECT_JOB_CONNECT ?? w.TCP_CONNECT ?? 0, answer: w.HTTP_TRANSACTION_READ_HEADERS ?? 0 });

if (require.main === module && process.argv[2] === "--witness") {
  const { DatabaseSync } = require("node:sqlite"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "witness-")), file = process.argv[3]; let n = 0;
  (function one() {
    const at = Date.now(), f = path.join(dir, `${n++}.db`);
    const db = new DatabaseSync(f); db.exec("create table c (a text, b text); insert into c values ('x', 'y')"); db.close();
    fs.appendFileSync(file, JSON.stringify([at, Date.now() - at]) + "\n"); try { fs.unlinkSync(f); } catch { /* held by the machine's own check */ }
    setTimeout(one, 500);
  })();
} else if (require.main === module) {
  const dir = process.argv[2], seen = fs.existsSync(process.argv[3] ?? "") ? fs.readFileSync(process.argv[3], "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  let all = 0, late = 0, cookie = 0, both = 0;
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((x) => /net-.*\.json$/.test(x)).sort()) {
    let rows; try { rows = read(path.join(dir, f)); } catch (e) { console.log(`${f}: cannot be read, ${e.message}`); continue; }
    all += rows.length; const slow = rows.filter((r) => r.ms > LATE);
    for (const r of slow) {
      const then = seen.filter(([at, ms]) => at < r.from + r.ms && at + ms > r.from).map(([, ms]) => ms), most = then.length ? Math.max(...then) : null;
      late++; if (r.cookieFile > r.ms / 2) cookie++; if (most > 1000) both++;
      console.log(`${f} ${new Date(r.from).toISOString()} ${r.url.slice(0, 60)}: ${r.ms} ms; the cookie file ${r.cookieFile}, the proxy ${r.proxy}, connecting ${r.connect}, the answer ${r.answer}; the witness's own new file ${most} ms`);
    }
    if (!slow.length) fs.unlinkSync(path.join(dir, f));
  }
  const ms = seen.map(([, m]) => m).sort((a, b) => a - b);
  console.log(`${all} requests, ${late} later than ${LATE} ms: in ${cookie} more than half of it was the cookie file, in ${both} the witness waited over 1 s at the same time. The witness: ${ms.length} files, half within ${ms[ms.length >> 1]} ms, longest ${ms[ms.length - 1]} ms, over 1 s ${ms.filter((m) => m > 1000).length}`);
}
