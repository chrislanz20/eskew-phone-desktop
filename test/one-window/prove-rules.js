// Takes each of the hard rules out of the compiled app, one at a time, and
// checks that run.js notices. A test that still passes without its rule is no
// test. Works on dist/ only and puts every file back.
"use strict";
const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const dist = path.join(__dirname, "..", "..", "dist");
const out = path.resolve(process.argv[2] || "shots/rules");
const part = /^(\d+)of(\d+)$/.exec(process.argv[3] ?? ""); // "1of4": the first, the fifth, the ninth...
const some = part ? null : process.argv[3]?.split(","); // "11,12": only those
// Faults for a live call: the phone page is parked beside the window, and three seconds later the app does this to its own call.
// Each makes its harm in a process of the app, while the outside timer (outside.js) runs on. They are not to be measured again.
// "starts": not by a move, but four seconds after the call is on the line. "once": in the very moment that it is parked for long, and
// only the first time, so a second try would hear nothing of it. "hides": in the middle of "20 times hidden and shown", once.
// "shown": in the 15 seconds that it lies in plain sight and nobody touches it, once. "closes": 400 ms after the panel closes behind the
// full page, once: that is after the presses, and nothing moves any more.
const PARKED = (harm, when = "later") => `this.phone.setBackgroundColor(PAPER); (${parked})(this.phone, (${harm}), "${when}", this);`;
const parked = (view, harm, when, shell) => {
  const fs = require("fs"), cp = require("child_process"), e = require("electron"), was = view.setBounds.bind(view); let wait, last = 0, done = false;
  const network = () => e.app.getAppMetrics().find((p) => /network/i.test(p.serviceName || p.name || "")).pid, page = () => view.webContents.getOSProcessId();
  const still = (pid, ms) => {
    const note = (from, to) => process.env.STOOD && fs.appendFileSync(process.env.STOOD, from + " " + to + "\n");
    if (process.platform !== "win32") { const from = Date.now(); process.kill(pid, "SIGSTOP"); return void setTimeout(() => { process.kill(pid, "SIGCONT"); note(from, Date.now()); }, ms); }
    cp.execFile("powershell", ["-NoProfile", "-Command", "Add-Type -Name P -Namespace W -MemberDefinition '[DllImport(\"ntdll.dll\")] public static extern int NtSuspendProcess(IntPtr h); [DllImport(\"ntdll.dll\")] public static extern int NtResumeProcess(IntPtr h);'; $h = (Get-Process -Id " + pid + ").Handle; $from = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $null = [W.P]::NtSuspendProcess($h); Start-Sleep -Milliseconds " + ms + "; $null = [W.P]::NtResumeProcess($h); [string]$from + ' ' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()"], (e, said) => note(...(e ? ["failed", e.message] : said.trim().split(" ")))); // (spawn is run.js' own in there)
  };
  const mute = (ms) => view.webContents.executeJavaScript("call_.track.enabled = false; call_.track.dispatchEvent(new Event('mute')); setTimeout(() => (call_.track.enabled = true), " + ms + "); 1");
  // No sound from us for so long, and nobody says so.
  const drop = (ms) => view.webContents.executeJavaScript("call_.track.enabled = false; setTimeout(() => (call_.track.enabled = true), " + ms + "); 1");
  // Our side's own sound stands still: nothing of it is a gap, for nothing counts then. ms 0: it stays so.
  const stop = (ms) => view.webContents.executeJavaScript("call_.ours.suspend(); " + (ms ? "setTimeout(() => call_.ours.resume(), " + ms + "); " : "") + "1");
  // The second clock, which only counts, at about half its speed: not a word about the call can be believed then.
  const slow = () => view.webContents.executeJavaScript("{ let goes = true; setInterval(() => (goes = !goes) ? call_.second.resume() : call_.second.suspend(), 100); } 1");
  const to = { still, network, page, mute, drop, stop, slow };
  if (when === "starts") { const look = setInterval(() => !view.webContents || view.webContents.isDestroyed() ? clearInterval(look) : view.webContents.executeJavaScript("!!window.call_").then((on) => { if (on && !done) { done = true; clearInterval(look); setTimeout(() => harm(to), 4000); } }, () => {}), 250); return; }
  if (when === "hides") {
    let quick = 0, at = 0;
    view.setVisible = (on) => {
      Object.getPrototypeOf(view).setVisible.call(view, on); if (on) return;
      quick = Date.now() - at < 1000 ? quick + 1 : 0; at = Date.now();
      if (quick === 3 && !done) view.webContents.executeJavaScript("!!window.call_").then((call) => { if (call && !done) { done = true; harm(to); } }, () => {});
    };
    return;
  }
  if (when === "closes") {
    const set = shell.setPanel.bind(shell); let full = false;
    shell.setPanel = (next, ...more) => { set(next, ...more); if (next === "wide") full = true; else if (next === "closed" && full && !done) { done = true; setTimeout(() => harm(to), 400); } };
    return;
  }
  if (when === "shown") { // no other step leaves it there for 8 seconds
    view.setBounds = (b) => { was(b); clearTimeout(wait); if (b.x === 1000 && b.y === 200 && b.height === 540 && !done) wait = setTimeout(() => { done = true; harm(to); }, 8000); };
    return;
  }
  view.setBounds = (b) => {
    was(b); clearTimeout(wait); const quiet = Date.now() - last; last = Date.now(); if (b.x !== 1500 || b.y !== 200) return;
    if (when === "later") wait = setTimeout(() => harm(to), 3000); else if (quiet > 400 && !done) { done = true; harm(to); }
  };
};
const { NOT_READY } = require("./outside.js");
const RULES = [
  ["1 one ringer", "one-shell.js", /cancel: d\.resourceType === "mainFrame" \|\| d\.resourceType === "subFrame"/, "cancel: false", "one ringer, and dialing only in the phone", "and never inside a case page"],
  ["2 the keyboard stays", "one-shell.js", /onRing\(\) \{(?=\s+if)/, 'onRing() { this.setPanel("open", { focus: true });', "a ring never takes the keyboard", "ring: every letter landed in the case box"],
  ["3 waking comes before a draft", "main.js", /(?<=reloading window"\);\s+if \(mainWindow && !mainWindow\.isDestroyed\(\)\) \{\s+)phonePage\(mainWindow\)\.reloadIgnoringCache\(\);/, "", "a ring never takes the keyboard|sound and wake during a call", "wake with a half-typed text: the phone gets its fresh start at once"],
  ["4 ask before closing", "main.js", /if \(one && !closeApproved\) \{/, "if (false) {", "closing and updating ask first", "quit asks first"],
  ["5 dialing only in the phone", "one-shell.js", /case "cannot-dial":/, 'case "cannot-dial": electron_1.shell.openExternal(url);', "one ringer, and dialing only in the phone", "911 from a case link is never dialed or handed to the computer"],
  ["6 cases belong to one person", "case-rules.js", /if \(person === s\.who\)/, "if (s.who !== null)", "one person's cases are never another's", "somebody else, and their switch can't be read: no case page is left"],
  ["7 a Call never loads the phone", "main.js", /void waitingCall\.press\(req\);/, "loadAppUrl(mainWindow, (0, dial_link_1.dialPageUrl)(APP_URL, req));", "a Call waits for the phone", "phone still loading: Call opens the panel and loads nothing"],
  ["8 a page with typing stays", "case-rules.js", /if \(!s\.up\)/, "if (true)", "a slow picture changes nothing", "27 seconds later it is the same page with the same words"],
  ["9 nobody before the phone says who", "case-rules.js", /return s\.live \? "show" : "none";/, 'return "show";', "nobody's cases before the phone says who", "yesterday's person on file, nobody confirmed: no case page, and none asked for"],
  ["10 off is off at once", "case-rules.js", /if \(cases === null \|\| /, "if (cases !== true || ", "the switch, on and off", "off: Cases is gone at once, the phone has the window"],
  // Two guards say no here, the window's and its page's: both have to be wrong for a word to be lost.
  ["11 each window has its own warning", "one-shell.js", /if \(p\.mayGo \|\| (this\.deps\.closing\(\)\)[\s\S]*?child\.on\("close", \(e\) => \{\s+if \()(this\.deps\.closing\(\)\))/, "if (p.mayGo || this.casesPage?.mayGo || $1this.casesPage?.mayGo || $2", "a second case window keeps its own warning", "closed while the first one reloads: it asks"],
  ["12 covered before they are asked", "case-rules.js", /rest\.forEach\(\(p\) => e\.cover\(p\)\);/, "", "nothing typed after the check is lost", "Cases hangs while quitting, typed 0.7 s after the yes: no word goes with the app"],
  ["13 a call ends the question", "main.js", /one\.callCameIn\(\);/, "", "closing and updating ask first", "answered while it asks: the question goes, and the bar says why"],
  ["14 shortcuts go where the keyboard is", "case-rules.js", /if \(f\.window !== "main"\)/, "if (false)", "a second case window keeps its own warning", "Reload in the second window is for that window: it asks, and the phone stays as it is"],
  ["15 a question to Sign out is for who pressed it", "one-shell.js", /if \(this\.going\?\.kind === "out"\)/, "if (false)", "the first person to answer for typing is the person", "Stay signed in on the phone page: the bar stops asking, nothing is lost"],
  ["16 a closed panel never delays mending the phone", "case-rules.js", /return f\.read \? "later" : "page";/, 'return "later";', "a blank phone behind Cases", "the phone goes blank with the panel closed: mended by itself, as fast as today's app"],
  ["17 only an empty page is loaded again", "main.js", /\(0, page_watch_1\.showsNothing\)\(phonePage\(win\)\)/, "Promise.resolve(true)", "a blank phone behind Cases", "a healthy phone with the panel closed is never loaded again"],
  ["19 a page that doesn't answer is not empty", "page-watch.js", /setTimeout\(\(\) => r\(false\), 10000\)/, "setTimeout(() => r(true), 10000)", "a stuck phone behind Cases", "a healthy phone that stops answering for 30 s, panel closed: never loaded again, the unsent text is there"],
  ["20 a download is for who started it", "one-shell.js", /turn !== this\.turn \|\| (?=this\.win)/, "", "a download is only for who started it", "signed out and in again before it ends: no notice of it"],
  ["21 every notice goes at Sign out", "one-shell.js", /for \(const n of this\.savedNotes\.splice\(0\)\)/, "for (const n of this.savedNotes.splice(-1))", "every notice of a saved file goes at Sign out", "2 up, sign out: every one is taken away"],
  ["22 a press is for the question it was made on", "one-shell.js", /if \(n !== this\.notice\(\)\?\.n\)/, "if (false)", "a press counts only for the question it started on", "a press still on its way: nothing quits, the call goes on and it still asks"],
  ["23 a yes is only for what was shown", "case-rules.js", /text !== agreed\.get\(p\)/, "!agreed.has(p)", "a yes is only for what they were shown", "Restart now, more words typed while it asks, a yes: it asks about those"],
  ["24 the bar is mended", "one-shell.js", /this\.mend\(bar, "bar", loadBar, .*?5000\)\);/, "", "the top bar crashes idle", "idle: the bar comes back by itself"],
  ["25 an open question is asked again", "one-shell.js", /n\.n = \+\+this\.notices;(?=\s+this\.push)/, ";", "the top bar crashes with a question open", "with a question open: the same question is asked again"],
  ["26 a second case window is mended", "one-shell.js", /"second case", \(\) => its\.wc\.reload\(\)/, '"second case", () => {}', "the top bar crashes idle", "a second case window that crashes comes back by itself"],
  ["27 covered until the new page is there", "one-shell.js", /if \(p\.wc\.isDestroyed\(\)\)\s+return;\s+p\.why\.add\(why\);/, 'if (p.wc.isDestroyed() || why === "load") return; p.why.add(why);', "nothing typed after the check is lost", "a second window loads again slowly: no word typed meanwhile goes with the old page"],
  ["28 typing more is another answer", "typing-preload.js", / \$\{times\}\$\{asks \? ` \$\{presses\}` : ""\}/, "", "nothing typed after the check is lost", "a picture still loading, more words after the question, a yes: it asks about those"],
  ["29 the page's own warning counts", "typing-preload.js", /const asks = .*?;/, "const asks = false;", "a switch counts, and nothing opens while it ends", "a switch changed in the phone, nothing typed: quit asks"],
  ["30 nothing opens while it ends", "one-shell.js", /this\.locked = g\.kind !== "leave";/, "this.locked = false;", "a switch counts, and nothing opens while it ends", "Cases is turned on while Reset clears its files: it does not open"],
  ["31 what is pressed under a cover is dropped", "one-shell.js", /const covered = this\.locked/, "const covered = false", "what is pressed while all is covered is dropped", "Reload pressed on the phone while Sign out checks, a call is answered, Sign out is cancelled: the call goes on"],
  ["32 every crashed window is mended", "one-shell.js", /p\.mend\?\.\(\);/, "if (p.mend) { const one = p.mend; this.allPages().forEach((x) => (x.mend = null)); return one(); }", "what is pressed while all is covered is dropped", "two Cases windows crash while the app is closing, and it stays: both come back"],
  ["33 the tray asks the gate too", "main.js", /if \(one\)\s+return one\.command\("tray-reload"\);/, "", "everything pressed under a cover goes through one gate", "Sign out, Cases slow, Reload from the tray: the phone stays, and Sign out goes through"],
  ["34 Calls to file is never kept", "cases-preload.js", /if \(!\(await electron_1\.ipcRenderer\.invoke\("cases:may-file"\)\)\)\s+return;/, "", "everything pressed under a cover goes through one gate", "Calls to file while Cases is too busy to hear it, then Quit: it is not kept for later"],
  ["35 the phone is lifted over a locked window", "one-shell.js", /const stuck = inCall && /, "const stuck = false && ", "a box over the window never keeps a call from being answered", "the file picker is open in Cases, a call rings: a real click answers it, another hangs up"],
  ["36 a right-click asks where a link goes", "one-window.js", /(?<=function browserLink\(from, raw\) \{\s)/, "return raw;", "every way to open a phone link stays in the app", "right-click on a phone link never offers the browser; on any other it does"],
  ["37 a Cases window outlives the one that opened it", "one-shell.js", /outlivesOpener: true,/, "", "every Cases window stands on its own", "the second window is closed: a third one opened from it by a link stays, with its words"],
  ["38 ending the Cases process asks every Cases window", "one-shell.js", /(page: p,\s+pages: \(\) => )this\.casePages\(\)/, "$1[p]", "Cases stops answering while another window has a note", "Cases stops answering while a second window has a note: one question names every Cases window, and both were covered while asked"],
  ["39 the Cases process is ended only while it doesn't answer", "one-shell.js", /if \(p\.stuck && warned\)(?=\s+return ok \?)/, "if (true)", "Cases comes back just after Reload is pressed", "nothing unsaved, Cases comes back while it is asked: only that window loads again"],
  ["40 a box the person emptied is unsaved", "typing-preload.js", /hasWords\(el\) === left/, "hasWords(el) && left", "a saved note is emptied", "a note saved and opened again in the same box, all of it deleted, quit: it asks"],
  ["41 a link without a number opens Phone too", "main.js", /if \(first && one\)/, "if (first?.req && one)", "a phone link without a number opens Phone", "the app was closed: Phone is open while Cases loads, and still is when Cases is there"],
  ["42 who closes Phone wins", "main.js", /if \(has\)/, 'if (has && one && !one.isPhoneOnScreen()) one.setPanel("open"); if (has)', "a phone link without a number opens Phone", "the phone has the number now: Phone stays closed, and the question is there when they open it"],
  ["43 who asks for the phone sees it", "one-shell.js", /this\.deps\.bringToFront\(\);/, "", "whoever asks for the phone sees it", "\"Open phone app\" in a second Cases window: they see the phone, from on the screen, minimized, in the tray"],
  ["44 signed out, nothing a case page does reaches the person", "one-shell.js", /if \(!this\.casesShown && commands_1\.FROM_CASES\.has\(name\)\)/, "if (false)", "signed out, nothing a case page does reaches the person", "Sign out, and then a case page follows links, saves a file, asks, warns and prints: nobody sees any of it"],
  ["45 a window made after Sign out stays unseen", "one-shell.js", /if \(this\.casesShown\)\s+child\.show\(\);/, "if (true) child.show();", "signed out, nothing a case page does reaches the person", "a window is allowed, then Sign out, then it is made: unseen, and there again at the next sign-in"],
  ["46 every item asks again when it is pressed", "edit-menu.js", /if \(!one\.may\("menu"\)\)\s+return;/, "", "signed out, nothing a case page left open can be pressed", "and a press in it that was still on its way does nothing, whichever item it is"],
  ["47 the right-click menu goes with Cases", "one-shell.js", /this\.caseMenu\?\.closePopup\(\);/, "", "signed out, nothing a case page left open can be pressed", "a case page's right-click menu is open, Sign out: it is closed, in the main window and a second one"],
  ["48 an open box has no page left to answer to", "one-shell.js", /p\.box \|\| \(!this\.windowOf\(p\)\.isEnabled\(\) && \(!p\.question \|\| p\.question\.over\)\)/, "false", "signed out, nothing a case page left open can be pressed", "a case page's question, print window or file picker is open, Sign out: what is pressed in it then reaches no case"],
  ["49 nor one allowed a moment before", "one-shell.js", /p\.box \|\| (?=\(!this\.windowOf)/, "", "signed out, nothing a case page left open can be pressed", "a print window is allowed, then Sign out, then it is drawn: nothing in it prints the case"],
  ["50 a case page's own question goes with Cases", "one-shell.js", /p\.question\?\.close\(\);(?=\s+if \(!boxed\.length\))/, ";", "signed out, nothing a case page left open can be pressed", "a question is allowed, then Sign out, then it is drawn: it never comes up"],
  ["53 Go back takes the yes to Sign out back", "one-shell.js", /return !this\.casePages\(\)\.length \|\| \(/, "return true || (", "signed out, nobody is listening", "Sign out is allowed, the phone page hangs, Go back, a note, a file picker opened: they stay signed in, and the note and the recording are there"],
  ["54 every page is asked, whatever its address is", "page-watch.js", /if \(wc\.mainFrame\.url !== ""\)/, 'if (!wc.mainFrame.url.startsWith("https:")) return Promise.resolve(true); if (wc.mainFrame.url !== "")', "a second window is asked, whatever its address is", "its X: it asks, and the words are still there"],
  ["52 a page that records is ended at Sign out", "one-shell.js", /p\.mic \|\| (?=p\.box)/, "", "signed out, nobody is listening", "a voice note is being recorded in Cases, Sign out: nothing is recorded any more, and the other window keeps its words"],
  ["51 an end the app made itself is no crash", "one-shell.js", /const ours = !!p\?\.ended;/, "const ours = false;", "the app ends the Cases pages itself: no crash", "the same twice within 30 seconds, then one real crash: both are open every time, and nobody says that Cases stopped working"],
  ["55 a call ends with its page", "main.js", /phoneCall\.gone\(\);(?= \/\/)/, "", "the bar says what is so", "a call, the panel closed, the phone page is loaded again: the button says Phone"],
  ["56 the bar asks when the page last said so", "phone-call.js", /this\.clock\(\) - this\.saidAt < this\.ttl/, "true", "the bar says what is so", "a call, then a night asleep: the button no longer says it"],
  ["57 Back never leads to the app's own message", "one-shell.js", /this\.forgetMessages\(\);/, "", "the bar says what is so", "Cases was offline: Back is the page before it, never the app's own message"],
  ["58 a try that is on its way is left alone", "one-shell.js", /if \(start && !this\.loadTimer && /, "if (start && ", "Cases didn't load is never a dead end", "Try again pressed twice: the first try is left alone, and it is Cases that comes"],
  ["59 Go back never leaves a white page", "one-shell.js", /neverWhite\(stopped = false\) \{/, "neverWhite(stopped = false) { return;", "Cases is slow at the first start, and Go back", "just started, Cases is slow, Reload, Go back: the message, never a white page, and Cases comes by itself"],
  ["60 a cover lies on its page", "one-shell.js", /p\.host\.children\.findIndex\(\(v\) => v === p\.view\) \+ 1/, "undefined", "the first cover there is: Closing, before an update, somebody types in Cases", "the first cover there is: Closing, before an update, somebody types in Cases: covered, and no real click and no real key reaches the page", "darwin"], // Windows never put it under its page (run 52908618145)
  ["61 a load never takes the keyboard", "one-shell.js", /focusOnNavigation: false/, "focusOnNavigation: true", "typing in the phone while Cases goes to another page by itself", "typing in the phone while Cases goes to another page by itself: every letter stays where it was typed, then and afterwards"],
  ["62 nor does a crashed page that is opened again", "one-shell.js", /has !== wc && !has\.isDestroyed\(\) && !has\.isFocused\(\)/, "false", "typing in the phone while Cases crashes and is opened again", "typing in the phone while Cases crashes and is opened again: every letter stays where it was typed, then and afterwards"],
  ["63 a no leaves the keyboard on the phone", "one-shell.js", /!== true\)\s*return false;/, "!== true) return true;", "a no leaves the keyboard where it was: Open case on the phone, Keep it", "a no leaves the keyboard where it was: Open case on the phone, Keep it: the next letters are there, and nowhere else"],
  ["64 a no gives the second window its keyboard back", "one-shell.js", /yes \? null : this\.askedIn/, "null", "a no leaves the keyboard where it was: Quit, asked in the second window, Keep it open", "a no leaves the keyboard where it was: Quit, asked in the second window, Keep it open: the next letters are there, and nowhere else"],
  ["65 a page that isn't on the screen never has the keyboard", "one-shell.js", /return panel === "wide" \? "cases" : "phone";/, 'return "none";', "a no leaves the keyboard where it was: Open case on the phone, wide, a click in the case note, Keep it", "a no leaves the keyboard where it was: Open case on the phone, wide, a click in the case note, Keep it: the next letters are there, and nowhere else"],
  ["66 the keyboard goes back after Answer", "one-shell.js", /if \(back\) \{/, "if (false) {", "a call's card in the corner", "answered: the keyboard is back in the box where they typed, nobody has to click there again"],
  ["67 who takes notes keeps the call's card", "one-shell.js", / && !worksOnIt\(\)/, "", "a call's card in the corner", "a call they answered and take notes in: the card stays for the call"],
  ["68 a call's card goes with its call", "one-shell.js", /const gone = \(\) => (?=this\.deps\.phoneCall)/, "const gone = () => false && ", "a call's card in the corner", "Decline: the card is gone, and the keyboard is back in the case"],
  ["69 a text makes room for a call", "one-shell.js", /if \(!at\.free && \(/, "if (false && (", "a new text waits for a call", "a narrow window, it rings, a text comes: nothing lies on Answer"],
  ["70 the next card under the mouse waits too", "../assets/note.html", /if \(other && \(mouse \|\| keys\)\) hold\(\);/, "", "a new text waits for a call", "the mouse is on a card when the next text comes: that one waits too"],
  ["71 nor does one fade under a mouse that never moved", "text-card.js", /if \(this\.host\.mouseOn\(this\.view\)\)/, "if (false)", "a new text waits for a call", "a card that comes up under a mouse that never moves waits"],
  ["72 a card that fades takes no click", "one-shell.js", /mouse\.type !== "mouseLeave" && this\.text\.passes\(\)/, "false", "a new text waits for a call", "it fades and the mouse comes there: it is gone before the click"],
  ["73 nothing fades, nothing stays", "one-shell.js", /nothingMoves: \(\) => [^\n]*prefersReducedMotion/, "nothingMoves: () => false", "a new text waits for a call", "with no animations it closes at once, and no empty window stays"],
  ["74 End is always whole", "../assets/shell.html", /@media \(max-width: 1060px\)/, "@media (max-width: 1px)", "a call in the phone bar", "the fullest bar at 900, 960, 1024 and 1366 wide, and down to 640: End is whole and its very edge works, and the name can be read"],
  ["75 a card held open says how old it is", "../assets/note.html", /setInterval\(\(\) => born && age\(\), 5000\);/, "", "a new text waits for a call", "the mouse holds a card open: it stays, and says how old it is by then"],
  ["76 a card that goes fades", "text-card.js", /fades: true/, "fades: false", "a new text waits for a call", "the bar changes while a card fades: it goes on fading, never bright again"],
  ["77 the panel is not left as high as a card", "one-shell.js", /if \(this\.cardNow\(\) !== this\.placedCard && !this\.win\.isMinimized\(\)\)\s+return this\.place\(\);/, "", "a call's card in the corner", "the caller hangs up and Texts is pressed at once: the whole panel, not the height of the card that was there"],
  ["78 a card that was closed leaves no words", "../assets/note.html", /for \(const id of \["kind", "age", "name", "about", "words"\]\) \$\(id\)\.textContent = "";\s+\$\("reply"\)\.removeAttribute\("aria-label"\);/, "", "a new text waits for a call", "the next card can't be drawn: nothing of the one before is on it"],
  ["79 sign out takes the card, minimized too", "text-card.js", /\n    drop\(\) \{/, '\n    drop() { if (this.view && this.host.seat(this.view) === "later") return;', "a new text waits for a call", "a card is up, the window is minimized, sign out: the card is gone, also when the window is back"],
  ["80 a card whose page is gone is not there", "text-card.js", /this\.takeAway\(\);(?=\s+if \(this\.drawing\))/, "", "a new text waits for a call", "and while its page is gone there is nothing to see and nothing to click"],
  ["81 a card has its full time", "text-card.js", /Math\.max\(exports\.HELD_MS, this\.until - Date\.now\(\)\)/, "exports.HELD_MS", "a new text waits for a call", "the mouse goes over a new card and away again: it still has its full 8 seconds"],
  ["82 a card goes up only with its own words", "text-card.js", /if \(this\.page\) \{/, "if (true) {", "a new text waits for a call", "a text waits for a call, the next one can't be drawn, the call ends: no card with the first one's words"],
  ["83 a card that made room is drawn anew", "text-card.js", /this\.page = null;(?=\s+this\.takeAway\(\);\s+if \(this\.view\))/, "", "a new text waits for a call", "a card makes room for a call and can't be drawn after it: it doesn't come back"],
  ["84 a card that can't show the next text goes", "text-card.js", /setTimeout\(\(\) => this\.drop\(\), DRAWN_MS\)/, "setTimeout(() => this.drop(), 12000)", "a new text waits for a call", "a card is up under the mouse and the next text can't be drawn: it goes"],
  ["85 the caller's name says what a press does", "../assets/shell.html", /s\.card && bar\.at === "call" \? "Hide" : "Show"/, '"Show"', "a call's card in the corner", "the caller's name says what a press does: Show the call, and Hide the call while it is open"],
  ["86 a page that goes leaves a whole panel", "one-shell.js", /if \(this\.cardNow\(\) !== this\.placedCard && !this\.win\.isMinimized\(\)\)\s+return this\.place\(\);/, "", "a call's card in the corner", "the card of a call is open and the phone page crashes: the whole panel, with Close in sight"],
  ["87 a text's time starts when it is drawn", "text-card.js", /if \(this\.is === "bright"\)\s+this\.fullTime\(\);/, "", "a new text waits for a call", "the next text is drawn two seconds late: its full 8 seconds start then"],
  ["88 a phone page without a person is signed out, however it got there", "one-shell.js", /if \(!this\.someoneIn\(\)\)\s+this\.nobodyIn\(\);\s+else\s+this\.askAgain/, "this.askAgain", "the phone's sign-in runs out", "a text is up under the mouse, the page moves to sign-in without a load: no word of it stays"],
  ["89 what is said with nobody signed in is dropped for good", "one-shell.js", /said === null \|\| !this\.counts\(at\) \? null : /, "said === null ? null : ", "the phone's sign-in runs out", "the last person's page says one more thing at the sign-in page: no word of it, also not when the address has somebody again"],
  ["90 whoever is in again is asked for their bar", "one-shell.js", /if \(this\.someoneIn\(\) && !this\.bar\)\s+this\.askPhone\(\{ do: "say", call: "" \}\);/, "", "the phone's sign-in runs out", "somebody is in again after a text, without a load: their bar is there"],
  ["91 an address alone is nobody", "one-shell.js", /return this\.person !== null && /, "return ", "the phone's sign-in runs out", "the page says that nobody is in, and then one more thing, still at the same address: no word of it"],
  ["92 a card that fades is gone before the next is drawn", "text-card.js", /if \(this\.is === "fading"\)\s+this\.drop\(\);/, "", "a new text waits for a call", "and the next one is there once it is drawn, bright"],
  ["93 nothing stops a fade", "text-card.js", /this\.is !== "bright" \|\| (?=this\.page)/, "", "a new text waits for a call", "a card fades and hears only then that the mouse left: it goes all the same"],
  ["94 a newer text gives a drawing no more time", "text-card.js", /if \(this\.drawing \|\| this\.page === this\.newest\)\s+return;/, "if (this.page === this.newest) return; clearTimeout(this.owed);", "a new text waits for a call", "nothing is drawn any more and texts go on coming: the card goes three seconds after the first of them, and none says it was shown"],
  ["95 a part of the app that stands still is the app's gap", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.still(to.network(), 450)), "a live call never notices that the phone moves", "15 seconds parked: no gap, nothing lost, the line stays"],
  ["96 the phone page and the app itself blocked", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => { to.still(to.page(), 700); for (const t = Date.now(); Date.now() - t < 700; ); }), "a live call never notices that the phone moves", "15 seconds parked: no gap, nothing lost, the line stays"],
  ["97 an app that uses up the machine is no machine that stood still", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => { const { Worker } = require("worker_threads"); for (let i = 0; i < require("os").cpus().length * 4; i++) new Worker("const t = Date.now() + 4000; while (Date.now() < t);", { eval: true }); setTimeout(() => to.still(to.network(), 450), 500); }), "a live call never notices that the phone moves", "15 seconds parked: no gap, nothing lost, the line stays"],
  ["98 a call that a move drops", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => process.kill(to.network())), "a live call never notices that the phone moves", "15 seconds parked: no gap, nothing lost, the line stays"],
  ["99 a call that is muted for a moment as it starts", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.mute(300), "starts"), "a live call never notices that the phone moves", "the line is good before anything moves"],
  ["100 a call that is muted for a moment as it is parked, once", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.mute(300), "once"), "a live call never notices that the phone moves", "15 seconds parked: no gap, nothing lost, the line stays"],
  ["101 our side's sound stops for a moment while the phone is hidden and shown", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.stop(300), "hides"), "a live call never notices that the phone moves", "20 times hidden and shown: no gap, nothing lost, the line stays", , "heard"],
  ["102 our side's sound stops then and stays quiet", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.stop(0), "hides"), "a live call never notices that the phone moves", "20 times hidden and shown: no gap, nothing lost, the line stays", , "heard"],
  ["103 the clock that only counts runs slow", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.slow(), "hides"), "a live call never notices that the phone moves", NOT_READY],
  ["104 a call that is muted for a moment while nobody touches it, once", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.mute(300), "shown"), "a live call never notices that the phone moves", "15 seconds shown: no gap, nothing lost, the line stays", , "muted"],
  ["105 the sound drops a moment after the panel closes", "one-shell.js", /this\.phone\.setBackgroundColor\(PAPER\);/, PARKED((to) => to.drop(400), "closes"), "a call in the phone bar", "after the panel closes, 6 seconds, three times: no gap, nothing lost, never muted", , "gap"],
  // Last: without the rule the app closes and opens itself, and that copy is nobody's to stop.
  ["18 a crash mended long ago is over", "case-rules.js", /return f\.read \? "later" : "page";/, 'return "later";', "a crashed phone behind Cases", "the phone crashes with the panel closed, four times: back each time, and the app never closes itself"],
];
for (const r of RULES.filter((r) => r[6] && r[6] !== process.platform)) { console.log(`NOT HERE  rule ${r[0]}: that fault is only on ${r[6]}`); RULES.splice(RULES.indexOf(r), 1); }
const all = RULES.map(([rule]) => rule), ran = [], red = [];
// Written after every rule, so a run that is cut off says itself how far it came: all-ran.js.
const say = (finished) => fs.writeFileSync(path.join(out, "ran.json"), JSON.stringify({ all, ran, finished, red }, null, 1));
fs.mkdirSync(out, { recursive: true }); say(false);
let bad = 0;
RULES.forEach(([rule, file, from, to, only, mustFail, , by], i) => {
  if (part ? i % part[2] !== part[1] - 1 : some && !some.includes(rule.split(" ")[0])) return;
  const f = path.join(dist, file);
  const good = fs.readFileSync(f, "utf8");
  if ([...good.matchAll(new RegExp(from.source, "g"))].length !== 1) throw new Error("not found once: " + from);
  const dir = path.join(out, String(i + 1));
  try {
    fs.writeFileSync(f, good.replace(from, to));
    // A machine that wasn't ready says nothing about a fault, so that one is planted again. Three times not ready: then it is missed.
    for (let time = 1; time <= 3; time++) {
      fs.rmSync(path.join(dir, "measured-again.txt"), { force: true }); fs.rmSync(path.join(dir, "stood.txt"), { force: true });
      cp.spawnSync(process.execPath, [path.join(__dirname, "run.js"), "--out", dir, "--only", only], { stdio: "ignore", env: { ...process.env, STOOD: path.join(dir, "stood.txt") } });
      if (mustFail === NOT_READY || !JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8")).some((x) => x.name === NOT_READY)) break;
      console.log(`        rule ${rule.split(" ")[0]}, time ${time}: the machine was not ready`);
    }
  } finally {
    fs.writeFileSync(f, good);
  }
  const results = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8")), r = results.find((x) => x.name === mustFail);
  // `by`: it has to be this limit that notices, whatever else does.
  const told = by ? (fs.existsSync(path.join(dir, "measured-again.txt")) ? fs.readFileSync(path.join(dir, "measured-again.txt"), "utf8") : "").split("\n").filter((l) => l.startsWith("NOT MEASURED AGAIN") && mustFail.startsWith(/AGAIN  (.*?): /.exec(l)?.[1])).map((l) => /: (.*?) broken/.exec(l)?.[1]) : [];
  const caught = r && !r.pass && (!by || told.some((l) => l?.split(", ").includes(by)));
  if (!caught) bad++;
  console.log(`${caught ? "CAUGHT" : "MISSED"}  rule ${rule} removed -> "${mustFail}" ${r ? (r.pass ? "still passed" : "failed") : "never ran"}${by ? `, and "${by}" noticed it: ${told.join(" | ") || "no"}; red beside it: ${results.filter((x) => !x.pass && x.name !== mustFail).map((x) => `"${x.name}"`).join(", ") || "nothing"}` : ""}`);
  const sound = path.join(dir, "measured-again.txt"); // a live call: say what was measured again, and that must be nothing that the fault did
  if (fs.existsSync(sound)) console.log(fs.readFileSync(sound, "utf8").trim().split("\n").map((l) => "        " + l.slice(0, 600)).join("\n"));
  // How long the sound needs to be back: outside.js RETURNS is made from this.
  const stood = path.join(dir, "stood.txt"), gaps = fs.existsSync(sound) ? [...fs.readFileSync(sound, "utf8").matchAll(/"gaps":(\[\[.*?\]\])/g)].flatMap((m) => JSON.parse(m[1])) : [];
  if (fs.existsSync(stood)) for (const [from, to] of fs.readFileSync(stood, "utf8").trim().split("\n").map((l) => l.split(" ").map(Number))) for (const g of gaps.filter((g) => g[0] >= from && g[0] <= to + 1000)) console.log(`        stopped for ${to - from} ms: the sound went ${g[0] - from} ms after that began and was back ${g[1] - to} ms after it ended`);
  ran.push(rule); if (!caught) red.push(rule); say(false);
});
say(true);
process.exit(bad ? 1 : 0);
