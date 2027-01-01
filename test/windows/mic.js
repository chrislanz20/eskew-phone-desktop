// A press on Call with Windows' own microphone switches off, and on. A real (virtual) sound device, real switches.
// Nothing is ever dialled: the made-up page only asks for the microphone, as the real one does first.
//   node test/windows/mic.js none    before there is any sound device
//   node test/windows/mic.js all     with one
"use strict";
const { cp, fs, path, sleep, until, ok, info, OUT, screen, shot, sites, signInPhone, killApps, open, finish } = require("./lib.js");
const STORE = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone";
// What the switch is called, in the order of Windows' own page, and where Windows keeps it.
const SWITCHES = [["Microphone access", "SystemGlobal", `HKLM\\${STORE}`], ["Let apps access your microphone", "UserGlobal", `HKCU\\${STORE}`], ["Let desktop apps access your microphone", "ClassicGlobal", `HKCU\\${STORE}\\NonPackaged`]];
const kept = (k) => (cp.spawnSync("reg", ["query", k, "/v", "Value"], { encoding: "utf8" }).stdout.match(/REG_SZ\s+(\w+)/) || [])[1];
/** Turned on Windows' own page, as a person does. Where that page has no such switch: its place in the registry, and the service reads it again. */
async function turn([name, id, key], on) {
  const at = (screen("switches") || []).find((s) => s.id?.includes(id) || s.name === name); let how = "on Windows' own page";
  if (at) screen("switch", at.id || at.name, on ? "on" : "off");
  if (kept(key) !== (on ? "Allow" : "Deny")) { how = at ? "its place in the registry (the page's switch did not move it)" : "its place in the registry (not on the page)"; cp.spawnSync("reg", ["add", key, "/v", "Value", "/t", "REG_SZ", "/d", on ? "Allow" : "Deny", "/f"]); info(cp.spawnSync("powershell", ["-NoProfile", "-Command", "Restart-Service camsvc -Force; (Get-Service camsvc).Status"], { encoding: "utf8" }).stdout.trim()); }
  await sleep(1500); info(`"${name}" ${on ? "on" : "off"}: ${how}; now ${SWITCHES.map((s) => kept(s[2])).join(", ")}`);
}
/** Somebody talks: short notes of changing height, from another program. */
function voice() {
  const rate = 16000, n = rate * 12, b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const t = i / rate, k = Math.floor(t / 0.22), f = 140 + (k * 53) % 160, on = t % 0.22 < 0.15 ? 1 : 0; b.writeInt16LE(Math.round(9000 * on * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.3 * Math.sin(6 * Math.PI * f * t))), 44 + i * 2); }
  const f = path.join(process.env.RUNNER_TEMP, "voice.wav"); fs.writeFileSync(f, b); return cp.spawn("powershell", ["-NoProfile", "-Command", `(New-Object Media.SoundPlayer '${f}').PlaySync()`]);
}
(async () => {
  const server = await sites(), all = process.argv[2] === "all", answers = {}; await killApps();
  const [a] = await signInPhone(await open(), true); await sleep(4000);
  const call = async (name, talk = all) => {
    const v = talk ? voice() : null; if (v) await sleep(2500);
    await a.in("eskewphone.info", `window.call = null; setTimeout(() => document.getElementById("call").click(), 50); 1`);
    const r = await until(() => a.in("eskewphone.info", "window.call"), 15000); const said = await a.in("eskewphone.info", `document.getElementById("said").textContent`); v?.kill();
    answers[name] = { ...r, said }; await shot(name.replace(/\W+/g, "-")); return answers[name];
  };
  if (!all) { const r = await call("no microphone at all"); ok("no microphone at all: the page is told at once, and says so", r.ok === false && r.name === "NotFoundError" && r.ms < 3000 && r.said, JSON.stringify(r)); }
  else {
    info(`Windows' own page: ${JSON.stringify(screen("switches"))}`); await shot("windows-own-page"); for (const s of SWITCHES) if (kept(s[2]) !== "Allow") await turn(s, true);
    const still = await call("nobody talks", false); ok("nobody talks: it hears nothing", still.ok && still.level < 0.005, JSON.stringify(still));
    let r = await call("every switch on"); ok("every switch on: the call has a microphone that hears", r.ok && r.level > 0.02, JSON.stringify(r));
    for (const s of SWITCHES) {
      await turn(s, false); r = await call(`${s[0]} off`);
      ok(`"${s[0]}" off: a press on Call says so in words, never a silent call`, r.ok === false && r.name === "NotAllowedError" && r.ms < 5000 && /blocked/.test(r.said), JSON.stringify(r));
      await turn(s, true); r = await call(`${s[0]} on again`);
      ok(`"${s[0]}" on again: the next press works, without a new start`, r.ok && r.level > 0.02, JSON.stringify(r));
    }
  }
  fs.writeFileSync(path.join(OUT, `mic-${process.argv[2]}-answers.json`), JSON.stringify(answers, null, 1)); await killApps(); finish(`mic-${process.argv[2]}`, server);
})().catch(async (e) => { ok("the test ran to its end", false, e.stack.split("\n").slice(0, 3).join(" ")); shot("stopped"); finish("mic"); });
