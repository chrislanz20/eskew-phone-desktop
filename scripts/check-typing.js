// typing-preload.ts on a page of its own, in a real browser with no window: real keys, so the
// events are the browser's own. The one rule: a box is unsaved from the first thing the person does in
// it until the page empties it, or fills it after they left it empty. Old words are never compared.
// Written stories first, then random ones against that rule as a tiny model (--stories 150, --seed 1).
// Needs Google Chrome. --preload <file> tries another build of it.
"use strict";
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const arg = (name, or) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : or; };
const PRELOAD = path.resolve(arg("preload", path.join(__dirname, "..", "dist", "typing-preload.js")));
const random = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const CHROME = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome"].find((f) => f && fs.existsSync(f));
const MAC = process.platform === "darwin", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BOXES = {
  textarea: (v) => `<textarea id=b>${v}</textarea>`,
  input: (v) => `<input id=b value="${v}">`,
  contenteditable: (v) => `<div id=b contenteditable>${v && `<p>${v}</p>`}</div>`,
};
/** [what happens, what the box holds first, the person and the page, is it unsaved] */
const erase = async (p) => { await p.all(); await p.key("Backspace", 8); };
const CASES = [
  ["nothing done", "saved", async () => {}, false],
  ["a saved note changed", "saved", async (p) => { await p.end(); await p.type("!"); }, true],
  ["a saved note, all selected and deleted", "saved", erase, true],
  ["a saved note, cut with the keyboard", "saved", async (p) => { await p.all(); await p.cut(); }, true],
  ["a saved note deleted, and brought back with undo", "saved", async (p) => { await erase(p); await p.undo(); }, true],
  ["typed and sent: the page empties the box", "", async (p) => { await p.type("on my way"); await p.empties(); }, false],
  ["typed and sent, then a new message", "", async (p) => { await p.type("on my way"); await p.empties(); await p.type("new"); }, true],
  ["typed and erased, the page brings a saved note", "", async (p) => { await p.type("oops"); await erase(p); await p.loads("saved"); }, false],
  ["that, and all of it deleted", "", async (p) => { await p.type("oops"); await erase(p); await p.loads("saved"); await erase(p); }, true],
  ["typed and saved, the same words opened again, all deleted", "", async (p) => { await p.type("Call back"); await p.empties(); await p.loads("Call back"); await erase(p); }, true],
  ["the page takes digits only: letters typed over a saved number, and it empties the box", "5", async (p) => { await p.digitsOnly(); await p.all(); await p.type("x"); }, true],
  ["the page stops every key and does the work itself", "", async (p) => { await p.itself(); await p.type("x"); }, true],
  ["that, a saved note deleted", "saved", async (p) => { await p.itself(); await erase(p); }, true],
  // document.write() on a finished page takes every listener off it, ours too.
  ["a script writes the whole page anew, nothing typed", "saved", async (p) => { await p.rewrites(); }, false],
  ["a script writes the whole page anew, then a note", "", async (p) => { await p.rewrites(); await p.type("x"); }, true],
  ["that twice, then a saved note deleted", "saved", async (p) => { await p.rewrites(); await p.rewrites(); await erase(p); }, true],
];

