// CopyCam Marqueurs : état, marqueurs, envoi, réglages. Calculs de TC : tc.js ; synchro par la
// caméra : synchro.js ; LTC au micro : micro.js.
"use strict";

const VERSION = "proto-4";
const CLE = "copycam-marqueurs.v1";
const COULEURS = ["#5c5", "#fd4", "#f94", "#f55", "#6bf", "#c8f"];
const BOUTONS_DEFAUT = "Bonne prise, Moment, À revoir, Coupe";
const APPUI_LONG_MS = 500;

const $ = (id) => document.getElementById(id);

// --- État, sauvegardé à chaque changement : un téléphone qui s'éteint ne perd rien ----------
let etat = charger();

function charger() {
  let e = null;
  try {
    e = JSON.parse(localStorage.getItem(CLE));
  } catch (_) { /* état illisible : on repart de zéro */ }
  if (!e || !Array.isArray(e.marqueurs)) {
    e = {
      cameras: "A", actives: null, fps: "25", boutons: BOUTONS_DEFAUT, latence: 0,
      mesure: false, adresse: "", zone: null, syncs: [], marqueurs: [], debut: Date.now(),
    };
  }
  if (e.camera !== undefined && e.cameras === undefined) e.cameras = e.camera; // proto-3
  delete e.camera;
  return e;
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

function listeCameras() {
  const l = String(etat.cameras || "").split(",").map((s) => s.trim()).filter(Boolean);
  return l.length ? l : ["A"];
}

function camerasActives() {
  const toutes = listeCameras();
  const a = (etat.actives || toutes).filter((c) => toutes.includes(c));
  return a.length ? a : toutes;
}

// TC d'un instant, avec toutes les synchros (dérive répartie) : texte ou null.
function tcTexte(t) {
  if (t === null || t === undefined || !etat.syncs.length) return null;
  return ecrireTc(tcCorrige(etat.syncs, t), etat.syncs[0].base);
}

// --- Onglets -------------------------------------------------------------------------------
function ouvrirOnglet(nom) {
  document.querySelectorAll("nav button").forEach((b) =>
    b.classList.toggle("actif", b.dataset.onglet === nom));
  document.querySelectorAll(".onglet").forEach((s) => s.classList.toggle("actif", s.id === nom));
  if (nom !== "synchro") {
    arreterCamera();
    arreterMicro();
  } else {
    dessinerZone();
  }
}
document.querySelectorAll("nav button").forEach((b) =>
  b.addEventListener("click", () => ouvrirOnglet(b.dataset.onglet)));

// --- Affichage du TC courant ---------------------------------------------------------------
function boucleTc() {
  const a = ancre();
  $("tc").textContent = a ? ecrireTc(tcA(a, Date.now()), a.base) : "--:--:--:--";
  requestAnimationFrame(boucleTc);
}

const NOMS_SOURCES = {
  heure: "Heure du jour", photo: "Synchro photo", auto: "Lecture auto", ltc: "Synchro LTC",
};

function majEtat() {
  const a = ancre();
  const el = $("etat");
  const fin = ` · ${camerasActives().join(", ")} · ${etat.fps} i/s`;
  if (!a) {
    el.textContent = "Pas de synchro : onglet Synchro";
    el.className = "etat attention";
    return;
  }
  if (a.source === "heure") {
    el.textContent = `Heure du jour${fin}`;
    el.className = "etat ok";
    return;
  }
  const min = Math.round((Date.now() - a.t) / 60000);
  const age = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
  el.textContent = `${NOMS_SOURCES[a.source] || "Synchro"} il y a ${age}${fin}`;
  el.className = min > 240 ? "etat attention" : "etat ok";
}
setInterval(majEtat, 15000);

// --- Marqueurs -----------------------------------------------------------------------------
function noms() {
  return etat.boutons.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 6);
}

function dessinerCameras() {
  const zone = $("cameras");
  zone.innerHTML = "";
  const toutes = listeCameras();
  zone.hidden = toutes.length < 2;
  const actives = camerasActives();
  for (const c of toutes) {
    const b = document.createElement("button");
    b.textContent = c;
    b.className = actives.includes(c) ? "puce active" : "puce";
    b.addEventListener("click", () => {
      const a = new Set(camerasActives());
      if (a.has(c) && a.size > 1) a.delete(c); else a.add(c);
      etat.actives = toutes.filter((x) => a.has(x));
      sauver();
      dessinerCameras();
      majEtat();
    });
    zone.appendChild(b);
  }
}

function dessinerBoutons() {
  const zone = $("boutons");
  zone.innerHTML = "";
  noms().forEach((nom, i) => {
    const couleur = COULEURS[i % COULEURS.length];
    const b = document.createElement("button");
    b.textContent = nom;
    b.style.background = couleur;
    // pointerdown (doigt posé) plutôt que click (doigt levé) : ~100 ms de mieux.
    // Appui long : le marqueur devient une plage, jusqu'au relâcher.
    b.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      try {
        b.setPointerCapture(ev.pointerId); // garder le relâcher même si le doigt glisse
      } catch (_) { /* sans capture, le relâcher reste détecté sur le bouton */ }
      const m = marquer(nom, couleur);
      let plage = false;
      const minuteur = setTimeout(() => {
        plage = true;
        b.classList.add("plage");
        b.textContent = `${nom} ●`;
        if (navigator.vibrate) navigator.vibrate([20, 60, 20]);
      }, APPUI_LONG_MS);
      const relacher = () => {
        clearTimeout(minuteur);
        b.removeEventListener("pointerup", relacher);
        b.removeEventListener("pointercancel", relacher);
        if (!plage) return;
        m.fin = Date.now();
        b.classList.remove("plage");
        b.textContent = nom;
        sauver();
        dessinerListe();
      };
      b.addEventListener("pointerup", relacher);
      b.addEventListener("pointercancel", relacher);
    });
    b.addEventListener("contextmenu", (ev) => ev.preventDefault());
    zone.appendChild(b);
  });
}

