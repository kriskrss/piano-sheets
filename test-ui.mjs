// UI regression checks: runs the page script against a tiny DOM stub.
// Run: node test-ui.mjs [path-to-html]
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert";
const html = readFileSync(process.argv[2] || new URL("./index.html", import.meta.url), "utf8");
const failures = [];
const check = (name, fn) => { try { fn(); } catch (e) { failures.push(`${name}: ${e.message.split("\n")[0]}`); } };

function makeEl() {
  const cls = new Set();
  const el = {
    dataset: {}, style: {}, children: [], on: {}, textContent: "", value: "", min: "36", max: "200", _html: "",
    get innerHTML() { return el._html; }, set innerHTML(v) { el._html = v; el.children = []; },
    get className() { return [...cls].join(" "); },
    set className(v) { cls.clear(); v.split(/\s+/).filter(Boolean).forEach(c => cls.add(c)); },
    classList: {
      add: (...c) => c.forEach(x => cls.add(x)), remove: (...c) => c.forEach(x => cls.delete(x)),
      contains: c => cls.has(c), toggle: (c, f = !cls.has(c)) => { f ? cls.add(c) : cls.delete(c); }
    },
    appendChild(c) { el.children.push(c); return c; }, addEventListener(e, f) { el.on[e] = f; },
    setAttribute() {}, querySelector() { return makeEl(); }, closest() { return null; }, scrollIntoView() {}, focus() {}
  };
  return el;
}
const dom = new Map(), doc = makeEl();
const get = s => { if (!dom.has(s)) dom.set(s, makeEl()); return dom.get(s); };
const hist = [null]; // hist[at] is the current entry's state
let at = 0;
const history = {
  get state() { return hist[at]; },
  pushState(s) { hist.splice(++at); hist.push(s); }, replaceState(s) { hist[at] = s; },
  back() { if (at) { at--; win.popstate(); } }
};
const win = {};
const sb = {
  history, addEventListener(e, f) { win[e] = f; },
  console, setTimeout, clearTimeout, navigator: {}, localStorage: { getItem() { return null; }, setItem() {} },
  document: {
    body: makeEl(), createElement: makeEl, querySelector: get, addEventListener: doc.addEventListener,
    querySelectorAll: s => s.startsWith("#fNotes .tok[") ? get("#fNotes").children.flatMap(l => l.children[0].children).filter(e => e.dataset.seq) : []
  }
};
sb.window = sb;
vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1] + `
;this.app = { TUNES, GROUPS, buildSequence, casioMidi, openTune, setPiano, setHands, setTempo, stepTune, stopPlayback, ensureAudio,
  leaveTune, runPlayback, staffBars, drawStaff, tuneVoices, eventNames, setView, LESSONS, exerciseVoices, openLesson, leaveLesson, NOTES_DIFFER, get tl(){ return currentTwoHandTimeline; }, get lesson(){ return lessonId; }, pump(){ if(pumpPlayback) pumpPlayback(); return !!pumpPlayback; }, paintKb,
  get id(){ return currentId; }, get bpm(){ return currentBpm; }, get seq(){ return currentSeq; }, set playing(v){ playing = v; }, set ctx(v){ audioCtx = v; } };`, sb);
const app = sb.app;

check("hidden 'Rhythm check pending' chip stays hidden", () =>
  assert.ok(/\.flagchip\[hidden\]\{display:none;\}/.test(html)));
check("whole sheet is not an aria-live region", () => assert.ok(!/id="focus"[^>]*aria-live/.test(html)));

