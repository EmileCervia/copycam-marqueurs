// Décodeur LTC (portage de copycam/domain/ltc.py) : mêmes cas que tests/test_ltc.py.
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("./ltc.js");

const RATE = 48000;

function decode(samples, block = 512, rate = RATE) {
  const dec = new L.LtcDecoder(rate);
  let frames = [];
  for (let i = 0; i < samples.length; i += block) {
    frames = frames.concat(dec.feed(samples.subarray(i, i + block)));
  }
  return { frames, dec };
}

// Générateur pseudo-aléatoire reproductible
function hasard(graine) {
  let s = graine >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("bits : aller-retour", () => {
  assert.deepEqual(L.ltcParseBits(L.ltcFrameBits(23, 59, 58, 24, false)), [23, 59, 58, 24, false]);
  assert.deepEqual(L.ltcParseBits(L.ltcFrameBits(10, 1, 0, 2, true)), [10, 1, 0, 2, true]);
});

for (const fps of [23.976, 24, 25, 29.97, 30]) {
  test(`toutes les images décodées dans l'ordre à ${fps} i/s`, () => {
    const base = Math.round(fps);
    const { frames, dec } = decode(L.ltcEncode([10, 0, 0, 0], 60, fps, RATE));
    assert.ok(frames.length >= 58);
    const attendu = [];
    let label = [10, 0, 0, 0];
    for (let n = 0; n < 60; n++) {
      const [h, m, s, f] = label;
      attendu.push(L.ltcLabel({ hours: h, minutes: m, seconds: s, frames: f, drop: false }));
      label = L.ltcNextLabel(...label, base, false);
    }
    assert.deepEqual(frames.map(L.ltcLabel), attendu.slice(60 - frames.length));
    assert.equal(dec.errors, 0);
  });
}

for (const fps of [24, 25, 30]) {
  test(`position du début de chaque image à ${fps} i/s`, () => {
    const { frames } = decode(L.ltcEncode([1, 0, 0, 0], 20, fps, RATE));
    const parImage = RATE / fps;
    for (const f of frames) {
      assert.ok(Math.abs(f.start - f.frames * parImage) <= 1.5);
      assert.ok(Math.abs(f.length - parImage) <= 2);
    }
  });
}

test("la taille des blocs ne change rien", () => {
  const signal = L.ltcEncode([3, 4, 5, 6], 30, 25, RATE);
  const un = decode(signal, signal.length).frames;
  const petits = decode(signal, 7).frames;
  assert.deepEqual(un.map(L.ltcLabel), petits.map(L.ltcLabel));
  assert.deepEqual(un.map((f) => f.start), petits.map((f) => f.start));
});

test("polarité inversée, niveau faible et bruit", () => {
  const r = hasard(1);
  const signal = L.ltcEncode([12, 0, 0, 0], 50, 25).map((x) => -0.02 * x + (r() - 0.5) * 0.004);
  const { frames } = decode(signal);
  assert.ok(frames.length >= 48);
  assert.equal(L.ltcLabel(frames[frames.length - 1]), "12:00:01:24");
});

test("fronts adoucis", () => {
  const brut = L.ltcEncode([5, 0, 0, 0], 30, 25);
  const doux = new Float32Array(brut.length);
  for (let i = 0; i < brut.length; i++) {
    let s = 0;
    for (let k = Math.max(0, i - 4); k <= i; k++) s += brut[k];
    doux[i] = s / 5; // moyenne glissante, comme le test Python
  }
  assert.ok(decode(doux).frames.length >= 28);
});

test("silence, signal, coupure, signal", () => {
  const a = L.ltcEncode([8, 0, 0, 0], 25, 25);
  const b = L.ltcEncode([8, 0, 2, 0], 25, 25);
  const signal = new Float32Array(4800 + a.length + 9600 + b.length);
  signal.set(a, 4800);
  signal.set(b, 4800 + a.length + 9600);
  const { frames } = decode(signal);
  const labels = frames.map(L.ltcLabel);
  assert.ok(labels.includes("08:00:00:24"));
  assert.equal(labels[labels.length - 1], "08:00:02:24");
  assert.ok(frames[0].start >= 4800);
});

test("du bruit seul ne donne rien", () => {
  const r = hasard(2);
  const bruit = new Float32Array(RATE).map(() => (r() - 0.5) * 0.6);
  assert.deepEqual(decode(bruit).frames, []);
});

test("drop frame : drapeau et images sautées", () => {
  const { frames } = decode(L.ltcEncode([0, 0, 59, 28], 4, 29.97, 48000, 0.5, true), 64);
  assert.ok(frames.map(L.ltcLabel).includes("00:01:00;02"));
  assert.ok(frames.every((f) => f.drop));
});

test("cadence devinée", () => {
  const n = (v) => new Array(10).fill(v);
  assert.equal(L.ltcGuessFps(n(2000), RATE, 23, false), 24);
  assert.equal(L.ltcGuessFps(n(48000 / 23.976), RATE, 23, false), 23.976);
  assert.equal(L.ltcGuessFps(n(1920), RATE, 24, false), 25);
  assert.equal(L.ltcGuessFps(n(1600), RATE, 29, false), 30);
  assert.equal(L.ltcGuessFps(n(1601.6), RATE, 29, true), 29.97);
  assert.equal(L.ltcGuessFps([], RATE, 0, false), null);
});
