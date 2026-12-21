// Synchro par la caméra du téléphone : photo de l'afficheur + saisie, ou lecture automatique
// (zone tracée une fois, rafale de 3 s, Tesseract.js, analyse dans lecture.js).
"use strict";

let flux = null;
let derniereImage = null; // { perf, methode } de la dernière image vidéo reçue
let enAttente = null; // image figée (photo + saisie), en attente du TC tapé
let traceZone = false;
let zoomAppareil = null; // { min, max, step } si le navigateur pilote le zoom de la caméra

const ZOOM_AFFICHAGE_MAX = 4; // zoom d'affichage (iPhone…) : l'image 4K agrandie à l'écran
const CHIFFRES_MIN_PX = 20; // en dessous, la lecture automatique devient incertaine

// Heure du téléphone (ms) d'une image vidéo, latence réglée déduite.
function heureImage(img) {
  return Date.now() - (performance.now() - img.perf) - (Number(etat.latence) || 0);
}

async function ouvrirCamera() {
  if (!navigator.mediaDevices || !window.isSecureContext) {
    alert("Caméra indisponible : la page doit être ouverte en https.");
    return;
  }
  try {
    flux = await navigator.mediaDevices.getUserMedia({
      // résolution maximale (4K si possible) : les chiffres de l'afficheur gagnent des pixels
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 },
      },
      audio: false,
    });
  } catch (e) {
    alert(`Caméra refusée ou indisponible : ${e.message}`);
    return;
  }
  const v = $("video");
  v.srcObject = flux;
  await v.play();
  afficherVideo();
  if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
    const suivre = (_now, meta) => {
      // captureTime : instant de la prise de vue (Chrome) ; sinon, instant d'affichage
      derniereImage = meta.captureTime
        ? { perf: meta.captureTime, methode: "captureTime" }
        : { perf: meta.presentationTime ?? meta.expectedDisplayTime, methode: "presentationTime" };
      if (flux) v.requestVideoFrameCallback(suivre);
    };
    v.requestVideoFrameCallback(suivre);
  }
  preparerZoom();
  majBoutonsCamera();
  dessinerZone();
}

function arreterCamera() {
  if (flux) flux.getTracks().forEach((p) => p.stop());
  flux = null;
  derniereImage = null;
  traceZone = false;
  appliquerZoomAffichage(1);
  $("zoom-ligne").hidden = true;
  $("cam-info").textContent = "";
  majBoutonsCamera();
}

// --- Zoom : celui de la caméra si le navigateur le pilote (Chrome Android), sinon un zoom
// d'affichage (l'image reste lue à sa pleine résolution ; il aide à viser et à tracer la zone)
function preparerZoom() {
  const piste = flux.getVideoTracks()[0];
  const cap = piste.getCapabilities ? piste.getCapabilities() : {};
  zoomAppareil = cap.zoom && cap.zoom.max > cap.zoom.min ? cap.zoom : null;
  const r = $("zoom");
  if (zoomAppareil) {
    r.min = zoomAppareil.min;
    r.max = zoomAppareil.max;
    r.step = zoomAppareil.step || 0.1;
    r.value = (piste.getSettings().zoom ?? zoomAppareil.min);
  } else {
    r.min = 1;
    r.max = ZOOM_AFFICHAGE_MAX;
    r.step = 0.1;
    r.value = 1;
  }
  $("zoom-ligne").hidden = false;
  majZoomTexte();
  majInfoCamera();
}

async function changerZoom() {
  const z = Number($("zoom").value);
  if (zoomAppareil && flux) {
    try {
      await flux.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: z }] });
    } catch (_) { /* zoom refusé : on garde le précédent */ }
  } else {
    appliquerZoomAffichage(z);
  }
  majZoomTexte();
}

function appliquerZoomAffichage(z) {
  // même agrandissement pour l'image, l'image figée et le tracé de la zone : les coordonnées
  // de la zone (rapportées au rectangle affiché) restent justes
  for (const id of ["video", "fige", "zone"]) {
    $(id).style.transform = z > 1 ? `scale(${z})` : "";
  }
}

function majZoomTexte() {
  const z = Number($("zoom").value);
  $("zoom-texte").textContent = `×${z.toFixed(1)}` + (zoomAppareil ? "" : " (affichage)");
}

