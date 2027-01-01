// A press on Call with Windows' own microphone switches off, and on. A real (virtual) sound device, real switches.
// Nothing is ever dialled: the made-up page only asks for the microphone, as the real one does first.
//   node test/windows/mic.js none    before there is any sound device
//   node test/windows/mic.js all     with one
"use strict";
const { cp, fs, path, sleep, until, ok, info, OUT, screen, shot, sites, killApps, open, finish } = require("./lib.js");
const STORE = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone";
const set = (where, value) => cp.spawnSync("reg", ["add", where, "/v", "Value", "/t", "REG_SZ", "/d", value, "/f"], { encoding: "utf8" }).status;
const SWITCHES = { "Microphone access": `HKLM\\${STORE}`, "Let apps access your microphone": `HKCU\\${STORE}`, "Let desktop apps access your microphone": `HKCU\\${STORE}\\NonPackaged` };
const allow = () => Object.values(SWITCHES).forEach((k) => set(k, "Allow"));
(async () => {
  const server = await sites(), all = process.argv[2] === "all", answers = {}; await killApps(); allow();
  const a = await open(); await until(() => a.in("eskewphone.info", "typeof signIn === 'function'"), 30000); await a.in("eskewphone.info", "signIn(); 1"); await until(() => a.in("eskewphone.info", "window.signedIn"), 15000); await sleep(4000);
  const call = async (name) => {
    await a.in("eskewphone.info", `window.call = null; setTimeout(() => document.getElementById("call").click(), 50); 1`);
    const r = await until(() => a.in("eskewphone.info", "window.call"), 15000); const said = await a.in("eskewphone.info", `document.getElementById("said").textContent`);
    answers[name] = { ...r, said }; await shot(name.replace(/\W+/g, "-")); return answers[name];
  };
  if (!all) { const r = await call("no microphone at all"); ok("no microphone at all: the page is told at once, and says so", r.ok === false && r.name === "NotFoundError" && r.ms < 3000 && r.said, JSON.stringify(r)); }
  else {
    let r = await call("every switch on"); ok("every switch on: the call has a microphone that hears", r.ok && r.level > 0.01, JSON.stringify(r));
    for (const [name, key] of Object.entries(SWITCHES)) {
      set(key, "Deny"); await sleep(1500); r = await call(`${name} off`);
      ok(`"${name}" off: a press on Call says so in words, never a silent call`, r.ok === false && r.name === "NotAllowedError" && r.ms < 5000 && /blocked/.test(r.said), JSON.stringify(r));
      set(key, "Allow"); await sleep(1500); r = await call(`${name} on again`);
      ok(`"${name}" on again: the next press works, without a new start`, r.ok && r.level > 0.01, JSON.stringify(r));
    }
  }
  fs.writeFileSync(path.join(OUT, `mic-${process.argv[2]}-answers.json`), JSON.stringify(answers, null, 1)); await killApps(); finish(`mic-${process.argv[2]}`, server);
})().catch(async (e) => { ok("the test ran to its end", false, e.stack.split("\n").slice(0, 3).join(" ")); shot("stopped"); finish("mic"); });
