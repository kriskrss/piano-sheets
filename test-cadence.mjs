// Cadence regression test: tunes must encode rhythm, not one beat per note.
// Run: node test-cadence.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");

// Every tune declares a tempo
const bpms = [...html.matchAll(/bpm:\s*(\d+)/g)].map(m => +m[1]);
assert.ok(bpms.length >= 16, `expected >=16 tunes with bpm, got ${bpms.length}`);
assert.ok(bpms.every(b => b >= 40 && b <= 200), "bpm out of range");

// Tokens may carry :beats suffix (including fractions), @key pin, and ~ tie; R is rest; separators are | and -
function tuneBlock(id) {
  const i = html.indexOf(`id:"${id}"`);
  assert.ok(i >= 0, `tune ${id} missing`);
  const next = html.indexOf('{ id:"', i + 1);
  return html.slice(i, next < 0 ? html.length : next);
}
function parseBeatsStr(s) {
  if (!s) return 1;
  if (s.includes("/")) {
    const [a, b] = s.split("/").map(Number);
    return b ? a / b : 1;
  }
  return +s;
}
function parseTokensFromLines(lines) {
  const out = [];
  for (const [text] of lines) {
    for (const tok of text.split(/\s+/).filter(Boolean)) {
      if (tok === "|" || tok === "-") continue;
      const rm = tok.match(/^R(?::(\d+(?:\.\d+)?|\d+\/\d+))?$/);
      if (rm) {
        out.push({ kind: "rest", pitch: "R", beats: parseBeatsStr(rm[1]), key: null, tied: false });
        continue;
      }
      const tied = /~$/.test(tok);
      const base = tok.replace(/~$/, "");
      const pitch = base.replace(/@\d+/g, "").replace(/:(?:\d+(?:\.\d+)?|\d+\/\d+)/g, "");
      const bm = base.match(/:(\d+(?:\.\d+)?|\d+\/\d+)/);
      const km = base.match(/@(\d+)/);
      assert.ok(/^[A-G][#b]?[+-]?\d?$/.test(pitch), `unparseable note token ${tok}`);
      out.push({ kind: "note", pitch, beats: parseBeatsStr(bm && bm[1]), key: km ? +km[1] : null, tied });
    }
  }
  return out;
}
function allTokens(block) {
  const lines = [];
  for (const m of block.matchAll(/\["([^"]*)","[^"]*"\]/g)) lines.push([m[1], ""]);
  return parseTokensFromLines(lines);
}
function noteTokens(block) {
  return allTokens(block).filter(n => n.kind === "note");
}

// ============ Engine harness (executes index.html <script> in vm) ============
function makeEl(tag = "div") {
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    dataset: {},
    style: {},
    children: [],
    listeners: {},
    innerHTML: "",
    textContent: "",
    value: "",
    min: "",
    max: "",
    step: "",
    className: "",
    classList: {
      toggle(c, force) {
        if (force === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); }
        else if (force) classes.add(c); else classes.delete(c);
      },
      add(c) { classes.add(c); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      contains(c) { return classes.has(c); }
    },
    appendChild(ch) { el.children.push(ch); return ch; },
    addEventListener(ev, fn) { el.listeners[ev] = fn; },
    setAttribute() {},
    querySelector(sel) {
      if (sel === "h2" || sel === ".count" || sel === ".cardtitle" || sel === ".cardsub") return makeEl("span");
      return makeEl();
    },
    closest() { return null; },
    scrollIntoView() {}
  };
  return el;
}

const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, "missing <script> block");
const domMap = new Map();
for (const id of ["fSheet","fSheetNote","learn","lBack","lBody","lTitle","home","focus","fTitle","fGroup","fName","fFlag","handSeg","fStart","fKb","kbLeft","kbMid","kbRight","fNotes","fTip","fYt","rhythmhint","fProgress","tempoRange","tempoVal","playBtn","followBtn","nextNoteBtn","resetBtn","wakeBtn","backBtn","prevTune","nextTune","searchInput"]) {
  domMap.set("#" + id, makeEl(id === "tempoRange" ? "input" : "div"));
}
domMap.get("#tempoRange").min = "36";
domMap.get("#tempoRange").max = "200";
domMap.get("#tempoRange").step = "1";
domMap.get("#tempoRange").value = "100";

// Browser-accurate <input type="range"> clamping/stepping simulation
{
  const tr = domMap.get("#tempoRange");
  let _val = "100";
  Object.defineProperty(tr, "value", {
    get() { return _val; },
    set(v) {
      const min = parseFloat(tr.min), max = parseFloat(tr.max), step = parseFloat(tr.step) || 1;
      let num = Math.max(min, Math.min(max, Number(v)));
      num = min + Math.round((num - min) / step) * step;
      if (num > max) num -= step;
      _val = String(num);
    }
  });
}

const sandbox = {
  console, Math, Array, Object, Set, Map, WeakMap, String, Number, parseInt, parseFloat, isNaN,
  setTimeout, clearTimeout,
  localStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } },
  navigator: {},
  window: {},
  document: {
    body: { style: {} },
    querySelector(s) { return domMap.get(s) || null; },
    querySelectorAll() { return []; },
    createElement(tag) { return makeEl(tag); },
    addEventListener() {}
  }
};
sandbox.window = sandbox;
vm.runInNewContext(scriptMatch[1] + "\nthis.__api = { TUNES, VOICE_PRESETS, RHYTHM_CHECK_PENDING, LH_VEL_SCALE, isRestToken, isTiedToken, tokenBeats, tokenPitch, tokenPitches, tokenKey, beatsLabel, buildSequence, buildTwoHandTimeline, firstNoteLabel, casioMidi, generateGigVariant, playToneAt, playTune, openTune, stepNote, ensureAudio, stopPlayback, computeNoteExpressiveness, setPiano, setHands, isTwoHands, setTempo, tempoBpm, pump(){ if(pumpPlayback) pumpPlayback(); return !!pumpPlayback; }, getScheduledVoices(){ return scheduledVoices; }, getActiveStepVoices(){ return activeStepVoices; }, getFollowBtn(){ return { follow, noteIdx }; }, startFollow(){ stopPlayback(); clearNoteHighlights(); follow = true; noteIdx = 0; stepHandEndBeat = { rh: -1, lh: -1 }; updateFollowUI(); if(currentTwoHandTimeline && currentTwoHandTimeline.playableSlices[0]) triggerTwoHandStepAudio(currentTwoHandTimeline.playableSlices[0]); }, resetAudio(){ audioCtx = null; masterGain = null; songBus = null; masterEqNode = null; revSendNode = null; hammerBuf = null; speakerEl = null; speakerDest = null; hasNativePlaybackSession = false; waveCache.clear(); scheduledVoices = []; activeStepVoices = { rh: [], lh: [] }; stepHandEndBeat = { rh: -1, lh: -1 }; }, setAudioCtx(c, m, opts){ audioCtx = c; masterGain = m; songBus = null; masterEqNode = null; revSendNode = null; waveCache.clear(); scheduledVoices = []; activeStepVoices = { rh: [], lh: [] }; stepHandEndBeat = { rh: -1, lh: -1 }; hammerBuf = (c && c.createBuffer) ? buildHammerBuffer(c) : null; if(opts && opts.inst) piano = opts.inst; } };", sandbox);
const api = sandbox.__api;

function gigAllTokens(id) {
  const t = api.TUNES.find(x => x.id === id);
  assert.ok(t, `tune ${id} missing`);
  return parseTokensFromLines(api.generateGigVariant(t).lines);
}
function gigTokens(id) {
  return gigAllTokens(id).filter(n => n.kind === "note");
}
function casioAllTokens(id) {
  const t = api.TUNES.find(x => x.id === id);
  assert.ok(t, `tune ${id} missing`);
  return parseTokensFromLines(t.casio.lines);
}
function casioTokens(id) {
  return casioAllTokens(id).filter(n => n.kind === "note");
}

// Twinkle: phrase-final notes are held twice as long; pitches unchanged
const tw = gigTokens("twinkle");
assert.deepEqual(tw.slice(0, 7).map(n => n.pitch.replace(/[+-\d]/g, "")), ["C","C","G","G","A","A","G"]);
assert.equal(tw[6].beats, 2, "Twinkle line 1 final G must be held 2 beats");
assert.ok(tw.some(n => n.beats !== 1), "Twinkle must not be uniform beats");

// Mary: explicit final hold
const mary = gigTokens("mary");
assert.equal(mary[mary.length - 1].beats, 3, "Mary final note must be a long hold");

// Hot Cross Buns: quick middle run is subdivided
const hot = gigTokens("hotcross");
assert.ok(hot.some(n => n.beats === 0.5), "Hot Cross Buns must contain 0.5-beat notes");

// No tune is left with uniform 1-beat notes (the jumbled-playback bug)
for (const id of ["interstellar","hedwig","twinkle","mary","hotcross","oldmac","londonbridge","rowboat","wheels","sleeping","lassie","itsy","threeblind","farmer","rainrain","hickory","starwars","jurassicpark","barenecessities","hakunamatata","letitgo","marriedlife","myheartwillgoon","pinkpanther","babyshark","canthelpfalling","rememberme","hesapirate","howfarillgo","wedonttalkaboutbruno","awholenewworld","athousandyears","perfect","amilliondreams","iseethelight","hallelujah","allisfound","overtherainbow","shallow","sweden","coffindance","gummybear","fnaf","gravityfalls","silentnight","miraculous","happybirthday","allofme","diewithasmile","furelise","faded","beautifulinwhite","someonelikeyou","wellerman","peppapig","tryeverything","countonme","dancemonkey","showyourself","rewritethestars","bohemianrhapsody","riverflowsinyou","flymetothemoon","leanonme","amazinggrace","goldenhour","whatawonderfulworld","flowers","peaches","wearethechampions","megalovania","godzilla","thepianoduet","bloodymary","givethanks","yousay","hereiamtoworship","oceans","amongusdrip","toxic","jugnu","taubatauba","hasshass","lover","banger"]) {
  const notes = gigTokens(id);
  assert.ok(notes.length > 0, `${id}: no notes parsed`);
  assert.ok(notes.some(n => n.beats !== 1), `${id}: still uniform 1-beat cadence`);
  assert.ok(notes.every(n => n.beats > 0 && n.beats <= 12), `${id}: beats out of range`);
}

// Interstellar: Matteo248 easy piano arrangement (MuseScore scores/11618530,
// C major / A minor, 3/4, q=90, 51 bars / 153 beats). Upper-voice reduction on
// octave chords (bars 35-37, 49-51); notes above C6 fold down on Gigglescape.
const interTune = api.TUNES.find(x => x.id === "interstellar");
assert.equal(interTune.bpm, 90);
assert.deepEqual(interTune.meter, [3, 4]);
assert.equal(interTune.casio.startKey, 10);
assert.equal(interTune.casio.lines.length, 51);
assert.ok(!interTune.casio.twoHands, "interstellar twoHands must be removed");
assert.ok(interTune.source && interTune.source.includes("Matteo248") && interTune.source.includes("11618530"),
  "interstellar source must attribute Matteo248 MuseScore 11618530");
const interCasio = casioTokens("interstellar");
assert.deepEqual(interCasio.slice(0, 6).map(n => n.pitch), ["E4","C4","E4","C4","E4","C4"]);
assert.deepEqual(interCasio.slice(0, 6).map(n => n.beats), [0.5,0.5,0.5,0.5,0.5,0.5]);
assert.equal(interTune.casio.lines[10][0], "A4:1 E5:2");
const interSeq = api.buildSequence(interTune.casio, "casio");
assert.equal(interSeq.reduce((s, e) => s + e.beats, 0), 153);
const interE5Tie = interSeq.find(e => e.lineIdx === 34 && e.kind === "note");
assert.equal(interE5Tie.totalBeats, 8, "bars 35-37 E5 tie chain must total 8 beats");
assert.ok(interSeq.some(e => e.lineIdx === 36 && e.kind === "rest" && e.beats === 1), "bar 37 must have R:1 rest");
assert.ok(interSeq.some(e => e.lineIdx === 37 && e.beats === 0.25), "bar 38+ must contain 0.25 sixteenths");
const interE6Tie = interSeq.find(e => e.lineIdx === 48 && e.kind === "note" && e.midi === 88);
assert.equal(interE6Tie.totalBeats, 7.5, "bars 49-51 E6 tie chain must total 7.5 beats");
const inter = gigTokens("interstellar");
assert.equal(inter[0].key, 3, "Interstellar Gigglescape must start on E4 (key 3)");
assert.ok(api.generateGigVariant(interTune).start.includes("above the board's highest C"),
  "Interstellar Gigglescape start must note high-note folding");
assert.ok(html.includes("function tokenKey"), "missing tokenKey parser for @key pins");

// Hedwig: re-encoded from Stefan Lechner's easy arrangement
// (creativepiano.at, E minor, 3/4, supplied by Sai): pickup B, then
// E dotted-quarter / G eighth / F# quarter; the strain's signature bar
// is half + quarter (E B, F# C, A B). The score's B-flat is written
// as A# on Gigglescape.
const hedGig = gigTokens("hedwig");
const hedCasio = casioTokens("hedwig");
assert.deepEqual(hedGig.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["B","E","G","F#"]);
assert.deepEqual(hedGig.slice(0, 4).map(n => n.key), [7,10,12,11]);
assert.deepEqual(hedGig.slice(0, 4).map(n => n.beats), [1,1.5,0.5,1]);
assert.deepEqual(hedCasio.slice(0, 4).map(n => n.pitch), ["B3","E4","G4","F#4"]);
assert.deepEqual(hedCasio.slice(0, 4).map(n => n.beats), [1,1.5,0.5,1]);

// London Bridge: the published score opens with a dotted rhythm - G held
// 1.5 beats, A squeezed into 0.5 - on lines 1/3. Line 2 has no quick pair:
// both "fall-ing down" halves are two quarters into a held note (F, then G).
const lon = gigTokens("londonbridge");
assert.deepEqual(lon.slice(0, 7).map(n => n.beats), [1.5,0.5,1,1,1,1,2]);
assert.deepEqual(lon.slice(7, 13).map(n => n.beats), [1,1,2,1,1,2]);
// Line 4 ("my fair la-dy"): the score holds D and G for 2 beats each
// (PrintableGarden / tonalics readings of the published score).
assert.deepEqual(lon.slice(20, 24).map(n => n.pitch.replace(/[+-]/g, "")), ["D","G","E","C"]);
assert.deepEqual(lon.slice(20, 24).map(n => n.beats), [2,2,1,2]);

// Three Blind Mice: the three long lines all climb the same figure
// (G C+ C+ B A B C+ ...) and the song ends on low C, not a held high C.
const tbm = gigTokens("threeblind");
assert.deepEqual(tbm.slice(14, 47).map(n => n.pitch.replace(/[+-]/g, "")),
  ["G","C","C","B","A","B", "C","G","G", "G","C","C","C","B",
   "A","B","C","G","G", "G","C","C","C","B","A","B", "C","G","G","G",
   "E","D","C"],
  "Three Blind Mice middle/ending must follow the published figure");
assert.equal(tbm[46].beats, 3, "Three Blind Mice final low C must be held");

// Farmer in the Dell: "Heigh-ho" descends G G A G E C and the last line
// starts on D (D E E D D C), per published letter-note editions.
const frm = gigTokens("farmer");
assert.deepEqual(frm.slice(12, 24).map(n => n.pitch.replace(/[+-\d]/g, "")),
  ["G","G","A","G","E","C","D","E","E","D","D","C"],
  "Farmer lines 3-4 must match the published melody");

// Rain, Rain: running-eighths standard, every line totals exactly 4 beats
const rain = gigTokens("rainrain");
const rainLines = [[0,5],[5,12],[12,19],[19,26]];
for (const [a,b] of rainLines) {
  const total = rain.slice(a,b).reduce((s,n) => s + n.beats, 0);
  assert.equal(total, 4, `rainrain notes ${a}-${b} must total 4 beats, got ${total}`);
}
assert.deepEqual(rain.slice(0,5).map(n => n.beats), [1,1,0.5,0.5,1]);

// Star Wars: the opening figure is an eighth-note triplet (3 notes in 1
// beat, encoded 0.33 each) - Hoffman Academy's scored lesson counts the
// first phrase as triplet + two half notes; the Edexcel GCSE analysis of
// the orchestral score gives bars 2-4 as triplet quavers + tied minim +
// crotchet. Pitches: Hoffman Academy's G-major lesson transposed to C.
const sw = gigTokens("starwars");
assert.deepEqual(sw.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["G","G","G","C","G"]);
assert.deepEqual(sw.slice(0, 5).map(n => n.beats), [0.33,0.33,0.33,2,2]);
assert.deepEqual(sw.slice(5, 10).map(n => n.beats), [0.33,0.33,0.33,2,1]);

// Jurassic Park: re-encoded Nov 2026 from the Betacustic beginner
// sheet (Musicnotes MN0252051, C major, 4/4, q=100), page-1 preview
// (pickup + 14 bars): dotted-quarter + eighth pickup, dotted-half
// bars answered by an eighth-note pair, dotted-quarter/eighth
// figure bars. The sheet marks q=100, so bpm is 100 (was 76).
const jp = gigTokens("jurassicpark");
assert.deepEqual(jp.slice(0, 2).map(n => n.pitch.replace(/[+-]/g, "")), ["C","B"]);
assert.deepEqual(jp.slice(0, 2).map(n => n.beats), [1.5,0.5]);
assert.deepEqual(jp.slice(2, 5).map(n => n.beats), [3,0.5,0.5]);

// Bare Necessities: rhythm from the published piano/vocal score (the
// SheetMusic-Free PVG engraving of the Gilkyson original): "Look for
// the" are three quarter-note pickups, "bare" is a half note, and
// "si-ties" is an eighth-note pair. Pitches: C-major transcription
// (mypianonotes), Eb written as D#.
const bn = gigTokens("barenecessities");
assert.deepEqual(bn.slice(0, 10).map(n => n.pitch.replace(/[+-]/g, "")), ["G","A","C","D#","E","D#","E","D","C","A"]);
assert.deepEqual(bn.slice(0, 10).map(n => n.beats), [1,1,1,2,1,1,0.5,0.5,1,2]);
assert.equal(bn[9].beats, 2, "Bare Necessities line 1 must end on a held A");

// Hakuna Matata: rhythm from the official Lion King songbook
// (Wonderland Music, piano/vocal): the title phrase is chanted in
// eighth notes and quarter-note triplets (triplets approximated as 0.5
// notes), final note held 1.5. Pitches: AmosDoll/ChordU tutorial,
// Eb written as D# for the gig parser.
const hk = gigTokens("hakunamatata");
assert.deepEqual(hk.slice(0, 6).map(n => n.pitch.replace(/[+-]/g, "")), ["D","D#","D","D#","D","C"]);
assert.deepEqual(hk.slice(0, 6).map(n => n.beats), [0.5,0.5,0.5,0.5,0.5,1.5]);

// Let It Go: JoTitanic Advanced Solo Piano (MuseScore scores/2689871,
// Ab major, 4/4, q = 137, 122 played bars trimming silent trailing bars
// 123-124 = 488 beats). Lyrics dropped (D10) and twoHands removed (D11).
// Range G3-Eb6: WIDE_SPAN folds <C4 up +12 and >C6 down -12 on Gigglescape.
const ligTune = api.TUNES.find(x => x.id === "letitgo");
assert.equal(ligTune.bpm, 137);
assert.deepEqual(ligTune.meter, [4, 4]);
assert.ok(!ligTune.casio.twoHands, "letitgo twoHands must be removed");
assert.equal(ligTune.casio.startKey, 19);
assert.equal(ligTune.casio.lines.length, 122);
assert.ok(ligTune.casio.lines.every(l => l[1] === ""), "letitgo lyrics must be dropped");
assert.ok(ligTune.source && ligTune.source.includes("JoTitanic") && ligTune.source.includes("2689871"),
  "letitgo source must attribute JoTitanic MuseScore 2689871");
assert.equal(ligTune.casio.lines[0][0], "G5:0.5 Ab5:0.5 C5:0.5 G5:0.5~ G5:0.5 Ab5:1.5");
assert.equal(ligTune.casio.lines[39][0], "C6:0.5 F5:0.5 C6:0.5 F5:0.5 C6:0.5 F5:0.5 C6:0.5 F5:0.5");
assert.equal(ligTune.casio.lines[58][0], "Ab5:1 Ab5:0.5 G5:0.5 G5:0.5 F5:1 F5:0.5");
assert.equal(ligTune.casio.lines[61][0], "Ab4:1~ Ab4:0.5 Ab4:0.5 G4:0.5 Eb4:1 Eb4:0.5~");
assert.equal(ligTune.casio.lines[121][0], "F4:0.5 F4:0.5 D4:1 R:2");
const ligSeq = api.buildSequence(ligTune.casio, "casio");
assert.equal(ligSeq.reduce((s, e) => s + e.beats, 0), 488);
const lig = gigTokens("letitgo");
assert.deepEqual(lig.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G","G#","C"]);
assert.deepEqual(lig.slice(0, 3).map(n => n.beats), [0.5,0.5,0.5]);
assert.ok(api.generateGigVariant(ligTune).start.includes("outside the board's C4-C6 range"),
  "Let It Go Gigglescape start must note bidirectional octave folding");

// Itsy Bitsy Spider: Singing Bell 6/8 F-major reading (pickup + 16 bars,
// transposed down a perfect fourth to C major with G3 pickup; bar 13
// phrase-parallel inference from bar 1; final bar tied 1.5+1.0=2.5
// completing the 0.5 pickup; no rests).
const itsTune = api.TUNES.find(t => t.id === "itsy");
assert.deepEqual(itsTune.meter, [6, 8]);
assert.equal(itsTune.pickup, 0.5);
assert.equal(itsTune.bpm, 112);
assert.equal(itsTune.yt, "https://www.youtube.com/watch?v=OFLNVniyx_s");
assert.equal(itsTune.casio.lines.length, 17);
assert.ok(!api.RHYTHM_CHECK_PENDING.has("itsy"), "itsy must be removed from RHYTHM_CHECK_PENDING");
const its = gigTokens("itsy");
const itsAll = gigAllTokens("itsy");
const itsCasioAll = casioAllTokens("itsy");
assert.ok(itsAll.every(n => n.kind === "note"), "itsy gig must have no rests");
assert.ok(itsCasioAll.every(n => n.kind === "note"), "itsy casio must have no rests");
assert.deepEqual(itsCasioAll.slice(0, 5).map(n => n.pitch), ["G3","C4","E4","C4","E4"]);
assert.deepEqual(itsCasioAll.slice(0, 5).map(n => n.beats), [0.5,1,0.5,1,0.5]);
assert.deepEqual(its.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["G","C","E","C","E"]);
assert.deepEqual(its.slice(0, 5).map(n => n.beats), [0.5,1,0.5,1,0.5]);
assert.equal(itsTune.casio.lines[12][0], "D4:1.5 G3:1 G3:0.5");
const itsTail = itsCasioAll.slice(-2);
assert.equal(itsTail[0].pitch, "C4");
assert.equal(itsTail[0].beats, 1.5);
assert.equal(itsTail[0].tied, true);
assert.equal(itsTail[1].pitch, "C4");
assert.equal(itsTail[1].beats, 1);
const itsSeq = api.buildSequence(itsTune.casio, "casio");
assert.equal(itsSeq.slice(-2)[0].totalBeats, 2.5);
assert.equal(itsSeq.slice(-2)[1].tiedContinuation, true);
const itsLineSums = itsTune.casio.lines.map(l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0));
assert.deepEqual(itsLineSums, [0.5,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,2.5]);
assert.equal(itsLineSums.reduce((a, b) => a + b, 0), 48);

