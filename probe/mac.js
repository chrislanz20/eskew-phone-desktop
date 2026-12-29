// The Mac, measured: a file picker from Cases, a ring, real clicks. Never fails.
const cpx = require("child_process"), PROBE = process.env.PROBE;
tests["probe-mac"] = async function () {
  for (const o of apps) if (!o.gone) await o.main("main_().hide()");
  for (const [kind, open] of Object.entries({ picker: (a) => a.click("cases", "#up"), print: (a) => a.in("cases", "setTimeout(() => print(), 50); 1"), confirm: (a) => a.in("cases", "setTimeout(() => confirm('Delete this?'), 50); 1") })) {
    const a = await behindCases("mac-" + kind);
    try {
      await a.in("cases", "note.value = ''"); await a.click("bar", '[data-id="phone"]'); await sleep(500);
      const look = async (w) => console.log(`  ${w}:`, JSON.stringify(await a.main("({ enabled: main_().isEnabled(), windows: E.BrowserWindow.getAllWindows().map((w) => [w.getTitle(), w.getBounds(), w.isFocused(), w.contentView.children.length]) })")), await a.in("phone", `[$("ring").style.display, $("what").textContent].join()`));
      const press = async (sel) => {
        const at = await a.spot("phone", sel);
        const p = await a.main(`(() => { const p = page("https://eskewphone.info"), w = E.BrowserWindow.getAllWindows().find((x) => x.contentView.children.some((v) => v.webContents === p)), b = w.getContentBounds(), v = w.contentView.children.find((x) => x.webContents === p).getBounds(); return { x: b.x + v.x + ${at.x}, y: b.y + v.y + ${at.y} }; })()`);
        const r = cpx.spawnSync(path.join(PROBE, "click"), [p.x, p.y].map(String), { encoding: "utf8" }); if (r.stderr) console.log(r.stderr); await sleep(900);
      };
      console.log("\n=== " + kind); await a.in("phone", "ring(true)"); await sleep(600); await press("#answer"); await look("control, nothing open, answered"); await press("#end"); await look("ended");
      await Promise.race([open(a), sleep(3000)]).catch(() => {}); await sleep(2500); await look("open");
      await a.in("phone", "ring(true)"); await sleep(1500); await look("ringing"); cpx.spawnSync("screencapture", ["-x", path.join(OUT, kind + "-1.png")]);
      await press("#answer"); await look("Answer clicked"); await press("#end"); await look("End clicked");
      cpx.spawnSync("osascript", ["-e", 'tell application "System Events" to key code 53'], { timeout: 20000 }); await sleep(1500); await look("after Escape"); cpx.spawnSync("screencapture", ["-x", path.join(OUT, kind + "-2.png")]);
    } catch (e) { console.log("  THREW", e.message.split("\n")[0]); }
    await a.stop();
  }
};
