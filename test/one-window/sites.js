// Two made-up sites for testing the desktop app. Nothing here is real: no
// client, no number, no login. One plays the phone site, one the case site.
"use strict";
const https = require("https");

// The phone page that talks to the phone bar, as the real one does (its lib/phone-bar.ts). Only when a test asks for it:
// the page without it is the older phone site, which must work as well.
const SPEAKS = String.raw`
const b = window.eskewPhoneBar; window.asks = []; window.heardAll = []; window.panelNow = null; window.sizeNow = null;
window.says = { status: { text: "Available", more: "Calls ring here.", tone: "ok" }, counts: { calls: 1, texts: 3, voicemail: 0, chat: 2 }, at: "calls", title: "Calls", call: null, asks: false };
const names = { calls: "Calls", texts: "Texts", voicemail: "Voicemail", chat: "Chat", more: "More" };
// The order of the real page (src/one-shell.ts someoneIn): its screens come at every address but the sign-in page, say their facts and
// then who is in. They go at the sign-in page with a last null, and nobody answers there. A sign-in that ran out names nobody after it.
let there = false;
window.tell = (x) => { Object.assign(says, x); if (there) b.say(says); };
const comeOrGo = () => {
  if (there === (location.pathname !== "/login")) return;
  there = !there; if (there) { tell({}); return void setTimeout(sayWho, 30); }
  out = true; b.say(null); clearInterval(ticks); Object.assign(says, { at: "calls", title: "Calls", call: null, asks: false }, "card" in says ? { card: null } : {});
};
for (const k of ["pushState", "replaceState"]) { const does = history[k]; history[k] = function (...x) { does.apply(this, x); comeOrGo(); }; }
// The form of the sign-in page, without a load: who it is, then the address.
window.comeBack = () => { out = false; d.phonePerson(who, null); history.pushState(null, "", "/calls"); };
window.textComes = (name, words, number, about) => { says.counts.texts++; tell({}); return b.newText({ name, words, number: number || "+13175550100", about }); };
// The page that has a card for a call says how high it is, each time it changes. The ringing one goes before the call's own comes.
let cardsOn = false, unaskedNow = false; window.line_on = () => says.call !== null && says.call.id === "CA-one";
window.cards = () => {
  cardsOn = true; const rings = window.ring; $("live").insertAdjacentHTML("afterend", "<textarea id=notes placeholder=Notes></textarea>");
  window.ring = (front) => { rings(front); setTimeout(() => (panelNow !== "open" || unaskedNow) && tell({ card: 300 }), 80); }; // in a page they have open themselves it lies in a corner of it
  $("answer").addEventListener("click", () => { tell({ card: null }); setTimeout(() => tell({ at: "call", title: "On a call", card: 520 }), 150); });
  $("end").addEventListener("click", () => tell({ at: "calls", title: "Calls", card: null }));
  tell({ card: null });
};
let ticks;
window.onCall = (on) => { clearInterval(ticks); tell({ call: on ? { id: "CA-one", name: "Pat Sample", seconds: 72, muted: false, held: false, canTransfer: true, canNotes: true } : null }); if (on) ticks = setInterval(() => { says.call.seconds++; tell({}); }, 1000); };
window.nextCall = () => tell({ call: { id: "CA-two", name: "Robin Example", seconds: 1, muted: false, held: false, canTransfer: true, canNotes: true } });
b.onAsk((a) => {
  if (a.do === "say") return tell({}); // not for a person to see, so no test counts it
  heardAll.push(a.do === "panel" ? a.panel + (a.unasked ? " by itself" : "") : a.do + (a.to ? " " + a.to : "")); // in the order the real page hears it
  if (a.do === "panel") { unaskedNow = !!a.unasked; panelNow = a.panel; sizeNow = a.size; return; }
  if (!there) return;
  asks.push(a);
  if (a.do === "go") tell({ at: a.to, title: names[a.to] });
  if (cardsOn && (a.do === "notes" || a.do === "call")) tell({ at: "call", title: "On a call" });
  if (a.do === "chat") tell({ at: "chat", title: "Chat" });
  if (a.do === "thread") tell({ at: "texts", title: "Texts" });
  if (a.do === "mute") { says.call.muted = !says.call.muted; tell({}); }
  if (a.do === "hold") { says.call.held = !says.call.held; tell({}); }
  if (a.do === "end" && !window.keepLine) $("end").click();
});
$("answer").addEventListener("click", () => onCall(true));
$("end").addEventListener("click", () => onCall(false));
comeOrGo();
`;

