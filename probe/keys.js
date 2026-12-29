// Where the keyboard is when it rings over a file picker. Measures, never fails.
const cpy = require("child_process"), PR = process.env.PROBE;
const pw = (...x) => console.log((cpy.spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(PR, "win.ps1"), ...x], { encoding: "utf8" }).stdout || "").trimEnd());
tests["probe-keys"] = async function () {
  for (const o of apps) if (!o.gone) await o.main("main_().hide()");
  const file = path.join(OUT, "attach-me.txt"); fs.writeFileSync(file, "made up"); console.log(file);
  for (const front of [null, false, true]) {
    const a = await behindCases("keys-" + front);
    await a.in("cases", "note.value = ''"); await a.click("bar", '[data-id="phone"]'); await sleep(500);
    console.log("\n=== ring, bring to front: " + front); await a.click("cases", "#up"); await sleep(2500); pw("list");
    if (front !== null) { await a.in("phone", `ring(${front})`); await sleep(1500); console.log(" rang"); pw("list"); }
    await a.type(file); await a.shot("keys-" + front);
    cpy.spawnSync("powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')"]); await sleep(1500);
    console.log(" file:", await a.in("cases", "up.files[0] && up.files[0].name")); pw("list"); await a.stop();
  }
};
