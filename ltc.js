// Timecode longitudinal (LTC, SMPTE 12M) : portage du décodeur de CopyCam
// (copycam/domain/ltc.py), mêmes règles et mêmes tests (ltc.test.js).
//
// Une image = 80 bits en codage biphase : chaque bit commence par un changement de niveau, un
// « 1 » en a un second au milieu. Les bits 64 à 79 forment un mot de synchro fixe, qui cale le
// décodeur et écarte les trames abîmées. Le codage ne dépend pas de la polarité.
//
// `feed(échantillons)` rend les images complètes avec la position (en échantillons depuis le
// début du flux) du début de l'image : c'est elle qui date le TC sur l'horloge du téléphone.

const LTC_SYNC = [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1]; // bits 64 → 79
const LTC_BITS = 80;
const LTC_STANDARD_FPS = [23.976, 24.0, 25.0, 29.97, 30.0];

function ltcPut(bits, pos, width, value) {
  for (let i = 0; i < width; i++) bits[pos + i] = (value >> i) & 1;
}

function ltcGet(bits, pos, width) {
  let v = 0;
  for (let i = 0; i < width; i++) v += bits[pos + i] << i;
  return v;
}

function ltcFrameBits(h, m, s, f, drop = false) {
  const bits = new Array(LTC_BITS).fill(0);
  ltcPut(bits, 0, 4, f % 10);
  ltcPut(bits, 8, 2, Math.floor(f / 10));
  bits[10] = drop ? 1 : 0;
  ltcPut(bits, 16, 4, s % 10);
  ltcPut(bits, 24, 3, Math.floor(s / 10));
  ltcPut(bits, 32, 4, m % 10);
  ltcPut(bits, 40, 3, Math.floor(m / 10));
  ltcPut(bits, 48, 4, h % 10);
  ltcPut(bits, 56, 2, Math.floor(h / 10));
  for (let i = 0; i < 16; i++) bits[64 + i] = LTC_SYNC[i];
  return bits;
}

// [h, m, s, i, drop] si les chiffres sont valides, sinon null.
function ltcParseBits(bits) {
  const units = [ltcGet(bits, 0, 4), ltcGet(bits, 16, 4), ltcGet(bits, 32, 4), ltcGet(bits, 48, 4)];
  const f = units[0] + 10 * ltcGet(bits, 8, 2);
  const s = units[1] + 10 * ltcGet(bits, 24, 3);
  const m = units[2] + 10 * ltcGet(bits, 40, 3);
  const h = units[3] + 10 * ltcGet(bits, 56, 2);
  if (Math.max(...units) > 9 || f > 29 || s > 59 || m > 59 || h > 23) return null;
  return [h, m, s, f, bits[10] === 1];
}

function ltcLabel(fr) {
  const d = (n) => String(n).padStart(2, "0");
  return `${d(fr.hours)}:${d(fr.minutes)}:${d(fr.seconds)}${fr.drop ? ";" : ":"}${d(fr.frames)}`;
}

class LtcDecoder {
  constructor(rate) {
    this.rate = rate;
    this.pos = 0; // échantillons reçus
    this.peak = 0; // crête du dernier bloc (vumètre)
    this.errors = 0; // trames calées mais aux chiffres impossibles
    this._env = 0; // enveloppe lente : règle le seuil de détection
    this._level = 0; // +1 / -1 après hystérésis
    this._prev = null;
    this._lastEdge = null;
    this._period = 0; // durée estimée d'un bit, en échantillons
    this._halfPending = false; // première moitié d'un « 1 » déjà vue
    this._halfStart = 0;
    this._window = []; // [bit, début du bit], 80 au plus
  }

  feed(samples) {
    const out = [];
    let peak = 0;
    let env = this._env;
    let level = this._level;
    let pos = this.pos;
    let prev = this._prev;
    for (let k = 0; k < samples.length; k++) {
      const x = samples[k];
      const a = x >= 0 ? x : -x;
      if (a > peak) peak = a;
      env = a > env ? a : env * 0.9995;
      const thr = Math.max(env * 0.25, 0.002);
      if (level <= 0 && x > thr) {
        level = 1;
        this._edge(LtcDecoder._cross(prev, x, pos), out);
      } else if (level >= 0 && x < -thr) {
        level = -1;
        this._edge(LtcDecoder._cross(prev, x, pos), out);
      }
      prev = x;
      pos += 1;
    }
    this._env = env;
    this._level = level;
    this.pos = pos;
    this.peak = peak;
    this._prev = prev;
    return out;
  }

