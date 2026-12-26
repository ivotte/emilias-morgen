import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { erstellePlan, faelligeAnsagen, formatDauer, formatZeit, parseZeit, planAb, sprechtexte, startErlaubt, verschiebe, zieheVor, zustand } from "../routine.js";

const config = JSON.parse(readFileSync(new URL("../config.json", import.meta.url)));
const beispiel = {
  name: "Mia",
  startfenster: { von: "06:00", bis: "07:30" },
  phasen: [
    { start: "07:00", titel: "A" },
    { start: "07:25", titel: "B" },
    { start: "07:35", titel: "C" },
  ],
  ende: { zeit: "07:40" },
};
const plan = erstellePlan(beispiel);
const z = parseZeit;

test("die mitgelieferte config.json ist gültig", () => {
  assert.ok(erstellePlan(config).phasen.length > 0);
});

test("ein ganzer Morgen im Sekundentakt löst jede Ansage genau einmal aus", () => {
  const log = [];
  for (let t = z("06:50"); t < z("07:50"); t++) {
    for (const a of faelligeAnsagen(plan, t, t + 1)) log.push([t + 1, a.art, a.phase]);
  }
  assert.deepEqual(log, [
    [z("07:20"), "bald", 1],
    [z("07:25"), "jetzt", 1],
    [z("07:30"), "bald", 2],
    [z("07:35"), "jetzt", 2],
  ]);
});

test("Phasengrenzen und Überziehen", () => {
  assert.equal(zustand(plan, z("07:00")).index, 0);
  assert.equal(zustand(plan, z("07:25")).index, 1);
  assert.deepEqual(zustand(plan, z("07:39:59")), { index: 2, ueberzogen: null });
  assert.deepEqual(zustand(plan, z("07:40")), { index: 2, ueberzogen: 0 });
  assert.equal(formatDauer(zustand(plan, z("07:42:05")).ueberzogen), "2:05");
});

test("starten geht von 6:00 bis einschließlich 7:30", () => {
  const erwartet = { "05:59:59": "zuFrueh", "06:00": "ja", "07:30:59": "ja", "07:31": "zuSpaet" };
  for (const [zeit, ergebnis] of Object.entries(erwartet)) assert.equal(startErlaubt(plan, z(zeit)), ergebnis, zeit);
});

test("früher Start verlängert nur die erste Phase", () => {
  const frueh = planAb(plan, z("06:20"));
  assert.deepEqual([frueh.phasen[0].start, frueh.phasen[0].ende], [z("06:20"), z("07:25")]);
  assert.deepEqual(frueh.phasen.slice(1), plan.phasen.slice(1));
  assert.equal(zustand(frueh, z("06:20")).index, 0);
  assert.equal(planAb(plan, z("07:28")), plan);
});

test("nach einer Pause wird nur die aktuelle Phase nachgeholt", () => {
  const a = faelligeAnsagen(plan, z("07:10"), z("07:28"));
  assert.deepEqual(a.map((x) => [x.art, x.phase]), [["jetzt", 1]]);
  assert.deepEqual(faelligeAnsagen(plan, z("07:10"), z("07:23")), []);
  assert.deepEqual(faelligeAnsagen(plan, z("07:10"), z("09:00")), []);
});

test("fehlerhafte Konfigurationen werden verständlich abgelehnt", () => {
  assert.throws(() => z("7.25"), /Ungültige Uhrzeit/);
  assert.throws(() => z("25:00"), /Ungültige Uhrzeit/);
  assert.throws(() => erstellePlan({ ...beispiel, ende: { zeit: "07:30" } }), /muss aber vor/);
  assert.throws(() => erstellePlan({ ...beispiel, phasen: [] }), /phasen/);
  assert.throws(() => erstellePlan({ ...beispiel, startfenster: { von: "06:00", bis: "08:00" } }), /startfenster/);
});

test("sprechtexte enthält jede Ansage genau einmal", () => {
  assert.deepEqual(sprechtexte(plan), [
    "Guten Morgen, Mia!", "Noch 5 Minuten bis: B", "Jetzt: B",
    "Noch 5 Minuten bis: C", "Jetzt: C", "Super, Mia!",
  ]);
});

test("vorzeitig fertig: nächste Phase beginnt sofort und wird länger", () => {
  const neu = zieheVor(plan, 0, z("07:12"));
  assert.equal(zustand(neu, z("07:12")).index, 1);
  assert.deepEqual([neu.phasen[1].start, neu.phasen[1].ende], [z("07:12"), z("07:35")]);
  const log = [];
  for (let t = z("07:12"); t < z("07:45"); t++) for (const a of faelligeAnsagen(neu, t, t + 1)) log.push([t + 1, a.art, a.phase]);
  assert.deepEqual(log, [[z("07:30"), "bald", 2], [z("07:35"), "jetzt", 2]]);
  assert.equal(zieheVor(plan, 2, z("07:36")), plan);
});

test("verschobener Ablauf (Simulation in Echtzeit), auch über Mitternacht", () => {
  const spaet = verschiebe(plan, z("23:30"));
  assert.equal(startErlaubt(spaet, z("23:30:40")), "ja");
  assert.deepEqual([...spaet.phasen.map((p) => p.start), spaet.ende].map(formatZeit), ["23:30", "23:55", "0:05", "0:10"]);
  const log = [];
  for (let t = z("23:30"); t < z("23:30") + 3000; t++) for (const a of faelligeAnsagen(spaet, t, t + 1)) log.push([formatZeit(t + 1), a.art, a.phase]);
  assert.deepEqual(log, [["23:50", "bald", 1], ["23:55", "jetzt", 1], ["0:00", "bald", 2], ["0:05", "jetzt", 2]]);
  assert.equal(plan.start, z("07:00"));
});
