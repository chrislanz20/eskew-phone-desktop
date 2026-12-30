// typing-preload.ts on a page of its own, in a real browser with no window: real keys, so the
// events are the browser's own. The one rule: unsaved is a box that differs from what the PAGE last
// put in it, except one the page emptied after the person's last input (a message was sent).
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
const CASES = [
  ["a saved note, all selected and deleted", "saved note", async (p) => { await p.all(); await p.key("Backspace", 8); }, true],
  ["a saved note, cut with the keyboard", "saved note", async (p) => { await p.all(); await p.cut(); }, true],
  ["a saved note, deleted letter by letter", "abc", async (p) => { await p.end(); for (let i = 0; i < 3; i++) await p.key("Backspace", 8); }, true],
  ["a message typed and sent: the page empties the box", "", async (p) => { await p.type("on my way"); await p.empties(); }, false],
  ["a kept draft, added to and sent: the page empties the box", "draft", async (p) => { await p.end(); await p.type(" more"); await p.empties(); }, false],
  ["that, then a letter typed and deleted", "draft", async (p) => { await p.end(); await p.type(" more"); await p.empties(); await p.type("x"); await p.key("Backspace", 8); }, false],
  ["that, then a new message typed", "draft", async (p) => { await p.end(); await p.type(" more"); await p.empties(); await p.type("new"); }, true],
  ["something new typed in an empty box and deleted", "", async (p) => { await p.type("oops"); await p.all(); await p.key("Backspace", 8); }, false],
  ["something new typed after a saved note and deleted", "saved", async (p) => { await p.end(); await p.type("xy"); await p.key("Backspace", 8); await p.key("Backspace", 8); }, false],
  ["a saved note deleted, and brought back with undo", "saved", async (p) => { await p.all(); await p.key("Backspace", 8); await p.undo(); }, false],
  ["a saved note deleted, other words typed", "saved", async (p) => { await p.all(); await p.key("Backspace", 8); await p.type("other"); }, true],
  ["a saved note changed", "saved", async (p) => { await p.end(); await p.type("!"); }, true],
  ["nothing done", "saved", async () => {}, false],
  ["typed and erased in an empty box, the page loads a saved note, all deleted", "", async (p) => { await p.type("oops"); await p.all(); await p.key("Backspace", 8); await p.loads("saved"); await p.all(); await p.key("Backspace", 8); }, true],
  ["typed and sent, the page loads a saved note, a letter typed and deleted", "", async (p) => { await p.type("hi"); await p.empties(); await p.loads("saved"); await p.end(); await p.type("x"); await p.key("Backspace", 8); }, false],
  ["the page takes digits only: digits typed, then two letters it refuses", "", async (p) => { await p.digitsOnly(); await p.type("317"); await p.type("ab"); }, true],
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
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { let look, said; const exports = {}, require = () => ({ ipcRenderer: { on: (_c, f) => (look = f), send: (_c, t) => (said = t) } }); window.unsaved = () => { look({}, "x"); return said; };\n${fs.readFileSync(PRELOAD, "utf8")}\n})();` });
    const press = async (key, code, modifiers = 0, commands = []) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key.length === 1 ? "Key" + key.toUpperCase() : key, windowsVirtualKeyCode: code, modifiers, commands: type === "keyUp" ? [] : commands }); };
    const held = MAC ? 4 : 2;
    const p = {
      type: async (text) => { for (const c of text) await send("Input.dispatchKeyEvent", { type: "char", text: c }); },
      key: (key, code) => press(key, code, 0, MAC && key === "Backspace" ? ["deleteBackward"] : []),
      all: () => press("a", 65, held, ["selectAll"]), cut: () => press("x", 88, held, ["cut"]), undo: () => press("z", 90, held, ["undo"]),
      end: () => js("(() => { if (b.setSelectionRange) b.setSelectionRange(b.value.length, b.value.length); else getSelection().selectAllChildren(b), getSelection().collapseToEnd(); })()"),
      loads: (words) => js(`(() => { if ("value" in b) b.value = "${words}"; else b.innerHTML = "<p>${words}</p>"; })()`),
      digitsOnly: () => js("b.addEventListener('input', () => { const t = 'value' in b ? b.value : b.innerText, d = t.replace(/[^0-9]/g, ''); if (d === t) return; if ('value' in b) b.value = d; else { b.textContent = d; getSelection().selectAllChildren(b); getSelection().collapseToEnd(); } }), 1"),
      empties: () => js("(() => { if ('value' in b) b.value = ''; else b.innerHTML = ''; })()"),
    };
    const opens = async (html) => {
      const loaded = new Promise((r) => (on["Page.loadEventFired"] = r));
      await send("Page.navigate", { url: "data:text/html," + encodeURIComponent(`<!doctype html><meta charset=utf-8>${html}`) }); await loaded; await js("b.focus()");
    };
    for (const [kind, html] of Object.entries(BOXES)) for (const [what, first, act, want] of CASES) {
      await opens(html(first)); await act(p);
      const holds = await js("b.isContentEditable ? b.innerText : b.value"), said = await js("unsaved()"), right = (said !== "") === want; n++; if (!right) bad++;
      console.log(`${right ? "ok    " : "WRONG "} ${kind}: ${what} -> ${said ? "unsaved" : "clean"}  [holds ${JSON.stringify(holds)}]`);
    }
    // Random stories. Few letters, so that a box often comes back to words it held before.
    const count = +arg("stories", 150), first = +arg("seed", 1), did = {}; let wrong = 0, looks = 0, unsaved = 0;
    for (const [kind, html] of Object.entries(BOXES)) for (let seed = first; seed < first + count; seed++) {
      const r = random(seed), one = (list) => list[Math.floor(r() * list.length)], WORDS = ["a", "b", "ab", "ba"], trail = [];
      let holds = one(["", ...WORDS]), before = null, left = null; trail.push(`starts "${holds}"`);
      await opens(html(holds));
      const person = (now) => { if (holds !== left) before = holds; holds = left = now; }; // the first time, or the page changed it since
      const steps = {
        types: async () => { const c = one(["a", "b"]); await p.end(); await p.type(c); person(holds + c); },
        "deletes a letter": async () => { if (!holds) return false; await p.end(); await p.key("Backspace", 8); person(holds.slice(0, -1)); },
        "deletes all": async () => { if (!holds) return false; await p.all(); await p.key("Backspace", 8); person(""); },
        cuts: async () => { if (!holds) return false; await p.all(); await p.cut(); person(""); },
        "page loads": async () => { holds = one(WORDS); await p.loads(holds); },
        "page empties": async () => { holds = ""; await p.empties(); },
        "page writes the same": async () => { if (!holds) return false; await p.loads(holds); },
      };
      for (let i = 0; i < 12; i++) {
        const name = one(Object.keys(steps)); if ((await steps[name]()) === false) continue;
        did[name] = (did[name] || 0) + 1; trail.push(`${name} -> "${holds}"`);
        const real = (await js("b.isContentEditable ? b.innerText : b.value")).trim(); if (real !== holds) throw new Error(`the story itself is wrong: ${kind} seed ${seed}: ${trail.join(", ")}, but it holds ${JSON.stringify(real)}`);
        const want = before !== null && holds !== before && !(holds === "" && left !== ""), said = (await js("unsaved()")) !== ""; looks++; if (want) unsaved++;
        if (said !== want) { if (!wrong++) console.log(`WRONG  ${kind}, seed ${seed}: ${said ? "unsaved" : "clean"}, and it is ${want ? "unsaved" : "clean"}: ${trail.join(", ")}`); break; }
      }
    }
    if (wrong) bad++; n++;
    console.log(`${wrong ? "WRONG " : "ok    "} ${3 * count} random stories, ${wrong} wrong. Looked ${looks} times, ${unsaved} unsaved. ${JSON.stringify(did)}`);
    ws.close();
  } finally {
    chrome.kill(); await Promise.race([gone, sleep(5000)]);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  console.log(`check-typing: ${n - bad} of ${n} right`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
