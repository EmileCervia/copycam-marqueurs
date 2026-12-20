// Synchro par LTC au micro : décodeur ltc.js, ancre ancreLtc (tc.js).
// Les blocs audio arrivent un peu après avoir été captés, jamais avant : comme SampleClock dans
// copycam/domain/live_log.py, on retient le décalage le plus précoce sur une fenêtre glissante.
"use strict";

class HorlogeEchantillons {
  constructor(rate, fenetreMs = 10000) {
    this.rate = rate;
    this.fenetreMs = fenetreMs;
    this.obs = []; // [heure perf (ms), décalage (ms)], décalages croissants
  }

  observe(fin, perf) {
    const decalage = perf - (fin / this.rate) * 1000;
    while (this.obs.length && this.obs[this.obs.length - 1][1] >= decalage) this.obs.pop();
    this.obs.push([perf, decalage]);
    while (this.obs.length > 1 && this.obs[0][0] < perf - this.fenetreMs) this.obs.shift();
  }

  versPerf(position) {
    return this.obs[0][1] + (position / this.rate) * 1000;
  }
}

let micro = null;

async function ouvrirMicro() {
  if (micro) return arreterMicro();
  if (!navigator.mediaDevices || !window.isSecureContext || !window.AudioWorkletNode) {
    alert("Micro indisponible : il faut une page en https et un navigateur récent.");
    return;
  }
  let flux;
  try {
    flux = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch (e) {
    alert(`Micro refusé ou indisponible : ${e.message}`);
    return;
  }
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule(`ltc-worklet.js?v=${VERSION}`);
  const noeud = new AudioWorkletNode(ctx, "capteur-ltc");
  const muet = ctx.createGain();
  muet.gain.value = 0; // le nœud doit être relié à la sortie pour tourner, mais sans son
  ctx.createMediaStreamSource(flux).connect(noeud);
  noeud.connect(muet).connect(ctx.destination);
  await ctx.resume();
  micro = {
    ctx, flux, noeud,
    decodeur: new LtcDecoder(ctx.sampleRate),
    horloge: new HorlogeEchantillons(ctx.sampleRate),
    points: [], longueurs: [], maxImage: 0, drop: false, dernier: null,
  };
  noeud.port.onmessage = (ev) => recevoirAudio(ev.data);
  $("micro").textContent = "Arrêter le micro";
  majMicro();
}

function arreterMicro() {
  if (!micro) return;
  micro.flux.getTracks().forEach((p) => p.stop());
  micro.ctx.close();
  micro = null;
  $("micro").textContent = "Écouter le micro";
  $("micro-valider").disabled = true;
  $("micro-etat").textContent = "";
}

function recevoirAudio({ echantillons, fin }) {
  const m = micro;
  if (!m) return;
  const perfMaintenant = performance.now();
  const ecartHorloges = Date.now() - perfMaintenant;
  m.horloge.observe(fin, perfMaintenant);
  const { base } = cad();
  for (const im of m.decodeur.feed(echantillons)) {
    m.longueurs.push(im.length);
    if (m.longueurs.length > 50) m.longueurs.shift();
    m.maxImage = Math.max(m.maxImage, im.frames);
    m.drop = im.drop;
    m.dernier = im;
    const t = m.horloge.versPerf(im.start) + ecartHorloges - (Number(etat.latence) || 0);
    const frames = ((im.hours * 60 + im.minutes) * 60 + im.seconds) * base + im.frames;
    m.points.push({ t, frames });
  }
  // on garde les 3 dernières secondes de LTC
  const limite = Date.now() - 3000;
  while (m.points.length && m.points[0].t < limite) m.points.shift();
}

function majMicro() {
  const m = micro;
  if (!m) return;
  const vu = Math.round(m.decodeur.peak * 100);
  let txt = `Niveau ${vu} %`;
  const frais = m.dernier && m.points.length && Date.now() - m.points[m.points.length - 1].t < 500;
  if (frais) {
    txt += ` · LTC ${ltcLabel(m.dernier)} · ${m.points.length} images`;
    const fps = ltcGuessFps(m.longueurs, m.decodeur.rate, m.maxImage, m.drop);
    if (fps && Math.abs(fps - Number(etat.fps)) > 0.01) {
      txt += ` · ⚠ le LTC semble à ${fps} i/s, réglage à ${etat.fps}`;
    }
    if (m.drop) txt += " · ⚠ drop frame non géré";
  } else {
    txt += vu < 2 ? " · silence" : " · pas de LTC reconnu";
  }
  $("micro-etat").textContent = txt;
  $("micro-valider").disabled = !frais || m.points.length < 25 || m.drop;
  setTimeout(majMicro, 200);
}

function validerMicro() {
  if (!micro) return;
  const { base, rate } = cad();
  const ancre = ancreLtc(micro.points, base, rate);
  if (!ancre) return;
  ancre.latence_ms = Number(etat.latence) || 0;
  ajouterSync(ancre);
  arreterMicro();
  ouvrirOnglet("marqueurs");
}

$("micro").addEventListener("click", ouvrirMicro);
$("micro-valider").addEventListener("click", validerMicro);
