// Erzeugt alle Ansagen aus config.json mit ElevenLabs und legt sie in audio/ ab.
//   npm run ansagen              fehlende oder geänderte Ansagen erzeugen
//   npm run ansagen -- --stimme  vorher eine andere Stimme auswählen
// Der API-Schlüssel wird verdeckt abgefragt (oder aus ELEVENLABS_API_KEY gelesen) und nirgends gespeichert.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { erstellePlan, sprechtexte } from "../routine.js";

const pfad = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const API = process.env.ELEVENLABS_API_URL ?? "https://api.elevenlabs.io";

function frageVerdeckt(text) {
  if (!process.stdin.isTTY) throw new Error("Bitte in einem Terminal starten oder ELEVENLABS_API_KEY setzen.");
  process.stdin.setRawMode(true); // vor der Frage, damit nichts sichtbar wird
  process.stdout.write(text);
  return new Promise((ok) => {
    let eingabe = "";
    const lies = (stueck) => {
      for (const z of stueck.toString()) {
        if (z === "\u0003") { process.stdin.setRawMode(false); process.exit(130); }
        if (z === "\r" || z === "\n") {
          process.stdin.off("data", lies); process.stdin.setRawMode(false); process.stdin.pause();
          process.stdout.write("\n");
          return ok(eingabe.trim());
        }
        if (z === "\u007f") eingabe = eingabe.slice(0, -1); else eingabe += z;
      }
    };
    process.stdin.on("data", lies); process.stdin.resume();
  });
}
async function frage(text) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(text)).trim(); } finally { rl.close(); }
}

let schluessel;
async function api(weg, init = {}) {
  const antwort = await fetch(API + weg, { ...init, headers: { "xi-api-key": schluessel, "Content-Type": "application/json" } });
  if (antwort.ok) return antwort;
  const text = await antwort.text();
  let grund = text.slice(0, 300);
  try { const d = JSON.parse(text).detail; grund = d?.message ?? JSON.stringify(d); } catch { /* kein JSON */ }
  throw new Error(`ElevenLabs meldet Fehler ${antwort.status}: ${grund}`);
}

async function erzeuge(text, stimme) {
  const antwort = await api(`/v1/text-to-speech/${encodeURIComponent(stimme.id)}?output_format=mp3_44100_128`, {
    method: "POST",
    body: JSON.stringify({
      text,
      model_id: stimme.modell,
      // multilingual_v2 kennt language_code nicht und erkennt die Sprache selbst
      ...(stimme.modell.includes("multilingual_v2") ? {} : { language_code: "de" }),
    }),
  });
  return Buffer.from(await antwort.arrayBuffer());
}
const dateiFuer = (text, s) => `${createHash("sha1").update(`${s.id}|${s.modell}|${text}`).digest("hex").slice(0, 12)}.mp3`;
async function sichere(text, stimme) {
  const datei = dateiFuer(text, stimme);
  if (existsSync(pfad(`audio/${datei}`))) return datei;
  process.stdout.write(`  „${text}“ … `);
  writeFileSync(pfad(`audio/${datei}`), await erzeuge(text, stimme));
  console.log("fertig");
  return datei;
}

async function waehleStimme(modell, probe) {
  const { voices } = await (await api("/v2/voices?page_size=100")).json();
  const deutsch = (v) => v.labels?.language === "de" || (v.verified_languages ?? []).some((l) => l.language === "de");
  voices.sort((a, b) => deutsch(b) - deutsch(a));
  console.log("\nStimmen in deinem Konto (🇩🇪 = für Deutsch geprüft):\n");
  voices.forEach((v, i) => {
    const art = [v.labels?.gender, v.labels?.age, v.labels?.descriptive ?? v.labels?.description].filter(Boolean).join(", ");
    console.log(`${String(i + 1).padStart(3)}  ${deutsch(v) ? "🇩🇪" : "  "} ${v.name}${art ? `  (${art.replaceAll("_", " ")})` : ""}`);
  });
  for (;;) {
    const wahl = await frage("\nNummer (oder eine Voice-ID von elevenlabs.io): ");
    const id = /^\d{1,3}$/.test(wahl) ? voices[wahl - 1]?.voice_id : wahl;
    if (!id) { console.log("Diese Nummer gibt es nicht."); continue; }
    const stimme = { id, modell };
    let datei;
    try { datei = await sichere(probe, stimme); } catch (e) { console.log(`\n${e.message}`); continue; }
    if (process.platform === "darwin") spawnSync("afplay", [pfad(`audio/${datei}`)]);
    if (!/^n/i.test(await frage("Diese Stimme nehmen? [J/n] "))) return stimme;
    unlinkSync(pfad(`audio/${datei}`));
  }
}

try {
  const text = readFileSync(pfad("config.json"), "utf8");
  const config = JSON.parse(text);
  const texte = sprechtexte(erstellePlan(config));
  let stimme = { id: config.stimme?.id ?? "", modell: config.stimme?.modell ?? "eleven_v4" };

  schluessel = process.env.ELEVENLABS_API_KEY || await frageVerdeckt("ElevenLabs-API-Schlüssel (Eingabe bleibt unsichtbar): ");
  if (!schluessel) throw new Error("Kein Schlüssel eingegeben.");

  if (!stimme.id || process.argv.includes("--stimme")) {
    stimme = await waehleStimme(stimme.modell, texte[0]);
    const neu = text.replace(/("stimme"\s*:\s*\{\s*"id"\s*:\s*)"[^"]*"/, (_, vor) => vor + JSON.stringify(stimme.id));
    if (JSON.parse(neu).stimme?.id !== stimme.id) throw new Error(`Bitte "stimme": { "id": "${stimme.id}" } selbst in config.json eintragen.`);
    writeFileSync(pfad("config.json"), neu);
  }

  const alt = JSON.parse(readFileSync(pfad("audio/index.json"), "utf8"));
  const index = {};
  for (const t of texte) index[t] = await sichere(t, stimme);
  writeFileSync(pfad("audio/index.json"), JSON.stringify(index, null, 2) + "\n");
  for (const datei of Object.values(alt)) {
    if (!Object.values(index).includes(datei) && existsSync(pfad(`audio/${datei}`))) unlinkSync(pfad(`audio/${datei}`));
  }
  console.log(`\n✅ ${texte.length} Ansagen liegen in audio/.`);
} catch (fehler) {
  console.error(`\n❌ ${fehler.message}`);
  process.exitCode = 1;
}
