// Calculs de timecode, sans rien d'autre : testés avec `node --test phone/`.
//
// Une « ancre » relie l'horloge du téléphone (ms depuis 1970) au TC de la caméra :
//   { t, frames, base, rate, source }
// - t      : heure du téléphone (ms) ;
// - frames : numéro d'image « à l'étiquette » depuis minuit à cet instant (peut être fractionnaire) ;
// - base   : cadence de comptage (24, 25, 30…) ; rate : cadence réelle (29,97…).
// C'est la même convention que `TcClock` dans copycam/domain/live_log.py.

const CADENCES = {
  "23.976": [24, 24000 / 1001],
  "24": [24, 24],
  "25": [25, 25],
  "29.97": [30, 30000 / 1001],
  "30": [30, 30],
  "50": [50, 50],
  "59.94": [60, 60000 / 1001],
  "60": [60, 60],
};

function cadence(fps) {
  const c = CADENCES[fps];
  if (!c) throw new Error(`Cadence inconnue : ${fps}`);
  return { base: c[0], rate: c[1] };
}

function jour(base) {
  return base * 86400;
}

function modulo(x, m) {
  return ((x % m) + m) % m;
}

// "10:23:45:12", "10234512", "10.23.45.12"… → numéro d'image, ou null si invalide.
function lireTc(texte, base) {
  const chiffres = String(texte).replace(/\D/g, "");
  if (chiffres.length !== 8) return null;
  const [h, m, s, i] = [0, 2, 4, 6].map((k) => Number(chiffres.slice(k, k + 2)));
  if (h > 23 || m > 59 || s > 59 || i >= base) return null;
  return ((h * 60 + m) * 60 + s) * base + i;
}

function ecrireTc(frames, base) {
  const f = Math.floor(modulo(frames, jour(base)));
  const i = f % base;
  const s = Math.floor(f / base);
  const deux = (n) => String(n).padStart(2, "0");
  return `${deux(Math.floor(s / 3600))}:${deux(Math.floor(s / 60) % 60)}:${deux(s % 60)}:${deux(i)}`;
}

// TC (numéro d'image fractionnaire) à l'heure `t` du téléphone.
function tcA(ancre, t) {
  return modulo(ancre.frames + ((t - ancre.t) / 1000) * ancre.rate, jour(ancre.base));
}

// Caméra réglée en « heure du jour » : TC = heure locale du téléphone.
function ancreHeureDuJour(t, base) {
  const d = new Date(t);
  const minuit = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return { t: minuit, frames: 0, base, rate: base, source: "heure" };
}

// Photo de l'afficheur : l'image figée a été prise à `t` et montre le TC `frames`. La photo tombe
// en moyenne au milieu de l'image affichée, d'où la demi-image ajoutée.
function ancrePhoto(t, frames, base, rate) {
  return { t, frames: frames + 0.5, base, rate, source: "photo" };
}

// Écart (en images) entre ce que prévoyait l'ancre précédente et la nouvelle : la dérive de
// l'horloge de la caméra par rapport au téléphone (ou une erreur de lecture).
function ecart(ancienne, nouvelle) {
  const d = jour(nouvelle.base);
  const diff = nouvelle.frames - tcA(ancienne, nouvelle.t);
  return modulo(diff + d / 2, d) - d / 2;
}

// LTC : chaque image décodée donne { t, frames } (début de l'image sur l'horloge du téléphone).
// On prend la médiane des décalages, insensible à quelques images mal datées.
function ancreLtc(points, base, rate) {
  if (!points.length) return null;
  const d = jour(base);
  const ref = points[points.length - 1];
  const decalages = points.map((p) => {
    // décalage ramené près de celui de la dernière image (passage de minuit)
    const brut = p.frames - ref.frames - ((p.t - ref.t) / 1000) * rate;
    return modulo(brut + d / 2, d) - d / 2;
  }).sort((a, b) => a - b);
  const milieu = decalages[Math.floor(decalages.length / 2)];
  const ecarts = decalages.map((x) => Math.abs(x - milieu)).sort((a, b) => a - b);
  const dispersion = ecarts[Math.floor(ecarts.length / 2)]; // écart médian, en images
  return {
    t: ref.t, frames: modulo(ref.frames + milieu, d), base, rate, source: "ltc",
    images: points.length, dispersion_ms: (dispersion / rate) * 1000,
  };
}

// Au-delà, deux synchros successives ne mesurent pas une dérive mais un TC changé (caméra
// recalée, autre réglage) : on ne répartit pas l'écart.
const SAUT_MAX_S = 2;

// TC (images, fractionnaire) à l'heure `t`, en tenant compte de toutes les synchros :
// - avant la première synchro : la première (un marqueur posé avant la synchro a un TC) ;
// - entre deux synchros mesurées : l'écart constaté par la seconde est réparti linéairement
//   (dérive de l'horloge de la caméra) ;
// - après la dernière : la dernière.
function tcCorrige(syncs, t) {
  if (!syncs.length) return null;
  const s = [...syncs].sort((a, b) => a.t - b.t);
  if (t <= s[0].t) return tcA(s[0], t);
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    if (t >= b.t) continue;
    const base = tcA(a, t);
    if (a.source === "heure" || b.source === "heure" || a.base !== b.base) return base;
    const e = ecart(a, b);
    if (Math.abs(e) > SAUT_MAX_S * a.base) return base;
    return modulo(base + (e * (t - a.t)) / (b.t - a.t), jour(a.base));
  }
  return tcA(s[s.length - 1], t);
}

if (typeof module !== "undefined") {
  module.exports = {
    cadence, lireTc, ecrireTc, tcA, ancreHeureDuJour, ancrePhoto, ecart, ancreLtc, tcCorrige,
  };
}