function marquer(nom, couleur) {
  const t = Date.now();
  const m = {
    i: etat.marqueurs.length, t, fin: null, nom, couleur, note: "",
    cameras: camerasActives(),
  };
  etat.marqueurs.push(m);
  sauver();
  if (navigator.vibrate) navigator.vibrate(30);
  if (etat.mesure) flasher(tcTexte(t) || "SANS TC");
  dessinerListe();
  return m;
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
  const plusieurs = listeCameras().length > 1;
  for (const m of etat.marqueurs.slice(-50).reverse()) {
    const li = document.createElement("li");
    li.value = m.i + 1;
    li.innerHTML = `<span class="t"></span><span class="pastille"></span><span class="n"></span>`;
    let tc = tcTexte(m.t) || "sans TC";
    if (m.fin) tc += ` → ${tcTexte(m.fin) || "?"}`;
    li.querySelector(".t").textContent = tc;
    li.querySelector(".pastille").style.background = m.couleur;
    const cams = plusieurs && m.cameras ? ` [${m.cameras.join(", ")}]` : "";
    li.querySelector(".n").textContent = m.nom + cams + (m.note ? ` — ${m.note}` : "");
    liste.appendChild(li);
  }
}

// --- Points de synchro ---------------------------------------------------------------------
function ajouterSync(nouvelle) {
  const avant = ancre();
  if (avant && avant.source !== "heure" && nouvelle.source !== "heure"
      && avant.base === nouvelle.base) {
    nouvelle.ecart_images = ecart(avant, nouvelle);
    nouvelle.depuis_min = (nouvelle.t - avant.t) / 60000;
  }
  etat.syncs.push(nouvelle);
  sauver();
  dessinerSyncs();
  dessinerListe(); // les TC des marqueurs sont recalculés avec la nouvelle synchro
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
      let txt = `${quand} → ${ecrireTc(s.frames, s.base)} · ${NOMS_SOURCES[s.source] || s.source}`;
      if (s.methode) txt += ` (${s.methode})`;
      if (s.precision_ms !== undefined) txt += ` ±${Math.round(s.precision_ms)} ms`;
      if (s.dispersion_ms !== undefined) txt += ` ±${Math.round(s.dispersion_ms)} ms`;
      if (s.ecart_images !== undefined && Math.abs(s.ecart_images) > SAUT_MAX_S * s.base) {
        txt += " · TC changé depuis la synchro précédente";
      } else if (s.ecart_images !== undefined) {
        txt += ` · écart ${s.ecart_images.toFixed(1)} im. en ${Math.round(s.depuis_min)} min`;
      }
      li.textContent = txt;
    }
    liste.appendChild(li);
  });
}

$("heure-du-jour").addEventListener("click", () => {
  ajouterSync(ancreHeureDuJour(Date.now(), cad().base));
  ouvrirOnglet("marqueurs");
});

// --- Envoi ---------------------------------------------------------------------------------
function fichier() {
  const { base, rate } = cad();
  return {
    format: "copycam-marqueurs", version: 2, application: VERSION,
    exporte: new Date().toISOString(),
    appareil: navigator.userAgent,
    session: { cameras: listeCameras(), fps: etat.fps, base, rate, debut: etat.debut },
    syncs: etat.syncs,
    // TC recalculés avec toutes les synchros ; heures brutes gardées pour CopyCam
    marqueurs: etat.marqueurs.map((m) => ({
      ...m, tc: tcTexte(m.t), tc_fin: m.fin ? tcTexte(m.fin) : null,
    })),
  };
}

function nomFichier() {
  const d = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "_");
  const cams = listeCameras().join("").replace(/[^\w-]/g, "") || "cam";
  return `marqueurs_${cams}_${d}.ccmarkers`;
}

// gzip + base64url, pour faire tenir les marqueurs dans le lien
async function compresser(texte) {
  const flot = new Blob([texte]).stream().pipeThrough(new CompressionStream("gzip"));
  const octets = new Uint8Array(await new Response(flot).arrayBuffer());
  let bin = "";
  for (let i = 0; i < octets.length; i += 0x8000) {
    bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Envoi par lien : on ouvre la page du PC avec les données après le « # » ; c'est elle qui les
// lit et les poste chez elle. Une navigation vers http est permise depuis une page https.
$("envoyer").addEventListener("click", async () => {
  const adresse = $("adresse").value.trim();
  if (!/^https?:\/\/.+\/p\/[^/#?]+$/.test(adresse)) {
    alert("Adresse du PC invalide : scanne le QR code affiché par le récepteur.");
    return;
  }
  etat.adresse = adresse;
  sauver();
  if (!("CompressionStream" in window)) {
    alert("Navigateur trop ancien pour l'envoi : utilise « Exporter le fichier ».");
    return;
  }
  location.href = `${adresse}#gz=${await compresser(JSON.stringify(fichier()))}`;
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
    cameras: etat.cameras, actives: etat.actives, fps: etat.fps, boutons: etat.boutons,
    latence: etat.latence, mesure: etat.mesure, adresse: etat.adresse, zone: etat.zone,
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
  dessinerCameras();
  dessinerBoutons();
  dessinerListe();
  dessinerSyncs();
  majEtat();
  $("adresse").value = etat.adresse || "";
}

// --- Démarrage (après le chargement de tous les scripts) -----------------------------------
function demarrer() {
  if (!etat.boutons) etat.boutons = BOUTONS_DEFAUT;
  lierReglage("r-cameras", "cameras");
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
window.addEventListener("DOMContentLoaded", demarrer);