// Married Life (Up): Hannah Acheson arrangement (MuseScore scores/6653233,
// no key signature / G-major tonality, 3/4, q=160, 113 written bars with 5-20
// repeated and bars 1-3 intro rests omitted = 126 played lines / 378 beats).
// Upper-voice extraction on bars 61-64 and 113; 8va up to F6 folds down on gig.
const mlTune = api.TUNES.find(x => x.id === "marriedlife");
assert.equal(mlTune.bpm, 160);
assert.deepEqual(mlTune.meter, [3, 4]);
assert.equal(mlTune.casio.startKey, 15);
assert.equal(mlTune.casio.lines.length, 126);
assert.ok(mlTune.source && mlTune.source.includes("Hannah Acheson") && mlTune.source.includes("6653233"),
  "marriedlife source must attribute Hannah Acheson MuseScore 6653233");
assert.equal(mlTune.casio.lines[0][0], "R:1 R:0.5 C5:0.5 E5:0.5 C5:0.5");
const mlAll = casioAllTokens("marriedlife");
assert.deepEqual(mlAll.slice(0, 5).map(n => [n.kind, n.pitch, n.beats]), [
  ["rest", "R", 1], ["rest", "R", 0.5], ["note", "C5", 0.5], ["note", "E5", 0.5], ["note", "C5", 0.5]
]);
assert.deepEqual(
  mlTune.casio.lines.slice(1, 17).map(l => l[0]),
  mlTune.casio.lines.slice(17, 33).map(l => l[0]),
  "bars 5-20 repeat must expand identically in lines 1..16 and 17..32"
);
const mlSeq = api.buildSequence(mlTune.casio, "casio");
assert.equal(mlSeq.reduce((s, e) => s + e.beats, 0), 378);
const mlTie29 = mlSeq.find(e => e.lineIdx === 41 && e.kind === "note");
assert.equal(mlTie29.totalBeats, 4, "bar 29->30 B5:3~ -> B5:1 must tie (4 beats)");
const mlTie33 = mlSeq.find(e => e.lineIdx === 45 && e.kind === "note");
assert.equal(mlTie33.totalBeats, 6, "bar 33->34 F6:3~ -> F6:3 must tie (6 beats)");
assert.deepEqual(mlTune.casio.lines.slice(73, 77).map(l => l[0]), [
  "R:1 E5:1 F5:1",
  "G5:1.5 A5:0.5 B5:1",
  "R:1 G5:1 A5:1",
  "B5:1 R:0.5 C5:0.5 E5:0.5 C5:0.5"
]);
const mlTie65 = mlSeq.find(e => e.lineIdx === 77 && e.kind === "note");
assert.equal(mlTie65.totalBeats, 10, "bars 65-68 B4 tie chain must total 10 beats");
const mlTie69 = mlSeq.find(e => e.lineIdx === 81 && e.kind === "note");
assert.equal(mlTie69.totalBeats, 10, "bars 69-72 B4 tie chain must total 10 beats");
const mlTie109 = mlSeq.find(e => e.lineIdx === 121 && e.kind === "note");
assert.equal(mlTie109.totalBeats, 12, "bars 109-112 G5 tie chain must total 12 beats");
assert.equal(mlTune.casio.lines[125][0], "C4:3");
const ml = gigTokens("marriedlife");
assert.equal(ml[0].key, 8, "Married Life Gigglescape starts on C5 (key 8)");
assert.ok(api.generateGigVariant(mlTune).start.includes("above the board's highest C"),
  "Married Life Gigglescape start must note high-note folding");

// My Heart Will Go On: sim10 Beginner arrangement (MuseScore scores/5128232,
// F major modulating to D major, 4/4, q=76, 78 played lines / 304 beats).
// Irregular intro bars (2,3,1,3) and Pont bar (line 56 / idx 55 = 3) in barMeters.
const mhTune = api.TUNES.find(x => x.id === "myheartwillgoon");
assert.equal(mhTune.bpm, 76);
assert.deepEqual(mhTune.meter, [4, 4]);
assert.deepEqual(mhTune.barMeters, { 0: 2, 1: 3, 2: 1, 3: 3, 55: 3 });
assert.equal(mhTune.casio.startKey, 13);
assert.equal(mhTune.casio.lines.length, 78);
assert.ok(mhTune.source && mhTune.source.includes("sim10") && mhTune.source.includes("5128232"),
  "myheartwillgoon source must attribute sim10 MuseScore 5128232");
const mhAll = casioAllTokens("myheartwillgoon");
assert.deepEqual(mhAll[0], { kind: "rest", pitch: "R", beats: 1, key: null, tied: false });
const mh = casioTokens("myheartwillgoon");
assert.deepEqual(mh.slice(0, 2).map(n => n.pitch), ["A4","G4"]);
assert.deepEqual(mh.slice(0, 2).map(n => n.beats), [0.5,0.5]);
assert.ok(mhTune.casio.lines[6][0].includes("C5:0.25 Bb4:0.25 A4:0.25 G4:0.25"), "L7 sixteenth turn");
assert.equal(mhTune.casio.lines[16][0], "C4:0.5 D4:0.5 E4:0.5 F4:0.5 G4:0.5 A4:0.5 Bb4:0.5 C5:0.5");
assert.equal(mhTune.casio.lines[17][0], "F5:1.5 A5:0.5 G5:1 F5:1", "L18 octave-up verse");
assert.equal(mhTune.casio.lines[55][0], "G4:1 R:1 Bb4:0.5 C5:0.5", "L56 Pont 3-beat bar");
assert.equal(mhTune.casio.lines[60][0], "E5:2 D5:1 C#5:0.5 B4:0.5~");
const mhSeq = api.buildSequence(mhTune.casio, "casio");
assert.equal(mhSeq.reduce((s, e) => s + e.beats, 0), 304);
const mhTieL61 = mhSeq.find(e => e.lineIdx === 60 && e.tied);
assert.equal(mhTieL61.totalBeats, 2.5, "L61 B4:0.5~ must tie across barline into L62 B4:2");
assert.deepEqual(mhTune.casio.lines.slice(-4).map(l => l[0]), ["A4:4","A4:4","A4:4","R:4"]);
const mhGig = gigTokens("myheartwillgoon");
assert.equal(mhGig[0].key, 6, "My Heart Will Go On Gigglescape starts on A4 (key 6)");

// Pink Panther: Hal Stead simple piano PDF (written bars 4-26 = 23 played
// bars, 91 beats; 3-bar silent RH intro omitted). Written bar 18 (idx 14) is
// 3.0 beats as printed with barMeters { 14: 3 }; clears RHYTHM_CHECK_PENDING.
// Range B3-F#5: B3 folds up +12 to B4 on Gigglescape.
assert.ok(!api.RHYTHM_CHECK_PENDING.has("pinkpanther"), "pinkpanther must be removed from RHYTHM_CHECK_PENDING");
const ppTune = api.TUNES.find(x => x.id === "pinkpanther");
assert.equal(ppTune.bpm, 120);
assert.deepEqual(ppTune.meter, [4, 4]);
assert.ok(!ppTune.pickup, "pinkpanther must not have pickup");
assert.deepEqual(ppTune.barMeters, { 14: 3 });
assert.equal(ppTune.casio.startKey, 9);
assert.equal(ppTune.casio.lines.length, 23);
assert.ok(ppTune.source && ppTune.source.includes("Hal Stead") && ppTune.source.includes("pink_panther-piano-simple.pdf"),
  "pinkpanther source must attribute Hal Stead PDF");
assert.equal(ppTune.casio.lines[0][0], "R:2 R:1 R:0.5 D#4:0.5");
assert.equal(ppTune.casio.lines[14][0], "Bb4:0.5 A4:0.5 G4:0.5 A4:0.5 G4:0.5 E4:0.5");
assert.equal(ppTune.casio.lines[22][0], "F#5:4");
const ppSeq = api.buildSequence(ppTune.casio, "casio");
assert.ok(Math.abs(ppSeq.reduce((s, e) => s + e.beats, 0) - 91) < 1e-9, "pinkpanther must total 91 beats");
const ppTie7 = ppSeq.find(e => e.lineIdx === 7 && e.tied);
assert.equal(ppTie7.totalBeats, 7, "bar 11->12 Eb5:4~ -> Eb5:3 must tie (7 beats)");
const pp = gigTokens("pinkpanther");
const ppAll = gigAllTokens("pinkpanther");
assert.deepEqual(ppAll[0], { kind: "rest", pitch: "R", beats: 2, key: null, tied: false });
assert.deepEqual(pp.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["D#","E","F#"]);
assert.deepEqual(pp.slice(0, 3).map(n => n.beats), [0.5,1.5,0.5]);
assert.ok(api.generateGigVariant(ppTune).start.includes("below the board's lowest C"),
  "Pink Panther Gigglescape start must note low-note folding on B3");

// Baby Shark: Betacustic beginner sheet (Musicnotes MN0225122,
// G major, 4/4, q=80): half-note name line, then the doo run in
// eighths with a sixteenth pair and a tied note (merged here).
const bs = gigTokens("babyshark");
assert.deepEqual(bs.slice(0, 2).map(n => n.beats), [2,2]);
assert.deepEqual(bs.slice(2, 9).map(n => n.beats), [0.5,0.5,0.5,0.25,0.5,0.25,0.5]);

// Can't Help Falling In Love: Cosmata solo piano arrangement (MuseScore
// scores/3579721, C major, 3/4, bpm 90, written bars 7-46 = 40 lines /
// 120 beats; twoHands dropped until Cosmata LH is read).
// Sounding range A3-C7: A3/B3 fold up +12 and D6/E6/C7 fold down -12 on Gigglescape.
const chTune = api.TUNES.find(x => x.id === "canthelpfalling");
assert.equal(chTune.bpm, 90);
assert.deepEqual(chTune.meter, [3, 4]);
assert.equal(chTune.casio.startKey, 17);
assert.equal(chTune.casio.lines.length, 40);
assert.ok(!chTune.casio.twoHands, "canthelpfalling twoHands must be removed");
assert.ok(chTune.source && chTune.source.includes("Cosmata") && chTune.source.includes("3579721"),
  "canthelpfalling source must attribute Cosmata MuseScore 3579721");
assert.equal(chTune.yt, "https://www.youtube.com/watch?v=L5WmuUOQ3-8");
assert.equal(chTune.casio.lines[0][0], "E5:3");
assert.equal(chTune.casio.lines[0][1], "Wise men...");
assert.equal(chTune.casio.lines[1][0], "D5:3");
assert.equal(chTune.casio.lines[2][0], "R:1 R:1 B4:0.5 D5:0.5");
assert.equal(chTune.casio.lines[2][1], "on-ly fools rush in");
assert.equal(chTune.casio.lines[7][0], "R:1 R:1 R:0.5 C5:0.5");
assert.equal(chTune.casio.lines[7][1], "But I can't help");
assert.equal(chTune.casio.lines[11][0], "R:1 G4:0.5 B4:0.5 D5:1");
assert.equal(chTune.casio.lines[11][1], "fall-ing in love with you");
assert.equal(chTune.casio.lines[18][0], "G5:1.5 C5:1.5");
assert.equal(chTune.casio.lines[19][0], "R:1 R:1 C5:0.5 D5:0.5");
assert.equal(chTune.casio.lines[23][0], "R:1 R:1 R:0.5 A4:0.5");
assert.equal(chTune.casio.lines[27][0], "G5:1 G5:1 G5:1");
assert.equal(chTune.casio.lines[28][0], "E6:3");
assert.equal(chTune.casio.lines[28][1], "fall-ing in love with you");
assert.equal(chTune.casio.lines[32][0], "A5:0.5 A3:0.5 C4:0.5 F4:1.5");
assert.equal(chTune.casio.lines[39][0], "C7:1 R:2");
assert.ok(
  chTune.casio.lines.every((l, i) => [0, 2, 7, 11, 28].includes(i) ? l[1] !== "" : l[1] === ""),
  "canthelpfalling lyrics must only appear on bars 7, 9, 14, 18, 35 (indices 0, 2, 7, 11, 28)"
);
const chSeq = api.buildSequence(chTune.casio, "casio");
assert.equal(chSeq.reduce((s, e) => s + e.beats, 0), 120);
const ch = gigTokens("canthelpfalling");
assert.deepEqual(ch.slice(0, 2).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "D"]);
assert.deepEqual(ch.slice(0, 2).map(n => n.beats), [3, 3]);
assert.equal(ch[0].key, 10, "Can't Help Falling In Love Gigglescape must start on E5 (key 10)");
const chGig = api.generateGigVariant(chTune);
assert.ok(chGig.start.includes("outside the board's C4-C6 range"),
  "Can't Help Gigglescape start must note octave folding");
const chGigSeq = api.buildSequence(chGig, "gig");
const chBar39Notes = chGigSeq.filter(e => e.lineIdx === 32 && e.kind === "note");
assert.deepEqual(chBar39Notes.map(n => n.midi), [81, 69, 60, 65],
  "bar 39 A3 must fold up to A4 (69) while A5/C4/F4 stay in C4-C6");
const chFinalNote = chGigSeq.filter(e => e.kind === "note").slice(-1)[0];
assert.equal(chFinalNote.midi, 84, "bar 46 C7 must fold down to C6 (84) on Gigglescape");

// Remember Me: Betacustic beginner sheet (Musicnotes MN0231732,
// C major, 4/4, q=60), page-1 preview (9 bars): bars 2 and 4
// restore verified rests; bars 5 and 7 match the as-read 3.5-beat
// bars (MEDIUM confidence; A4:0.5 remains at bar 8 start), so
// rememberme stays in NEEDS_SOURCE_CHECK and keeps its chip.
assert.ok(api.RHYTHM_CHECK_PENDING.has("rememberme"), "rememberme must keep RHYTHM_CHECK_PENDING chip");
const rm = gigTokens("rememberme");
assert.deepEqual(rm.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["D","E","C"]);
assert.deepEqual(rm.slice(0, 3).map(n => n.beats), [1,1,2]);
const rmTune = api.TUNES.find(t => t.id === "rememberme");
assert.equal(rmTune.casio.lines[1][0], "G4:2 R:1 G4:0.5 E4:0.5");
assert.equal(rmTune.casio.lines[3][0], "G4:2 R:1 R:0.5 E5:0.5");
assert.equal(rmTune.casio.lines[4][0], "F5:0.5 E5:0.5 E5:0.5 D5:0.5 D5:0.5 R:0.5 B4:0.5");
assert.equal(rmTune.casio.lines[6][0], "G5:0.5 F5:0.5 F5:0.5 E5:0.5 E5:0.5 R:0.5 G#4:0.5");
assert.ok(rmTune.casio.lines[7][0].startsWith("A4:0.5 "), "A4:0.5 must stay at bar 8 start");
const rmLineSums = rmTune.casio.lines.map(l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0));
assert.deepEqual(rmLineSums, [4, 4, 4, 4, 3.5, 4, 3.5, 4, 4]);
assert.equal(rmLineSums.reduce((a, b) => a + b, 0), 35);

// He's A Pirate: onnikoivisto Easy Piano arrangement (MuseScore scores/3992921,
// D minor, 6/8, bpm 190, 86 written bars played linearly / 258 beats).
// Range A3-B5: bars 6, 10, 14 A3 pickups fold up +12 to A4 on Gigglescape.
const hpTune = api.TUNES.find(x => x.id === "hesapirate");
assert.equal(hpTune.bpm, 190);
assert.deepEqual(hpTune.meter, [6, 8]);
assert.equal(hpTune.casio.startKey, 9);
assert.equal(hpTune.casio.lines.length, 86);
assert.ok(!hpTune.casio.twoHands, "hesapirate must not have twoHands data");
assert.ok(hpTune.source && hpTune.source.includes("onnikoivisto") && hpTune.source.includes("3992921"),
  "hesapirate source must attribute onnikoivisto MuseScore 3992921");
assert.equal(hpTune.casio.lines[0][0], "D4:1 D4:0.5 D4:1 D4:0.5");
assert.equal(hpTune.casio.lines[0][1], "He's a pi-rate");
assert.ok(hpTune.casio.lines.slice(1).every(l => l[1] === ""), "hesapirate lines 2-86 must have empty lyrics");
assert.equal(hpTune.casio.lines[40][0], "A4:3");
assert.equal(hpTune.casio.lines[44][0], "C#4:1.5 R:0.5 F4:0.5 G4:0.5");
assert.equal(hpTune.casio.lines[60][0], "D4:2 D5:0.5 E5:0.5");
assert.equal(hpTune.casio.lines[85][0], "D4:3");
const hpSeq = api.buildSequence(hpTune.casio, "casio");
assert.equal(hpSeq.reduce((s, e) => s + e.beats, 0), 258);
const hp = gigTokens("hesapirate");
assert.deepEqual(hp.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["D","D","D","D"]);
assert.deepEqual(hp.slice(0, 4).map(n => n.beats), [1,0.5,1,0.5]);
assert.equal(hp[0].key, 2, "He's A Pirate Gigglescape must start on D4 (key 2)");
assert.ok(api.generateGigVariant(hpTune).start.includes("below the board's lowest C"),
  "He's A Pirate Gigglescape start must note low-note folding");

// How Far I'll Go: Betacustic beginner sheet (Musicnotes MN0222533,
// F major, 4/4, q=70), full page-1 preview (10 bars): syncopated
// sixteenth figures; rests folded into the preceding holds (the
// bar-1 F takes the sixteenth rest, bar-5 C the eighth rest).
const hf = gigTokens("howfarillgo");
const hfAll = gigAllTokens("howfarillgo");
assert.deepEqual(hf.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["F","C","F"]);
assert.deepEqual(hf.slice(0, 3).map(n => n.beats), [1,0.5,0.5]);
assert.equal(hfAll[3].kind, "rest");
assert.equal(hfAll[3].beats, 0.25);

// We Don't Talk About Bruno: Betacustic beginner sheet (Musicnotes
// MN0248513, C minor, 4/4, q=104), page-1 preview bars 1-10 (Pepa's
// verse): title figure over low A3, tied notes split across lines,
// rests folded into holds. Range F3-Bb4 sits under the Gigglescape
// board, so gig plays +12 (Eb written D# there, Bb written A#).
const br = gigTokens("wedonttalkaboutbruno");
assert.deepEqual(br.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["D#","A","D#"]);
assert.deepEqual(br.slice(0, 3).map(n => n.beats), [0.5,0.5,0.5]);

// A Whole New World: thedawn41182 / arr. Dawn Cunningham (MuseScore
// scores/7426313, D major -> F major at w29, 4/4, q = 80, 67 played bars
// expanding 1st ending w7-w8 -> 2nd ending w9..w61 = 260.5 beats).
// Parallel-figure resolutions on w8/w14 (D16) and w21 (D17); six short
// phrase-ending bars (idx 27, 46, 53 at 2.5; 56, 57, 64 at 3.0) encoded
// as read so tune is NEEDS_SOURCE_CHECK and carries RHYTHM_CHECK_PENDING chip.
assert.ok(api.RHYTHM_CHECK_PENDING.has("awholenewworld"), "awholenewworld must carry RHYTHM_CHECK_PENDING chip");
const wnTune = api.TUNES.find(x => x.id === "awholenewworld");
assert.equal(wnTune.bpm, 80);
assert.deepEqual(wnTune.meter, [4, 4]);
assert.ok(!wnTune.barMeters, "awholenewworld must not use barMeters (NEEDS_SOURCE_CHECK)");
assert.equal(wnTune.casio.startKey, 15);
assert.equal(wnTune.casio.lines.length, 67);
assert.ok(wnTune.source && wnTune.source.includes("thedawn41182") && wnTune.source.includes("7426313"),
  "awholenewworld source must attribute thedawn41182 MuseScore 7426313");
assert.deepEqual(
  wnTune.casio.lines.slice(0, 6).map(l => l[0]),
  wnTune.casio.lines.slice(8, 14).map(l => l[0]),
  "bars 1-6 repeat must expand identically in lines 0..5 and 8..13"
);
assert.equal(wnTune.casio.lines[7][0], "D5:1.5 B4:0.5 A4:0.5 D5:1.5");
assert.equal(wnTune.casio.lines[19][0], "D5:1.5 B4:0.5 A4:0.5 D5:1.5");
assert.equal(wnTune.casio.lines[26][0], "A4:1 B4:0.5 C#5:0.5 D5:1.5 E5:0.5");
assert.ok(wnTune.casio.lines[38][0].startsWith("F#5:1.5 "), "bar 33 must keep confirmed F#5");
const wnSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const idx of [27, 46, 53]) assert.ok(Math.abs(wnSum(wnTune.casio.lines[idx]) - 2.5) < 1e-4, `idx ${idx} must sum to 2.5`);
for (const idx of [56, 57, 64]) assert.equal(wnSum(wnTune.casio.lines[idx]), 3, `idx ${idx} must sum to 3.0`);
const wnSeq = api.buildSequence(wnTune.casio, "casio");
assert.ok(Math.abs(wnSeq.reduce((s, e) => s + e.beats, 0) - 260.5) < 1e-9, "awholenewworld must total 260.5 beats");
const wn = gigTokens("awholenewworld");
assert.deepEqual(wn.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["C#","B","D"]);
assert.deepEqual(wn.slice(0, 3).map(n => n.beats), [1,0.5,0.5]);

// A Thousand Years: pat_at (MuseScore scores/2782296, Bb major, 6/8 at
// 3 quarter-beats/bar, dotted-q = 50 -> bpm 75, 105 played bars expanding
// 50-57 repeat and trimming silent outro 98-107 = 318.75 beats).
// Parallel fixes on w25/w27 (D25) and w54 x2 (D26); six barMeters entries
// for as-read w19/w29/w45/w55x2/w63 plus as-read 3.5-beat w87/w95 keep it
// in NEEDS_SOURCE_CHECK (D27) with RHYTHM_CHECK_PENDING chip.
assert.ok(api.RHYTHM_CHECK_PENDING.has("athousandyears"), "athousandyears must carry RHYTHM_CHECK_PENDING chip");
const atyTune = api.TUNES.find(x => x.id === "athousandyears");
assert.equal(atyTune.bpm, 75);
assert.deepEqual(atyTune.meter, [6, 8]);
assert.deepEqual(atyTune.barMeters, { 18: 3.5, 28: 3.5, 44: 3.5, 54: 3.5, 62: 3.5, 70: 3.25 });
assert.equal(atyTune.casio.startKey, 16);
assert.equal(atyTune.casio.lines.length, 105);
assert.ok(atyTune.source && atyTune.source.includes("pat_at") && atyTune.source.includes("2782296"),
  "athousandyears source must attribute pat_at MuseScore 2782296");
assert.deepEqual(
  atyTune.casio.lines.slice(49, 57).map(l => l[0]),
  atyTune.casio.lines.slice(57, 65).map(l => l[0]),
  "bars 50-57 repeat must expand identically in lines 49..56 and 57..64"
);
assert.equal(atyTune.casio.lines[24][0], atyTune.casio.lines[49][0]);
assert.equal(atyTune.casio.lines[26][0], atyTune.casio.lines[49][0]);
assert.equal(atyTune.casio.lines[53][0], atyTune.casio.lines[69][0]);
assert.equal(atyTune.casio.lines[61][0], atyTune.casio.lines[69][0]);
assert.equal(atyTune.casio.lines[94][0], "G4:1 R:0.5 Bb4:0.5 C5:0.5 Bb4:0.25 Bb4:0.5 C5:0.25");
assert.equal(atyTune.casio.lines[102][0], atyTune.casio.lines[94][0]);
const atySum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(atyTune.barMeters)) {
  assert.equal(atySum(atyTune.casio.lines[Number(idx)]), expected, `barMeters[${idx}] sum mismatch`);
}
const atySeq = api.buildSequence(atyTune.casio, "casio");
assert.ok(Math.abs(atySeq.reduce((s, e) => s + e.beats, 0) - 318.75) < 1e-9, "athousandyears must total 318.75 beats");
const aty = gigTokens("athousandyears");
assert.deepEqual(aty.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["D","D","D","C"]);
assert.deepEqual(aty.slice(0, 4).map(n => n.beats), [1.5,1.5,1.5,1.5]);

