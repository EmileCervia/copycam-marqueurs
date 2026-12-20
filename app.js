// CopyCam Marqueurs — prototype. Les calculs de TC sont dans tc.js.
"use strict";

const VERSION = "proto-1";
const CLE = "copycam-marqueurs.v1";
const COULEURS = ["#5c5", "#fd4", "#f94", "#f55", "#6bf", "#c8f"];
const BOUTONS_DEFAUT = "Bonne prise, Moment, À revoir, Coupe";

const $ = (id) => document.getElementById(id);

// --- État, sauvegardé à chaque changement : un téléphone qui s'éteint ne perd rien ----------
let etat = charger();

function charger() {
  try {
    const e = JSON.parse(localStorage.getItem(CLE));
    if (e && Array.isArray(e.marqueurs)) return e;
  } catch (_) { /* état illisible : on repart de zéro */ }
  return {
    camera: "A", fps: "25", boutons: BOUTONS_DEFAUT, latence: 0, mesure: false,
    adresse: "", syncs: [], marqueurs: [], debut: Date.now(),
  };
}

function sauver() {
  localStorage.setItem(CLE, JSON.stringify(etat));
}

function ancre() {
  return etat.syncs.length ? etat.syncs[etat.syncs.length - 1] : null;
}

function cad() {
  return cadence(etat.fps);
}

// --- Onglets -------------------------------------------------------------------------------
function ouvrirOnglet(nom) {
  document.querySelectorAll("nav button").forEach((b) =>
    b.classList.toggle("actif", b.dataset.onglet === nom));
  document.querySelectorAll(".onglet").forEach((s) => s.classList.toggle("actif", s.id === nom));
  if (nom !== "synchro") arreterCamera();
}
document.querySelectorAll("nav button").forEach((b) =>
  b.addEventListener("click", () => ouvrirOnglet(b.dataset.onglet)));

// --- Affichage du TC courant ---------------------------------------------------------------
function boucleTc() {
  const a = ancre();
  $("tc").textContent = a ? ecrireTc(tcA(a, Date.now()), a.base) : "--:--:--:--";
  requestAnimationFrame(boucleTc);
}

function majEtat() {
  const a = ancre();
  const el = $("etat");
  if (!a) {
    el.textContent = "Pas de synchro : onglet Synchro";
    el.className = "etat attention";
    return;
  }
  if (a.source === "heure") {
    el.textContent = `Heure du jour · caméra ${etat.camera} · ${etat.fps} i/s`;
    el.className = "etat ok";
    return;
  }
  const min = Math.round((Date.now() - a.t) / 60000);
  const age = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  el.textContent = `Synchro photo il y a ${age} · caméra ${etat.camera} · ${etat.fps} i/s`;
  el.className = min > 240 ? "etat attention" : "etat ok";
}
setInterval(majEtat, 15000);

// --- Marqueurs -----------------------------------------------------------------------------
function noms() {
  return etat.boutons.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6);
}

function dessinerBoutons() {
  const zone = $("boutons");
  zone.innerHTML = "";
  noms().forEach((nom, i) => {
    const b = document.createElement("button");
    b.textContent = nom;
    b.style.background = COULEURS[i % COULEURS.length];
    // pointerdown (doigt posé) plutôt que click (doigt levé) : ~100 ms de mieux
    b.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      marquer(nom, COULEURS[i % COULEURS.length]);
    });
    zone.appendChild(b);
  });
}

function marquer(nom, couleur) {
  const t = Date.now();
  const a = ancre();
  const frames = a ? tcA(a, t) : null;
  const m = {
    i: etat.marqueurs.length, t, nom, couleur, note: "",
    tc: a ? ecrireTc(frames, a.base) : null,
    frames: a ? Math.floor(frames) : null,
    sync: a ? etat.syncs.length - 1 : null,
  };
  etat.marqueurs.push(m);
  sauver();
  if (navigator.vibrate) navigator.vibrate(30);
  if (etat.mesure) flasher(m.tc || "SANS TC");
  dessinerListe();
}

function flasher(texte) {
  const f = $("flash");
  f.textContent = texte;
  f.hidden = false;
  setTimeout(() => { f.hidden = true; }, 300);
}

$("noter").addEventListener("click", () => {
  const dernier = etat.marqueurs[etat.marqueurs.length - 1];
  if (!dernier) return;
  dernier.note = $("note").value.trim();
  $("note").value = "";
  sauver();
  dessinerListe();
});

