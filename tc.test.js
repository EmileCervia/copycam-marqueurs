// Tests des calculs de TC : `node --test phone/`
const test = require("node:test");
const assert = require("node:assert/strict");
const tc = require("./tc.js");

test("lecture et écriture d'un TC", () => {
  const f = tc.lireTc("10:23:45:12", 25);
  assert.equal(f, ((10 * 60 + 23) * 60 + 45) * 25 + 12);
  assert.equal(tc.ecrireTc(f, 25), "10:23:45:12");
  assert.equal(tc.lireTc("10234512", 25), f);
});

test("TC invalides refusés", () => {
  assert.equal(tc.lireTc("10:23:45", 25), null);
  assert.equal(tc.lireTc("10:23:45:25", 25), null); // image 25 n'existe pas à 25 i/s
  assert.equal(tc.lireTc("24:00:00:00", 25), null);
  assert.equal(tc.lireTc("10:23:45:29", 30), (((10 * 60 + 23) * 60 + 45) * 30) + 29);
});

test("le TC avance avec l'horloge du téléphone", () => {
  const { base, rate } = tc.cadence("25");
  const ancre = tc.ancrePhoto(1_000_000, tc.lireTc("10:00:00:00", base), base, rate);
  assert.equal(tc.ecrireTc(tc.tcA(ancre, 1_000_000 + 2_000), base), "10:00:02:00");
  assert.equal(tc.ecrireTc(tc.tcA(ancre, 1_000_000 + 1_000 + 40), base), "10:00:01:01");
});

test("29,97 non drop : le TC prend du retard sur l'horloge", () => {
  const { base, rate } = tc.cadence("29.97");
  const ancre = { t: 0, frames: 0, base, rate, source: "photo" };
  // une heure réelle = 107 892 images à 29,97, affichées en 30 i/s → 00:59:56:12
  assert.equal(tc.ecrireTc(tc.tcA(ancre, 3_600_000), base), "00:59:56:12");
});

test("passage de minuit", () => {
  const { base, rate } = tc.cadence("25");
  const ancre = tc.ancrePhoto(0, tc.lireTc("23:59:59:24", base), base, rate);
  assert.equal(tc.ecrireTc(tc.tcA(ancre, 1_000), base), "00:00:00:24");
});

test("heure du jour", () => {
  const t = new Date(2026, 11, 20, 14, 30, 15, 500).getTime();
  const ancre = tc.ancreHeureDuJour(t, 25);
  assert.equal(tc.ecrireTc(tc.tcA(ancre, t), 25), "14:30:15:12");
});

test("écart entre deux synchros (dérive)", () => {
  const { base, rate } = tc.cadence("25");
  const a = tc.ancrePhoto(0, tc.lireTc("10:00:00:00", base), base, rate);
  const b = tc.ancrePhoto(3_600_000, tc.lireTc("11:00:00:03", base), base, rate);
  assert.ok(Math.abs(tc.ecart(a, b) - 3) < 1e-9);
  const c = tc.ancrePhoto(3_600_000, tc.lireTc("10:59:59:22", base), base, rate);
  assert.ok(Math.abs(tc.ecart(a, c) + 3) < 1e-9);
});