// Perfect: Betacustic beginner sheet (Musicnotes MN0231886,
// G major, 12/8, dotted-quarter = 54, so bpm 81 in quarter beats),
// page-1 preview (pickup + 7 bars): dotted-half holds answered by
// beamed eighth-note figures; rests folded into the preceding hold
// where the hold stays within 4 beats (bars 3, 4 and 6), omitted
// where folding would break the cap (bars 1, 2 and 5).
const pf = gigTokens("perfect");
assert.deepEqual(pf.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["D","E","G","G"]);
assert.deepEqual(pf.slice(0, 4).map(n => n.beats), [0.5,0.5,0.5,3]);

// A Million Dreams: the main tutorial's sheet link leads to an
// Easy grand-staff edition (MN0201058, no note names, mostly intro
// on page 1), so this uses the SLOW twin's Beginner Notes edition
// (Musicnotes MN0217678, G major, 4/4, q = 120), page-1 preview:
// the singing enters at bar 5 (B B C, then D C B C twice); the
// eighth rests after the D notes are folded into their holds.
const md = gigTokens("amilliondreams");
const mdAll = gigAllTokens("amilliondreams");
assert.deepEqual(md.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["B","B","C"]);
assert.deepEqual(md.slice(0, 5).map(n => n.beats), [0.5,1,1,1,0.5]);
assert.equal(mdAll[4].kind, "rest");
assert.equal(mdAll[4].beats, 0.5);

// I See The Light: Victoria Epton MuseScore arrangement (scores/6125800,
// C major, 4/4, q = 84, 81 written bars expanding 31-40 repeat = 91 played
// bars = 364 beats). Bars 51/53 (idx 60/62) and 54-60 (idx 63-69) follow
// the pixel deciding reads; range A3-A6 (WIDE_SPAN) folds onto C4-C6 on Gigglescape.
const islTune = api.TUNES.find(x => x.id === "iseethelight");
assert.equal(islTune.bpm, 84);
assert.deepEqual(islTune.meter, [4, 4]);
assert.ok(!islTune.barMeters, "iseethelight must not have barMeters");
assert.equal(islTune.casio.startKey, 12);
assert.equal(islTune.casio.lines.length, 91);
assert.ok(islTune.source && islTune.source.includes("Victoria Epton") && islTune.source.includes("6125800"),
  "iseethelight source must attribute Victoria Epton MuseScore 6125800");
assert.deepEqual(
  islTune.casio.lines.slice(30, 40).map(l => l[0]),
  islTune.casio.lines.slice(40, 50).map(l => l[0]),
  "bars 31-40 repeat must expand identically in lines 30..39 and 40..49"
);
assert.ok(islTune.casio.lines[13][0].endsWith("E4:1~"), "bar 14 must end with tied E4:1~");
assert.ok(islTune.casio.lines[14][0].startsWith("E4:1 "), "bar 15 must open with E4:1");
assert.equal(islTune.casio.lines[53][0], "A5:0.5 B5:0.5 C6:0.5 D6:0.5 E6:0.5 F6:0.5 G6:0.5 A6:0.5");
assert.equal(islTune.casio.lines[60][0], "D5:4");
assert.equal(islTune.casio.lines[62][0], "D5:0.5 E5:0.5 D5:0.5 B4:0.5 R:1 G4:1");
assert.equal(islTune.casio.lines[64][0], "D5:0.5 E5:0.5 D5:0.5 B4:0.5 C5:2");
assert.equal(islTune.casio.lines[68][0], "G5:3 A5:0.5 B5:0.5");
const islSeq = api.buildSequence(islTune.casio, "casio");
assert.equal(islSeq.reduce((s, e) => s + e.beats, 0), 364);
assert.equal(islSeq.find(e => e.lineIdx === 14).tiedContinuation, true, "bar 14->15 E4 tie must continue");
const isl = gigTokens("iseethelight");
assert.deepEqual(isl.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G","F","E"]);
assert.deepEqual(isl.slice(0, 3).map(n => n.beats), [1,1,2]);
assert.equal(isl[0].key, 5, "I See The Light Gigglescape must start on G4 (key 5)");
assert.ok(api.generateGigVariant(islTune).start.includes("outside the board's C4-C6 range"),
  "I See The Light Gigglescape start must note bidirectional octave folding");

// Hallelujah: thedawn41182 / arr. AmberDawn (MuseScore scores/7426931,
// F major -> G major at w32, 6/8 at 3 quarter-beats/bar, bpm 120, 97 played
// bars expanding 1-28 repeat and skipping non-existent w33/w53/w61 = 290 beats).
// Written bar 58 (idx 83) resolved via parallel figure D5:1.5 D5:1.5~ (D12);
// written bar 66 (idx 90) kept as read at 2.0 beats via barMeters { 90: 2 }.
const hjTune = api.TUNES.find(x => x.id === "hallelujah");
assert.equal(hjTune.bpm, 120);
assert.deepEqual(hjTune.meter, [6, 8]);
assert.ok(!hjTune.pickup, "hallelujah must not have pickup");
assert.deepEqual(hjTune.barMeters, { 90: 2 });
assert.equal(hjTune.casio.startKey, 12);
assert.equal(hjTune.casio.lines.length, 97);
assert.ok(hjTune.source && hjTune.source.includes("thedawn41182") && hjTune.source.includes("7426931"),
  "hallelujah source must attribute thedawn41182 MuseScore 7426931");
assert.deepEqual(
  hjTune.casio.lines.slice(0, 28).map(l => l[0]),
  hjTune.casio.lines.slice(28, 56).map(l => l[0]),
  "bars 1-28 repeat must expand identically in lines 0..27 and 28..55"
);
assert.equal(hjTune.casio.lines[79][0], "E5:1~ R:0.5 E5:1 C5:0.5");
assert.equal(hjTune.casio.lines[83][0], "D5:1.5 D5:1.5~");
assert.equal(hjTune.casio.lines[90][0], "D5:1 R:0.5 D5:0.5");
assert.equal(hjTune.casio.lines[96][0], "R:3");
const hjSeq = api.buildSequence(hjTune.casio, "casio");
assert.equal(hjSeq.reduce((s, e) => s + e.beats, 0), 290);
const hj = gigTokens("hallelujah");
assert.deepEqual(hj.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G","E","G"]);
assert.deepEqual(hj.slice(0, 3).map(n => n.beats), [3,3,3]);
assert.equal(hj[0].key, 5, "Hallelujah Gigglescape must start on G4 (key 5)");
assert.ok(!api.generateGigVariant(hjTune).start.includes("fold"),
  "Hallelujah D4-E5 fits on Gigglescape without octave folding");

// All Is Found: beritbenningh MuseScore arrangement (scores/39325127,
// C major / A minor -> Ab major at bar 27, 4/4, q = 70, 35 played bars
// through-composed = 139.5 beats). Bar 33 (idx 32) sums to 3.5 as printed
// (undotted Ab4:1 per pixel dot-scan micro-read) via barMeters { 32: 3.5 }.
// Range Bb3-G5: WIDE_SPAN folds Bb3 up +12 on Gigglescape.
const afTune = api.TUNES.find(x => x.id === "allisfound");
assert.equal(afTune.bpm, 70);
assert.deepEqual(afTune.meter, [4, 4]);
assert.ok(!afTune.pickup, "allisfound must not have pickup");
assert.deepEqual(afTune.barMeters, { 32: 3.5 });
assert.equal(afTune.casio.startKey, 14);
assert.equal(afTune.casio.lines.length, 35);
assert.ok(afTune.source && afTune.source.includes("beritbenningh") && afTune.source.includes("39325127"),
  "allisfound source must attribute beritbenningh MuseScore 39325127");
assert.equal(afTune.casio.lines[0][0], "R:1 B4:0.25 C5:0.25 B4:0.5 A4:2");
assert.equal(afTune.casio.lines[16][0], "C5:4~");
assert.equal(afTune.casio.lines[17][0], "C5:3 G4:1");
assert.equal(afTune.casio.lines[26][0], "C5:0.5 F4:0.5~ F4:2 Ab4:0.5 F4:0.5");
assert.equal(afTune.casio.lines[32][0], "Ab4:1 C4:0.25 Bb3:0.25~ Bb3:2");
assert.equal(afTune.casio.lines[33][0], "R:1 Db4:0.25 C4:0.25 C4:0.5~ C4:2~");
assert.equal(afTune.casio.lines[34][0], "C4:4");
const afSeq = api.buildSequence(afTune.casio, "casio");
assert.equal(afSeq.reduce((s, e) => s + e.beats, 0), 139.5);
const af = gigTokens("allisfound");
assert.deepEqual(af.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["B","C","B"]);
assert.deepEqual(af.slice(0, 3).map(n => n.beats), [0.25,0.25,0.5]);
assert.equal(af[0].key, 7, "All Is Found Gigglescape must start on B4 (key 7)");
assert.ok(api.generateGigVariant(afTune).start.includes("below the board's lowest C"),
  "All Is Found Gigglescape start must note low-note folding");

// Somewhere Over The Rainbow: MashMasterMurph MuseScore arrangement
// (scores/6500844, C major, 4/4, q = 70), 17 written bars expanded to
// 32-bar AABA form (1-8, 1-7, 9, 10-17, 1-8 via D.C. al Fine) = 128 beats.
// Range A3-F5: A3 and B3 fold up +12 on Gigglescape.
const rbTune = api.TUNES.find(x => x.id === "overtherainbow");
assert.equal(rbTune.bpm, 70);
assert.deepEqual(rbTune.meter, [4, 4]);
assert.equal(rbTune.casio.startKey, 8);
assert.equal(rbTune.casio.lines.length, 32);
assert.ok(rbTune.source && rbTune.source.includes("MashMasterMurph") && rbTune.source.includes("6500844"),
  "overtherainbow source must attribute MashMasterMurph MuseScore 6500844");
assert.equal(rbTune.casio.lines[0][0], "C4:2 C5:2");
assert.equal(rbTune.casio.lines[1][0], "B4:1 G4:0.5 A4:0.5 B4:1 C5:1");
assert.equal(rbTune.casio.lines[4][0], "A3:2 F5:2");
assert.equal(rbTune.casio.lines[15][0], "B4:3 C5:1");
assert.equal(rbTune.casio.lines[19][0], "R:2 R:1 G4:1");
assert.equal(rbTune.casio.lines[21][0], "F#4:0.5 A4:0.5 G4:0.5 A4:0.5 G4:0.5 A4:0.5 G4:0.5 A4:0.5");
const rbSeq = api.buildSequence(rbTune.casio, "casio");
assert.equal(rbSeq.reduce((s, e) => s + e.beats, 0), 128);
const rb = gigTokens("overtherainbow");
assert.deepEqual(rb.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["C","C","B"]);
assert.deepEqual(rb.slice(0, 3).map(n => n.beats), [2,2,1]);
assert.equal(rb[0].key, 1, "Over The Rainbow Gigglescape must start on C4 (key 1)");
assert.ok(api.generateGigVariant(rbTune).start.includes("below the board's lowest C"),
  "Over The Rainbow Gigglescape start must note low-note folding");

// Shallow: Betacustic beginner sheet (Musicnotes MN0232318,
// E minor, 4/4, q = 96), page-1 preview (15 bars). Quarter rests
// open bars 1, 3, 5, 7 and are omitted at line starts; the B of
// bars 1-2 is an eighth tied to a half note (2.5) with the bar-2
// half rest folded up to the 4 cap. Bars 4 and 8 settle by bar
// arithmetic as C eighth, B quarter, A eighth tied to A half
// (2.5); several heads print hollow-looking. Bar 12's tied A pair
// merges (0.5 + 0.5) and its last G eighth ties into bar 13's G
// half, giving G 2.5 inside line 9.
const sh = gigTokens("shallow");
assert.deepEqual(sh.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["C","D","D"]);
assert.deepEqual(sh.slice(0, 3).map(n => n.beats), [0.5,0.5,0.5]);

// Sweden (Minecraft): Betacustic beginner sheet (Musicnotes
// MN0236864, B minor / D major, 4/4, q = 44), page-1 preview
// (12 bars). Bars 1-6 are half-note pairs: the low note climbs
// G3 A3 B3 C#4, falls back to B3, C#4, each answered by D4.
// Bars 7-12 settle by beams and bar arithmetic: dotted quarters
// of 1.5 and sixteenth pairs of 0.25; bar 7's low B is a quarter
// (the bar only totals 4 that way). The gig board re-voices the
// low strain an octave up and keeps the high sparkles as written.
const swedenN = gigTokens("sweden");
assert.deepEqual(swedenN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "D", "A"]);
assert.deepEqual(swedenN.slice(0, 3).map(n => n.beats), [2, 2, 2]);

// Coffin Dance (Astronomia): RixiFR MuseScore arrangement (scores/6226433,
// Bb major / G minor, 4/4, q = 120, 49 written bars expanded sectionally per
// D34a: 1-16 x2 + 17-32 x2 + 33-49 = 81 played bars = 324 beats).
// Range F4-Bb5 fits on Gigglescape without octave folding.
const cdTune = api.TUNES.find(x => x.id === "coffindance");
assert.equal(cdTune.bpm, 120);
assert.deepEqual(cdTune.meter, [4, 4]);
assert.ok(!cdTune.barMeters, "coffindance must not have barMeters");
assert.equal(cdTune.casio.startKey, 12);
assert.equal(cdTune.casio.lines.length, 81);
assert.ok(cdTune.casio.lines.every(l => l[1] === ""), "coffindance must be instrumental");
assert.ok(cdTune.source && cdTune.source.includes("RixiFR") && cdTune.source.includes("6226433"),
  "coffindance source must attribute RixiFR MuseScore 6226433");
assert.deepEqual(
  cdTune.casio.lines.slice(0, 16).map(l => l[0]),
  cdTune.casio.lines.slice(16, 32).map(l => l[0]),
  "bars 1-16 sectional repeat must expand identically in lines 0..15 and 16..31"
);
assert.deepEqual(
  cdTune.casio.lines.slice(32, 48).map(l => l[0]),
  cdTune.casio.lines.slice(48, 64).map(l => l[0]),
  "bars 17-32 sectional repeat must expand identically in lines 32..47 and 48..63"
);
assert.equal(cdTune.casio.lines[77][0], "C5:0.5 C5:0.5 C5:0.5 C5:0.5 Eb5:0.5 Eb5:0.5 Eb5:0.5 Eb5:0.5");
assert.equal(cdTune.casio.lines[80][0], "G4:4");
const cdSeq = api.buildSequence(cdTune.casio, "casio");
assert.equal(cdSeq.reduce((s, e) => s + e.beats, 0), 324);
const coffindanceN = gigTokens("coffindance");
assert.deepEqual(coffindanceN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "F", "D#"]);
assert.deepEqual(coffindanceN.slice(0, 3).map(n => n.beats), [1, 0.5, 0.5]);
assert.equal(coffindanceN[0].key, 5, "Coffin Dance Gigglescape must start on G4 (key 5)");
assert.ok(!api.generateGigVariant(cdTune).start.includes("fold"),
  "Coffin Dance F4-Bb5 fits on Gigglescape without octave folding");

// The Gummy Bear Song: Betacustic beginner sheet (Musicnotes
// MN0228066, A minor, 4/4, q = 89), page-1 preview (pickup bar
// plus 8 bars, lettered heads). The signature figure is a beamed
// eighth pair, a quarter tied to an eighth (1.5), then three
// eighths; the C bars answer with quarter + tied eighths. Every
// full bar totals 4 by beams, ties and arithmetic.
const gummybearN = gigTokens("gummybear");
assert.deepEqual(gummybearN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "A", "A"]);
assert.deepEqual(gummybearN.slice(0, 3).map(n => n.beats), [0.5, 0.5, 0.5]);

// Five Nights at Freddy's (The Living Tombstone): Betacustic
// beginner sheet (Musicnotes MN0240717, A minor, 4/4, q = 100),
// page-1 preview (10 bars, lettered heads). The top strain is
// built on dotted-eighth + sixteenth pairs with half-note phrase
// ends; bars 5-10 are eighth-note arpeggio runs with an
// eighth + two-sixteenths tail figure. Bar 4 ends on G# (the
// leading tone). Every bar totals 4 by beams, dots and ties.
const fnafN = gigTokens("fnaf");
assert.deepEqual(fnafN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "A", "G"]);
assert.deepEqual(fnafN.slice(0, 3).map(n => n.beats), [1, 0.75, 0.25]);

// Gravity Falls Theme: Beigehere MuseScore Easy Version (scores/2284946,
// D minor / F major, 4/4, q = 165, 19 played bars = written bars 5-23 with
// the 4 silent intro bars trimmed = 76 beats). Bar 15 (written 19) takes
// the top voice Bb4 of the Bb/G dyad; range E4-C#5 fits natively on Gigglescape.
const gfTune = api.TUNES.find(x => x.id === "gravityfalls");
assert.equal(gfTune.bpm, 165);
assert.deepEqual(gfTune.meter, [4, 4]);
assert.ok(!gfTune.pickup, "gravityfalls must not have pickup");
assert.ok(!gfTune.barMeters, "gravityfalls must not have barMeters");
assert.equal(gfTune.casio.startKey, 11);
assert.equal(gfTune.casio.lines.length, 19);
assert.ok(gfTune.casio.lines.every(l => l[1] === ""), "gravityfalls must be instrumental");
assert.ok(gfTune.source && gfTune.source.includes("Beigehere") && gfTune.source.includes("2284946"),
  "gravityfalls source must attribute Beigehere MuseScore 2284946");
assert.equal(gfTune.casio.lines[0][0], "F4:3 A4:1");
assert.equal(gfTune.casio.lines[2][0], "Bb4:1.5 A4:1.5 C5:1");
assert.equal(gfTune.casio.lines[8][0], "R:1 E4:1 E4:1 E4:1");
assert.equal(gfTune.casio.lines[12][0], "A4:2 C#5:2");
assert.equal(gfTune.casio.lines[13][0], "C5:0.5 Bb4:0.5 C5:0.5 Bb4:0.5 A4:0.5 C#5:0.5 Bb4:0.5 A4:0.5");
assert.equal(gfTune.casio.lines[14][0], "Bb4:1 R:1 Bb4:1 R:1");
assert.equal(gfTune.casio.lines[15][0], "R:0.5 C#5:0.5 A4:1 C#5:1 A4:1");
assert.equal(gfTune.casio.lines[18][0], "R:0.5 A4:0.5 C5:0.5 A4:0.5 C5:2");
const gfSeq = api.buildSequence(gfTune.casio, "casio");
assert.equal(gfSeq.reduce((s, e) => s + e.beats, 0), 76);
const gravityfallsN = gigTokens("gravityfalls");
assert.deepEqual(gravityfallsN.slice(0, 6).map(n => n.pitch.replace(/[+-]/g, "")), ["F", "A", "A", "A#", "A", "C"]);
assert.deepEqual(gravityfallsN.slice(0, 6).map(n => n.beats), [3, 1, 4, 1.5, 1.5, 1]);
assert.equal(gravityfallsN[0].key, 4, "Gravity Falls Gigglescape must start on F4 (key 4)");
assert.ok(!api.generateGigVariant(gfTune).start.includes("fold"),
  "Gravity Falls E4-C#5 fits on Gigglescape without octave folding");
assert.deepEqual(casioTokens("gravityfalls").slice(0, 6).map(n => n.pitch), ["F4", "A4", "A4", "Bb4", "A4", "C5"]);

// Silent Night: Betacustic beginner sheet (Musicnotes
// MN0245145, C major, 3/4, q = 80), page-1 preview (12 bars,
// lettered heads, lyrics printed). The opening figure is a
// dotted quarter + eighth + quarter; phrase ends are dotted
// halves. Bars 5, 7 and 9 pair a half note with a quarter
// (hollow head, then filled head, in all three bars).
const silentnightN = gigTokens("silentnight");
assert.deepEqual(silentnightN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "E", "G"]);
assert.deepEqual(silentnightN.slice(0, 3).map(n => n.beats), [1.5, 0.5, 1]);

// Miraculous Ladybug Theme: Allie Lovee MuseScore arrangement (scores/8976653,
// C major, 4/4, q = 125 from printed eighth = 250, 60 written bars expanded
// per D34b: 1-8 x2 + 9-55 x2 trimming silent trailing bars 56-60 = 110 played
// bars = 440 beats). Range C4-E5 fits on Gigglescape without octave folding.
const mirTune = api.TUNES.find(x => x.id === "miraculous");
assert.equal(mirTune.bpm, 125);
assert.deepEqual(mirTune.meter, [4, 4]);
assert.ok(!mirTune.barMeters, "miraculous must not have barMeters");
assert.equal(mirTune.casio.startKey, 13);
assert.equal(mirTune.casio.lines.length, 110);
assert.ok(mirTune.source && mirTune.source.includes("Allie Lovee") && mirTune.source.includes("8976653"),
  "miraculous source must attribute Allie Lovee MuseScore 8976653");
assert.deepEqual(
  mirTune.casio.lines.slice(0, 8).map(l => l[0]),
  mirTune.casio.lines.slice(8, 16).map(l => l[0]),
  "bars 1-8 repeat must expand identically in lines 0..7 and 8..15"
);
assert.deepEqual(
  mirTune.casio.lines.slice(16, 63).map(l => l[0]),
  mirTune.casio.lines.slice(63, 110).map(l => l[0]),
  "bars 9-55 repeat must expand identically in lines 16..62 and 63..109"
);
assert.equal(mirTune.casio.lines[0][0], "A4:4~");
assert.equal(mirTune.casio.lines[23][0], "C4:3 C4:1~");
assert.equal(mirTune.casio.lines[61][0], "D5:1 E5:3");
assert.equal(mirTune.casio.lines[62][0], "R:4");
assert.equal(mirTune.casio.lines[109][0], "R:4");
const mirSeq = api.buildSequence(mirTune.casio, "casio");
assert.equal(mirSeq.reduce((s, e) => s + e.beats, 0), 440);
const miraculousN = gigTokens("miraculous");
assert.deepEqual(miraculousN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "A", "B"]);
assert.deepEqual(miraculousN.slice(0, 3).map(n => n.beats), [4, 4, 4]);
assert.equal(miraculousN[0].key, 6, "Miraculous Gigglescape must start on A4 (key 6)");
assert.ok(!api.generateGigVariant(mirTune).start.includes("fold"),
  "Miraculous C4-E5 fits on Gigglescape without octave folding");

// Happy Birthday To You: Betacustic beginner sheet
// (Musicnotes MN0212901, F major, 3/4, no tempo printed -
// bpm 100 chosen as a comfortable singing speed), page-1
// preview (pickup + 11 bars, lettered heads). Each phrase
// opens with two beamed eighth-note C4 pickups; the long
// phrase notes (E4, F4) are half notes, not dotted halves,
// because the pickup pair shares their bar - every bar
// totals 3. The B in bar 7 is flat from the key signature.
const happybirthdayN = gigTokens("happybirthday");
assert.deepEqual(happybirthdayN.slice(0, 2).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "C"]);
assert.deepEqual(happybirthdayN.slice(0, 2).map(n => n.beats), [0.5, 0.5]);


