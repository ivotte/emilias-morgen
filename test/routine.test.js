import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { erstellePlan, faelligeAnsagen, parseZeit, zustand } from "../routine.js";

const config = JSON.parse(readFileSync(new URL("../config.json", import.meta.url)));
const beispiel = {
  name: "Mia",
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
    [z("06:55"), "bald", 0],
    [z("07:00"), "jetzt", 0],
    [z("07:20"), "bald", 1],
    [z("07:25"), "jetzt", 1],
    [z("07:30"), "bald", 2],
    [z("07:35"), "jetzt", 2],
    [z("07:40"), "ende", undefined],
  ]);
});

test("Phasengrenzen", () => {
  assert.equal(zustand(plan, z("06:59:59")).art, "warten");
  assert.equal(zustand(plan, z("07:00")).index, 0);
  assert.equal(zustand(plan, z("07:25")).index, 1);
  assert.equal(zustand(plan, z("07:39:59")).index, 2);
  assert.equal(zustand(plan, z("07:40")).art, "ende");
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
});
