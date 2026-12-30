// typing-preload.ts on a page of its own, in a real browser with no window: real keys, so the
// events are the browser's own. What is unsaved: a box that differs from what it held before the
// person typed, also when THEY emptied it. One the page emptied (a message was sent) is not.
// Needs Google Chrome. --preload <file> tries another build of it.
"use strict";
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const at = process.argv.indexOf("--preload");
const PRELOAD = path.resolve(at > 0 ? process.argv[at + 1] : path.join(__dirname, "..", "dist", "typing-preload.js"));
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
      empties: () => js("(() => { if ('value' in b) b.value = ''; else b.innerHTML = ''; })()"),
    };
    for (const [kind, html] of Object.entries(BOXES)) for (const [what, first, act, want] of CASES) {
      const loaded = new Promise((r) => (on["Page.loadEventFired"] = r));
      await send("Page.navigate", { url: "data:text/html," + encodeURIComponent(`<!doctype html><meta charset=utf-8>${html(first)}`) }); await loaded;
      await js("b.focus()"); await act(p);
      const holds = await js("b.isContentEditable ? b.innerText : b.value"), said = await js("unsaved()"), right = (said !== "") === want; n++; if (!right) bad++;
      console.log(`${right ? "ok    " : "WRONG "} ${kind}: ${what} -> ${said ? "unsaved" : "clean"}  [holds ${JSON.stringify(holds)}]`);
    }
    ws.close();
  } finally {
    chrome.kill(); await Promise.race([gone, sleep(5000)]);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  console.log(`check-typing: ${n - bad} of ${n} right`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