// All Of Me: Betacustic beginner sheet (Musicnotes MN0235831,
// E minor, 4/4, q=120), page-1 preview (12 bars, lettered heads).
// Bars 1-4 share one figure: dotted quarter, eighth, quarter
// rest, quarter - the rests are dropped here (the app has no
// rests), so each of those lines totals 3 beats of notes.
// Bar 5 opens with a half rest (also dropped), bar 9's quarter
// rest likewise. Values rest on flags, dots and bar arithmetic;
// head fill is not trusted.
const allofmeN = gigTokens("allofme");
assert.deepEqual(allofmeN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["B", "A", "B"]);
assert.deepEqual(allofmeN.slice(0, 3).map(n => n.beats), [1.5, 0.5, 1]);


// Die With A Smile: stect MuseScore lead sheet (scores/20279584,
// A major / F# minor, 6/8 at 3 quarter-beats/bar, dotted-q = 52 so bpm 78,
// 107 through-composed bars per D31 = 320.5 beats). Bar 38 (idx 37) is 2.5
// beats as engraved via barMeters { 37: 2.5 }; bars 39-42, 52, 95 follow
// pixel/browser deciding reads. Range B3-E6 (WIDE_SPAN) folds onto C4-C6 on Gigglescape.
const dwsTune = api.TUNES.find(x => x.id === "diewithasmile");
assert.equal(dwsTune.bpm, 78);
assert.deepEqual(dwsTune.meter, [6, 8]);
assert.deepEqual(dwsTune.barMeters, { 37: 2.5 });
assert.equal(dwsTune.casio.startKey, 15);
assert.equal(dwsTune.casio.lines.length, 107);
assert.ok(dwsTune.source && dwsTune.source.includes("stect") && dwsTune.source.includes("20279584"),
  "diewithasmile source must attribute stect MuseScore 20279584");
assert.equal(dwsTune.casio.lines[37][0], "R:0.5 E5:0.25 F5:0.25 A5:0.25 G5:0.25 F5:0.25 E5:0.25 F5:0.5");
assert.equal(dwsTune.casio.lines[38][0], "E5:0.25 B4:0.25 C#5:1~ C#5:1 R:0.5");
assert.equal(dwsTune.casio.lines[51][0], "B5:0.25 A5:0.25 B5:0.25 A5:0.25 B5:0.25 A5:0.25 B5:0.5 B5:0.5 B5:0.25 A5:0.25");
assert.equal(dwsTune.casio.lines[94][0], "E6:1.5~ E6:0.5 E6:0.5 D6:0.5");
assert.equal(dwsTune.casio.lines[97][0], "D#5:1.5 E5:0.5 D5:0.5 C#5:0.5");
assert.equal(dwsTune.casio.lines[106][0], "E5:3");
const dwsSeq = api.buildSequence(dwsTune.casio, "casio");
assert.ok(Math.abs(dwsSeq.reduce((s, e) => s + e.beats, 0) - 320.5) < 1e-9, "diewithasmile must total 320.5 beats");
const diewithasmileN = gigTokens("diewithasmile");
assert.deepEqual(diewithasmileN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["C#", "B", "E"]);
assert.deepEqual(diewithasmileN.slice(0, 3).map(n => n.beats), [0.5, 0.5, 1.5]);
assert.equal(diewithasmileN[0].key, 8, "Die With A Smile Gigglescape must start on C#5 (key 8)");
assert.ok(api.generateGigVariant(dwsTune).start.includes("outside the board's C4-C6 range"),
  "Die With A Smile Gigglescape start must note bidirectional octave folding");


// Fur Elise: Betacustic beginner sheet (Musicnotes MN0224232,
// A minor, 6/8, dotted-q = 46, so bpm 69), page-1 preview
// (pickup + 7 bars, lettered heads). The famous strain: the
// E-D# pickup, then bars of three beamed eighths under a
// dotted-quarter melody note. Bar 7's group is E4 C5 B4 -
// this arrangement does NOT repeat bar 3's E4 G#4 B4 figure
// (no sharp sign; the middle head measures on the C5 space).
const fureliseN = gigTokens("furelise");
assert.deepEqual(fureliseN.slice(0, 2).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "D#"]);
assert.deepEqual(fureliseN.slice(0, 2).map(n => n.beats), [0.5, 0.5]);


// Faded: Lisa Witt / Pianote free lead sheet (D minor / F major, 4/4
// with printed 2/4 bars 21 and 58, q=90, 78 played bars = 287 beats).
// 38 as-printed irregular bars carried in barMeters; marked
// NEEDS_SOURCE_CHECK (+ RHYTHM_CHECK_PENDING chip) per awholenewworld D18
// precedent after full reads falsified D13's single-irregular premise.
// Legacy twoHands dropped per D15 (EXPECTED_PILOT -1).
// Range A3-F5: WIDE_SPAN folds A3/Bb3 up +12 on Gigglescape.
assert.ok(api.RHYTHM_CHECK_PENDING.has("faded"), "faded must carry RHYTHM_CHECK_PENDING chip");
const fadedTune = api.TUNES.find(x => x.id === "faded");
assert.equal(fadedTune.bpm, 90);
assert.deepEqual(fadedTune.meter, [4, 4]);
assert.ok(!fadedTune.casio.twoHands, "faded twoHands must be removed (D15)");
assert.equal(fadedTune.casio.startKey, 13);
assert.equal(fadedTune.casio.lines.length, 78);
assert.ok(fadedTune.source && fadedTune.source.includes("Lisa Witt") && fadedTune.source.includes("pianote.com"),
  "faded source must attribute Lisa Witt / Pianote");
const expectedFadedBarMeters = { 4: 3, 5: 3.75, 6: 3.75, 11: 2.5, 17: 3.5, 18: 3.5, 20: 2.5, 22: 2.75, 24: 3.25, 25: 2, 27: 3.75, 28: 2.5, 29: 2, 30: 2.5, 32: 2.75, 33: 2, 34: 2, 35: 3, 36: 2.5, 38: 5.5, 43: 2.5, 44: 2, 46: 3, 49: 4.5, 54: 4.25, 55: 3.75, 57: 2, 60: 3.5, 61: 4.75, 64: 3.75, 65: 4.75, 66: 4.75, 67: 4.75, 68: 4.75, 69: 3.75, 70: 4.75, 72: 4.5, 77: 2 };
assert.equal(Object.keys(fadedTune.barMeters).length, 38);
assert.deepEqual(fadedTune.barMeters, expectedFadedBarMeters);
assert.equal(fadedTune.casio.lines[0][0], "A4:1 F4:1 A4:1 F4:1");
assert.equal(fadedTune.casio.lines[48][0], "R:2 R:0.5 F4:0.5 C5:0.5 C5:0.25 G4:0.25");
assert.equal(fadedTune.casio.lines[49][0], "A4:2 F4:0.25 C5:0.25 C5:0.5 A4:0.25 A4:0.25 F4:0.25 C5:0.25 C5:0.25 A4:0.25");
assert.equal(fadedTune.casio.lines[52][0], "A4:3 F4:1~");
assert.equal(fadedTune.casio.lines[53][0], "F4:2~ F4:0.25 G4:0.25 F4:0.25 F4:0.25 C5:0.25 A4:0.25 G4:0.25 F4:0.25");
assert.equal(fadedTune.casio.lines[73][0], "Bb4:3 R:0.5 E4:0.25 C4:0.25");
assert.equal(fadedTune.casio.lines[77][0], "C4:2");
const fadedSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(fadedTune.barMeters)) {
  assert.equal(fadedSum(fadedTune.casio.lines[Number(idx)]), expected, `faded barMeters[${idx}] sum mismatch`);
}
const fadedSeq = api.buildSequence(fadedTune.casio, "casio");
assert.equal(fadedSeq.reduce((s, e) => s + e.beats, 0), 287);
const fadedN = gigTokens("faded");
assert.deepEqual(fadedN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "F", "A", "F"]);
assert.deepEqual(fadedN.slice(0, 4).map(n => n.beats), [1, 1, 1, 1]);
assert.ok(api.generateGigVariant(fadedTune).start.includes("below the board's lowest C"),
  "Faded Gigglescape start must note low-register octave folding");


// Beautiful In White: Andrew888 MuseScore arrangement (scores/833771,
// C major bars 1-41 -> D major bars 42-65 -> A major bars 66-71, 4/4,
// q=120 in doubled values, 71 played bars = 284 beats). Inline
// accidentals F#5, G#5, C#5 and bar 55 F5 natural; lyrics omitted per D2.
// Range C4-A5 fits natively on Gigglescape without folding.
const biwTune = api.TUNES.find(x => x.id === "beautifulinwhite");
assert.equal(biwTune.bpm, 120);
assert.deepEqual(biwTune.meter, [4, 4]);
assert.ok(!biwTune.pickup, "beautifulinwhite must not have pickup");
assert.ok(!biwTune.barMeters, "beautifulinwhite must not have barMeters");
assert.equal(biwTune.casio.startKey, 17);
assert.equal(biwTune.casio.lines.length, 71);
assert.ok(biwTune.casio.lines.every(l => l[1] === ""), "beautifulinwhite must omit lyrics");
assert.ok(biwTune.source && biwTune.source.includes("Andrew888") && biwTune.source.includes("833771"),
  "beautifulinwhite source must attribute Andrew888 MuseScore 833771");
assert.equal(biwTune.casio.lines[0][0], "E5:2 D5:2");
assert.equal(biwTune.casio.lines[38][0], "R:1 D5:1 F#5:1 E5:1");
assert.equal(biwTune.casio.lines[41][0], "D5:1 E5:1 F#5:1.5 G5:0.5");
assert.equal(biwTune.casio.lines[42][0], "A5:1 G5:1 F#5:1 E5:1");
assert.equal(biwTune.casio.lines[47][0], "R:1 D5:0.5 E5:0.5 D5:1 E5:1");
assert.equal(biwTune.casio.lines[54][0], "R:1 D5:1 F5:1 E5:1");
assert.equal(biwTune.casio.lines[65][0], "G#5:1.5 E5:0.5 D5:2");
assert.equal(biwTune.casio.lines[69][0], "D5:1 E5:1 F#5:1.5 G#5:0.5");
assert.equal(biwTune.casio.lines[70][0], "C#5:4");
const biwSeq = api.buildSequence(biwTune.casio, "casio");
assert.equal(biwSeq.reduce((s, e) => s + e.beats, 0), 284);
const beautifulinwhiteN = gigTokens("beautifulinwhite");
assert.deepEqual(beautifulinwhiteN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "D", "E", "D"]);
assert.deepEqual(beautifulinwhiteN.slice(0, 4).map(n => n.beats), [2, 2, 2, 2]);
assert.equal(beautifulinwhiteN[0].key, 10, "Beautiful In White Gigglescape must start on E5 (key 10)");
assert.ok(!api.generateGigVariant(biwTune).start.includes("fold"),
  "Beautiful In White C4-A5 fits on Gigglescape without octave folding");


// Someone Like You: Betacustic beginner sheet (Musicnotes
// MN0236859, A major, 4/4, q=68), page-1 preview (11 bars,
// lettered heads below the staff). The rocking cell is a
// sixteenth + dotted eighth pair, then a dotted fall B-A;
// bar 5 closes with a quarter-note triplet (0.67 each) and
// bar 9 opens with an eighth triplet (0.33 each). Ties are
// merged into single holds (bar 4 C# pair = 1, bar 6 C# =
// 1.75, bar 8 A pair = 1). Quarter rests opening most bars
// are dropped. Gig plays +12 (the tune sits A3-F#4, below
// the gig board's home octave); pitch classes verified.
const someonelikeyouN = gigTokens("someonelikeyou");
assert.deepEqual(someonelikeyouN.slice(1, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "C#", "B", "A"]);
assert.deepEqual(someonelikeyouN.slice(1, 5).map(n => n.beats), [0.5, 1.5, 0.25, 0.75]);


// Wellerman: Piano Seeds STUDIO MuseScore arrangement (scores/9810385,
// A minor / C major, 4/4, q=188 in augmented values, 33 played bars =
// 130 beats). Bar 1 (idx 0) is a 2-beat pickup (R:1 A3:1) via barMeters
// { 0: 2 }. Range A3-A4 shifts up +12 on Gigglescape without folding.
const wmTune = api.TUNES.find(x => x.id === "wellerman");
assert.equal(wmTune.bpm, 188);
assert.deepEqual(wmTune.meter, [4, 4]);
assert.ok(!wmTune.pickup, "wellerman must not have pickup");
assert.deepEqual(wmTune.barMeters, { 0: 2 });
assert.equal(wmTune.casio.startKey, 6);
assert.equal(wmTune.casio.lines.length, 33);
assert.ok(wmTune.source && wmTune.source.includes("Piano Seeds STUDIO") && wmTune.source.includes("9810385"),
  "wellerman source must attribute Piano Seeds STUDIO MuseScore 9810385");
assert.equal(wmTune.casio.lines[0][0], "R:1 A3:1");
assert.equal(wmTune.casio.lines[8][0], "A3:4");
assert.equal(wmTune.casio.lines[9][0], "A4:2 A4:1.5 F4:0.5");
assert.equal(wmTune.casio.lines[17][0], "C4:1 C4:1 C4:1 E4:1");
assert.equal(wmTune.casio.lines[25][0], "A4:2 F4:1.5 G4:0.5");
assert.equal(wmTune.casio.lines[32][0], "A3:4");
const wmSeq = api.buildSequence(wmTune.casio, "casio");
assert.equal(wmSeq.reduce((s, e) => s + e.beats, 0), 130);
const wellermanN = gigTokens("wellerman");
assert.deepEqual(wellermanN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "A", "A", "A"]);
assert.deepEqual(wellermanN.slice(0, 4).map(n => n.beats), [1, 1, 0.5, 0.5]);
assert.equal(wellermanN[0].key, 6, "Wellerman Gigglescape must start on A4 (key 6)");
assert.ok(api.generateGigVariant(wmTune).start.includes("one octave up"),
  "Wellerman Gigglescape start must note octave shift up");


// Peppa Pig Theme: mianan MuseScore arrangement (scores/5400627,
// C major, 4/4, q=160, 13 played bars = written bars 3-15 with the 2
// silent intro bars trimmed = 52 beats). Bar 12 (written 14) takes the
// top voice G5 of the G5+D5 dyad; range G4-G5 sits natively on Gigglescape.
const ppgTune = api.TUNES.find(x => x.id === "peppapig");
assert.equal(ppgTune.bpm, 160);
assert.deepEqual(ppgTune.meter, [4, 4]);
assert.ok(!ppgTune.pickup, "peppapig must not have pickup");
assert.ok(!ppgTune.barMeters, "peppapig must not have barMeters");
assert.equal(ppgTune.casio.startKey, 19);
assert.equal(ppgTune.casio.lines.length, 13);
assert.ok(ppgTune.casio.lines.every(l => l[1] === ""), "peppapig must be instrumental");
assert.ok(ppgTune.source && ppgTune.source.includes("mianan") && ppgTune.source.includes("5400627"),
  "peppapig source must attribute mianan MuseScore 5400627");
assert.equal(ppgTune.casio.lines[0][0], "G5:1 E5:0.5 C5:0.5 G4:1 G4:1");
assert.equal(ppgTune.casio.lines[11][0], "G5:1 E5:0.5 C5:0.5 B4:1 G4:1");
assert.equal(ppgTune.casio.lines[12][0], "G4:0.5 B4:0.5 D5:0.5 G5:0.5 B4:2");
const ppgSeq = api.buildSequence(ppgTune.casio, "casio");
assert.equal(ppgSeq.reduce((s, e) => s + e.beats, 0), 52);
const peppapigN = gigTokens("peppapig");
assert.deepEqual(peppapigN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "E", "C", "G", "G"]);
assert.deepEqual(peppapigN.slice(0, 5).map(n => n.beats), [1, 0.5, 0.5, 1, 1]);
assert.equal(peppapigN[0].key, 12, "Peppa Pig Gigglescape must start on G5 (key 12)");
assert.ok(!api.generateGigVariant(ppgTune).start.includes("fold"),
  "Peppa Pig G4-G5 fits on Gigglescape without octave folding");


// Try Everything: Betacustic beginner sheet (Musicnotes
// MN0236868, C major, 4/4, q=116), page-1 preview (13 bars,
// lettered heads). The opening chant bars are four G
// quarters (hollow-looking heads; four halves would
// overflow the bar) against whole-note holds. Bar 8 runs
// C-C-D-C-E in eighths after a quarter E and an eighth
// rest (dropped); bar 9's E is a half note tied in from
// bar 8; bar 13 opens on a dotted quarter.
const tryeverythingN = gigTokens("tryeverything");
assert.deepEqual(tryeverythingN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "G", "G", "G"]);
assert.deepEqual(tryeverythingN.slice(0, 4).map(n => n.beats), [1, 1, 1, 1]);


// Count On Me: bn692834 MuseScore lead sheet (scores/9484915,
// C major, 4/4, q = 120, 69 written bars expanded per D33: 1 + 2-48 +
// 2-47, 49 + 50-65 + D.S. 25-45 + Coda 66-69 = 136 played bars = 544 beats).
// Bar 45 = A5:4~ (To Coda confirmed); bar 67 = F5:1 E5:0.5 E5:0.5 C5:1 C5:0.5~ E5:0.5.
// Range A4-A5 fits on Gigglescape without octave folding.
const comTune = api.TUNES.find(x => x.id === "countonme");
assert.equal(comTune.bpm, 120);
assert.deepEqual(comTune.meter, [4, 4]);
assert.ok(!comTune.barMeters, "countonme must not have barMeters");
assert.equal(comTune.casio.startKey, 17);
assert.equal(comTune.casio.lines.length, 136);
assert.ok(comTune.source && comTune.source.includes("bn692834") && comTune.source.includes("9484915"),
  "countonme source must attribute bn692834 MuseScore 9484915");
assert.deepEqual(
  comTune.casio.lines.slice(1, 47).map(l => l[0]),
  comTune.casio.lines.slice(48, 94).map(l => l[0]),
  "bars 2-47 repeat must expand identically in lines 1..46 and 48..93"
);
assert.deepEqual(
  comTune.casio.lines.slice(24, 45).map(l => l[0]),
  comTune.casio.lines.slice(111, 132).map(l => l[0]),
  "D.S. al Coda bars 25-45 must expand identically in lines 24..44 and 111..131"
);
assert.equal(comTune.casio.lines[47][0], "D5:3 C5:1");
assert.equal(comTune.casio.lines[94][0], "D5:3 E5:1");
assert.ok(comTune.casio.lines[43][0].endsWith("F5:0.5"), "bar 44 slur must not carry trailing ~");
assert.equal(comTune.casio.lines[44][0], "A5:4~");
assert.equal(comTune.casio.lines[91][0], "A5:4~");
assert.equal(comTune.casio.lines[131][0], "A5:4~");
assert.equal(comTune.casio.lines[132][0], "G5:2 R:1 C5:0.5 C5:0.5");
assert.equal(comTune.casio.lines[133][0], "F5:1 E5:0.5 E5:0.5 C5:1 C5:0.5~ E5:0.5");
assert.equal(comTune.casio.lines[134][0], "F5:0.5 E5:0.5 D5:0.5 D5:0.5 D5:0.5 E5:1.5");
assert.equal(comTune.casio.lines[135][0], "E5:1 D5:0.5 E5:0.5 D5:0.5 E5:1.5");
const comSeq = api.buildSequence(comTune.casio, "casio");
assert.equal(comSeq.reduce((s, e) => s + e.beats, 0), 544);
const countonmeN = gigTokens("countonme");
assert.deepEqual(countonmeN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "D", "E"]);
assert.deepEqual(countonmeN.slice(0, 3).map(n => n.beats), [0.5, 0.5, 0.5]);
assert.equal(countonmeN[0].key, 10, "Count On Me Gigglescape must start on E5 (key 10)");
assert.ok(!api.generateGigVariant(comTune).start.includes("fold"),
  "Count On Me A4-A5 fits on Gigglescape without octave folding");


// Dance Monkey: Betacustic beginner sheet (Musicnotes
// MN0236650, A minor, 4/4, q=98), page-1 preview (pickup +
// 11 bars, lettered heads, full-size preview). The strain is
// the signature riff: A-G rocking eighths with a held B4 in
// every other bar (rests dropped). Bar 9 ends on a
// sixteenth + dotted-eighth B pair (0.25 + 0.75), read from
// the sub-beam and the dot after the second head.
const dancemonkeyN = gigTokens("dancemonkey");
assert.deepEqual(dancemonkeyN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "G", "A", "G"]);
assert.deepEqual(dancemonkeyN.slice(0, 4).map(n => n.beats), [0.5, 0.5, 0.5, 0.5]);
assert.deepEqual(dancemonkeyN.slice(54, 56).map(n => n.beats), [0.25, 0.75]);


// Show Yourself: Betacustic beginner sheet (Musicnotes
// MN0232553, F major, 4/4, q=120), page-1 preview (18 bars,
// lettered heads). Six bars rock F4-C5-F5-C5 in quarters;
// bars 8, 12 and 16 squeeze quarter-note triplets (0.67)
// into the line, and bar 9 holds a dotted-half B-flat
// (written A# on the gig board). Rests in L4, L6, L8, L10,
// L12, L13, L14, L16, L17, L18 are restored, and cross-bar
// ties (~) split bar 13 F4:0.5~ -> bar 14 F4:2 and bar 17
// G4:0.5~ -> bar 18 G4:2 (2.5 sounding each).
assert.ok(!api.RHYTHM_CHECK_PENDING.has("showyourself"), "showyourself must be removed from RHYTHM_CHECK_PENDING");
const showyourselfN = gigTokens("showyourself");
assert.deepEqual(showyourselfN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["F", "C", "F", "C"]);
assert.deepEqual(showyourselfN.slice(29, 33).map(n => n.beats), [0.5, 0.67, 0.67, 0.67]);
const showyourselfTune = api.TUNES.find(t => t.id === "showyourself");
assert.equal(showyourselfTune.casio.lines[12][0], "Bb4:1 A4:0.5 A4:0.5 R:0.5 G4:1 F4:0.5~");
assert.equal(showyourselfTune.casio.lines[13][0], "F4:2 R:1 F4:0.5 C5:0.5");
assert.equal(showyourselfTune.casio.lines[16][0], "A4:1 A4:1 R:0.5 F4:0.5 A4:0.5 G4:0.5~");
assert.equal(showyourselfTune.casio.lines[17][0], "G4:2 R:1 F4:0.5 C5:0.5");
const showyourselfSeq = api.buildSequence(showyourselfTune.casio, "casio");
const syTieHeads = showyourselfSeq.filter(e => e.tied);
assert.equal(syTieHeads.length, 2);
assert.ok(syTieHeads.every(e => Math.abs(e.totalBeats - 2.5) < 1e-9), "both cross-bar ties must sound 2.5 beats");
assert.equal(showyourselfSeq.filter(e => e.tiedContinuation).length, 2);
const showyourselfLineSums = showyourselfTune.casio.lines.map(l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0));
assert.ok(showyourselfLineSums.every(s => Math.abs(s - 4) < 1e-4), `every showyourself line must sum to 4, got ${showyourselfLineSums}`);
assert.ok(Math.abs(showyourselfLineSums.reduce((a, b) => a + b, 0) - 72) < 1e-4, "showyourself total must equal 72");


