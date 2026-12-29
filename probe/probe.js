// Measures, never fails: what a system window opened from Cases does to a ringing phone.
const cpx = require("child_process"), PROBE = process.env.PROBE;
const ps = (...x) => { const r = cpx.spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(PROBE, "win.ps1"), ...x.map(String)], { encoding: "utf8", timeout: 40000 }); const t = (r.stdout + r.stderr).trimEnd(); if (t) console.log(t); };
const osa = (s) => cpx.spawnSync("osascript", ["-e", s], { encoding: "utf8", timeout: 20000 });
const clickAt = (p) => { if (WIN) ps("click", p.x, p.y); else { const r = cpx.spawnSync(path.join(PROBE, "click"), [p.x, p.y].map(String), { encoding: "utf8" }); if (r.stderr) console.log(r.stderr); } };
const list = (a) => { if (WIN) ps("list"); return a.main("({ enabled: main_().isEnabled(), sheets: globalThis.sheets, focused: main_().isFocused(), windows: E.BrowserWindow.getAllWindows().length })").then((v) => console.log("  the app says", JSON.stringify(v))); };
// Where a button of the phone page is on the real screen, whichever window holds the page.
const spotOn = async (a, sel) => {
  const r = await a.in("phone", `(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  return a.main(`(() => { const p = page("https://eskewphone.info"), w = E.BrowserWindow.getAllWindows().find((x) => x.webContents === p || x.contentView.children.some((v) => v.webContents === p)), own = w.contentView.children.find((v) => v.webContents === p), v = own ? own.getBounds() : { x: 0, y: 0 }, b = w.getContentBounds();
    const s = { x: Math.round(b.x + v.x + ${r.x}), y: Math.round(b.y + v.y + ${r.y}) }; return process.platform === "win32" ? E.screen.dipToScreenPoint(s) : s; })()`);
};
const state_ = (a) => a.in("phone", `[document.getElementById("ring").style.display, document.getElementById("what").textContent, osc && osc.context.state].join(" / ")`);
const press = async (a, what, sel) => { clickAt(await spotOn(a, sel)); await sleep(900); console.log(`  >>> ${what}: ${await state_(a)}`); };
const shoot = (a, n) => (WIN ? a.shot(n) : cpx.spawnSync("screencapture", ["-x", path.join(OUT, n + ".png")]));
const shut = async (a) => { if (WIN) ps("shut"); else osa('tell application "System Events" to key code 53'); await sleep(1200); await list(a); };
const OPEN = {
  picker: (a) => a.click("cases", "#up"),
  print: (a) => a.in("cases", "setTimeout(() => print(), 50); 1"),
  confirm: (a) => a.in("cases", "setTimeout(() => { window.answer = confirm('Delete this?'); }, 50); 1"),
};
tests["probe"] = async function () {
  for (const [kind, open] of Object.entries(OPEN)) {
    console.log(`\n=== ${kind}, opened from Cases`);
    const a = await behindCases("probe-" + kind);
    try {
      await a.main("globalThis.sheets = 0; main_().on('sheet-begin', () => sheets++); main_().on('sheet-end', () => sheets--); 1");
      await a.in("cases", "note.value = ''"); await a.click("bar", '[data-id="phone"]'); await sleep(500);
      const born = await a.in("phone", "born");
      if (kind === "picker") { console.log(" control: a call, nothing open"); await a.in("phone", "ring(true)"); await sleep(700); await press(a, "Answer", "#answer"); await press(a, "End", "#end"); }
      await Promise.race([open(a), sleep(3000)]); await sleep(3000);
      console.log(" it is open"); await list(a);
      await a.in("phone", "ring(true)"); await sleep(1500);
      await shoot(a, `${kind}-1-ringing`);
      await press(a, "Answer as it is now", "#answer");
      await list(a);
      if (WIN) {
        console.log(" A: the window is unlocked, the system window stays open");
        await a.main("main_().setEnabled(false); main_().setEnabled(true); 1"); await list(a);
        await press(a, "Answer", "#answer"); await shoot(a, `${kind}-2-unlocked`);
        await press(a, "End", "#end"); await list(a);
        await a.in("phone", "ring(true)"); await sleep(1000);
        await a.main("main_().setEnabled(false); 1");
      }
      console.log(" B: the phone page itself moves to a small window on top");
      const t0 = await a.in("phone", "sound().t");
      await a.main(`(() => { const p = page("https://eskewphone.info"), w = main_(), v = w.contentView.children.find((x) => x.webContents === p); globalThis.was = v.getBounds(); globalThis.at = w.contentView.children.indexOf(v); globalThis.phoneView = v;
        const b = w.getBounds(); const s = globalThis.small = new E.BrowserWindow({ width: 400, height: 640, x: b.x + b.width - 420, y: b.y + 60, alwaysOnTop: true, title: "Cases", minimizable: false, maximizable: false, fullscreenable: false, show: false, focusable: true });
        w.contentView.removeChildView(v); s.contentView.addChildView(v); const [cw, ch] = s.getContentSize(); v.setBounds({ x: 0, y: 0, width: cw, height: ch }); s.setAlwaysOnTop(true, "screen-saver"); s.showInactive(); return 1; })()`);
      await sleep(1200); await shoot(a, `${kind}-3-small`); await list(a);
      await press(a, "Answer", "#answer"); await shoot(a, `${kind}-4-small-answered`);
      const t1 = await a.in("phone", "sound()"); console.log("  the sound went on:", JSON.stringify([t0, t1.t, t1.state, t1.level > 0]), "same page:", (await a.in("phone", "born")) === born);
      await press(a, "End", "#end");
      await a.main(`(() => { small.contentView.removeChildView(phoneView); main_().contentView.addChildView(phoneView, at); phoneView.setBounds(was); small.destroy(); if (process.platform === "win32") main_().setEnabled(true); return 1; })()`);
      await sleep(500); await shoot(a, `${kind}-5-back`);
      console.log(" back in the window; now the system window is closed"); await shut(a);
      if (!WIN || kind === "confirm") await sleep(500);
      await a.in("phone", "ring(true)"); await sleep(800); await press(a, "Answer after all that", "#answer"); await press(a, "End", "#end");
      console.log("  same page:", (await a.in("phone", "born")) === born);
    } catch (e) { console.log("  THREW", e.message.split("\n")[0]); await shoot(a, `${kind}-threw`).catch(() => {}); }
    await a.stop();
  }
};