  // Position (fractionnaire) du passage par zéro entre l'échantillon précédent et celui-ci.
  static _cross(prev, x, pos) {
    if (prev === null || prev === x || (prev > 0) === (x > 0)) return pos;
    return pos - 1 + (0 - prev) / (x - prev);
  }

  _edge(at, out) {
    const last = this._lastEdge;
    this._lastEdge = at;
    if (last === null) return;
    const gap = at - last;
    if (gap < 2) return; // parasite
    const p = this._period;
    if (p === 0 || gap > p * 1.5 || gap > this.rate / 1000) { // premier calage ou trou
      this._period = gap;
      this._halfPending = false;
      if (gap > this.rate / 1000) { // plus de 1 ms : signal perdu, on repart à zéro
        this._period = 0;
        this._window = [];
      }
      return;
    }
    if (gap > p * 0.75) { // bit entier : 0
      if (this._halfPending) this._halfPending = false; // demi-bit isolé : on se recale
      this._period = p * 0.95 + gap * 0.05;
      this._bit(0, last, out);
    } else if (this._halfPending) { // seconde moitié d'un 1
      this._halfPending = false;
      this._period = p * 0.95 + (at - this._halfStart) * 0.05;
      this._bit(1, this._halfStart, out);
    } else {
      this._halfPending = true;
      this._halfStart = last;
    }
  }

  _bit(bit, start, out) {
    const w = this._window;
    w.push([bit, start]);
    if (w.length > LTC_BITS) w.shift();
    if (w.length < LTC_BITS) return;
    for (let i = 0; i < 16; i++) if (w[64 + i][0] !== LTC_SYNC[i]) return;
    const parsed = ltcParseBits(w.map((b) => b[0]));
    const frameStart = w[0][1];
    const length = start + this._period - frameStart;
    this._window = [];
    if (parsed === null) {
      this.errors += 1;
      return;
    }
    const [hours, minutes, seconds, frames, drop] = parsed;
    out.push({
      hours, minutes, seconds, frames, drop,
      start: Math.round(frameStart), length: Math.round(length),
    });
  }
}

// Cadence d'après la durée moyenne des images, le plus grand numéro d'image vu et le drapeau
// drop-frame. null tant qu'on n'a rien.
function ltcGuessFps(lengths, rate, maxFrame, drop) {
  if (!lengths.length) return null;
  const measured = rate / (lengths.reduce((a, b) => a + b, 0) / lengths.length);
  if (drop) return 29.97;
  let candidates = LTC_STANDARD_FPS;
  if (maxFrame >= 25) candidates = [29.97, 30.0];
  else if (maxFrame >= 24) candidates = [25.0];
  return candidates.reduce((best, c) =>
    (Math.abs(c - measured) < Math.abs(best - measured) ? c : best));
}

// --- Encodeur (tests) ----------------------------------------------------------------------
function ltcNextLabel(h, m, s, f, base, drop) {
  f += 1;
  if (f >= base) {
    f = 0;
    s += 1;
    if (s >= 60) {
      s = 0;
      m += 1;
      if (m >= 60) {
        m = 0;
        h = (h + 1) % 24;
      }
    }
  }
  if (drop && s === 0 && f < 2 && m % 10 !== 0) f = 2; // 29,97 DF : :00 et :01 sautés
  return [h, m, s, f];
}

// Signal LTC carré de `count` images à partir de `start` [h, m, s, i].
function ltcEncode(start, count, fps, rate = 48000, amplitude = 0.5, drop = false) {
  const base = Math.round(fps);
  const half = rate / fps / LTC_BITS / 2;
  const edges = [];
  let t = 0;
  let label = start;
  for (let n = 0; n < count; n++) {
    for (const bit of ltcFrameBits(...label, drop)) {
      edges.push(t);
      if (bit) edges.push(t + half);
      t += 2 * half;
    }
    label = ltcNextLabel(...label, base, drop);
  }
  edges.push(t);
  const total = Math.floor(t) + 2;
  const out = new Float32Array(total);
  let level = amplitude;
  let i = 0;
  for (let k = 0; k < total; k++) {
    while (i < edges.length && edges[i] <= k) {
      level = -level;
      i += 1;
    }
    out[k] = level;
  }
  return out;
}

if (typeof module !== "undefined") {
  module.exports = {
    LtcDecoder, ltcFrameBits, ltcParseBits, ltcLabel, ltcGuessFps, ltcNextLabel, ltcEncode,
  };
}