// Rewrite The Stars: Betacustic beginner sheet (Musicnotes
// MN0223543, B-flat major, 4/4, q=110), page-1 preview
// (8 bars, lettered heads) - the edition linked from the
// regular tutorial; the SLOW twin links an Easy grand
// staff (MN0207225) instead. The strain is a three-eighth
// B-flat call (A# on the gig board) into C and D quarters;
// the D is tied over a whole-note bar, written as 1 + 4
// beats because a single token caps at 4. Bar 4 merges the
// tied B-flat (1.5) and the tied E-flat pair (0.5 + 2 = 2.5,
// D# low on the gig board).
const rewritethestarsN = gigTokens("rewritethestars");
assert.deepEqual(rewritethestarsN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["A#", "A#", "A#", "C", "D"]);
assert.deepEqual(rewritethestarsN.slice(0, 5).map(n => n.beats), [0.5, 0.5, 0.5, 1, 1]);
assert.equal(rewritethestarsN[4].tied, true);
assert.deepEqual(rewritethestarsN.slice(13, 17).map(n => n.beats), [0.5, 1, 0.5, 2.5]);


// Bohemian Rhapsody: Betacustic beginner sheet (Musicnotes
// MN0227086, B-flat major, q=60), page-1 preview (8 bars,
// lettered heads, mixed meters: bar 3 is 5/4). The opening
// rocks on B-flat (A# on the gig board) in eighths into
// quarters; bar 5 ties an eighth D into a dotted quarter
// (merged to a 2-beat hold); bar 6 ends on B-flat 3, which
// the gig board folds up an octave (pitch class checked).
// Rests are dropped.
const bohemianrhapsodyN = gigTokens("bohemianrhapsody");
assert.deepEqual(bohemianrhapsodyN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["A#", "A#", "A#", "A#", "A#"]);
assert.deepEqual(bohemianrhapsodyN.slice(0, 5).map(n => n.beats), [0.5, 0.5, 0.5, 1, 1]);
assert.deepEqual(bohemianrhapsodyN.slice(24, 29).map(n => n.beats), [0.5, 0.5, 0.5, 2, 0.5]);


// River Flows In You: Alexandra / Super Simple Piano Easy arrangement
// (Verovio player, G major, 4/4, q=76 "Freely, flowing", 47 played
// bars = 190 beats; fermata bars 2 and 4 sum to 5.0 via barMeters {1:5,3:5}).
// Chords reduced to top RH voice; lyrics omitted per D23.
// Range D4-D6: WIDE_SPAN folds D6 down -12 to D5 on Gigglescape.
assert.ok(!api.RHYTHM_CHECK_PENDING.has("riverflowsinyou"), "riverflowsinyou must be strict-validated (no chip)");
const rfyTune = api.TUNES.find(x => x.id === "riverflowsinyou");
assert.equal(rfyTune.bpm, 76);
assert.deepEqual(rfyTune.meter, [4, 4]);
assert.ok(!rfyTune.pickup, "riverflowsinyou must not have pickup");
assert.deepEqual(rfyTune.barMeters, { 1: 5, 3: 5 });
assert.equal(rfyTune.casio.startKey, 19);
assert.equal(rfyTune.casio.lines.length, 47);
assert.ok(rfyTune.casio.lines.every(l => l[1] === ""), "riverflowsinyou must omit lyrics");
assert.ok(rfyTune.source && rfyTune.source.includes("Super Simple Piano") && rfyTune.source.includes("river-flows-in-you-009364831696932886"),
  "riverflowsinyou source must attribute Super Simple Piano");
assert.equal(rfyTune.casio.lines[0][0], "G5:0.5 F#5:0.5 G5:0.5 F#5:0.5 G5:0.5 D5:0.5 G5:0.5 C5:0.5~");
assert.equal(rfyTune.casio.lines[1][0], "C5:2~ C5:3");
assert.equal(rfyTune.casio.lines[3][0], "C5:2~ C5:3");
assert.equal(rfyTune.casio.lines[6][0], "G4:1~ G4:0.25 D4:0.25 G4:0.25 A4:0.25 B4:1.5 B4:0.25 C5:0.25");
assert.equal(rfyTune.casio.lines[13][0], "G5:0.25 A5:0.25 B5:0.25 C6:0.25 D6:0.25 B5:0.25 A5:0.25 G5:0.25 F#5:0.5 A4:0.5 G5:0.25 A5:0.25 G5:0.25 F#5:0.25");
assert.equal(rfyTune.casio.lines[40][0], "D5:0.5 D4:0.5 B4:0.25 C5:0.25 B4:0.5 A4:1 F#4:0.5 G4:0.25 B4:0.25");
assert.equal(rfyTune.casio.lines[45][0], "G4:2 G5:2~");
assert.equal(rfyTune.casio.lines[46][0], "G5:3 R:1");
const rfySum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(rfyTune.barMeters)) {
  assert.equal(rfySum(rfyTune.casio.lines[Number(idx)]), expected, `riverflowsinyou barMeters[${idx}] sum mismatch`);
}
const rfySeq = api.buildSequence(rfyTune.casio, "casio");
assert.equal(rfySeq.reduce((s, e) => s + e.beats, 0), 190);
const riverflowsinyouN = gigTokens("riverflowsinyou");
assert.deepEqual(riverflowsinyouN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["G", "F#", "G", "F#"]);
assert.deepEqual(riverflowsinyouN.slice(0, 4).map(n => n.beats), [0.5, 0.5, 0.5, 0.5]);
assert.ok(api.generateGigVariant(rfyTune).start.includes("above the board's highest C"),
  "River Flows In You Gigglescape start must note high-register octave folding");


// Fly Me To The Moon: Betacustic beginner sheet (Musicnotes
// MN0233978, A minor, 4/4, q=80), page-1 preview (14 bars,
// lettered heads). Every phrase walks down in the same
// dotted pattern (dotted quarter, eighth, two quarters);
// bars 4 and 11 are whole notes. Bar 7 sharpens the G
// (E major chord), bar 8 holds a dotted-half C4 into a C#
// quarter, and bar 12's B3 folds up an octave on the gig
// board (pitch class checked). Rests are dropped.
const flymetothemoonN = gigTokens("flymetothemoon");
assert.deepEqual(flymetothemoonN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "B", "A", "G"]);
assert.deepEqual(flymetothemoonN.slice(0, 4).map(n => n.beats), [1.5, 0.5, 1, 1]);
assert.deepEqual(flymetothemoonN.slice(21, 25).map(n => n.pitch.replace(/[+-]/g, "")), ["G#", "F", "E", "D"]);
assert.deepEqual(flymetothemoonN.slice(21, 25).map(n => n.beats), [1.5, 0.5, 1, 1]);


// Lean On Me: Betacustic beginner sheet (Musicnotes
// MN0236855, C major, 4/4, q=80), page-1 preview (12 bars,
// lettered heads). The verse climbs C4-D-E-F in eighths and
// the F and C are tied over the barlines into half notes
// (0.5~ + 2 = 2.5 sounding). Bar 8 starts on a dotted B3
// (folded up an octave on the gig board; pitch class checked)
// and leaps to F5 for the high strain. Rests in bars 1, 8,
// 10 and 12 are restored, and bar 11 opens with G4:2 (not 2.5).
assert.ok(!api.RHYTHM_CHECK_PENDING.has("leanonme"), "leanonme must be removed from RHYTHM_CHECK_PENDING");
const leanonmeN = gigTokens("leanonme");
assert.deepEqual(leanonmeN.slice(0, 6).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "C", "D", "E", "F", "F"]);
assert.deepEqual(leanonmeN.slice(0, 6).map(n => n.beats), [1, 0.5, 0.5, 0.5, 0.5, 2]);
assert.equal(leanonmeN[4].tied, true);
const leanonmeTune = api.TUNES.find(t => t.id === "leanonme");
const leanonmeSeq = api.buildSequence(leanonmeTune.casio, "casio");
assert.equal(leanonmeSeq[5].totalBeats, 2.5);
assert.equal(leanonmeSeq[6].tiedContinuation, true);
assert.deepEqual(leanonmeN.slice(30, 35).map(n => n.beats), [1.5, 0.5, 0.5, 0.5, 0.5]);
assert.equal(leanonmeTune.casio.lines[10][0], "G4:2 C4:0.5 D4:0.5 E4:1");
assert.equal(leanonmeTune.casio.lines[11][0], "E4:1 F4:0.5 D4:0.5 R:0.5 C4:0.5 D4:0.5 E4:0.5");
const leanonmeLineSums = leanonmeTune.casio.lines.map(l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0));
assert.deepEqual(leanonmeLineSums, [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
assert.equal(leanonmeLineSums.reduce((a, b) => a + b, 0), 48);


// Amazing Grace (Betacustic beginner sheet MN0216748, F major,
// 3/4, no tempo printed - bpm 80 chosen), page-1 preview: pickup
// + 8 bars, lettered heads. Half-note pickup C; bars pair a half
// note with two eighths or a quarter; the closing A is a dotted
// half tied to a quarter, merged to a single 4-beat hold.
const amazinggraceN = gigTokens("amazinggrace");
assert.deepEqual(amazinggraceN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "F", "A", "F"]);
assert.deepEqual(amazinggraceN.slice(0, 4).map(n => n.beats), [2, 2, 0.5, 0.5]);
assert.equal(amazinggraceN[15].beats, 4, "Amazing Grace closing tied A must merge to 4 beats");


// Golden Hour (Betacustic beginner sheet MN0269535, C major,
// 6/8, dotted-quarter = 60, so bpm 90), page-1 preview: eight
// bars of sixteenth-note arpeggios (0.25 each), four shapes
// played twice - D E G A / C E G A / C D F G / B C D E.
const goldenhourN = gigTokens("goldenhour");
assert.deepEqual(goldenhourN.slice(0, 6).map(n => n.pitch.replace(/[+-]/g, "")), ["D", "E", "G", "A", "G", "E"]);
assert.ok(goldenhourN.slice(0, 96).every(n => n.beats === 0.25), "Golden Hour gig must be all sixteenths");
assert.deepEqual(goldenhourN.slice(72, 78).map(n => n.pitch.replace(/[+-]/g, "")), ["B", "C", "D", "E", "D", "C"]);


// What A Wonderful World (Betacustic beginner sheet MN0233693,
// F major, 12/8, quarter = 90), page-1 preview: pickup + 11 bars,
// lettered heads. Values settled by 12-eighth bar arithmetic
// (several quarter heads print hollow). Bar 4's F eighth ties
// into a dotted quarter (merged, 2 beats); bar 6's closing A
// eighth ties through bar 7's two dotted halves - merged to
// 3.5 + 3 across the line break, total preserved. Rests dropped.
const wonderfulN = gigTokens("whatawonderfulworld");
assert.deepEqual(wonderfulN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "D", "F", "F", "C"]);
assert.deepEqual(wonderfulN.slice(0, 5).map(n => n.beats), [1, 0.5, 1, 0.5, 1.5]);
const wonderfulAll = gigAllTokens("whatawonderfulworld");
assert.deepEqual(wonderfulAll[5], { kind: "rest", pitch: "R", beats: 3, key: null, tied: false });
assert.deepEqual(wonderfulN.slice(5, 9).map(n => n.beats), [0.5, 1, 0.5, 3]);
assert.equal(wonderfulN[29].beats, 3.5, "Wonderful World bar 6-7 tied A must total 3.5 + 3");


// Flowers (Betacustic beginner sheet MN0270788, A minor, 4/4,
// q = 110), page-1 preview: intro bar + 7 bars, lettered heads.
// Every phrase is tied over its barline and merged (eighth +
// quarter = 1.5; the E into bar 4's half note = 2.5); rests are
// dropped. The strain sits E3-C4, below the gig board, so the
// gig plays it a uniform octave up - pitch classes must match.
const flowersN = gigTokens("flowers");
assert.deepEqual(flowersN.slice(0, 3).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "B", "A"]);
assert.deepEqual(flowersN.slice(0, 3).map(n => n.beats), [0.5, 0.5, 1.5]);
assert.deepEqual(flowersN.slice(6, 13).map(n => n.beats), [0.5, 0.5, 1.5, 0.5, 1, 1, 2.5]);


// Peaches (Betacustic beginner sheet MN0274727, C major, 4/4,
// q = 92), page-1 preview: 8 bars, lettered heads. Values settled
// by bar arithmetic (hollow heads are halves in bars 2, 4 and 6
// but a quarter in bar 1). Ties merged: bar 1's C pair, bars 3
// and 7's D pairs, bar 8's A pair, and bar 5's B eighth into
// bar 6's half note (2.5). The strain sits E3-E4, so the gig
// plays it a uniform octave up - pitch classes must match.
const peachesN = gigTokens("peaches");
assert.deepEqual(peachesN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "F", "C", "A", "F"]);
assert.deepEqual(peachesN.slice(0, 5).map(n => n.beats), [1, 0.5, 1, 0.5, 1]);
assert.equal(peachesN[19].beats, 2.5, "Peaches bar 5-6 tied B must merge to 2.5 beats");


// We Are The Champions: Dick Schmitt MuseScore lead sheet (scores/23395870,
// C minor / Eb major, 6/8 at dotted-quarter = 64 / q = 96, 80 played bars =
// 238.5 beats). Pickup bar 1 is 1.5 beats via barMeters { 0: 1.5 }. Pass 1
// ties C5:3~ across bars 32-33 (w33-w34); Pass 2 leaves bar 64 (w33) untied
// before the 2nd ending R:3 (w39). Range F4-G5 fits natively on Gigglescape.
const wacTune = api.TUNES.find(x => x.id === "wearethechampions");
assert.equal(wacTune.bpm, 96);
assert.deepEqual(wacTune.meter, [6, 8]);
assert.ok(!wacTune.pickup, "wearethechampions must not have pickup");
assert.deepEqual(wacTune.barMeters, { 0: 1.5 });
assert.equal(wacTune.casio.startKey, 13);
assert.equal(wacTune.casio.lines.length, 80);
assert.ok(wacTune.source && wacTune.source.includes("Dick Schmitt") && wacTune.source.includes("23395870"),
  "wearethechampions source must attribute Dick Schmitt MuseScore 23395870");
assert.equal(wacTune.casio.lines[0][0], "Bb4:0.5 C5:0.5 Bb4:0.5");
assert.equal(wacTune.casio.lines[13][0], "F4:1.5 C5:0.5 E5:0.5 Eb5:0.5");
assert.equal(wacTune.casio.lines[16][0], "Eb5:1.5 Eb5:0.5 G5:0.5 Eb5:0.5");
assert.equal(wacTune.casio.lines[22][0], "D5:1.5 D5:0.5 R:0.5 R:0.5");
assert.equal(wacTune.casio.lines[31][0], "C5:3~");
assert.equal(wacTune.casio.lines[32][0], "C5:3");
assert.equal(wacTune.casio.lines[63][0], "C5:3");
assert.equal(wacTune.casio.lines[64][0], "R:3");
assert.equal(wacTune.casio.lines[66][0], "R:1 Eb5:0.5 F5:0.5 Eb5:0.5 F5:0.5");
assert.equal(wacTune.casio.lines[67][0], "Eb5:1.5 Eb5:0.5 G5:0.5 Eb5:0.5");
assert.equal(wacTune.casio.lines[77][0], "Bb4:1.5 Eb5:0.5 F5:1");
assert.equal(wacTune.casio.lines[78][0], "Bb4:1.5 Eb5:0.5 F5:1");
assert.equal(wacTune.casio.lines[79][0], "R:3");
const wacSeq = api.buildSequence(wacTune.casio, "casio");
assert.equal(wacSeq.reduce((s, e) => s + e.beats, 0), 238.5);
const wacTie = wacSeq.find(e => e.lineIdx === 31 && e.kind === "note");
assert.equal(wacTie.tied, true, "Pass 1 w33 C5:3~ must be tied");
assert.equal(wacTie.totalBeats, 6, "Pass 1 w33->w34 tie must merge to 6 beats");
const wacUntied = wacSeq.find(e => e.lineIdx === 63 && e.kind === "note");
assert.equal(wacUntied.tied, false, "Pass 2 w33 C5:3 must be untied before R:3");
assert.equal(wacUntied.totalBeats, 3, "Pass 2 w33 must stay 3 beats");
const championsN = gigTokens("wearethechampions");
assert.deepEqual(championsN.slice(0, 6).map(n => n.pitch.replace(/[+-]/g, "")), ["A#", "C", "A#", "C", "A#", "C"]);
assert.deepEqual(championsN.slice(0, 6).map(n => n.beats), [0.5, 0.5, 0.5, 1.5, 0.5, 1.5]);
assert.equal(championsN[0].key, 6, "We Are The Champions Gigglescape must start on A#4 (key 6)");
assert.ok(!api.generateGigVariant(wacTune).start.includes("fold"),
  "We Are The Champions F4-G5 fits on Gigglescape without octave folding");
assert.deepEqual(casioTokens("wearethechampions").slice(0, 5).map(n => n.pitch), ["Bb4", "C5", "Bb4", "C5", "Bb4"]);


// Megalovania (Betacustic beginner sheet MN0235130, D minor,
// quarter = 80), page-1 preview: the full 8-bar riff loop,
// lettered heads. Beamed opening pairs print hollow but are
// eighths (bar arithmetic); the sheet writes G# as Ab, and
// bars 5/7 move the pair to B natural / Bb below middle C.
const megaN = gigTokens("megalovania");
assert.deepEqual(megaN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["D", "D", "D", "A", "G#"]);
assert.deepEqual(megaN.slice(0, 5).map(n => n.beats), [0.5, 0.5, 1, 1, 1]);
assert.deepEqual(megaN.slice(35, 40).map(n => n.beats), [1, 1, 0.5, 0.5, 0.5]);


// Godzilla Theme (Betacustic beginner sheet MN0233375),
// page-1 preview: the slow chromatic creep (marked 90) and
// the march (marked 150; the app's single bpm uses 150).
// Bar 4's B half note ties through bar 5, merged and split
// at the line break as 4 + 2; bar 8 is a full-bar rest and
// is skipped. Everything below C4 folds +12 on the gig board.
const godzillaN = gigTokens("godzilla");
const godzillaAll = gigAllTokens("godzilla");
assert.deepEqual(godzillaN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "G#", "D", "D#", "A"]);
assert.deepEqual(godzillaN.slice(0, 5).map(n => n.beats), [4, 1, 1, 1, 1]);
assert.equal(godzillaN[8].tied, true);
assert.equal(godzillaN[8].beats, 2);
assert.equal(godzillaN[9].beats, 4);
assert.ok(godzillaAll.some(t => t.kind === "rest" && t.beats === 4), "Godzilla bar 8 rest must be restored");
assert.deepEqual(godzillaN.slice(24, 30).map(n => n.beats), [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);


// The Piano Duet (Betacustic beginner sheet MN0251056,
// C major, 6/8, quarter = 120), page-1 preview: the opening
// strain, bars 1-15, lettered heads. Values settle by 6/8
// bar arithmetic (quarter + eighth pairs); ties merged in
// bars 4, 7, 9 and 13; bars 14-15 are lone dotted-half A's.
const duetN = gigTokens("thepianoduet");
assert.deepEqual(duetN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "D", "E", "F"]);
assert.deepEqual(duetN.slice(0, 4).map(n => n.beats), [1, 0.5, 1, 0.5]);
assert.deepEqual(duetN.slice(46, 50).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "B", "A", "G#"]);
assert.deepEqual(duetN.slice(46, 50).map(n => n.beats), [1, 1, 0.5, 0.5]);


// Bloody Mary (Betacustic beginner sheet MN0268544, A minor,
// quarter = 103), page-1 preview: 8 bars, lettered heads.
// Bars 1-7 are eighth notes each followed by an eighth rest
// (rests dropped); bars 5-7 repeat 1-3 per the repeat sign.
// Bar 8's A run reads quarter + eighths, then an eighth and
// two sixteenths by the beaming.
const bloodyN = gigTokens("bloodymary");
assert.deepEqual(bloodyN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["E", "E", "C", "E"]);
assert.deepEqual(bloodyN.slice(0, 4).map(n => n.beats), [0.5, 0.5, 0.5, 0.5]);
assert.deepEqual(bloodyN.slice(28, 35).map(n => n.beats), [0.5, 1, 0.5, 0.5, 0.5, 0.25, 0.25]);

// Give Thanks: ron.porter.790 MuseScore lead sheet (scores/13187011,
// F major, 4/4, q=80, 38 played bars played once per D8 = 152 beats).
// Preserves internal ties (bars 3, 4, 14) and bar 23-24 cross-bar tie.
// Range C4-F5 fits natively on Gigglescape without folding.
const gtTune = api.TUNES.find(x => x.id === "givethanks");
assert.equal(gtTune.bpm, 80);
assert.deepEqual(gtTune.meter, [4, 4]);
assert.ok(!gtTune.pickup, "givethanks must not have pickup");
assert.ok(!gtTune.barMeters, "givethanks must not have barMeters");
assert.equal(gtTune.casio.startKey, 13);
assert.equal(gtTune.casio.lines.length, 38);
assert.ok(gtTune.source && gtTune.source.includes("ron.porter.790") && gtTune.source.includes("13187011"),
  "givethanks source must attribute ron.porter.790 MuseScore 13187011");
assert.ok(gtTune.casio.lines.slice(0, 4).every(l => l[1] === ""), "givethanks intro bars 1-4 must be unlyriced");
assert.ok(gtTune.casio.lines.slice(4).every(l => l[1] !== ""), "givethanks vocal bars 5-38 must have lyrics");
assert.equal(gtTune.casio.lines[0][0], "R:2 R:1 A4:1");
assert.equal(gtTune.casio.lines[2][0], "C5:1 A4:0.5 D4:0.5~ D4:1 A4:1");
assert.equal(gtTune.casio.lines[3][0], "F4:1 C5:2~ C5:1");
assert.equal(gtTune.casio.lines[13][0], "F4:1 A4:2~ A4:1");
assert.equal(gtTune.casio.lines[19][0], "D4:1 D4:1 D4:1 D4:1");
assert.equal(gtTune.casio.lines[20][0], "A4:2 R:0.5 A4:0.5 A4:0.5 A4:0.5");
assert.equal(gtTune.casio.lines[22][0], "Bb4:3 F4:0.5 F4:0.5~");
assert.equal(gtTune.casio.lines[23][0], "F4:3 A4:1");
assert.equal(gtTune.casio.lines[35][0], "F5:3 R:0.5 A4:0.5");
assert.equal(gtTune.casio.lines[37][0], "C5:4");
const gtSeq = api.buildSequence(gtTune.casio, "casio");
assert.equal(gtSeq.reduce((s, e) => s + e.beats, 0), 152);
assert.ok(gtSeq.some(e => e.tiedContinuation), "givethanks must preserve tied continuations");
const givethanksN = gigTokens("givethanks");
assert.deepEqual(givethanksN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "A", "G", "A"]);
assert.deepEqual(givethanksN.slice(0, 4).map(n => n.beats), [1, 3, 0.5, 0.5]);
assert.equal(givethanksN[0].key, 6, "Give Thanks Gigglescape must start on A4 (key 6)");
assert.ok(!api.generateGigVariant(gtTune).start.includes("fold"),
  "Give Thanks C4-F5 fits on Gigglescape without octave folding");
const givethanksC = casioTokens("givethanks");
assert.deepEqual(givethanksC.slice(0, 4).map(n => n.pitch), ["A4", "A4", "G4", "A4"]);
assert.deepEqual(givethanksC.slice(0, 4).map(n => n.beats), [1, 3, 0.5, 0.5]);