function dessinerListe() {
  const liste = $("liste");
  liste.innerHTML = "";
  for (const m of etat.marqueurs.slice(-50).reverse()) {
    const li = document.createElement("li");
    li.value = m.i + 1;
    li.innerHTML = `<span class="t"></span><span class="pastille"></span><span class="n"></span>`;
    li.querySelector(".t").textContent = m.tc || "sans TC";
    li.querySelector(".pastille").style.background = m.couleur;
    li.querySelector(".n").textContent = m.nom + (m.note ? ` — ${m.note}` : "");
    liste.appendChild(li);
  }
}

// --- Synchro par photo de l'afficheur ------------------------------------------------------
let flux = null;
let derniereImage = null; // { perf, methode } de la dernière image vidéo reçue
let enAttente = null; // heure (ms) de l'image figée, en attente du TC lu

async function ouvrirCamera() {
  if (!navigator.mediaDevices || !window.isSecureContext) {
    alert("Caméra indisponible : la page doit être ouverte en https.");
    return;
  }
  try {
    flux = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false,
    });
  } catch (e) {
    alert(`Caméra refusée ou indisponible : ${e.message}`);
    return;
  }
  const v = $("video");
  v.srcObject = flux;
  await v.play();
  v.hidden = false;
  $("fige").hidden = true;
  $("figer").disabled = false;
  $("figer").textContent = "Figer";
  enAttente = null;
  $("valider").disabled = true;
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
}

function arreterCamera() {
  if (flux) flux.getTracks().forEach((p) => p.stop());
  flux = null;
  derniereImage = null;
  $("figer").disabled = true;
}

function figer() {
  const v = $("video");
  if (!flux) return;
  if (enAttente !== null) { // « Reprendre »
    enAttente = null;
    v.hidden = false;
    $("fige").hidden = true;
    $("figer").textContent = "Figer";
    $("valider").disabled = true;
    return;
  }
  const img = derniereImage || { perf: performance.now(), methode: "clic" };
  // heure du téléphone de l'image : on part de maintenant et on recule de l'âge de l'image
  const t = Date.now() - (performance.now() - img.perf) - (Number(etat.latence) || 0);
  const c = $("fige");
  c.width = v.videoWidth;
  c.height = v.videoHeight;
  c.getContext("2d").drawImage(v, 0, 0);
  v.hidden = true;
  c.hidden = false;
  enAttente = { t, methode: img.methode };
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

function ajouterSync(nouvelle) {
  const avant = ancre();
  if (avant && avant.source === "photo" && avant.base === nouvelle.base) {
    nouvelle.ecart_images = ecart(avant, nouvelle);
    nouvelle.depuis_min = (nouvelle.t - avant.t) / 60000;
  }
  etat.syncs.push(nouvelle);
  sauver();
  dessinerSyncs();
  majEtat();
}

function dessinerSyncs() {
  const liste = $("syncs");
  liste.innerHTML = "";
  etat.syncs.forEach((s) => {
    const li = document.createElement("li");
    const quand = new Date(s.t).toLocaleTimeString("fr-FR");
    if (s.source === "heure") {
      li.textContent = "Heure du jour";
    } else {
      let txt = `${quand} → ${ecrireTc(s.frames, s.base)} (${s.methode})`;
      if (s.ecart_images !== undefined) {
        txt += ` · écart ${s.ecart_images.toFixed(1)} im. en ${Math.round(s.depuis_min)} min`;
      }
      li.textContent = txt;
    }
    liste.appendChild(li);
  });
}

$("camera").addEventListener("click", ouvrirCamera);
$("figer").addEventListener("click", figer);
$("valider").addEventListener("click", valider);
$("tc-lu").addEventListener("keydown", (e) => { if (e.key === "Enter") valider(); });
$("heure-du-jour").addEventListener("click", () => {
  ajouterSync(ancreHeureDuJour(Date.now(), cad().base));
  ouvrirOnglet("marqueurs");
});

// --- Envoi ---------------------------------------------------------------------------------
function fichier() {
  const { base, rate } = cad();
  return {
    format: "copycam-marqueurs", version: 1, application: VERSION,
    exporte: new Date().toISOString(),
    appareil: navigator.userAgent,
    session: { camera: etat.camera, fps: etat.fps, base, rate, debut: etat.debut },
    syncs: etat.syncs,
    marqueurs: etat.marqueurs,
  };
}

function nomFichier() {
  const d = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "_");
  return `marqueurs_${etat.camera.replace(/[^\w-]/g, "") || "cam"}_${d}.ccmarkers`;
}