// Résolution obtenue et hauteur des chiffres dans la zone, en pixels de l'image
function majInfoCamera() {
  const v = $("video");
  if (!flux || !v.videoWidth) return;
  let texte = `Image ${v.videoWidth}×${v.videoHeight}`;
  texte += zoomAppareil ? " · zoom de la caméra" : " · zoom d'affichage";
  if (etat.zone) {
    const px = Math.round(etat.zone.h * v.videoHeight);
    texte += ` · zone : ${px} px de haut`;
    if (px < CHIFFRES_MIN_PX) texte += " — chiffres petits : zoome ou rapproche-toi";
  }
  $("cam-info").textContent = texte;
}

function afficherVideo() {
  enAttente = null;
  $("video").hidden = false;
  $("fige").hidden = true;
  $("figer").textContent = "Figer";
  $("valider").disabled = true;
}

function majBoutonsCamera() {
  const ok = !!flux;
  $("figer").disabled = !ok;
  $("definir-zone").disabled = !ok;
  $("lire-auto").disabled = !ok || !etat.zone;
  $("definir-zone").textContent = traceZone ? "Trace la zone sur l'image…" : "Zone du TC";
}

// --- Photo + saisie ------------------------------------------------------------------------
function figer() {
  const v = $("video");
  if (!flux) return;
  if (enAttente !== null) return afficherVideo(); // « Reprendre »
  const img = derniereImage || { perf: performance.now(), methode: "clic" };
  const c = $("fige");
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  v.hidden = true;
  c.hidden = false;
  enAttente = { t: heureImage(img), methode: img.methode };
  $("figer").textContent = "Reprendre";
  $("valider").disabled = false;
  $("tc-lu").focus();
}

function valider() {
  const { base, rate } = cad();
  const frames = lireTc($("tc-lu").value, base);
  if (frames === null) {
    alert(`TC illisible. Format attendu : HH:MM:SS:II (images de 00 à ${base - 1}).`);
    return;
  }
  const nouvelle = ancrePhoto(enAttente.t, frames, base, rate);
  nouvelle.methode = enAttente.methode;
  nouvelle.latence_ms = Number(etat.latence) || 0;
  ajouterSync(nouvelle);
  $("tc-lu").value = "";
  arreterCamera();
  ouvrirOnglet("marqueurs");
}

// --- Zone du TC (rectangle en coordonnées 0…1 de l'image vidéo) ----------------------------
function dessinerZone() {
  const c = $("zone");
  const v = $("video");
  c.width = v.clientWidth;
  c.height = v.clientHeight;
  const g = c.getContext("2d");
  g.clearRect(0, 0, c.width, c.height);
  const z = etat.zone;
  if (!z) return;
  g.strokeStyle = "#4af";
  g.lineWidth = 3;
  g.strokeRect(z.x * c.width, z.y * c.height, z.w * c.width, z.h * c.height);
}

function lierZone() {
  const c = $("zone");
  let depart = null;
  const point = (ev) => {
    const r = c.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)),
    };
  };
  c.addEventListener("pointerdown", (ev) => {
    if (!traceZone) return;
    ev.preventDefault();
    try { c.setPointerCapture(ev.pointerId); } catch (_) { /* pointeur déjà relâché */ }
    depart = point(ev);
  });
  c.addEventListener("pointermove", (ev) => {
    if (!depart) return;
    const p = point(ev);
    etat.zone = {
      x: Math.min(depart.x, p.x), y: Math.min(depart.y, p.y),
      w: Math.abs(p.x - depart.x), h: Math.abs(p.y - depart.y),
    };
    dessinerZone();
  });
  c.addEventListener("pointerup", () => {
    if (!depart) return;
    depart = null;
    traceZone = false;
    if (etat.zone && (etat.zone.w < 0.03 || etat.zone.h < 0.01)) etat.zone = null;
    sauver();
    dessinerZone();
    majBoutonsCamera();
    majInfoCamera();
  });
  window.addEventListener("resize", dessinerZone);
}

// --- Lecture automatique -------------------------------------------------------------------
const RAFALE_MS = 3000;
const MAX_LECTURES = 40;
let ocr = null; // promesse du worker Tesseract
let resultatAuto = null;