// You Say (Betacustic beginner sheet MN0231469, F major,
// quarter = 60), page-1 preview: ten bars. The filled heads
// carry white letters, so values settle by stems and beams:
// pedal quarters in bars 1-4 and 7-8 (F, E, F, D), beamed
// eighth runs low down in bars 5, 6, 9 and 10. Bar 10's lone
// G is a quarter - the only split that makes the bar sum to 4.
const yousayN = gigTokens("yousay");
assert.deepEqual(yousayN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["F", "F", "F", "F"]);
assert.deepEqual(yousayN.slice(0, 4).map(n => n.beats), [1, 1, 1, 1]);
assert.deepEqual(yousayN.slice(16, 24).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "A", "A", "A", "A", "A", "A", "C"]);
assert.deepEqual(yousayN.slice(16, 24).map(n => n.beats), [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
assert.deepEqual(casioTokens("yousay").slice(0, 4).map(n => n.pitch), ["F4", "F4", "F4", "F4"]);

// Here I Am To Worship: rixwilliamtil1 MuseScore arrangement (scores/5562388,
// F major, 4/4, single bpm 100 per D9, 63 played bars expanding w5-w22
// 1st/2nd ending and w24-w27 bridge repeat = 223.5 beats). 23 as-read short
// bars in barMeters; marked NEEDS_SOURCE_CHECK (+ RHYTHM_CHECK_PENDING chip).
// Range F4-D5 fits natively on Gigglescape without folding.
assert.ok(api.RHYTHM_CHECK_PENDING.has("hereiamtoworship"), "hereiamtoworship must carry RHYTHM_CHECK_PENDING chip");
const hiwTune = api.TUNES.find(x => x.id === "hereiamtoworship");
assert.equal(hiwTune.bpm, 100);
assert.deepEqual(hiwTune.meter, [4, 4]);
assert.equal(hiwTune.casio.startKey, 13);
assert.equal(hiwTune.casio.lines.length, 63);
assert.ok(hiwTune.source && hiwTune.source.includes("rixwilliamtil1") && hiwTune.source.includes("5562388"),
  "hereiamtoworship source must attribute rixwilliamtil1 MuseScore 5562388");
const expectedHiwBarMeters = { 0: 3.5, 5: 2, 20: 3, 23: 2, 38: 3, 40: 3, 41: 3, 42: 2, 43: 3, 44: 3, 45: 3, 46: 2, 47: 3, 48: 3, 49: 3, 50: 2, 51: 3, 55: 3, 56: 3, 58: 3.5, 59: 3, 60: 3, 61: 1.5 };
assert.equal(Object.keys(hiwTune.barMeters).length, 23);
assert.deepEqual(hiwTune.barMeters, expectedHiwBarMeters);
assert.deepEqual(
  hiwTune.casio.lines.slice(4, 21).map(l => l[0]),
  hiwTune.casio.lines.slice(22, 39).map(l => l[0]),
  "w5-w21 repeat must expand identically in lines 4..20 and 22..38"
);
assert.deepEqual(
  hiwTune.casio.lines.slice(40, 44).map(l => l[0]),
  hiwTune.casio.lines.slice(44, 48).map(l => l[0]),
  "w24-w27 bridge repeat must expand identically in lines 40..43 and 44..47"
);
assert.equal(hiwTune.casio.lines[0][0], "A4:1 A4:0.5 C5:0.5 G4:1 A4:0.5");
assert.equal(hiwTune.casio.lines[1][0], "C5:1 C5:0.5 A4:0.5 F4:0.5 F4:0.5 F4:1");
assert.equal(hiwTune.casio.lines[21][0], "R:3 A4:0.5 C5:0.5");
assert.equal(hiwTune.casio.lines[39][0], "C5:3 C5:0.5 A4:0.5");
assert.equal(hiwTune.casio.lines[61][0], "A4:0.5 A4:0.5 A4:0.5");
assert.equal(hiwTune.casio.lines[62][0], "C5:4");
const hiwSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(hiwTune.barMeters)) {
  assert.equal(hiwSum(hiwTune.casio.lines[Number(idx)]), expected, `hereiamtoworship barMeters[${idx}] sum mismatch`);
}
const hiwSeq = api.buildSequence(hiwTune.casio, "casio");
assert.equal(hiwSeq.reduce((s, e) => s + e.beats, 0), 223.5);
const worshipN = gigTokens("hereiamtoworship");
assert.deepEqual(worshipN.slice(0, 5).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "A", "C", "G", "A"]);
assert.deepEqual(worshipN.slice(0, 5).map(n => n.beats), [1, 0.5, 0.5, 1, 0.5]);
assert.ok(!api.generateGigVariant(hiwTune).start.includes("fold"),
  "Here I Am To Worship F4-D5 fits on Gigglescape without octave folding");

// Oceans (Where Feet May Fail) (Betacustic Beginner Notes
// sheet MN0228185, D major, quarter = 64), page-1 preview:
// four intro bars (repeat sign on the sheet) and the verse,
// bars 5-10. Values settle by bar arithmetic: dotted-half +
// quarter in bar 1, whole notes in bars 2-4, and the verse's
// dotted-eighth + sixteenth pairs (0.75 + 0.25) with 16th
// pickups after dotted rests. Bar 9 repeats bar 5's figure;
// its dotted heads are B3, a step below the C#4 that closes
// the figure (ledger line through the C# head only).
const oceansN = gigTokens("oceans");
assert.deepEqual(oceansN.slice(0, 2).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "D"]);
assert.deepEqual(oceansN.slice(0, 2).map(n => n.beats), [3, 1]);
assert.deepEqual(oceansN.slice(5, 12).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "B", "A", "B", "A", "C#", "D"]);
assert.deepEqual(oceansN.slice(5, 12).map(n => n.beats), [0.25, 0.75, 0.25, 0.75, 0.25, 0.75, 0.25]);
assert.deepEqual(casioTokens("oceans").slice(0, 2).map(n => n.pitch), ["A4", "D5"]);

// Among Us Drip Theme: Jessica Fasbinder MuseScore arrangement (scores/6674915,
// C minor / Eb major, 4/4, q = 100, 20 played bars = 73 beats). Pattern A/B
// bars encode at 3.5 beats as written via 14 barMeters entries (D19); Pattern C
// triplets encode as :0.33 :0.33 :0.33. Range F#4-F#5/Gb5 fits natively on Gigglescape.
const auTune = api.TUNES.find(x => x.id === "amongusdrip");
assert.equal(auTune.bpm, 100);
assert.deepEqual(auTune.meter, [4, 4]);
assert.ok(!auTune.pickup, "amongusdrip must not have pickup");
assert.deepEqual(auTune.barMeters, { 0:3.5, 1:3.5, 2:3.5, 4:3.5, 5:3.5, 6:3.5, 8:3.5, 9:3.5, 10:3.5, 12:3.5, 13:3.5, 15:3.5, 16:3.5, 17:3.5 });
assert.equal(Object.keys(auTune.barMeters).length, 14);
assert.equal(auTune.casio.startKey, 15);
assert.equal(auTune.casio.lines.length, 20);
assert.ok(auTune.casio.lines.every(l => l[1] === ""), "amongusdrip must be instrumental");
assert.ok(auTune.source && auTune.source.includes("Jessica Fasbinder") && auTune.source.includes("6674915"),
  "amongusdrip source must attribute Jessica Fasbinder MuseScore 6674915");
assert.equal(auTune.casio.lines[0][0], "R:0.5 C5:0.5 Eb5:0.5 F5:0.5 F#5:0.5 F5:0.5 Eb5:0.5");
assert.equal(auTune.casio.lines[1][0], "C5:1.5 Bb4:0.25 Eb5:0.25 C5:1 R:0.5");
assert.equal(auTune.casio.lines[3][0], "F#5:1.5 R:0.25 R:0.25 Gb5:0.33 F5:0.33 Eb5:0.33 Gb5:0.33 F5:0.33 Eb5:0.33");
assert.equal(auTune.casio.lines[14][0], "F#4:1.5 R:0.25 R:0.25 R:2");
assert.equal(auTune.casio.lines[19][0], "D5:4");
const auSeq = api.buildSequence(auTune.casio, "casio");
assert.ok(Math.abs(auSeq.reduce((s, e) => s + e.beats, 0) - 73) < 1e-6);
const amongusN = gigTokens("amongusdrip");
assert.deepEqual(amongusN.slice(0, 6).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "D#", "F", "F#", "F", "D#"]);
assert.deepEqual(amongusN.slice(0, 6).map(n => n.beats), [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
assert.deepEqual(amongusN.slice(16, 23).map(n => n.pitch.replace(/[+-]/g, "")), ["F#", "F#", "F", "D#", "F#", "F", "D#"]);
assert.deepEqual(amongusN.slice(16, 23).map(n => n.beats), [1.5, 0.33, 0.33, 0.33, 0.33, 0.33, 0.33]);
assert.equal(amongusN[0].key, 8, "Among Us Drip Gigglescape must start on C5 (key 8)");
assert.ok(!api.generateGigVariant(auTune).start.includes("fold"),
  "Among Us Drip F#4-F#5 fits on Gigglescape without octave folding");
assert.deepEqual(casioTokens("amongusdrip").slice(0, 6).map(n => n.pitch), ["C5", "Eb5", "F5", "F#5", "F5", "Eb5"]);

// Toxic (BoyWithUke) (Betacustic beginner sheet MN0253792,
// A minor, cut time with the half note at 90 - the app runs
// at 180 quarter beats), page-1 preview: all eighteen bars.
// The opening four C quarters, the G sharp pair in bar 5
// (the sharp prints once and carries within the bar), and
// bar 10's climb to the tied G are pinned here.
const toxicN = gigTokens("toxic");
assert.deepEqual(toxicN.slice(0, 4).map(n => n.pitch.replace(/[+-]/g, "")), ["C", "C", "C", "C"]);
assert.deepEqual(toxicN.slice(0, 4).map(n => n.beats), [1, 1, 1, 1]);
assert.deepEqual(toxicN.slice(16, 20).map(n => n.pitch.replace(/[+-]/g, "")), ["B", "A", "G#", "G#"]);
assert.deepEqual(toxicN.slice(37, 42).map(n => n.pitch.replace(/[+-]/g, "")), ["A", "C", "F", "F", "G"]);
assert.deepEqual(toxicN.slice(37, 42).map(n => n.beats), [1, 0.5, 0.5, 0.5, 1]);
assert.deepEqual(casioTokens("toxic").slice(0, 4).map(n => n.pitch), ["C5", "C5", "C5", "C5"]);

// Jugnu (Badshah, Nikhita Gandhi): PIX Series letter notes + vocal-stem
// pYIN alignment (A# minor, 4/4, q=125, 40 played bars; 129 fitted tokens
// = 82.5 beats + 91 UNFITTED tokens resolved via D3: 21 Tier-1 exemplar
// slots = +13.25 beats, 70 Tier-2 * 0.5 = +35.0 beats, total = 130.75 beats).
// 37 barMeters entries (bars 10, 11, 33 / idx 9, 10, 32 equal 4.0).
// Range C#3-A#4 shifts uniformly +12 on Gigglescape without folding.
assert.ok(api.RHYTHM_CHECK_PENDING.has("jugnu"), "jugnu must carry RHYTHM_CHECK_PENDING chip");
const jugnuTune = api.TUNES.find(x => x.id === "jugnu");
assert.equal(jugnuTune.title, "Jugnu (Badshah, Nikhita Gandhi)");
assert.equal(jugnuTune.group, "Indian favorites");
assert.equal(jugnuTune.bpm, 125);
assert.deepEqual(jugnuTune.meter, [4, 4]);
assert.equal(jugnuTune.casio.startKey, 4);
assert.equal(jugnuTune.casio.lines.length, 40);
assert.equal(jugnuTune.yt, "https://www.youtube.com/watch?v=EpX-tF7qN58");
assert.ok(jugnuTune.source && jugnuTune.source.includes("PIX Series"));
const expectedJugnuBarMeters = { 0:3.5,1:1.75,2:3.5,3:5.25,4:3.5,5:2.5,6:3.25,7:3.75,8:2,11:1.5,12:5.25,13:1.25,14:3.75,15:2.25,16:3.75,17:2.75,18:4.25,19:0.75,20:4.5,21:2,22:4.25,23:4.5,24:3.5,25:3.75,26:4.25,27:0.75,28:4.25,29:0.75,30:3.5,31:3.5,33:3.5,34:3,35:3.75,36:4.25,37:0.75,38:5,39:4.5 };
assert.equal(Object.keys(jugnuTune.barMeters).length, 37);
assert.deepEqual(jugnuTune.barMeters, expectedJugnuBarMeters);
const jugnuSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(jugnuTune.barMeters)) {
  assert.equal(jugnuSum(jugnuTune.casio.lines[Number(idx)]), expected, `jugnu barMeters[${idx}] sum mismatch`);
}
for (const idx of [9, 10, 32]) {
  assert.equal(jugnuSum(jugnuTune.casio.lines[idx]), 4, `jugnu bar ${idx + 1} must sum to 4.0`);
}
assert.equal(jugnuSum(jugnuTune.casio.lines[3]), 5.25, "jugnu bar 4 Tier-1 copy from bars 1-2");
assert.equal(jugnuSum(jugnuTune.casio.lines[4]), 3.5, "jugnu bar 5 Tier-1 copy from bar 3");
assert.equal(jugnuSum(jugnuTune.casio.lines[38]), 5, "jugnu bar 39 Tier-1+Tier-2");
assert.equal(jugnuTune.casio.lines[33][1], "[Music]");
const jugnuSeq = api.buildSequence(jugnuTune.casio, "casio");
assert.equal(jugnuSeq.reduce((s, e) => s + e.beats, 0), 130.75);
const jugnuGig = api.generateGigVariant(jugnuTune);
assert.ok(jugnuGig.start.includes("one octave up") && !jugnuGig.start.includes("fold"),
  "Jugnu C#3-A#4 must shift +12 on Gigglescape without folding");

// Tauba Tauba (Karan Aujla - Bad Newz): bestpianonotes.com / synthesizernotes.com
// letter notes + vocal-stem pYIN alignment (C minor, 4/4, q=95, 70 played bars
// keeping 3-bar intro riff; 180 fitted tokens = 186.75 beats + 175 UNFITTED
// tokens resolved via D3: 101 Tier-1 exemplar slots = +105.25 beats, 74 Tier-2
// * 0.25 = +18.5 beats, total = 310.5 beats). 55 barMeters entries (15 bars sum
// to 4.0); chorus blocks A, B, and Final match identically. Range D3-D#4 shifts
// uniformly +12 on Gigglescape without folding.
assert.ok(api.RHYTHM_CHECK_PENDING.has("taubatauba"), "taubatauba must carry RHYTHM_CHECK_PENDING chip");
const ttTune = api.TUNES.find(x => x.id === "taubatauba");
assert.equal(ttTune.title, "Tauba Tauba (Karan Aujla - Bad Newz)");
assert.equal(ttTune.group, "Indian favorites");
assert.equal(ttTune.bpm, 95);
assert.deepEqual(ttTune.meter, [4, 4]);
assert.equal(ttTune.casio.startKey, 8);
assert.equal(ttTune.casio.lines.length, 70);
assert.equal(ttTune.yt, "https://www.youtube.com/watch?v=aMDGYv6xq18");
assert.ok(ttTune.source && ttTune.source.includes("bestpianonotes.com"));
const expectedTtBarMeters = { 0:2.75,1:2.75,2:3,3:3.75,7:1.25,9:4.25,10:1.75,11:8.25,12:1.75,13:16,14:1.75,15:16,17:4.75,18:1.75,19:5.25,20:7.25,21:0.25,22:3.75,23:3,24:3.25,25:3.75,29:1.25,31:4.25,32:1.75,33:8.25,34:1.75,35:16,36:1.75,37:16,38:3.25,39:5.25,40:1.75,41:5.25,42:1.75,43:2.75,44:4.25,45:2.5,46:1.75,47:3,49:1.75,50:3.5,51:3,53:1.75,54:1.75,55:2.25,56:3,57:3.75,61:1.25,63:4.25,64:1.75,65:8.25,66:1.75,67:16,68:1.75,69:16 };
assert.equal(Object.keys(ttTune.barMeters).length, 55);
assert.deepEqual(ttTune.barMeters, expectedTtBarMeters);
const ttSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(ttTune.barMeters)) {
  assert.equal(ttSum(ttTune.casio.lines[Number(idx)]), expected, `taubatauba barMeters[${idx}] sum mismatch`);
}
for (const idx of [4, 5, 6, 8, 16, 26, 27, 28, 30, 48, 52, 58, 59, 60, 62]) {
  assert.equal(ttSum(ttTune.casio.lines[idx]), 4, `taubatauba bar ${idx + 1} must sum to 4.0`);
}
assert.deepEqual(
  ttTune.casio.lines.slice(3, 16),
  ttTune.casio.lines.slice(25, 38),
  "taubatauba Chorus Block B must match Chorus Block A"
);
assert.deepEqual(
  ttTune.casio.lines.slice(3, 16),
  ttTune.casio.lines.slice(57, 70),
  "taubatauba Final Chorus must match Chorus Block A"
);
assert.equal(ttTune.casio.lines[0][1], "[Intro]");
const ttSeq = api.buildSequence(ttTune.casio, "casio");
assert.equal(ttSeq.reduce((s, e) => s + e.beats, 0), 310.5);
const ttGig = api.generateGigVariant(ttTune);
assert.ok(ttGig.start.includes("one octave up") && !ttGig.start.includes("fold"),
  "Tauba Tauba D3-D#4 must shift +12 on Gigglescape without folding");

// Indian favorites group placement & display order (D1)
assert.ok(
  html.includes('const GROUPS = ["Movie themes","Pop favorites","Indian favorites","Games & TV themes","Classics","Worship","Toddler rhymes - Set 1","Toddler rhymes - Set 2"];'),
  "Indian favorites must sit at GROUPS index 2 after Pop favorites"
);
assert.deepEqual(
  api.TUNES.filter(t => t.group === "Indian favorites").map(t => t.id),
  ["jugnu", "taubatauba", "hasshass", "lover", "banger"],
  "Indian favorites card order must match D1"
);

// Hass Hass (Diljit Dosanjh, Sia): Piano Daddy / Sargam Book letter-note
// verses + pYIN ear-transcribed chorus (A major, 4/4, q=91, 48 played bars
// = 107.75 beats, official 2:33 MV yt placeholder). 47 irregular bars in
// barMeters (only bar 29 / idx 28 sums to 4.0); chorus reused at bars 37-44.
// Range F#3-C#5 (WIDE_SPAN): folds <C4 up +12 on Gigglescape.
assert.ok(api.RHYTHM_CHECK_PENDING.has("hasshass"), "hasshass must carry RHYTHM_CHECK_PENDING chip");
const hhTune = api.TUNES.find(x => x.id === "hasshass");
assert.equal(hhTune.title, "Hass Hass (Diljit Dosanjh, Sia)");
assert.equal(hhTune.group, "Indian favorites");
assert.equal(hhTune.bpm, 91);
assert.deepEqual(hhTune.meter, [4, 4]);
assert.equal(hhTune.casio.startKey, 13);
assert.equal(hhTune.casio.lines.length, 48);
assert.equal(hhTune.yt, "https://www.youtube.com/watch?v=jADTdg-o8i0");
assert.ok(hhTune.source && hhTune.source.includes("Piano Daddy") && hhTune.source.includes("Sargam Book"));
const expectedHhBarMeters = { 0:3.25,1:1.75,2:2,3:1.25,4:2,5:1.25,6:2.75,7:2,8:3.25,9:3.5,10:3,11:3,12:2.5,13:2.75,14:2.25,15:1,16:2.75,17:2,18:2.5,19:1.75,20:1.5,21:2,22:1.25,23:2,24:2.75,25:1.75,26:3.5,27:3,29:2.75,30:2.25,31:2.5,32:2.75,33:1.5,34:3,35:1.25,36:2.5,37:1.75,38:1.5,39:2,40:1.25,41:2,42:2.75,43:1.75,44:1.75,45:1.75,46:3,47:1.5 };
assert.equal(Object.keys(hhTune.barMeters).length, 47);
assert.deepEqual(hhTune.barMeters, expectedHhBarMeters);
const hhSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(hhTune.barMeters)) {
  assert.equal(hhSum(hhTune.casio.lines[Number(idx)]), expected, `hasshass barMeters[${idx}] sum mismatch`);
}
assert.equal(hhSum(hhTune.casio.lines[28]), 4, "hasshass bar 29 (idx 28) must sum to 4.0");
assert.deepEqual(
  hhTune.casio.lines.slice(18, 26).map(l => l[0]),
  hhTune.casio.lines.slice(36, 44).map(l => l[0]),
  "hasshass chorus must repeat identically in bars 19-26 and 37-44"
);
assert.equal(hhTune.casio.lines[26][1], "[Verse repeat]");
assert.equal(hhTune.casio.lines[44][1], "[Outro]");
const hhSeq = api.buildSequence(hhTune.casio, "casio");
assert.equal(hhSeq.reduce((s, e) => s + e.beats, 0), 107.75);
assert.ok(api.generateGigVariant(hhTune).start.includes("fold"),
  "Hass Hass F#3-C#5 must fold <C4 up an octave on Gigglescape");

// Lover (Diljit Dosanjh): Demucs + pYIN ear transcription (D minor, 4/4,
// q=120, 64 played bars = 159.25 beats, official MV yt placeholder). 58
// irregular bars in barMeters; bars 10, 15, 18, 20, 46, 48 sum to 4.0
// (including R:4 rests at idx 9, 17, 19, 45, 47). Keeps C#5:0.25 in bars
// 25 & 51 and chorus repeat at bars 51-58. Range A3-C#5 (WIDE_SPAN).
assert.ok(api.RHYTHM_CHECK_PENDING.has("lover"), "lover must carry RHYTHM_CHECK_PENDING chip");
const loverTune = api.TUNES.find(x => x.id === "lover");
assert.equal(loverTune.title, "Lover (Diljit Dosanjh)");
assert.equal(loverTune.group, "Indian favorites");
assert.equal(loverTune.bpm, 120);
assert.deepEqual(loverTune.meter, [4, 4]);
assert.equal(loverTune.casio.startKey, 9);
assert.equal(loverTune.casio.lines.length, 64);
assert.equal(loverTune.yt, "https://www.youtube.com/watch?v=mH_LFkWxpI0");
assert.ok(loverTune.source && loverTune.source.includes("mH_LFkWxpI0"));
const expectedLoverBarMeters = { 0:2,1:2,2:0.75,3:1,4:1.25,5:1.5,6:3.25,7:0.5,8:2.25,10:3.25,11:1.5,12:3,13:1.25,15:0.75,16:3,18:3,20:2.5,21:0.75,22:2.75,23:0.75,24:2.75,25:3.5,26:2.25,27:2,28:4.25,29:3.75,30:1.5,31:2.75,32:2.5,33:2.25,34:4.75,35:1.25,36:3.5,37:0.75,38:2.5,39:3.25,40:3.25,41:2,42:1.5,43:1.75,44:2.5,46:3,48:3,49:0.5,50:2.75,51:3.5,52:2.25,53:2,54:4.25,55:3.75,56:1.5,57:2.75,58:1.5,59:3.5,60:2,61:3.5,62:1.25,63:2.75 };
assert.equal(Object.keys(loverTune.barMeters).length, 58);
assert.deepEqual(loverTune.barMeters, expectedLoverBarMeters);
const loverSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(loverTune.barMeters)) {
  assert.equal(loverSum(loverTune.casio.lines[Number(idx)]), expected, `lover barMeters[${idx}] sum mismatch`);
}
for (const idx of [9, 14, 17, 19, 45, 47]) {
  assert.equal(loverSum(loverTune.casio.lines[idx]), 4, `lover bar ${idx + 1} must sum to 4.0`);
}
for (const idx of [9, 17, 19, 45, 47]) {
  assert.equal(loverTune.casio.lines[idx][0], "R:4", `lover bar ${idx + 1} must be R:4`);
}
assert.ok(loverTune.casio.lines[24][0].includes("C#5:0.25"), "lover bar 25 must keep C#5:0.25");
assert.deepEqual(
  loverTune.casio.lines.slice(24, 32).map(l => l[0]),
  loverTune.casio.lines.slice(50, 58).map(l => l[0]),
  "lover chorus must repeat identically in bars 25-32 and 51-58"
);
assert.equal(loverTune.casio.lines[0][1], "[Verse 1]");
assert.equal(loverTune.casio.lines[16][1], "[Pre-chorus]");
assert.equal(loverTune.casio.lines[24][1], "[Chorus]");
assert.equal(loverTune.casio.lines[32][1], "[Verse 2]");
assert.equal(loverTune.casio.lines[50][1], "[Chorus]");
assert.equal(loverTune.casio.lines[58][1], "[Outro - Lover]");
const loverSeq = api.buildSequence(loverTune.casio, "casio");
assert.equal(loverSeq.reduce((s, e) => s + e.beats, 0), 159.25);
assert.ok(api.generateGigVariant(loverTune).start.includes("fold"),
  "Lover A3-C#5 must fold A3 up to A4 on Gigglescape");