function adresseValide() {
  const adresse = $("adresse").value.trim();
  if (!/^https?:\/\/.+\/p\/[^/#?]+$/.test(adresse)) {
    alert("Adresse du PC invalide : scanne le QR code affiché par le récepteur.");
    return null;
  }
  etat.adresse = adresse;
  sauver();
  return adresse;
}

// gzip + base64url, pour faire tenir les marqueurs dans le lien
async function compresser(texte) {
  const flux = new Blob([texte]).stream().pipeThrough(new CompressionStream("gzip"));
  const octets = new Uint8Array(await new Response(flux).arrayBuffer());
  let bin = "";
  for (let i = 0; i < octets.length; i += 0x8000) {
    bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Envoi par lien : on ouvre la page du PC avec les données après le « # » (jamais envoyé
// sur le réseau tel quel) ; c'est la page du PC qui les lit et les poste chez elle.
// Une navigation vers http est permise depuis une page https, sans avertissement.
$("envoyer").addEventListener("click", async () => {
  const adresse = adresseValide();
  if (!adresse) return;
  if (!("CompressionStream" in window)) {
    alert("Navigateur trop ancien pour l'envoi par lien : essaie « Envoyer (formulaire) ».");
    return;
  }
  location.href = `${adresse}#gz=${await compresser(JSON.stringify(fichier()))}`;
});

// Envoi par formulaire : plus simple, mais Chrome avertit « formulaire non sécurisé ».
$("envoyer-formulaire").addEventListener("click", () => {
  const adresse = adresseValide();
  if (!adresse) return;
  const f = $("formulaire");
  f.action = adresse;
  $("donnees").value = JSON.stringify(fichier());
  f.submit();
});

$("exporter").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(fichier(), null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nomFichier();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

$("partager").addEventListener("click", async () => {
  const f = new File([JSON.stringify(fichier(), null, 1)], nomFichier(),
    { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: f.name }); } catch (_) { /* annulé */ }
  } else {
    alert("Partage de fichier non disponible : utilise « Exporter le fichier ».");
  }
});

$("effacer").addEventListener("click", () => {
  if (!confirm(`Effacer les ${etat.marqueurs.length} marqueurs et les synchros ?`)) return;
  const garder = {
    camera: etat.camera, fps: etat.fps, boutons: etat.boutons,
    latence: etat.latence, mesure: etat.mesure, adresse: etat.adresse,
  };
  localStorage.removeItem(CLE);
  etat = { ...charger(), ...garder };
  sauver();
  toutRedessiner();
});

// --- Réglages ------------------------------------------------------------------------------
function lierReglage(id, cle, type) {
  const el = $(id);
  const lire = () => (type === "case" ? el.checked : el.value);
  if (type === "case") el.checked = !!etat[cle]; else el.value = etat[cle];
  el.addEventListener("change", () => {
    if (cle === "fps" && etat.syncs.length && lire() !== etat.fps) {
      if (!confirm("Changer de cadence efface les points de synchro. Continuer ?")) {
        el.value = etat.fps;
        return;
      }
      etat.syncs = [];
    }
    etat[cle] = lire();
    sauver();
    toutRedessiner();
  });
}

function toutRedessiner() {
  dessinerBoutons();
  dessinerListe();
  dessinerSyncs();
  majEtat();
  $("adresse").value = etat.adresse || "";
}

// --- Démarrage -----------------------------------------------------------------------------
function demarrer() {
  if (!etat.boutons) etat.boutons = BOUTONS_DEFAUT;
  lierReglage("r-camera", "camera");
  lierReglage("r-fps", "fps");
  lierReglage("r-boutons", "boutons");
  lierReglage("r-latence", "latence");
  lierReglage("r-mesure", "mesure", "case");
  $("version").textContent = `CopyCam Marqueurs ${VERSION}`;

  // QR code du récepteur : ?envoi=http://ip:port/p/jeton
  const params = new URLSearchParams(location.search);
  if (params.get("envoi")) {
    etat.adresse = params.get("envoi");
    sauver();
    history.replaceState(null, "", location.pathname);
  }
  toutRedessiner();
  if (params.has("envoi")) ouvrirOnglet("envoi");
  requestAnimationFrame(boucleTc);

  // Garder l'écran allumé pendant le tournage
  const garderEveille = () => {
    if (navigator.wakeLock && document.visibilityState === "visible") {
      navigator.wakeLock.request("screen").catch(() => {});
    }
  };
  document.addEventListener("visibilitychange", garderEveille);
  garderEveille();

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

demarrer();