function obtenirOcr() {
  if (!ocr) {
    const base = new URL("vendor/tesseract/", location.href).href;
    ocr = Tesseract.createWorker("eng", 1, {
      workerPath: `${base}worker.min.js`,
      corePath: `${base}core`,
      langPath: `${base}lang`,
      workerBlobURL: false,
    }).then(async (w) => {
      await w.setParameters({
        tessedit_char_whitelist: "0123456789:;.",
        tessedit_pageseg_mode: "7", // une seule ligne
        user_defined_dpi: "300",
      });
      return w;
    });
    ocr.catch(() => { ocr = null; });
  }
  return ocr;
}

// Capture : une découpe de la zone par image vidéo, pendant RAFALE_MS.
function capturerRafale() {
  const v = $("video");
  const z = etat.zone;
  const sx = Math.round(z.x * v.videoWidth);
  const sy = Math.round(z.y * v.videoHeight);
  const sw = Math.max(8, Math.round(z.w * v.videoWidth));
  const sh = Math.max(8, Math.round(z.h * v.videoHeight));
  const images = [];
  return new Promise((fini) => {
    const debut = performance.now();
    const garder = (perf, methode) => {
      images.push({ t: heureImage({ perf }), methode, bitmap: createImageBitmap(v, sx, sy, sw, sh) });
    };
    if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
      const suivre = (now, meta) => {
        garder(meta.captureTime ?? meta.presentationTime ?? now, meta.captureTime ? "captureTime" : "presentationTime");
        if (performance.now() - debut < RAFALE_MS) v.requestVideoFrameCallback(suivre);
        else fini(images);
      };
      v.requestVideoFrameCallback(suivre);
    } else {
      const minuteur = setInterval(() => {
        garder(performance.now(), "minuteur");
        if (performance.now() - debut >= RAFALE_MS) { clearInterval(minuteur); fini(images); }
      }, 33);
    }
  });
}

// Découpe → canvas prêt pour l'OCR : gris, agrandi, seuil d'Otsu, texte sombre sur fond clair.
function preparer(bitmap) {
  const H = 60;
  const pad = 16;
  const W = Math.max(1, Math.round((bitmap.width * H) / bitmap.height));
  const c = document.createElement("canvas");
  c.width = W + 2 * pad;
  c.height = H + 2 * pad;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, pad, pad, W, H);
  const img = g.getImageData(pad, pad, W, H);
  const p = img.data;
  const gris = new Uint8Array(W * H);
  const histo = new Array(256).fill(0);
  for (let i = 0; i < gris.length; i++) {
    const y = (p[4 * i] * 299 + p[4 * i + 1] * 587 + p[4 * i + 2] * 114) / 1000;
    gris[i] = y;
    histo[gris[i]] += 1;
  }
  const seuil = otsu(histo, gris.length);
  let sombres = 0;
  for (let i = 0; i < gris.length; i++) if (gris[i] <= seuil) sombres += 1;
  const inverser = sombres > gris.length / 2; // le texte est la minorité des pixels
  for (let i = 0; i < gris.length; i++) {
    let noir = gris[i] <= seuil;
    if (inverser) noir = !noir;
    const v = noir ? 0 : 255;
    p[4 * i] = p[4 * i + 1] = p[4 * i + 2] = v;
    p[4 * i + 3] = 255;
  }
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.putImageData(img, pad, pad);
  return c;
}

function otsu(histo, total) {
  let somme = 0;
  for (let i = 0; i < 256; i++) somme += i * histo[i];
  let sommeB = 0;
  let poidsB = 0;
  let meilleur = 0;
  let seuil = 127;
  for (let i = 0; i < 256; i++) {
    poidsB += histo[i];
    if (!poidsB) continue;
    const poidsF = total - poidsB;
    if (!poidsF) break;
    sommeB += i * histo[i];
    const mB = sommeB / poidsB;
    const mF = (somme - sommeB) / poidsF;
    const v = poidsB * poidsF * (mB - mF) ** 2;
    if (v > meilleur) { meilleur = v; seuil = i; }
  }
  return seuil;
}

