// Lecture automatique du TC sur l'afficheur : analyse d'une rafale de lectures (sans OCR ni
// navigateur ici : testé avec `node --test`).
//
// Chaque lecture dit « à l'instant t (ms), l'afficheur montrait HH:MM:SS ». On ne se sert que des
// secondes : les images défilent trop vite pour être lues de façon fiable.
// Modèle : secondes affichées = floor(a + k·t), k = cadence réelle / cadence de comptage (1 sauf
// 23,976, 29,97, 59,94). Une lecture S à t impose a ∈ [S − k·t, S + 1 − k·t[. Le décalage retenu
// est celui que couvrent le plus de lectures ; les autres sont des erreurs de lecture.
// Plus on a de lectures juste avant et juste après un changement de seconde, plus l'intervalle
// est étroit : `prochaineImage` choisit l'image à lire pour le resserrer (dichotomie).

const JOUR_S = 86400;

// Texte lu → secondes depuis minuit, ou null. Accepte HH:MM:SS ou HH:MM:SS:II (séparateurs
// quelconques ou absents).
function secondesLues(texte) {
  const c = String(texte || "").replace(/\D/g, "");
  if (c.length !== 6 && c.length !== 8) return null;
  const h = Number(c.slice(0, 2));
  const m = Number(c.slice(2, 4));
  const s = Number(c.slice(4, 6));
  if (h > 23 || m > 59 || s > 59) return null;
  if (c.length === 8 && Number(c.slice(6, 8)) > 59) return null;
  return (h * 60 + m) * 60 + s;
}

// lectures : [{ i, t, s }] (s = secondes lues ou null). Renvoie l'intervalle du décalage
// [bas, haut[ (en secondes à l'étiquette, au temps t0), les lectures retenues et écartées.
function analyserRafale(lectures, k) {
  const valides = lectures.filter((l) => l.s !== null && l.s !== undefined);
  if (!valides.length) return null;
  const t0 = valides[0].t;
  const s0 = valides[0].s;
  // intervalle de chaque lecture, secondes ramenées près de la première (minuit)
  const intervalles = valides.map((l) => {
    let s = l.s;
    if (s - s0 > JOUR_S / 2) s -= JOUR_S;
    if (s0 - s > JOUR_S / 2) s += JOUR_S;
    const kt = (k * (l.t - t0)) / 1000;
    return { l, bas: s - kt, haut: s + 1 - kt };
  });
  // balayage : point couvert par le plus d'intervalles (les « haut » sont exclus)
  const bornes = [];
  for (const iv of intervalles) {
    bornes.push([iv.bas, +1], [iv.haut, -1]);
  }
  bornes.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let n = 0;
  let meilleur = -1;
  let bas = null;
  let haut = null;
  for (let j = 0; j < bornes.length; j++) {
    n += bornes[j][1];
    if (n > meilleur && j + 1 < bornes.length) {
      meilleur = n;
      bas = bornes[j][0];
      haut = bornes[j + 1][0];
    }
  }
  const milieu = (bas + haut) / 2;
  const retenues = intervalles.filter((iv) => iv.bas <= milieu && milieu < iv.haut).map((iv) => iv.l);
  const ecartees = valides.filter((l) => !retenues.includes(l));
  return {
    t0, bas, haut, k,
    retenues, ecartees, lues: lectures.length, valides: valides.length,
    precision_ms: ((haut - bas) / k / 2) * 1000, // ± autour du milieu
  };
}

// Prochaine image à lire pour resserrer l'intervalle : entre deux lectures retenues voisines
// dont les secondes diffèrent, l'image du milieu. null quand plus rien à gagner.
function prochaineImage(lectures, analyse, dejaLues) {
  if (!analyse) return null;
  const retenues = [...analyse.retenues].sort((a, b) => a.i - b.i);
  for (let j = 0; j + 1 < retenues.length; j++) {
    const a = retenues[j];
    const b = retenues[j + 1];
    if (a.s !== b.s && b.i - a.i > 1) {
      const m = Math.floor((a.i + b.i) / 2);
      if (!dejaLues.has(m)) return m;
    }
  }
  return null;
}

// Ancre (même forme que dans tc.js) à partir de l'analyse : au temps t0, le TC à l'étiquette
// vaut le milieu de l'intervalle, en secondes → images.
function ancreLecture(analyse, base, rate) {
  const milieu = (analyse.bas + analyse.haut) / 2;
  return {
    t: analyse.t0, frames: ((milieu % JOUR_S) + JOUR_S) % JOUR_S * base, base, rate,
    source: "auto", precision_ms: analyse.precision_ms,
    lectures: `${analyse.retenues.length}/${analyse.valides}`,
  };
}

if (typeof module !== "undefined") {
  module.exports = { secondesLues, analyserRafale, prochaineImage, ancreLecture };
}