const PHONE = (path, { on, who, readFails, speaks }) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Eskew Phone</title>
<style>
*{box-sizing:border-box}body{margin:0;height:100vh;display:flex;flex-direction:column;font:14px -apple-system,"Segoe UI",sans-serif;background:#eef0f5;color:#111827;overflow:hidden}
.side-app-bar{height:68px;background:#171b22;color:#fff;display:flex;align-items:center;gap:10px;padding:0 20px 0 88px;flex:none}
.logo{width:32px;height:32px;border-radius:8px;background:#fff2;display:grid;place-items:center;font-weight:700}
.dial{flex:1;background:#262b34;border:0;border-radius:8px;height:36px;color:#fff;padding:0 12px;min-width:0}
main{flex:1;display:flex;min-height:0}nav.rail{display:none;width:100px;background:#171b22}
.list{flex:1;overflow:auto}.row{background:#fff;border-bottom:1px solid #e5e7eb;padding:12px 16px}.row b{display:block}.row span{color:#6b7280;font-size:12px}
.send{display:flex;gap:8px;padding:10px;background:#fff;border-top:1px solid #e5e7eb}.send textarea{flex:1;height:40px;border:1px solid #d1d5db;border-radius:8px;padding:8px;font:inherit}
.tabs{display:flex;background:#171b22;color:#fff9;flex:none}.tabs a{flex:1;text-align:center;padding:14px 0;font-size:12px}
@media(min-width:768px){nav.rail{display:block}.tabs{display:none}}
#ring,#confirm{display:none;position:fixed;inset:0;background:#171b22;color:#fff;flex-direction:column;align-items:center;justify-content:center;gap:14px;z-index:5}
#confirm{background:#0008}#confirm div{background:#fff;color:#111827;border-radius:14px;padding:22px;text-align:center}
button{font:inherit;border:0;border-radius:99px;padding:12px 22px;color:#fff;background:#1f9d57}.no{background:#b42a12}
</style>
<header class="side-app-bar"><div class=logo>E</div><input class=dial placeholder="Name or number"></header>
<main><nav class=rail></nav><div class=list>${["Pat Sample|Missed, 2:14 PM", "Robin Example|Answered, 6 min", "Sam Placeholder|Voicemail, 0:41", "Front Desk Test|Answered, 1 min", "Jamie Madeup|Missed, Friday"].map((r) => { const [a, b] = r.split("|"); return `<div class=row><b>${a}</b><span>${b}</span></div>`; }).join("")}
<div class=row><a id=opencase target=_blank rel=noopener href="https://eskew-os.vercel.app/matters/TEST-2">Open case</a> <a id=outside target=_blank href="https://example.com/x">Other site</a> <a id=self target=_blank href="/messages">Phone in a new window</a></div></div></main>
<div class=send><textarea id=text placeholder="Text message"></textarea></div><div class=tabs><a>Calls</a><a>Texts</a><a>Chat</a><a>More</a></div>
<div id=ring><h2>Pat Sample</h2><div id=what>Incoming call</div><div id=live></div><div><button id=answer>Answer</button> <button class=no id=end>Decline</button></div></div>
<div id=confirm><div><b id=who></b><p><button id=callnow>Call</button></p></div></div>
<script>
window.born = Math.random().toString(36).slice(2);
if (location.pathname === "/") history.replaceState(null, "", "/calls");
window.dials = []; window.placed = 0;
const d = window.eskewDesktop;
const $ = (i) => document.getElementById(i);
// Who is signed in, said before their switch is read; a failed read says nothing more.
const who = ${JSON.stringify(who)}, on = ${JSON.stringify(on)};
// Signed out of, with the sign-in still there: the real page names nobody (lib/desktop-cases.ts).
let out = false;
const sayWho = () => { if (out || on === null || localStorage.ended || location.pathname === "/login" || !d || !d.phonePerson) return; d.phonePerson(who, null); if (!${JSON.stringify(!!readFails)}) setTimeout(() => d.phonePerson(who, on), 150); };
${speaks ? "" : "sayWho();"}
// window.decide(true or false) is the page's own "Sign out anyway" and "Stay signed in".
window.signOut = async (stuck) => {
  const page = new Promise((r) => { window.decide = (go) => { if (!go) d.staySignedIn(); r(go); }; });
  const go = await Promise.race([d.beforeSignOut().then((v) => (v === null ? page : v)), page]);
  if (!go) return "kept";
  localStorage.ended = "1"; d.phonePerson(null, null); location.href = stuck ? "/calls" : "/login"; return "out";
};
window.signIn = async (name) => { delete localStorage.ended; await fetch("/sign-in?who=" + name); d.phonePerson(name, null); location.href = "/calls"; };
if (location.pathname !== "/login") {
  window.__eskewDialReady = true;
  addEventListener("eskew:dial", (e) => { dials.push(e.detail); $("who").textContent = "Call " + (e.detail.name || "") + " " + e.detail.number + "?"; $("confirm").style.display = "flex"; });
}
const q = new URLSearchParams(location.search); if (q.get("dial")) dials.push({ number: q.get("dial"), name: q.get("name"), page: true });
$("text").oninput = () => fetch("/typed?" + encodeURIComponent($("text").value));
$("callnow").onclick = () => placed++;
let ctx, an, osc, beat; const guard = (e) => { e.preventDefault(); e.returnValue = ""; };
window.sound = () => { if (!an) return { state: "none", t: 0, level: 0 }; const b = new Float32Array(an.fftSize); an.getFloatTimeDomainData(b); return { state: ctx.state, t: ctx.currentTime, level: Math.max(...b.map(Math.abs)) }; };
window.ring = (toFront) => {
  ctx = new AudioContext(); an = ctx.createAnalyser(); osc = ctx.createOscillator(); osc.connect(an); an.connect(ctx.destination); osc.start();
  $("ring").style.display = "flex"; $("what").textContent = "Incoming call"; $("answer").style.display = ""; $("end").textContent = "Decline";
  addEventListener("beforeunload", guard);
  d && d.setCallActive(true); beat = setInterval(() => d && d.setCallActive(true), 30000);
  d && d.incomingCall({ from: "+13175550100", callerName: "Pat Sample", bringToFront: toFront });
  $("answer").focus();
};
// A made-up call that is a real one to the browser: this page's tone goes out over WebRTC and comes back in, as a Twilio
// call does, and plays. What comes out is counted by the sound card's own clock, so a gap of any length shows.
// A second sound clock counts what the caller has to send in that time, so when our side's sound stops, that one goes on: "heard" is the
// one held against the other. The caller's tone itself comes from our clock: with the two apart, a test Mac whose sound stumbles makes
// gaps of its own (Jan 2, sound-trial.js, without the app). And both let their sound out (the app runs with --mute-audio): a clock with
// only silence to play falls to a third of its speed there after half a minute.
window.line = async (how = {}) => { // how: only for sound-trial.js
  const c = new AudioContext(), far = new AudioContext(), by = how.apart ? far : c, tone = by.createOscillator(), mic = by.createMediaStreamDestination(); tone.connect(mic); tone.start();
  const sends = far.createOscillator(); sends.start();
  const out = new RTCPeerConnection(), back = new RTCPeerConnection(), track = mic.stream.getTracks()[0];
  out.onicecandidate = (e) => e.candidate && back.addIceCandidate(e.candidate); back.onicecandidate = (e) => e.candidate && out.addIceCandidate(e.candidate);
  const got = new Promise((r) => (back.ontrack = (e) => r(e.track)));
  out.addTrack(track, mic.stream);
  await out.setLocalDescription(await out.createOffer()); await back.setRemoteDescription(out.localDescription);
  await back.setLocalDescription(await back.createAnswer()); await out.setRemoteDescription(back.localDescription);
  const theirs = await got, stream = new MediaStream([theirs]), plays = new Audio(); plays.srcObject = stream; await plays.play();
  const code = 'registerProcessor("ear", class extends AudioWorkletProcessor { constructor() { super(); this.all = this.quiet = this.run = this.worst = 0; this.gaps = []; this.port.onmessage = () => { this.over(); this.port.postMessage([this.all, this.quiet, this.worst, this.gaps]); this.all = this.quiet = this.worst = 0; this.gaps = []; }; } over() { const ms = Math.round(this.run / sampleRate * 1000); if (ms > 20) this.gaps.push([Math.min(this.since, Date.now() - ms) /* a page that stood still makes up its silence in a few ms */, Date.now(), ms]); this.run = 0; } process([i], [o]) { const x = i[0]; if (' + !how.silent + ' && x) o[0].set(x); let top = 0; if (x) for (const v of x) top = Math.max(top, Math.abs(v)); this.all += 128; if (top < 0.01) { if (!this.run) this.since = Date.now(); this.quiet += 128; this.run += 128; this.worst = Math.max(this.worst, this.run); } else if (this.run) this.over(); return true; } })';
  for (const x of [c, far]) await x.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
  window.call_ = { track, theirs, plays, ours: c, second: far }; // for the planted faults (prove-rules.js): what an app could do to a call
  const ear = new AudioWorkletNode(c, "ear"); c.createMediaStreamSource(stream).connect(ear); ear.connect(c.destination);
  const mouth = new AudioWorkletNode(far, "ear"); sends.connect(mouth); mouth.connect(far.destination);
  // What one of the two counted since the last time. Sound that stands still doesn't answer: then it counted nothing.
  const count = (node) => new Promise((r) => { const t = setTimeout(() => r(null), 1500); node.port.onmessage = (e) => { clearTimeout(t); r(e.data); }; node.port.postMessage(0); });
  let beat = performance.now(), late = 0; setInterval(() => { const n = performance.now(); late = Math.max(late, n - beat); beat = n; }, 100);
  const stats = async () => { for (const s of (await back.getStats()).values()) if (s.type === "inbound-rtp") return s; };
  let was = await stats(), from = performance.now(), muted = 0, stopped = 0; track.onmute = theirs.onmute = () => muted++; plays.onpause = c.onstatechange = () => stopped++;
  // Everything since the last time it was asked.
  window.heard = async () => {
    const end = performance.now(), [[all, quiet, worst, gaps], [said, hush]] = (await Promise.all([count(ear), count(mouth)])).map((x) => x ?? [0, 0, 0, []]);
    const now = await stats(), ms = end - from, sent = (said - hush) / far.sampleRate, r = { seconds: +(ms / 1000).toFixed(1), sentS: +sent.toFixed(2), secondClock: +(sent / (ms / 1000)).toFixed(3), heard: sent ? +((all - quiet) / c.sampleRate / sent).toFixed(3) : 0, played: +(all / c.sampleRate / (ms / 1000)).toFixed(3), quietMs: Math.round(quiet / c.sampleRate * 1000), longestGapMs: Math.round(worst / c.sampleRate * 1000), gaps, packets: now.packetsReceived - was.packetsReceived, lost: now.packetsLost - was.packetsLost, madeUpMs: Math.round((now.concealedSamples - was.concealedSamples) / 48), slowestTimerMs: Math.round(late), line: out.connectionState + "/" + back.connectionState, tracks: track.readyState + "/" + theirs.readyState, muted, paused: plays.paused || stopped > 0 };
    was = now; from = end; late = muted = stopped = 0; return r;
  };
  // On the line once sound has really come in: only then is there anything to count from.
  return new Promise((r) => { const t = setInterval(async () => { const s = back.connectionState === "connected" && (await stats()); if (!s || !s.packetsReceived) return; was ||= s; clearInterval(t); r("connected"); }, 50); setTimeout(() => r(back.connectionState + ", no sound"), 15000); });
};
$("answer").onclick = () => { $("what").textContent = "On a call"; $("answer").style.display = "none"; $("end").textContent = "End"; $("live").textContent = "Mute   Hold   Transfer"; d && d.callEnded(); };
// Like the real site: callEnded says the ringing stopped, never that an answered call is over.
$("end").onclick = () => { const rang = $("answer").style.display === ""; $("ring").style.display = "none"; removeEventListener("beforeunload", guard); clearInterval(beat); osc && osc.stop(); rang && d && d.callEnded(); d && d.setCallActive(false); };
${speaks ? SPEAKS : ""}
</script>`;

const CASES = (path, slowPicture) => `<!doctype html><html><meta charset=utf-8><meta name=viewport content="width=device-width"><title>Cases</title>
<style>
:root{--paper:#f6f6f6;--line:#e3e3e3;--ink:#241f1b;--soft:#4d453e;--brick:#771605}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:14px -apple-system,"Segoe UI",sans-serif}
aside{position:fixed;inset:0 auto 0 0;width:248px;border-right:1px solid var(--line);padding:18px 12px;background:var(--paper)}
aside h1{font-size:15px;margin:0 8px 16px}aside h1 small{display:block;font-weight:400;font-size:12px;color:var(--soft)}
aside a{display:flex;justify-content:space-between;padding:8px 12px;border-radius:8px;color:inherit;text-decoration:none;font-weight:500}aside a.on{background:#fff;color:var(--brick)}
aside i{font-style:normal;background:#ececec;border-radius:9px;padding:1px 7px;font-size:12px}
.top{height:66px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;padding:0 24px}.top input{flex:1;max-width:420px;height:36px;border:1px solid #8a8a8a;border-radius:8px;padding:0 12px;font:inherit}
.top b{background:var(--brick);color:#fff;border-radius:8px;padding:9px 13px;margin-left:auto}
.body{margin-left:248px}section{padding:24px;max-width:900px}.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px;margin-bottom:16px}
textarea{width:100%;height:110px;border:1px solid #8a8a8a;border-radius:8px;padding:10px;font:inherit}.links a,.links button{margin-right:14px;color:var(--brick);font:inherit;background:none;border:0;text-decoration:underline}
@media(max-width:1023px){aside{transform:translateX(-100%)}.body{margin-left:0}}
</style>
<aside><h1>Practice Firm<small>Case Management</small></h1><nav>${[["/", "Dashboard"], ["/matters", "Cases"], ["/tasks", "Tasks"], ["/calendar", "Calendar"], ["/contacts", "Contacts"], ["/phone-notes", "Phone"], ["/billing", "Billing & Trust"], ["/documents", "Documents"]].map(([h, l]) => `<a href="${h}">${l}${l === "Phone" ? "<i>3</i>" : ""}</a>`).join("")}</nav></aside>
<div class=body><div class=top><input id=search placeholder="Search clients, cases, dates"><b>New lead</b></div>
<section><h2 id=title></h2><div class=card><p><b>Pat Sample</b><br>Test case, made up for this check</p>
<div class=links><a id=call href="eskewphone://dial?number=3175550100&name=Pat+Sample">Call</a><a id=badcall href="eskewphone://dial?number=911">911 link</a><a id=tel911 href="tel:911">tel 911</a><a id=openphone href="eskewphone://open">Open phone app</a><a id=webphone target=eskew-phone href="https://eskewphone.info/calls?dial=3175550100">Web phone</a><a id=second target=_blank href="/matters/TEST-9">New window</a><a id=file href="/file.csv" download>Download</a><a id=attach href="/file.csv">Attachment</a><a id=outside target=_blank href="https://example.com/court">Court site</a><a id=leave href="/billing" data-hard>Full page link</a><button onclick="print()">Print</button><input type=file id=up></div></div>
${slowPicture ? "<img src=/never.png width=10 height=10>" : ""}<div class=card><b>Note</b><p><textarea id=note placeholder="Type a note" spellcheck=true></textarea></p></div></section></div>
<script>
window.born = Math.random().toString(36).slice(2);
const show = () => { document.getElementById("title").textContent = location.pathname; document.querySelectorAll("aside a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === location.pathname)); };
document.querySelectorAll("aside a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); history.pushState(null, "", a.getAttribute("href")); show(); }));
addEventListener("popstate", show); show();
const note = document.getElementById("note");
note.oninput = () => fetch("/typed?" + encodeURIComponent(note.value));
addEventListener("beforeunload", (e) => { if (note.value) { e.preventDefault(); e.returnValue = ""; } });
</script></html>`;

/** A PDF of one page that is all one box to write in: a click anywhere on it lands in the box. */
const FORM = () => {
  const parts = ["<</Type/Catalog/Pages 2 0 R/AcroForm<</Fields[4 0 R]/NeedAppearances true/DA(/Helv 24 Tf 0 g)/DR<</Font<</Helv 5 0 R>>>>>>>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Annots[4 0 R]/Resources<</Font<</Helv 5 0 R>>>>>>", "<</Type/Annot/Subtype/Widget/FT/Tx/Ff 4096/T(answer)/F 4/Rect[10 10 602 782]/P 3 0 R/DA(/Helv 24 Tf 0 g)/MK<</BC[0 0 0]>>>>", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  let body = "%PDF-1.7\n"; const at = parts.map((x, i) => { const n = body.length; body += `${i + 1} 0 obj\n${x}\nendobj\n`; return n; }), xref = body.length;
  return Buffer.from(`${body}xref\n0 6\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`, "latin1");
};

/** `state` steers the sites while a test runs. */
exports.PHONE = PHONE; // sound-trial.js
exports.start = async (cert, state) => {
  const listen = (handler) => new Promise((r) => { const s = https.createServer(cert, handler); s.listen(0, "127.0.0.1", () => r(s)); });
  const html = (res, body) => { res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" }); res.end(body); };
  const phone = await listen((req, res) => {
    if (req.url.startsWith("/sign-in")) { state.who = new URL(req.url, "https://x").searchParams.get("who"); return res.writeHead(204).end(); }
    if (req.url.startsWith("/typed?")) { state.typed.push("phone:" + decodeURIComponent(req.url.slice(7))); return res.writeHead(204).end(); }
    if (req.url === "/ran-out") return res.writeHead(302, { location: "/login" }).end(); // a screen of the app, asked for by nobody
    state.phoneLoads.push(req.url);
    if (state.phoneDown) return req.socket.destroy();
    // A page that loads "fine" and shows nothing at all.
    const blank = state.phoneBlank;
    const answer = () => html(res, blank ? "<!doctype html><title>Eskew Phone</title><body style='background:#0b1220'><script>1</script></body>" : PHONE(req.url, state));
    if (state.phoneSlow) state.phoneSlow.push(answer); else answer();
  });
  const cases = await listen((req, res) => {
    if (state.casesDown) return req.socket.destroy();
    if (req.url.startsWith("/typed?")) { state.typed.push("cases:" + decodeURIComponent(req.url.slice(7))); return res.writeHead(204).end(); }
    if (state.casesSlow) return; // never answers
    if (state.casesHeld) return void state.casesHeld.push(() => html(res, CASES(req.url, false))); // when the test says so
    if (req.url === "/file.csv") { res.writeHead(200, { "content-type": "text/csv", "content-disposition": 'attachment; filename="one-window-test.csv"' }); return res.end("made,up\n1,2\n"); }
    if (req.url === "/slow.csv") { // half of it now, the rest when the test says so
      res.writeHead(200, { "content-type": "text/csv", "content-disposition": 'attachment; filename="anas-slow-file.csv"', "content-length": "19" });
      res.write("made,up\n1,"); res.on("error", () => {}); state.slowFiles.push(() => res.end("2\n3,4\n5,6")); return;
    }
    if (req.url.startsWith("/form.pdf")) { res.writeHead(200, { "content-type": "application/pdf", "cache-control": "no-store" }); return res.end(FORM()); }
    if (req.url === "/gone") return req.socket.destroy();
    if (req.url === "/blank") return html(res, "<!doctype html><title>Cases</title>");
    if (req.url === "/framed") return html(res, "<!doctype html><title>Cases</title><body style='margin:0'><iframe src=/form.pdf style='position:fixed;inset:0;width:100%;height:100%;border:0'></iframe>");
    if (req.url === "/never.png" || req.url === "/never") return; // a picture that never comes
    if (req.url === "/favicon.ico") return res.writeHead(404).end();
    state.casesLoads.push(req.url);
    // The first visit without one gets a new case login: a number, so a test can tell them apart.
    if (!/caselogin=/.test(req.headers.cookie || "")) res.setHeader("set-cookie", `caselogin=${++state.caseLogins}; path=/; max-age=9999`);
    html(res, CASES(req.url, state.slowPicture));
  });
  return { phonePort: phone.address().port, casesPort: cases.address().port, stop: () => [phone, cases].forEach((s) => { s.closeAllConnections(); s.close(); }) };
};
