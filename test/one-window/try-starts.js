// TEMPORARY: which part of opening ends the app now and then?
const cp = require("child_process"), fs = require("fs"), path = require("path");
const dist = path.join(__dirname, "..", "..", "dist"), which = process.argv[2];
const change = (file, from, to) => { const f = path.join(dist, file), s = fs.readFileSync(f, "utf8"); if (s.split(from).length !== 2) throw new Error("not once: " + from); fs.writeFileSync(f, s.replace(from, () => to)); };
const env = { ...process.env };
({
  dump() { change("main.js", '"use strict";', '"use strict"; { const e = require("electron"); e.app.setPath("crashDumps", ' + JSON.stringify(path.resolve("shots/dumps")) + '); e.crashReporter.start({ uploadToServer: false }); }'); },
  session() { change("one-shell.js", "        this.setUpPhone();\n", "        this.setUpPhone(); electron_1.session.fromPartition(one_switch_1.CASES_PARTITION);\n"); },
  early() {
    change("one-shell.js", "        this.setUpPhone();\n", "        this.setUpPhone(); this.spare = new electron_1.WebContentsView({ webPreferences: this.casesPrefs() }); this.spare.setVisible(false); win.contentView.addChildView(this.spare, 0);\n");
    change("one-shell.js", "this.cases = new electron_1.WebContentsView({ webPreferences: this.casesPrefs() });", "this.cases = this.spare || new electron_1.WebContentsView({ webPreferences: this.casesPrefs() }); this.spare = null;");
  },
  quiet() { env.QUIET = "1"; },
  stay() { change("one-shell.js", "        this.place();\n        this.focusLast();\n    }\n    addCases", "        setTimeout(() => { this.place(); this.focusLast(); }, 600);\n    }\n    addCases"); },
  load() { change("one-shell.js", "        this.loadCases(this.casesUrl);\n    }\n    /** The case pages go", "        setTimeout(() => this.loadCases(this.casesUrl), 600);\n    }\n    /** The case pages go"); },
  input() { change("one-shell.js", 'wc.on("input-event"', 'wc.on("never-event"'); },
  css() { change("one-shell.js", "wc.insertCSS(", "(async () => {})("); },
})[which]();
const r = cp.spawnSync(process.execPath, [path.join(__dirname, "run.js"), "--out", "shots/try", "--only", "opens every time", "--starts", "200"], { encoding: "utf8", env, maxBuffer: 1e8 });
console.log(`=== ${which}\n` + r.stdout.split("\n").filter((l) => /PASS|FAIL/.test(l)).join("\n") + r.stderr);