// Banger - Hook (Badshah, Sharvi): ear-transcribed 9-bar chanted hook
// (G major, 4/4, q=127 locked from 127+/-2, 18.75 beats, official MV yt
// placeholder). Range G3-D#4 shifts uniformly +12 on Gigglescape (no fold).
assert.ok(api.RHYTHM_CHECK_PENDING.has("banger"), "banger must carry RHYTHM_CHECK_PENDING chip");
const bangerTune = api.TUNES.find(x => x.id === "banger");
assert.equal(bangerTune.title, "Banger - Hook (Badshah, Sharvi)");
assert.equal(bangerTune.group, "Indian favorites");
assert.equal(bangerTune.bpm, 127);
assert.deepEqual(bangerTune.meter, [4, 4]);
assert.equal(bangerTune.casio.startKey, 5);
assert.equal(bangerTune.casio.lines.length, 9);
assert.equal(bangerTune.yt, "https://www.youtube.com/watch?v=sY45iA7PFS8");
assert.ok(bangerTune.source && bangerTune.source.includes("sY45iA7PFS8"));
const expectedBangerBarMeters = { 0: 3.25, 1: 2, 2: 1.25, 3: 2.25, 4: 2.25, 5: 2.25, 6: 2, 7: 2.5, 8: 1 };
assert.equal(Object.keys(bangerTune.barMeters).length, 9);
assert.deepEqual(bangerTune.barMeters, expectedBangerBarMeters);
const bangerSum = l => l[0].split(/\s+/).filter(Boolean).reduce((s, x) => s + api.tokenBeats(x), 0);
for (const [idx, expected] of Object.entries(bangerTune.barMeters)) {
  assert.equal(bangerSum(bangerTune.casio.lines[Number(idx)]), expected, `banger barMeters[${idx}] sum mismatch`);
}
assert.equal(bangerTune.casio.lines[0][1], "[Hook]");
assert.ok(bangerTune.casio.lines.slice(1).every(l => l[1] === ""), "banger bars 2-9 must have empty lyrics");
const bangerSeq = api.buildSequence(bangerTune.casio, "casio");
assert.equal(bangerSeq.reduce((s, e) => s + e.beats, 0), 18.75);
const bangerGig = api.generateGigVariant(bangerTune);
assert.ok(bangerGig.start.includes("one octave up") && !bangerGig.start.includes("fold"),
  "Banger G3-D#4 must shift +12 on Gigglescape without folding");

// Playback + tutorial must consume the same durations
for (const sym of ["function tokenBeats", "function playTune", "function stopPlayback", "AudioContext"]) {
  assert.ok(html.includes(sym), `missing ${sym}`);
}
assert.ok(html.includes('id="playBtn"'), "missing Play button");
assert.ok(html.includes('id="tempoRange"'), "missing tempo control");

// YouTube tutorial links (Nov 27, 2026, Sai's word: a video link for each
// tune). Every yt value must be a canonical watch URL, and every tune in
// the app must carry one - the intended set is the full tune set.
const ytRe = /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/;
const ytPairs = [...html.matchAll(/\{ id:"([^"]+)",[^\n]*?yt:"([^"]+)"/g)];
for (const [tid, url] of ytPairs.map(m => [m[1], m[2]])) {
  assert.ok(ytRe.test(url), `${tid}: malformed yt link ${url}`);
}
const allTuneIds = [...html.matchAll(/\{ id:"([^"]+)"/g)].map(m => m[1]);
assert.equal(ytPairs.length, allTuneIds.length,
  `yt links on ${ytPairs.length} of ${allTuneIds.length} tunes`);
assert.deepEqual(ytPairs.map(m => m[1]).sort(), [...allTuneIds].sort(),
  "the set of tunes carrying yt must equal the full tune set");
assert.ok(tuneBlock("hedwig").includes('yt:"https://www.youtube.com/watch?v=XEo6eeTTaDQ"'),
  "Hedwig yt link must stay Sai's chosen SLOW Betacustic tutorial");
assert.ok(tuneBlock("interstellar").includes('yt:"https://www.youtube.com/watch?v=OQeUvNHR0Ac"'),
  "Interstellar yt link must stay the reference video Sai sent");

// Rest & tie token unit tests
assert.equal(api.isRestToken("R"), true);
assert.equal(api.isRestToken("R:0.5"), true);
assert.equal(api.isRestToken("R:1.5"), true);
assert.equal(api.isRestToken("R:1/3"), true);
assert.equal(api.isRestToken("C4"), false);
assert.equal(api.isRestToken("D5:1~"), false);

assert.equal(api.isTiedToken("D5:1~"), true);
assert.equal(api.isTiedToken("C+:0.5@8~"), true);
assert.equal(api.isTiedToken("D5:1"), false);

assert.equal(api.tokenPitch("F@4:2~"), "F");
assert.equal(api.tokenBeats("F@4:2~"), 2);
assert.equal(api.tokenKey("F@4:2~"), 4);
assert.equal(api.tokenPitch("C5:0.5~"), "C5");
assert.equal(api.tokenBeats("C5:0.5~"), 0.5);
assert.ok(Math.abs(api.tokenBeats("G4:0.33") - 1/3) < 1e-9);
assert.ok(Math.abs(api.tokenBeats("A4:0.67") - 2/3) < 1e-9);
assert.equal(api.tokenBeats("R:1.5"), 1.5);
assert.equal(api.tokenBeats("R"), 1);

// buildSequence handles rests without mutating prev MIDI and merges ties
{
  const restSeq = api.buildSequence({ startKey: 8, lines: [["E5:1 R:1 C5:1", ""]] }, "gig");
  assert.equal(restSeq.length, 3);
  assert.equal(restSeq[0].kind, "note");
  assert.equal(restSeq[1].kind, "rest");
  assert.equal(restSeq[1].midi, null);
  assert.equal(restSeq[1].beats, 1);
  assert.equal(restSeq[2].kind, "note");
  assert.equal(restSeq[2].midi, 72);

  const tieSeq = api.buildSequence({ startKey: 9, lines: [["D5:1~", ""], ["D5:4", ""]] }, "casio");
  assert.equal(tieSeq.length, 2);
  assert.equal(tieSeq[0].tied, true);
  assert.equal(tieSeq[0].tiedContinuation, false);
  assert.equal(tieSeq[0].totalBeats, 5);
  assert.equal(tieSeq[1].tiedContinuation, true);

  const restFirstLabel = api.firstNoteLabel({ casio: { startKey: 8, lines: [["R:1.5 C4:0.5", ""]] }, gig: { startKey: 8, lines: [["R:1.5 C:0.5", ""]] } });
  assert.ok(restFirstLabel === "Starts on C4" || restFirstLabel === "Starts on C");
}

// Bar-sum validation across TUNES (61 complete tunes pass strict bar-sum checks)
const NEEDS_SOURCE_CHECK = new Set([
  "athousandyears","awholenewworld","banger","faded","hasshass","hereiamtoworship","jugnu","lover","rememberme","someonelikeyou","taubatauba","whatawonderfulworld"
]);
const LEGACY_UNMETERED = new Set([
  "mary","oldmac","londonbridge","rowboat","wheels",
  "sleeping","lassie","threeblind","farmer","hickory","barenecessities","hakunamatata"
]);

assert.equal(api.TUNES.length, 85, "must have all 85 tunes");
let barValidatedCount = 0;
for (const t of api.TUNES) {
  assert.ok(Array.isArray(t.meter) && t.meter.length === 2, `${t.id}: missing meter`);
  if (NEEDS_SOURCE_CHECK.has(t.id) || LEGACY_UNMETERED.has(t.id)) continue;
  barValidatedCount++;
  const barBeats = t.meter[0] * (4 / t.meter[1]);
  const pickup = t.pickup || 0;
  let total = 0, hasComplementaryEnd = false, pickupCarriedToEnd = false;
  const isMultiple = (v, m) => {
    const r = ((v % m) + m) % m;
    return r < 1e-4 || Math.abs(r - m) < 1e-4;
  };
  t.casio.lines.forEach((line, li) => {
    const toks = line[0].split(/\s+/).filter(x => x && x !== "|" && x !== "-");
    const sum = toks.reduce((a, x) => a + api.tokenBeats(x), 0);
    total += sum;
    const expectedBar = (t.barMeters && t.barMeters[li]) || barBeats;
    if (li === 0 && pickup > 0) {
      if (isMultiple(sum - pickup, expectedBar)) {
        // standard barline-aligned pickup on line 0
      } else if (t.casio.lines.length > 1 && sum > 0 && isMultiple(sum, expectedBar)) {
        // phrase/anacrusis-aligned lines: pickup offset carries uniformly across line breaks to final line
        pickupCarriedToEnd = true;
      } else {
        assert.fail(`${t.id} line 0 (${sum}) minus pickup (${pickup}) not multiple of ${expectedBar}`);
      }
    } else if (li === t.casio.lines.length - 1 && pickup > 0 && pickupCarriedToEnd) {
      assert.ok(sum > 0 && isMultiple(sum - pickup, expectedBar),
        `${t.id} final line ${li} (${sum}) minus carried pickup (${pickup}) not multiple of ${expectedBar}`);
    } else if (li === t.casio.lines.length - 1 && pickup > 0 && sum > 0 && isMultiple(sum + pickup, expectedBar)) {
      hasComplementaryEnd = true;
    } else {
      assert.ok(sum > 0 && isMultiple(sum, expectedBar),
        `${t.id} line ${li} sum ${sum} not multiple of ${expectedBar}`);
    }
  });
  const totCheck = hasComplementaryEnd ? total : (total - pickup);
  const totRem = totCheck % barBeats;
  const hasBarOverride = !!t.barMeters;
  if (!hasBarOverride) {
    assert.ok(totRem < 1e-4 || Math.abs(totRem - barBeats) < 1e-4,
      `${t.id} total ${total} (pickup ${pickup}, compEnd=${hasComplementaryEnd}) not multiple of ${barBeats}`);
  }
}
assert.equal(barValidatedCount, 61, "expected 61 bar-sum validated tunes");

// Verify restored rests & ties on key tunes
for (const tid of ["interstellar","pinkpanther","bloodymary","allofme","miraculous","oceans","faded","beautifulinwhite","rewritethestars","bohemianrhapsody","hereiamtoworship","toxic","tryeverything","gravityfalls","fnaf","amongusdrip","amilliondreams","athousandyears","hallelujah","allisfound","overtherainbow","shallow","perfect","howfarillgo","hesapirate","awholenewworld","canthelpfalling","diewithasmile","flymetothemoon","letitgo","megalovania","dancemonkey","godzilla","marriedlife","myheartwillgoon","wedonttalkaboutbruno","countonme","flowers","leanonme","peaches","rememberme","riverflowsinyou","showyourself","wearethechampions","someonelikeyou","whatawonderfulworld","lover"]) {
  const t = api.TUNES.find(x => x.id === tid);
  const seq = api.buildSequence(t.casio, "casio");
  assert.ok(seq.some(e => e.kind === "rest"), `${tid} must contain restored rest tokens`);
}
for (const tid of ["interstellar","marriedlife","myheartwillgoon","pinkpanther","oceans","rewritethestars","toxic","tryeverything","allisfound","shallow","godzilla","leanonme","showyourself"]) {
  const t = api.TUNES.find(x => x.id === tid);
  const seq = api.buildSequence(t.casio, "casio");
  assert.ok(seq.some(e => e.tiedContinuation), `${tid} must contain merged cross-bar ties`);
}

// ============ Envelope & voice tests (mock AudioContext, Section 4.5) ============
const makeMockCtx = (opts = {}) => {
  const minimal = !!opts.minimal;
  const gains = [];
  const oscs = [];
  const filters = [];
  const compressors = [];
  const convolvers = [];
  const bufferSources = [];
  const periodicWaves = [];
  const makeParam = (initVal) => {
    const events = [];
    return {
      value: initVal,
      events,
      setValueAtTime(v, t) { events.push({ op: "set", v, t }); },
      linearRampToValueAtTime(v, t) { events.push({ op: "lin", v, t }); },
      exponentialRampToValueAtTime(v, t) { events.push({ op: "exp", v, t }); },
      cancelScheduledValues() {}
    };
  };
  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    state: "running",
    destination: { _dest: true },
    createGain() {
      const gParam = makeParam(1);
      const node = {
        events: gParam.events,
        gain: gParam,
        connections: [],
        connect(dest) { node.connections.push(dest); }
      };
      gains.push(node);
      return node;
    },
    createOscillator() {
      const osc = {
        type: "sine",
        frequency: { value: 440 },
        detune: { value: 0 },
        periodicWave: null,
        started: null,
        stopped: null,
        connections: [],
        setPeriodicWave(pw) { osc.periodicWave = pw; },
        connect(dest) { osc.connections.push(dest); },
        start(t) { osc.started = t; },
        stop(t) { osc.stopped = t; }
      };
      oscs.push(osc);
      return osc;
    }
  };
  if (!minimal) {
    ctx.createBiquadFilter = () => {
      const freq = makeParam(350);
      const f = {
        type: "lowpass",
        frequency: freq,
        freqEvents: freq.events,
        Q: { value: 1 },
        gain: { value: 0 },
        connections: [],
        connect(dest) { f.connections.push(dest); }
      };
      filters.push(f);
      return f;
    };
    ctx.createDynamicsCompressor = () => {
      const c = {
        threshold: { value: -24 },
        knee: { value: 30 },
        ratio: { value: 12 },
        attack: { value: 0.003 },
        release: { value: 0.25 },
        connections: [],
        connect(dest) { c.connections.push(dest); }
      };
      compressors.push(c);
      return c;
    };
    ctx.createConvolver = () => {
      const cv = {
        buffer: null,
        connections: [],
        connect(dest) { cv.connections.push(dest); }
      };
      convolvers.push(cv);
      return cv;
    };
    ctx.createBuffer = (channels, length, sampleRate) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData(ch) { return data[ch]; }
      };
    };
    ctx.createBufferSource = () => {
      const bs = {
        buffer: null,
        started: null,
        stopped: null,
        connections: [],
        connect(dest) { bs.connections.push(dest); },
        start(t) { bs.started = t; },
        stop(t) { bs.stopped = t; }
      };
      bufferSources.push(bs);
      return bs;
    };
    ctx.createPeriodicWave = (real, imag) => {
      const pw = { real: Array.from(real), imag: Array.from(imag) };
      periodicWaves.push(pw);
      return pw;
    };
    ctx.createMediaStreamDestination = () => ({ stream: {} });
  }
  return { ctx, gains, oscs, filters, compressors, convolvers, bufferSources, periodicWaves };
};

{

  function evalGainAt(events, t) {
    let prev = events[0];
    for (let i = 1; i < events.length; i++) {
      const cur = events[i];
      if (t <= cur.t) {
        const frac = (t - prev.t) / (cur.t - prev.t);
        if (cur.op === "lin") return prev.v + (cur.v - prev.v) * frac;
        if (cur.op === "exp") return prev.v * Math.pow(cur.v / prev.v, frac);
        return cur.v;
      }
      prev = cur;
    }
    return prev.v;
  }

  // Test 1: Casio 4-beat whole note at 60 bpm (slotSec = 4.0) decays naturally yet stays audible at 50% and 90%
  const m1 = makeMockCtx();
  api.setAudioCtx(m1.ctx, m1.ctx.createGain(), { inst: "casio" });
  api.playToneAt(69, 0, 4.0, { inst: "casio" });
  const env1 = m1.gains[1].events; // [0]=master, [1]=g, [2]=mixGain, [3]=bg, [4]=hg
  assert.ok(evalGainAt(env1, 0.004) >= 0.70, `attack must reach peak by 4ms, got ${evalGainAt(env1, 0.004)}`);
  assert.ok(evalGainAt(env1, 2.0) >= 0.16, `50% hold gain too low: ${evalGainAt(env1, 2.0)}`);
  assert.ok(evalGainAt(env1, 3.6) >= 0.09, `90% hold gain too low: ${evalGainAt(env1, 3.6)}`);
  assert.ok(evalGainAt(env1, 2.0) < evalGainAt(env1, 0.004) && evalGainAt(env1, 3.6) < evalGainAt(env1, 2.0), "whole note must decay rather than sit on a flat shelf");
  const gateEnd1 = env1[env1.length - 1].t;
  assert.ok(gateEnd1 > 3.9 && gateEnd1 <= 4.0, `gateEnd1 expected ~3.974, got ${gateEnd1}`);
  assert.equal(env1[env1.length - 1].v, 0.0001);
  // Voice anatomy checks: PeriodicWave, detuned unison, LPF downward sweep, bell partial, hammer burst
  assert.ok(m1.oscs.length === 3, `expected 3 oscillators (2 unison + 1 bell), got ${m1.oscs.length}`);
  assert.ok(m1.oscs[0].periodicWave && m1.oscs[1].periodicWave, "unison oscs must use PeriodicWave");
  assert.equal(m1.oscs[0].detune.value, -3.5);
  assert.equal(m1.oscs[1].detune.value, 3.9);
  assert.ok(Math.abs(m1.oscs[2].frequency.value - 440 * 3.01) < 1e-6, "casio bell partial must be 3.01x");
  assert.ok(m1.filters[0].type === "lowpass" && m1.filters[0].freqEvents[0].v > m1.filters[0].freqEvents[1].v, "LPF must sweep bright->warm");
  assert.equal(m1.bufferSources.length, 1, "hammer transient buffer source expected");

  // Test 2: Gigglescape distinct voice (shorter decay, 4.02x bell, ±1.8c detune, brighter hammer click)
  const mGig = makeMockCtx();
  api.setAudioCtx(mGig.ctx, mGig.ctx.createGain(), { inst: "gig" });
  api.playToneAt(69, 0, 4.0, { inst: "gig" });
  const envGig = mGig.gains[1].events;
  assert.ok(evalGainAt(envGig, 2.0) >= 0.12 && evalGainAt(envGig, 2.0) < evalGainAt(env1, 2.0), "gig must decay faster than casio while remaining audible at 50%");
  assert.ok(evalGainAt(envGig, 3.6) >= 0.055 && evalGainAt(envGig, 3.6) < evalGainAt(env1, 3.6), "gig must decay faster than casio at 90%");
  assert.equal(mGig.oscs[0].detune.value, -1.8);
  assert.equal(mGig.oscs[1].detune.value, 1.8);
  assert.ok(Math.abs(mGig.oscs[2].frequency.value - 440 * 4.02) < 1e-6, "gig bell partial must be 4.02x");
  assert.ok(mGig.filters[1].frequency.value > m1.filters[1].frequency.value, "gig hammer BPF must be brighter than casio");

  // Test 3: Fast 16th note at 180 bpm (slotSec = 0.0833s) detaches before next onset & keeps LPF ramps monotonic
  const m2 = makeMockCtx();
  api.setAudioCtx(m2.ctx, m2.ctx.createGain(), { inst: "casio" });
  const slot16 = (60 / 180) * 0.25;
  api.playToneAt(72, 0, slot16, { inst: "casio" });
  const env2 = m2.gains[1].events;
  const gateEnd2 = env2[env2.length - 1].t;
  assert.ok(gateEnd2 < slot16, `16th note gateEnd ${gateEnd2} must be < slotSec ${slot16}`);
  assert.ok(m2.oscs[0].stopped <= slot16 + 0.02, "16th note oscillator must stop cleanly");
  const lpfEvs = m2.filters[0].freqEvents;
  for (let i = 1; i < lpfEvs.length; i++) {
    assert.ok(lpfEvs[i].t >= lpfEvs[i - 1].t, "LPF frequency automation timestamps must be monotonic");
  }

  // Test 4: Legato articulation extends gently past slotSec
  const mLeg = makeMockCtx();
  api.setAudioCtx(mLeg.ctx, mLeg.ctx.createGain(), { inst: "casio" });
  api.playToneAt(69, 0, 0.5, { inst: "casio", legato: true });
  const envLeg = mLeg.gains[1].events;
  const gateEndLeg = envLeg[envLeg.length - 1].t;
  assert.ok(gateEndLeg > 0.5 && gateEndLeg <= 0.555, `legato gateEnd expected ~0.55, got ${gateEndLeg}`);

  // Test 5: Minimal mock fallback (no BiquadFilter / PeriodicWave / BufferSource)
  const mMin = makeMockCtx({ minimal: true });
  api.setAudioCtx(mMin.ctx, mMin.ctx.createGain(), { inst: "casio" });
  api.playToneAt(69, 0, 4.0);
  const envMin = mMin.gains[1].events;
  assert.ok(evalGainAt(envMin, 2.0) >= 0.16 && evalGainAt(envMin, 3.6) >= 0.09, "minimal fallback envelope must work");

  // Test 6: Phone-Speaker Master Bus + Room Reverb + navigator.audioSession wiring in ensureAudio()
  const mBus = makeMockCtx();
  api.resetAudio();
  sandbox.AudioContext = function() { return mBus.ctx; };
  sandbox.navigator.audioSession = { type: "auto" };
  api.setPiano("casio");
  assert.equal(api.ensureAudio(), true);
  assert.equal(sandbox.navigator.audioSession.type, "playback", "must enable native playback audioSession");
  assert.ok(mBus.gains[0].connections.includes(mBus.ctx.destination), "masterGain must connect straight to destination when audioSession is active");
  assert.equal(mBus.filters.length, 3, "expected master HPF(115), peaking EQ(2500), and reverb HPF(220)");
  assert.equal(mBus.filters[0].type, "highpass");
  assert.equal(mBus.filters[0].frequency.value, 115);
  assert.equal(mBus.filters[1].type, "peaking");
  assert.equal(mBus.filters[1].frequency.value, 2500);
  assert.equal(mBus.filters[1].gain.value, -3.5);
  assert.equal(mBus.filters[2].type, "highpass");
  assert.equal(mBus.filters[2].frequency.value, 220);
  assert.equal(mBus.compressors.length, 1, "master limiter compressor expected");
  assert.equal(mBus.compressors[0].threshold.value, -6);
  assert.equal(mBus.convolvers.length, 1, "persistent room convolver expected");
  assert.equal(mBus.convolvers[0].buffer.numberOfChannels, 2);
  assert.equal(mBus.convolvers[0].buffer.length, Math.floor(48000 * 0.85));

  // Test 7: stopPlayback() cleanly stops all scheduled voices without leaving orphans
  const v1 = api.playToneAt(60, 0.1, 1.0, { inst: "casio" });
  const v2 = api.playToneAt(64, 1.1, 1.0, { inst: "casio" });
  const v3 = api.playToneAt(67, 2.1, 1.0, { inst: "casio" });
  assert.equal(api.getScheduledVoices().length, 3);
  api.stopPlayback();
  assert.equal(api.getScheduledVoices().length, 0, "stopPlayback must clear scheduledVoices");
  for (const v of [v1, v2, v3]) {
    assert.ok(v.osc.stopped <= 0.02, "stopped osc must stop immediately");
    assert.ok(v.osc2.stopped <= 0.02, "stopped osc2 must stop immediately");
    assert.ok(v.oscBell.stopped <= 0.02, "stopped bell osc must stop immediately");
    assert.ok(v.hammerSrc.stopped <= 0.02, "stopped hammer buffer must stop immediately");
  }
  delete sandbox.AudioContext;
  delete sandbox.navigator.audioSession;
  api.resetAudio();
}