async function lireAuto() {
  if (!flux || !etat.zone) return;
  const etatTexte = $("auto-etat");
  $("auto-resultat").hidden = true;
  $("lire-auto").disabled = true;
  try {
    etatTexte.textContent = "Préparation de la lecture (la première fois : téléchargement ~15 Mo)…";
    const w = await obtenirOcr();
    etatTexte.textContent = "Rafale en cours : garde le téléphone immobile 3 s…";
    const images = await capturerRafale();
    const { base, rate } = cad();
    const k = rate / base;
    const lectures = [];
    const deja = new Set();
    const apercus = {};
    const lire = async (i) => {
      deja.add(i);
      const toile = preparer(await images[i].bitmap);
      const { data } = await w.recognize(toile);
      apercus[i] = { toile, texte: data.text.trim() };
      lectures.push({ i, t: images[i].t, s: secondesLues(data.text) });
      etatTexte.textContent = `Lecture… ${lectures.length} image(s) lue(s)`;
    };
    for (let i = 0; i < images.length; i += 6) await lire(i);
    let analyse = analyserRafale(lectures, k);
    while (analyse && lectures.length < MAX_LECTURES) {
      const m = prochaineImage(lectures, analyse, deja);
      if (m === null) break;
      await lire(m);
      analyse = analyserRafale(lectures, k);
    }
    images.forEach((im) => im.bitmap.then((b) => b.close()));
    afficherResultat(analyse, apercus, images, base, rate);
  } catch (e) {
    etatTexte.textContent = `Échec de la lecture : ${e.message || e}`;
  } finally {
    majBoutonsCamera();
  }
}

function afficherResultat(analyse, apercus, images, base, rate) {
  const etatTexte = $("auto-etat");
  if (!analyse || analyse.retenues.length < 4) {
    etatTexte.textContent = "TC non lu. Vérifie la zone (bien serrée sur les chiffres), la netteté "
      + "et les reflets, ou utilise Figer + saisie.";
    const premier = Object.values(apercus)[0];
    if (premier) montrerApercu(premier);
    $("auto-texte").textContent = "";
    $("auto-valider").disabled = true;
    return;
  }
  const ancre = ancreLecture(analyse, base, rate);
  ancre.methode = images[0].methode;
  ancre.latence_ms = Number(etat.latence) || 0;
  resultatAuto = ancre;
  // aperçu et TC affiché : la dernière image retenue de la rafale
  const derniere = analyse.retenues.reduce((a, b) => (b.i > a.i ? b : a));
  montrerApercu(apercus[derniere.i]);
  const tcLu = ecrireTc(tcA(ancre, derniere.t), base).slice(0, 8);
  const prec = Math.round(analyse.precision_ms);
  let txt = `Lu : ${tcLu} · ${ancre.lectures} lectures concordantes · précision ±${prec} ms`;
  if (prec > 1000 / rate) txt += " ⚠ peu précis : relance (au moins un changement de seconde)";
  $("auto-texte").textContent = txt;
  $("auto-valider").disabled = false;
  $("auto-resultat").hidden = false;
  etatTexte.textContent = "";
}

function montrerApercu({ toile, texte }) {
  const c = $("auto-apercu");
  c.width = toile.width;
  c.height = toile.height;
  c.getContext("2d").drawImage(toile, 0, 0);
  $("auto-brut").textContent = `Texte lu sur cette image : « ${texte} »`;
  $("auto-resultat").hidden = false;
}

$("camera").addEventListener("click", ouvrirCamera);
$("figer").addEventListener("click", figer);
$("valider").addEventListener("click", valider);
$("tc-lu").addEventListener("keydown", (e) => { if (e.key === "Enter") valider(); });
$("definir-zone").addEventListener("click", () => {
  traceZone = !traceZone;
  majBoutonsCamera();
});
$("lire-auto").addEventListener("click", lireAuto);
$("zoom").addEventListener("input", changerZoom);
$("video").addEventListener("resize", majInfoCamera); // résolution connue ou changée
$("auto-valider").addEventListener("click", () => {
  if (!resultatAuto) return;
  ajouterSync(resultatAuto);
  resultatAuto = null;
  $("auto-resultat").hidden = true;
  arreterCamera();
  ouvrirOnglet("marqueurs");
});
$("auto-annuler").addEventListener("click", () => {
  resultatAuto = null;
  $("auto-resultat").hidden = true;
  $("auto-texte").textContent = "";
});
lierZone();