for (const p of ["gig", "casio"]) check(`${p}: exactly one start key is lit for every tune`, () => {
  app.setPiano(p);
  for (const t of app.TUNES) {
    app.openTune(t.id);
    const lit = get("#fKb").children.filter(k => k.classList.contains("start"));
    assert.equal(lit.length, 1, `${t.id} lights ${lit.length}`);
    const sharp = app.seq.find(n => n.kind === "note").midi % 12;
    assert.equal(lit[0].classList.contains("bkey"), [1, 3, 6, 8, 10].includes(sharp), `${t.id} lights the wrong key colour`);
  }
});
check("start text names the real first note", () => {
  for (const t of app.TUNES) {
    const m = t.casio.start.match(/first note is ([A-G][#b]?\d)/) || t.casio.start.match(/Start on ([A-G][#b]?\d)/);
    if (m) assert.equal(app.casioMidi(m[1]), app.buildSequence(t.casio, "casio").find(n => n.kind === "note").midi, t.id);
  }
});
check("practice tempo survives piano/hand switches, resets on a new tune", () => {
  app.openTune("twinkle"); app.setTempo(50);
  app.setHands("two"); app.setPiano("gig"); app.setPiano("casio"); app.setHands("one");
  assert.equal(app.bpm, 50);
  app.openTune("mary"); assert.equal(app.bpm, app.TUNES.find(t => t.id === "mary").bpm);
});
check("Prev/Next follows the home screen order", () => {
  const want = app.GROUPS.flatMap(g => app.TUNES.filter(t => t.group === g).map(t => t.id));
  app.openTune(want[0]);
  for (const id of want) { assert.equal(app.id, id); app.stepTune(1); }
});
check("Stop clears note highlights", () => {
  app.openTune("twinkle");
  app.seq[0].el.classList.add("done"); app.seq[1].el.classList.add("cur");
  app.playing = true; app.stopPlayback();
  assert.ok(!app.seq.some(n => n.el.classList.contains("cur") || n.el.classList.contains("done")));
});
check("audio resumes from iOS 'interrupted'", () => {
  let resumed = 0;
  app.ctx = { state: "interrupted", resume() { resumed++; } };
  app.ensureAudio(); app.ctx = null;
  assert.equal(resumed, 1);
});
const lit = c => get("#fKb").children.filter(k => k.classList.contains(c)).map(k => +k.dataset.midi);
for (const p of ["gig", "casio"]) check(`${p}: every note of every tune has a key that lights`, () => {
  app.setPiano(p);
  for (const t of app.TUNES) {
    app.openTune(t.id);
    const keys = new Set(get("#fKb").children.map(k => +k.dataset.midi));
    for (const n of app.seq) if (n.kind === "note") assert.ok(keys.has(n.midi), `${t.id}: no key for ${n.midi}`);
    const n = app.seq.find(x => x.kind === "note");
    app.paintKb(n); assert.equal(lit("cur").join(), String(n.midi), t.id); assert.equal(lit("start").length, 0, t.id);
    app.paintKb(null); assert.equal(lit("start").join(), String(n.midi), t.id); assert.equal(lit("cur").length, 0, t.id);
  }
});
check("tie curve is drawn only when it reaches a note of the same pitch", () => {
  let drawn = 0;
  for (const t of app.TUNES) {
    app.openTune(t.id);
    app.seq.forEach((n, i) => {
      const curve = n.kind === "note" && n.el.children[0].textContent.endsWith("\u203f");
      assert.equal(curve, !!(app.seq[i + 1] && app.seq[i + 1].tiedContinuation), `${t.id} token ${i}`);
      drawn += curve;
    });
  }
  assert.ok(drawn > 100, "real ties must still be drawn");
});
check("system Back closes the tune, whichever tunes were stepped through", () => {
  app.leaveTune(); hist.length = 1; at = 0; hist[0] = null;
  app.openTune("mary"); app.stepTune(1); app.stepTune(1);
  assert.equal(at, 1, "stepping must not pile up history entries");
  history.back(); assert.equal(app.id, null);
  app.openTune("mary"); app.leaveTune();
  assert.equal(app.id, null); assert.equal(at, 0, "in-app back must consume the entry");
});
check("playback follows the audio clock and skips notes missed in a stall", () => {
  const ctx = { state: "running", currentTime: 10 }, log = []; let done = 0;
  app.ctx = ctx;
  app.runPlayback([0, 1, 2, 5, 6, 7].map(at => ({ at, sound: w => log.push("s" + at + "@" + w.toFixed(2)), show: () => log.push("v" + at) })), 8, () => done++);
  assert.equal(log.join(" "), "s0@10.06 s1@11.06 s2@12.06");
  ctx.currentTime = 10.1; app.pump(); assert.equal(log.at(-1), "v0");
  ctx.currentTime = 16.5; app.pump();
  assert.equal(log.slice(4).join(" "), "s7@17.06 v6");
  ctx.currentTime = 19; app.pump(); assert.equal(done, 1); assert.equal(app.pump(), false);
  app.ctx = null;
});
function checkStaff(name, voices, tune, bars = voices.map(v => app.staffBars(v.seq, tune))) {
  voices.forEach((v, i) => {
    v.seq.forEach((ev, idx) => {
      const its = bars[i].flatMap(b => b.items).filter(it => it.idx === idx);
      const drawn = its.reduce((s, it) => s + it.b, 0);
      assert.ok(Math.abs(drawn - ev.beats) < 0.06, `${name} event ${idx}: draws ${drawn} of ${ev.beats} beats`);
      if (ev.kind === "note") {
        assert.equal(app.eventNames(ev, v.useMidi).map(app.casioMidi).join(), ev.midis.join(), `${name} event ${idx}: wrong pitch`);
        its.slice(0, -1).forEach(it => assert.ok(it.tie, `${name} event ${idx}: split note is not tied`));
        assert.equal(its.at(-1).tie, !!ev.tieJoins, `${name} event ${idx}: tie`);
      }
    });
    bars[i].forEach((b, n) => assert.ok(b.items.reduce((s, it) => s + it.b, 0) <= b.len + 0.06, `${name}: bar ${n + 1} overfull`));
  });
  for (const width of [430, 860]) {
    const svg = app.drawStaff(voices, tune, { width }).join("");
    assert.ok(!/NaN|undefined|Infinity/.test(svg), `${name}: bad number in drawing`);
    const total = voices.reduce((s, v, i) => s + bars[i].reduce((n, b) => n + b.items.length, 0), 0);
    assert.equal((svg.match(/class='sn /g) || []).length, total, `${name}: notes missing from drawing`);
  }
}
for (const [p, hands] of [["gig", "one"], ["casio", "one"], ["casio", "two"]]) check(`sheet music matches the notes of every tune (${p}, ${hands})`, () => {
  app.setPiano(p); app.setHands(hands);
  for (const t of app.TUNES) { app.openTune(t.id); checkStaff(t.id, app.tuneVoices(), t); }
  app.setHands("one"); app.leaveTune();
});
check("two hands share the same barlines", () => {
  app.setPiano("casio"); app.setHands("two");
  for (const t of app.TUNES.filter(t => t.casio.twoHands)) {
    app.openTune(t.id);
    const [r, l] = app.tuneVoices().map(v => app.staffBars(v.seq, t).map(b => b.len).join());
    assert.equal(r, l, t.id);
  }
  app.setHands("one"); app.leaveTune();
});
check("lesson exercises draw, fill their bars and have a finger per note", () => {
  for (const L of app.LESSONS) for (const s of L.sections) {
    for (const ex of [s.ex, s.ex2].filter(Boolean)) {
      const vs = app.exerciseVoices(ex), tune = { meter: ex.meter || [4, 4] };
      checkStaff(s.h, vs, tune);
      vs.forEach(v => app.staffBars(v.seq, tune).forEach(b => assert.ok(Math.abs(b.items.reduce((n, it) => n + it.b, 0) - b.len) < 0.01, `${s.h}: short bar`)));
      if (ex.fingers) assert.equal(vs[0].fingers.length, vs[0].seq.filter(n => n.kind === "note" && !n.tiedContinuation).length, s.h);
    }
    for (const [id] of s.open || []) assert.ok(app.TUNES.some(t => t.id === id), id);
  }
  for (const id of app.NOTES_DIFFER) assert.ok(app.TUNES.some(t => t.id === id), id);
});
check("Back closes a lesson", () => {
  hist.length = 1; at = 0; hist[0] = null;
  app.openLesson("fingers"); assert.equal(app.lesson, "fingers"); assert.equal(at, 1);
  history.back(); assert.equal(app.lesson, null);
  app.openLesson("reading"); app.leaveLesson(); assert.equal(at, 0); assert.equal(app.lesson, null);
});
if (failures.length) { console.error("ui FAILED\n- " + failures.join("\n- ")); process.exit(1); }
console.log("ui ok");