// ============ Musicality & articulation tests (Stage 1B) ============
{
  const seq = api.buildSequence({ startKey: 1, lines: [["C4:1 D4:0.5 E4:0.5 G4:1 G4:1", ""], ["A4:1 R:1 C5:2", ""]] }, "casio");
  api.computeNoteExpressiveness({ id: "testtune", meter: [4, 4], pickup: 0 }, seq);
  // Downbeat louder than off-beat eighth
  assert.ok(seq[0].vel > seq[2].vel, "bar downbeat must have higher velocity than off-beat eighth");
  // Melodic step with >=0.45 beats uses legato; repeated pitch disables legato and alternates velocity/detune
  assert.equal(seq[0].legato, true, "melodic step C4->D4 must be legato");
  assert.equal(seq[3].legato, false, "repeated pitch G4->G4 must keep crisp re-strike gap");
  assert.notEqual(seq[3].detuneBias, seq[4].detuneBias, "repeated G4 must alternate micro-detune");
  assert.notEqual(seq[3].vel, seq[4].vel, "repeated G4 must alternate velocity");
  // Note before rest must not be legato
  assert.equal(seq[5].legato, false, "note immediately before rest must not be legato");
  // Final 2 notes get cadence tail flag when >= 6 playable notes
  assert.equal(seq[7].isCadenceTail, true, "final note must have isCadenceTail");
  assert.equal(seq[5].isCadenceTail, true, "penultimate playable note must have isCadenceTail");
  assert.equal(seq[4].isCadenceTail, false);
}

// ============ Tempo honesty tests (Rank 4) ============
{
  const tempoAttrMatch = html.match(/<input[^>]*id="tempoRange"[^>]*>/);
  assert.ok(tempoAttrMatch, "missing #tempoRange input");
  const minM = tempoAttrMatch[0].match(/min="(\d+)"/);
  const maxM = tempoAttrMatch[0].match(/max="(\d+)"/);
  const stepM = tempoAttrMatch[0].match(/step="(\d+)"/);
  assert.ok(minM && +minM[1] <= 40, `tempoRange min must be <= 40, got ${minM && minM[1]}`);
  assert.ok(maxM && +maxM[1] >= 200, `tempoRange max must be >= 200, got ${maxM && maxM[1]}`);
  assert.ok(stepM && +stepM[1] === 1, `tempoRange step must be 1, got ${stepM && stepM[1]}`);

  const tr = domMap.get("#tempoRange");
  const tv = domMap.get("#tempoVal");
  for (const t of api.TUNES) {
    api.setTempo(t.bpm);
    assert.equal(api.tempoBpm(), t.bpm, `${t.id}: tempoBpm() must match written ${t.bpm}`);
    assert.equal(tr.value, String(t.bpm), `${t.id}: slider value must equal written ${t.bpm}`);
    assert.equal(tv.textContent, `${t.bpm} bpm`, `${t.id}: #tempoVal must equal "${t.bpm} bpm"`);
  }
  for (const [tid, expected] of [["sweden",44],["furelise",69],["athousandyears",75],["diewithasmile",78],["perfect",81],["gummybear",89],["bloodymary",103],["countonme",120],["toxic",180]]) {
    const t = api.TUNES.find(x => x.id === tid);
    api.setTempo(t.bpm);
    assert.equal(api.tempoBpm(), expected, `${tid} tempo honesty check failed`);
  }
}

// ============ Gigglescape generation parity tests (Step 5) ============
assert.ok(!/gig:\{/.test(html), "hand-authored gig variants must be removed");
{
  const WIDE_SPAN_TUNES = new Set(["interstellar","marriedlife","hesapirate","canthelpfalling","overtherainbow","pinkpanther","letitgo","allisfound","iseethelight","diewithasmile","sweden","fnaf","faded","riverflowsinyou","leanonme","megalovania","oceans","hasshass","lover"]);
  const LETTERS = ["C","D","E","F","G","A","B"];
  for (const t of api.TUNES) {
    const gig = api.generateGigVariant(t);
    const casioSeq = api.buildSequence(t.casio, "casio");
    const gigSeq = api.buildSequence(gig, "gig");
    assert.equal(gigSeq.length, casioSeq.length, `${t.id}: gig/casio sequence length mismatch`);

    const casioMidis = casioSeq.filter(e => e.kind === "note").map(e => e.midi);
    const minM = Math.min(...casioMidis), maxM = Math.max(...casioMidis);
    const expectedShift = (minM < 60 && maxM + 12 <= 84) ? 12 : (maxM > 84 && minM - 12 >= 60) ? -12 : 0;

    let firstGigKey = null;
    for (let i = 0; i < casioSeq.length; i++) {
      const c = casioSeq[i], g = gigSeq[i];
      assert.equal(g.kind, c.kind, `${t.id}[${i}]: kind mismatch`);
      assert.ok(Math.abs(g.beats - c.beats) < 1e-9, `${t.id}[${i}]: beats mismatch`);
      assert.equal(g.tied, c.tied, `${t.id}[${i}]: tied mismatch`);
      assert.equal(g.tiedContinuation, c.tiedContinuation, `${t.id}[${i}]: tiedContinuation mismatch`);
      assert.ok(Math.abs(g.totalBeats - c.totalBeats) < 1e-9, `${t.id}[${i}]: totalBeats mismatch`);
      if (c.kind === "note") {
        if (firstGigKey === null) firstGigKey = g.key;
        assert.ok(g.midi >= 60 && g.midi <= 84, `${t.id}[${i}]: gig midi ${g.midi} out of range 60..84`);
        assert.ok(g.key >= 1 && g.key <= 15, `${t.id}[${i}]: gig key ${g.key} out of range 1..15`);
        assert.equal(g.pitch[0], LETTERS[(g.key - 1) % 7], `${t.id}[${i}]: key ${g.key} does not match letter ${g.pitch}`);
        assert.equal(((g.midi % 12) + 12) % 12, ((c.midi % 12) + 12) % 12, `${t.id}[${i}]: pitch class mismatch`);
        if (!WIDE_SPAN_TUNES.has(t.id)) {
          assert.equal(g.midi - c.midi, expectedShift, `${t.id}[${i}]: octave inversion (${c.midi} -> ${g.midi}, shift=${expectedShift})`);
        } else {
          if (c.midi >= 60 && c.midi <= 84) assert.equal(g.midi, c.midi, `${t.id}[${i}]: in-range note shifted`);
          else assert.equal((g.midi - c.midi) % 12, 0, `${t.id}[${i}]: folded note not octave equivalent`);
        }
      }
    }
    assert.equal(gig.startKey, firstGigKey, `${t.id}: startKey must equal first note's key`);
  }
}

// ============ Two-hand Casio mode tests (Phase 1 pilot & engine) ============
{
  // 1. Chord grammar & Gigglescape non-collision
  assert.deepEqual(api.tokenPitches("C3+E3+G3:2~"), ["C3", "E3", "G3"]);
  assert.deepEqual(api.tokenPitches("C3+G3:4"), ["C3", "G3"]);
  assert.deepEqual(api.tokenPitches("C4"), ["C4"]);
  assert.deepEqual(api.tokenPitches("C+:2@8"), ["C+"], "Gigglescape C+ must not split on +");
  assert.deepEqual(api.tokenPitches("C-:1@1"), ["C-"]);
  assert.equal(api.tokenBeats("C3+E3+G3:2~"), 2);
  assert.equal(api.isTiedToken("E3+B3:3~"), true);

  const chordSeq = api.buildSequence({ lines: [["C3+E3+G3:2~", ""], ["C3+E3+G3:2 C3+G3:2", ""]] }, "casio");
  assert.deepEqual(chordSeq[0].midis, [48, 52, 55]);
  assert.equal(chordSeq[0].midi, 48);
  assert.equal(chordSeq[0].totalBeats, 4, "tied chords must accumulate totalBeats");
  assert.equal(chordSeq[1].tiedContinuation, true);
  assert.equal(chordSeq[2].tiedContinuation, false);

  const mismatchTie = api.buildSequence({ lines: [["C3+G3:2~ C3+E3:2", ""]] }, "casio");
  assert.equal(mismatchTie[1].tiedContinuation, false, "mismatched chord pitch set must not tie");

  // 2. Pilot scope, RHYTHM_CHECK_PENDING, mode isolation, and Gigglescape invariance
  const EXPECTED_PILOT = ["hedwig","hotcross","silentnight","twinkle"];
  const pilotTunes = api.TUNES.filter(t => t.casio && t.casio.twoHands);
  assert.deepEqual(pilotTunes.map(t => t.id).sort(), EXPECTED_PILOT, "only the 4 Phase 1 pilot tunes may have twoHands data");
  assert.deepEqual(
    Array.from(api.RHYTHM_CHECK_PENDING).sort(),
    ["athousandyears","awholenewworld","banger","faded","hasshass","hereiamtoworship","jugnu","lover","rememberme","someonelikeyou","taubatauba","whatawonderfulworld"],
    "RHYTHM_CHECK_PENDING set must match unverified tunes"
  );

  api.setPiano("gig");
  api.setHands("two");
  for (const t of pilotTunes) {
    assert.equal(api.isTwoHands(t), false, `${t.id}: isTwoHands must be false on Gigglescape`);
  }
  api.setPiano("casio");
  api.setHands("one");
  for (const t of pilotTunes) {
    assert.equal(api.isTwoHands(t), false, `${t.id}: isTwoHands must be false in One finger mode`);
  }
  api.setHands("two");
  for (const t of api.TUNES) {
    assert.equal(api.isTwoHands(t), EXPECTED_PILOT.includes(t.id), `${t.id}: isTwoHands mismatch`);
  }
  api.openTune("mary");
  assert.equal(sandbox.localStorage.getItem("pianoSheetsHands"), "two", "stepping onto un-arranged tune must not overwrite localStorage");

  for (const t of pilotTunes) {
    const clone = {
      id: t.id, title: t.title, group: t.group, glyph: t.glyph, bpm: t.bpm, yt: t.yt,
      meter: t.meter, pickup: t.pickup, barMeters: t.barMeters, gigStart: t.gigStart, gigShift: t.gigShift,
      casio: { startKey: t.casio.startKey, start: t.casio.start, lines: t.casio.lines }
    };
    assert.deepEqual(api.generateGigVariant(t), api.generateGigVariant(clone), `${t.id}: Gigglescape output must ignore twoHands`);
  }

  // 3. Strict validator across every t.casio.twoHands entry
  const isMultiple = (v, m) => {
    const r = ((v % m) + m) % m;
    return r < 1e-4 || Math.abs(r - m) < 1e-4;
  };
  const sumTokens = str => str.split(/\s+/).filter(x => x && x !== "|" && x !== "-").reduce((s, x) => s + api.tokenBeats(x), 0);

  for (const t of pilotTunes) {
    const th = t.casio.twoHands;
    const rhLines = (th.rh && th.rh.length) ? th.rh : t.casio.lines;
    const lhLines = th.lh;
    assert.ok(Array.isArray(lhLines) && lhLines.length === rhLines.length, `${t.id}: lh/rh line count mismatch`);

    const barBeats = t.meter[0] * (4 / t.meter[1]);
    const pickup = t.pickup || 0;
    let total = 0, hasComplementaryEnd = false, pickupCarriedToEnd = false;

    rhLines.forEach((line, li) => {
      const rhText = line[0], lhText = lhLines[li];
      const rhSum = sumTokens(rhText), lhSum = sumTokens(lhText);
      assert.ok(Math.abs(lhSum - rhSum) < 1e-4, `${t.id} line ${li}: LH sum (${lhSum}) != RH sum (${rhSum})`);

      if (rhText.includes("|") && lhText.includes("|")) {
        const rhSub = rhText.split("|").map(s => sumTokens(s.trim()));
        const lhSub = lhText.split("|").map(s => sumTokens(s.trim()));
        assert.equal(lhSub.length, rhSub.length, `${t.id} line ${li}: sub-bar | count mismatch`);
        for (let si = 0; si < rhSub.length; si++) {
          assert.ok(Math.abs(lhSub[si] - rhSub[si]) < 1e-4, `${t.id} line ${li} sub-bar ${si}: LH ${lhSub[si]} != RH ${rhSub[si]}`);
        }
      }

      // Strict meter check (no LEGACY_UNMETERED exemptions)
      total += rhSum;
      const expectedBar = (t.barMeters && t.barMeters[li]) || barBeats;
      if (li === 0 && pickup > 0) {
        if (isMultiple(rhSum - pickup, expectedBar)) {
          // standard pickup on line 0
        } else if (rhLines.length > 1 && rhSum > 0 && isMultiple(rhSum, expectedBar)) {
          pickupCarriedToEnd = true;
        } else {
          assert.fail(`${t.id} twoHands line 0 (${rhSum}) minus pickup (${pickup}) not multiple of ${expectedBar}`);
        }
      } else if (li === rhLines.length - 1 && pickup > 0 && pickupCarriedToEnd) {
        assert.ok(rhSum > 0 && isMultiple(rhSum - pickup, expectedBar), `${t.id} twoHands final line ${li} pickup mismatch`);
      } else if (li === rhLines.length - 1 && pickup > 0 && isMultiple(rhSum + pickup, expectedBar)) {
        hasComplementaryEnd = true;
      } else {
        assert.ok(rhSum > 0 && isMultiple(rhSum, expectedBar), `${t.id} twoHands line ${li} sum ${rhSum} not multiple of ${expectedBar}`);
      }

      // Token syntax checks
      for (const tok of rhText.split(/\s+/).filter(Boolean)) {
        if (tok === "|" || tok === "-" || api.isRestToken(tok)) continue;
        assert.ok(/^[A-G](#|b)?\d$/.test(api.tokenPitch(tok)), `${t.id} RH token must be single Casio pitch: ${tok}`);
      }
      for (const tok of lhText.split(/\s+/).filter(Boolean)) {
        if (tok === "|" || tok === "-" || api.isRestToken(tok)) continue;
        const ps = api.tokenPitches(tok);
        assert.ok(ps.length >= 1 && ps.length <= 3, `${t.id} LH chord cap 1..3 violated: ${tok}`);
        assert.ok(ps.every(p => /^[A-G](#|b)?\d$/.test(p)), `${t.id} invalid LH pitch in ${tok}`);
      }
    });

    const totCheck = hasComplementaryEnd ? total : (total - pickup);
    const totRem = totCheck % barBeats;
    if (!t.barMeters) {
      assert.ok(totRem < 1e-4 || Math.abs(totRem - barBeats) < 1e-4, `${t.id} twoHands total ${total} not multiple of ${barBeats}`);
    }

    // Ergonomics, MIDI window (41..81), ties, and no hand crossing
    const tl = api.buildTwoHandTimeline(t, th);
    for (const [hand, seq] of [["rh", tl.rhSeq], ["lh", tl.lhSeq]]) {
      for (let i = 0; i < seq.length; i++) {
        const ev = seq[i];
        if (ev.kind === "note") {
          for (let k = 0; k < ev.midis.length; k++) {
            assert.ok(ev.midis[k] >= 41 && ev.midis[k] <= 81, `${t.id} ${hand}[${i}] MIDI ${ev.midis[k]} out of F2..A5 (41..81)`);
            if (k > 0) assert.ok(ev.midis[k] > ev.midis[k - 1], `${t.id} ${hand}[${i}] pitches not strictly ascending`);
          }
          assert.ok(ev.midis[ev.midis.length - 1] - ev.midis[0] <= 12, `${t.id} ${hand}[${i}] span > 12 semitones`);
        }
        if (ev.tied) {
          const nxt = seq[i + 1];
          assert.ok(nxt && nxt.kind === "note" && nxt.tiedContinuation, `${t.id} ${hand}[${i}] tie (~) must continue into matching note/chord`);
        }
      }
    }
    for (const s of tl.slices) {
      if (s.lhActive && s.rhActive) {
        const lhMax = Math.max(...s.lhActive.midis);
        const rhMin = Math.min(...s.rhActive.midis);
        assert.ok(lhMax <= rhMin, `${t.id} beat ${s.beat}: hands cross (LH max ${lhMax} > RH min ${rhMin})`);
      }
    }
  }

  // 4. Zero-drift beatToSec & mock AudioContext polyphonic playback + follow-along sustain
  for (const tid of ["twinkle", "hedwig"]) {
    const t = api.TUNES.find(x => x.id === tid);
    api.setTempo(t.bpm);
    const tl = api.buildTwoHandTimeline(t, t.casio.twoHands);
    assert.ok(Number.isFinite(tl.cadenceBeat), `${tid}: expected finite cadenceBeat`);
    const bs = 60 / t.bpm;
    const pre = tl.beatToSec(tl.cadenceBeat);
    const post = tl.beatToSec(tl.cadenceBeat + 1);
    assert.ok(Math.abs(pre - tl.cadenceBeat * bs) < 1e-9);
    assert.ok(Math.abs((post - pre) - bs * 1.08) < 1e-9, `${tid}: cadence tail must stretch 1.08x`);
    for (const s of tl.slices) {
      assert.equal(s.atSec, tl.beatToSec(s.beat), `${tid}: slice.atSec must match shared beatToSec`);
    }
  }

  const mTH = makeMockCtx();
  api.setAudioCtx(mTH.ctx, mTH.ctx.createGain(), { inst: "casio" });
  api.setPiano("casio");
  api.setHands("two");
  api.openTune("twinkle");
  api.playTune();
  // Voices are built a few seconds ahead of the audio clock, never all at once.
  const upFront = api.getScheduledVoices().length;
  assert.ok(upFront > 0 && upFront < 20, `expected only the look-ahead window up front, got ${upFront} voices`);
  const seenVoices = new Set(api.getScheduledVoices());
  for (let steps = 0; api.pump(); steps++) {
    assert.ok(steps < 5000, "playback must finish");
    for (const v of api.getScheduledVoices()) {
      if (!seenVoices.has(v)) assert.ok(v.osc.started > mTH.ctx.currentTime, "voices must be scheduled before they are due");
      seenVoices.add(v);
    }
    mTH.ctx.currentTime += 0.2;
  }
  const voices = [...seenVoices];
  assert.ok(voices.length > 50, `expected >50 scheduled voices in twinkle twoHands, got ${voices.length}`);

  // Slice 0 (beat 0): C3 (48), G3 (55) at +0ms / +8ms; RH C4 (60) at +4ms
  const vC3 = voices[0], vG3 = voices[1], vC4 = voices[2];
  assert.ok(Math.abs(vC3.osc.frequency.value - 440 * Math.pow(2, (48 - 69) / 12)) < 0.01);
  assert.ok(Math.abs(vG3.osc.frequency.value - 440 * Math.pow(2, (55 - 69) / 12)) < 0.01);
  assert.ok(Math.abs(vC4.osc.frequency.value - 440 * Math.pow(2, (60 - 69) / 12)) < 0.01);
  assert.ok(Math.abs((vG3.osc.started - vC3.osc.started) - 0.008) < 1e-9, "2-note chord micro-roll must be 8ms");
  assert.ok(Math.abs((vC4.osc.started - vC3.osc.started) - 0.004) < 1e-9, "RH simultaneous strike must offset +4ms");

  // Last slice (beat 46): 3-note LH triad C3+E3+G3 (48, 52, 55) + RH C4 (60)
  const vTri0 = voices[voices.length - 4], vTri1 = voices[voices.length - 3], vTri2 = voices[voices.length - 2], vTriRh = voices[voices.length - 1];
  assert.ok(Math.abs((vTri1.osc.started - vTri0.osc.started) - 0.008) < 1e-9);
  assert.ok(Math.abs((vTri2.osc.started - vTri0.osc.started) - 0.016) < 1e-9, "3-note chord micro-roll must span 16ms");
  assert.ok(Math.abs((vTriRh.osc.started - vTri0.osc.started) - 0.004) < 1e-9);
  // Verify exact LH_VEL_SCALE = 0.68 and n^-0.35 chord-size scaling on 2-note (vC3) and 3-note (vTri0)
  const expectedC3Peak = (0.95 + 0.08) * Math.pow(0.95 * 0.68 / Math.pow(2, 0.35), 1.15);
  assert.ok(Math.abs(vC3.g.events[1].v - expectedC3Peak) < 1e-6, `LH dyad peakGain ${vC3.g.events[1].v} != ${expectedC3Peak}`);
  assert.ok(vTri0.g.events[1].v < vTriRh.g.events[1].v * 0.55, "3-note LH voice peak gain must stay scaled well below RH melody");
  assert.ok(vC3.g.events[1].v < vC4.g.events[1].v, "LH dyad peak gain must be softer than RH downbeat");

  mTH.ctx.currentTime = 0;
  api.playTune();
  const liveVoices = [...api.getScheduledVoices()].filter(v => !seenVoices.has(v));
  assert.ok(liveVoices.length > 0);
  api.stopPlayback();
  assert.equal(api.pump(), false, "stopPlayback must cancel the look-ahead pump");
  assert.equal(api.getScheduledVoices().length, 0, "stopPlayback must clear all two-hand voices");
  for (const v of liveVoices) {
    assert.ok(v.osc.stopped <= 0.02, "every two-hand voice must stop cleanly on stopPlayback");
  }

  // Follow-along per-hand sustain check on twinkle
  api.startFollow();
  let stepV = api.getActiveStepVoices();
  assert.equal(stepV.lh.length, 2, "step 0 must strike 2 LH voices (C3+G3)");
  assert.equal(stepV.rh.length, 1, "step 0 must strike 1 RH voice (C4)");
  const heldLhOsc = stepV.lh[0].osc;
  const firstRhOsc = stepV.rh[0].osc;
  api.stepNote(); // beat 1: RH C4 attacks while LH C3+G3 sustains
  stepV = api.getActiveStepVoices();
  assert.ok(firstRhOsc.stopped !== null && firstRhOsc.stopped <= 0.03, "step 1 must damp previous RH voice");
  assert.ok(heldLhOsc.stopped > 1.0, "step 1 must NOT damp held LH C3+G3 chord");
  assert.equal(stepV.lh.length, 2);
  api.stepNote(); // beat 2
  api.stepNote(); // beat 3
  api.stepNote(); // beat 4: LH F3+A3 attacks -> damps old LH C3+G3
  assert.ok(heldLhOsc.stopped <= 0.03, "step 4 must damp old LH chord when new LH chord attacks");

  api.stopPlayback();
  api.setHands("one");
  api.setPiano("gig");
  api.resetAudio();
}

console.log("cadence ok:", bpms.length, "tunes with bpm");
