// Analyse d'une rafale de lectures de l'afficheur : `node --test phone/lecture.test.js`
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("./lecture.js");
const T = require("./tc.js");

test("texte lu → secondes", () => {
  assert.equal(L.secondesLues("10:23:45"), (10 * 60 + 23) * 60 + 45);
  assert.equal(L.secondesLues("10:23:45:12"), (10 * 60 + 23) * 60 + 45);
  assert.equal(L.secondesLues(" 10 23 45 12\n"), (10 * 60 + 23) * 60 + 45);
  assert.equal(L.secondesLues("10:23:4"), null);
  assert.equal(L.secondesLues("10:73:45"), null);
  assert.equal(L.secondesLues(""), null);
});

// Rafale simulée : vidéo du téléphone à `fpsVideo`, afficheur à la cadence donnée ;
// `lire(i)` renvoie le texte lu sur l'image i (avec erreurs éventuelles).
function rafale({ debutTc, fps, fpsVideo = 30, duree = 3, t0 = 1_700_000_000_000, erreurs = {} }) {
  const { base, rate } = T.cadence(fps);
  const k = rate / base;
  const images = [];
  for (let i = 0; i < duree * fpsVideo; i++) {
    const t = t0 + (i * 1000) / fpsVideo + 3.7; // instants de prise de vue
    const vrai = debutTc + (k * (t - t0)) / 1000; // secondes à l'étiquette
    images.push({ i, t, vrai });
  }
  const texte = (i) => {
    if (erreurs[i] !== undefined) return erreurs[i];
    const s = Math.floor(images[i].vrai) % 86400;
    const d = (n) => String(n).padStart(2, "0");
    return `${d(Math.floor(s / 3600))}:${d(Math.floor(s / 60) % 60)}:${d(s % 60)}:07`;
  };
  return { images, texte, base, rate, k, t0, debutTc };
}

// Même déroulé que la page : une image sur 6, puis dichotomie.
function lireTout(r, maxLectures = 40) {
  const lectures = [];
  const deja = new Set();
  const lire = (i) => {
    deja.add(i);
    lectures.push({ i, t: r.images[i].t, s: L.secondesLues(r.texte(i)) });
  };
  for (let i = 0; i < r.images.length; i += 6) lire(i);
  let analyse = L.analyserRafale(lectures, r.k);
  while (lectures.length < maxLectures) {
    const m = L.prochaineImage(lectures, analyse, deja);
    if (m === null) break;
    lire(m);
    analyse = L.analyserRafale(lectures, r.k);
  }
  return { analyse, lectures };
}

function erreurMs(r, ancre) {
  // TC donné par l'ancre au temps t0, comparé au vrai (en ms)
  const vrai = r.debutTc * r.base;
  return ((T.tcA(ancre, r.t0) - vrai) / r.rate) * 1000;
}

test("rafale propre à 25 i/s : précision meilleure qu'une image", () => {
  const r = rafale({ debutTc: 36000 + 0.4321, fps: "25" });
  const { analyse, lectures } = lireTout(r);
  const ancre = L.ancreLecture(analyse, r.base, r.rate);
  assert.ok(analyse.precision_ms <= 17, `précision ${analyse.precision_ms}`);
  assert.ok(Math.abs(erreurMs(r, ancre)) <= 17, `erreur ${erreurMs(r, ancre)} ms`);
  assert.ok(lectures.length <= 30);
  assert.equal(analyse.ecartees.length, 0);
});

test("erreurs de lecture écartées", () => {
  const r = rafale({
    debutTc: 36000 + 0.8, fps: "25",
    erreurs: { 0: "18:23:45:00", 12: "10:00:08:00", 24: "illisible", 36: "10:00:00:00" },
  });
  const { analyse } = lireTout(r);
  const ancre = L.ancreLecture(analyse, r.base, r.rate);
  assert.ok(Math.abs(erreurMs(r, ancre)) <= 17, `erreur ${erreurMs(r, ancre)} ms`);
  assert.ok(analyse.ecartees.length >= 2);
});

test("29,97 : l'étiquette avance moins vite que l'horloge", () => {
  const r = rafale({ debutTc: 50000 + 0.05, fps: "29.97", duree: 4 });
  const { analyse } = lireTout(r);
  const ancre = L.ancreLecture(analyse, r.base, r.rate);
  assert.ok(Math.abs(erreurMs(r, ancre)) <= 17, `erreur ${erreurMs(r, ancre)} ms`);
});

test("passage de minuit pendant la rafale", () => {
  const r = rafale({ debutTc: 86400 - 1.5, fps: "25" });
  const { analyse } = lireTout(r);
  const ancre = L.ancreLecture(analyse, r.base, r.rate);
  const e = ((T.tcA(ancre, r.t0) - (86400 - 1.5) * r.base) / r.rate) * 1000;
  assert.ok(Math.abs(e) <= 17, `erreur ${e} ms`);
});

test("rien de lisible", () => {
  assert.equal(L.analyserRafale([{ i: 0, t: 0, s: null }], 1), null);
});

test("sans changement de seconde vu, la précision est mauvaise et le dit", () => {
  const r = rafale({ debutTc: 36000.05, fps: "25", duree: 0.8 });
  const { analyse } = lireTout(r);
  assert.ok(analyse.precision_ms > 100);
});