(async () => {
  if (!CHROME) throw new Error("Google Chrome was not found");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-typing-"));
  const chrome = cp.spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "about:blank"], { stdio: "ignore" });
  const gone = new Promise((r) => chrome.once("exit", r));
  let bad = 0, n = 0;
  try {
    const file = path.join(dir, "DevToolsActivePort"); let port = "";
    for (let i = 0; i < 300 && !port; i++) { await sleep(100); try { port = fs.readFileSync(file, "utf8").split("\n")[0]; } catch {} }
    const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
    let id = 0; const waits = new Map(), on = {};
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { const [r, no] = waits.get(d.id); d.error ? no(new Error(d.error.message)) : r(d.result); } else on[d.method]?.(); };
    const send = (method, params = {}) => new Promise((r, no) => { waits.set(++id, [r, no]); ws.send(JSON.stringify({ id, method, params })); });
    const js = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
    await send("Page.enable");
    await send("Emulation.setFocusEmulationEnabled", { enabled: true }); // so that leaving a box is always a blur
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { let look, said; const exports = {}, require = () => ({ ipcRenderer: { on: (_c, f) => (look = f), send: (_c, t) => (said = t) } }); window.unsaved = () => { look({}, "x"); return said; };\n${fs.readFileSync(PRELOAD, "utf8")}\n})();` });
    const press = async (key, code, modifiers = 0, commands = []) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key.length === 1 ? "Key" + key.toUpperCase() : key, windowsVirtualKeyCode: code, modifiers, commands: type === "keyUp" ? [] : commands }); };
    const held = MAC ? 4 : 2;
    const p = {
      type: async (text) => { for (const c of text) await send("Input.dispatchKeyEvent", { type: "char", text: c }); },
      key: (key, code) => press(key, code, 0, MAC && key === "Backspace" ? ["deleteBackward"] : []),
      all: () => press("a", 65, held, ["selectAll"]), cut: () => press("x", 88, held, ["cut"]), undo: () => press("z", 90, held, ["undo"]),
      end: () => js("(() => { const b = box; if (b.setSelectionRange) b.setSelectionRange(b.value.length, b.value.length); else getSelection().selectAllChildren(b), getSelection().collapseToEnd(); })()"),
      loads: (words) => js(`(() => { const b = box; if ("value" in b) b.value = "${words}"; else b.innerHTML = "<p>${words}</p>"; })()`),
      digitsOnly: () => js("b.addEventListener('input', () => { const t = 'value' in b ? b.value : b.innerText, d = t.replace(/[^0-9]/g, ''); if (d === t) return; if ('value' in b) b.value = d; else { b.textContent = d; getSelection().selectAllChildren(b); getSelection().collapseToEnd(); } }), 1"),
      itself: () => js("b.addEventListener('beforeinput', (e) => { e.preventDefault(); const t = /^delete/.test(e.inputType) ? '' : e.data; if ('value' in b) b.value = t; else b.textContent = t; }), 1"),
      rewrites: () => js("(() => { const all = document.documentElement.outerHTML; document.open(); document.write(all); document.close(); window.box = document.getElementById('b'); box.focus(); })()"),
      empties: () => js("(() => { const b = box; if ('value' in b) b.value = ''; else b.innerHTML = ''; })()"),
    };
    const opens = async (html) => {
      const loaded = new Promise((r) => (on["Page.loadEventFired"] = r));
      await send("Page.navigate", { url: "data:text/html," + encodeURIComponent(`<!doctype html><meta charset=utf-8>${html}`) }); await loaded; await js("window.box = b, b.focus()");
    };
    for (const [kind, html] of Object.entries(BOXES)) for (const [what, first, act, want] of CASES) {
      await opens(html(first)); await act(p);
      const holds = await js("b.isContentEditable ? b.innerText : b.value"), said = await js("unsaved()"), right = (said !== "") === want; n++; if (!right) bad++;
      console.log(`${right ? "ok    " : "WRONG "} ${kind}: ${what} -> ${said ? "unsaved" : "clean"}  [holds ${JSON.stringify(holds)}]`);
    }
    // Random stories in two boxes. Few letters, so that a box often comes back to words it held before.
    // Asked only now and then, as the app does. The page can't be watched between: one that empties a
    // box AND fills it again since the person's last edit may still be asked about. Never the other way.
    const count = +arg("stories", 150), first = +arg("seed", 1), did = {}, WORDS = ["a", "b", "ab", "ba"]; let wrong = 0, looks = 0, unsaved = 0, extra = 0;
    const REFORMATS = "for (const x of document.querySelectorAll('[id]')) x.addEventListener('blur', () => { const t = ('value' in x ? x.value : x.innerText).trim(); if (!t) return; if ('value' in x) x.value = t.toUpperCase(); else x.innerHTML = '<p>' + t.toUpperCase() + '</p>'; })";
    for (const [kind, html] of Object.entries(BOXES)) for (let seed = first; seed < first + count; seed++) {
      const r = random(seed), one = (list) => list[Math.floor(r() * list.length)];
      const both = ["b", "c"].map((id) => ({ id, holds: one(["", ...WORDS]), marked: false, words: false, last: "", byPage: 0 })), trail = [`starts "${both[0].holds}", "${both[1].holds}"`]; let at = both[0];
      await opens(html(both[0].holds) + html(both[1].holds).replace("id=b", "id=c")); await js(REFORMATS + "; 1");
      const person = (now) => { at.holds = at.last = now; at.marked = true; at.words = now !== ""; at.byPage = 0; };
      const page = (now) => { at.holds = now; at.byPage++; if ((now !== "") !== at.words) at.marked = false; };
      const steps = {
        types: async () => { const c = one(["a", "b"]); await p.end(); await p.type(c); person(at.holds + c); },
        "deletes a letter": async () => { if (!at.holds) return false; await p.end(); await p.key("Backspace", 8); person(at.holds.slice(0, -1)); },
        "deletes all": async () => { if (!at.holds) return false; await erase(p); person(""); },
        cuts: async () => { if (!at.holds) return false; await p.all(); await p.cut(); person(""); },
        "page saves and empties": async () => { await p.empties(); page(""); },
        "page opens the same words": async () => { if (!at.last) return false; await p.loads(at.last); page(at.last); },
        "page opens other words": async () => { const w = one(WORDS); await p.loads(w); page(w); },
        "goes to the other box, the page reformats this one": async () => { if (at.holds) page(at.holds.toUpperCase()); at = both.find((x) => x !== at); await js(`window.box = ${at.id}, ${at.id}.focus()`); },
      };
      for (let i = 0; i < 16; i++) {
        const name = one(Object.keys(steps)); if ((await steps[name]()) === false) continue;
        did[name] = (did[name] || 0) + 1; trail.push(`${name} -> ${at.id} "${at.holds}"`);
        const real = await js("[b, c].map((x) => (x.isContentEditable ? x.innerText : x.value).trim()).join()"); if (real !== both.map((x) => x.holds).join()) throw new Error(`the story itself is wrong: ${kind} seed ${seed}: ${trail.join(", ")}, but they hold ${JSON.stringify(real)}`);
        if (i < 15 && r() < 0.5) continue;
        const want = both.some((x) => x.marked), said = (await js("unsaved()")) !== "", unseen = both.some((x) => x.byPage > 1); looks++; if (want) unsaved++;
        if (said && !want && unseen) extra++;
        else if (said !== want) { if (!wrong++) console.log(`WRONG  ${kind}, seed ${seed}: ${said ? "unsaved" : "clean"}, and it is ${want ? "unsaved" : "clean"}: ${trail.join(", ")}`); break; }
      }
    }
    if (wrong) bad++; n++;
    console.log(`${wrong ? "WRONG " : "ok    "} ${3 * count} random stories, ${wrong} wrong. Asked ${looks} times: ${unsaved} unsaved, and ${extra} asked once too often. ${JSON.stringify(did)}`);
    ws.close();
  } finally {
    chrome.kill(); await Promise.race([gone, sleep(5000)]);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { console.log(`its own folder is still in use, left behind: ${e.code}`); } // not a fault of the app
  }
  console.log(`check-typing: ${n - bad} of ${n} right`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
