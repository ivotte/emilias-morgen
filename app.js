import { erstellePlan, faelligeAnsagen, formatDauer, formatZeit, parseZeit, planAb, sprechtexte, startErlaubt, zieheVor, zustand } from "./routine.js";

const $ = (id) => document.getElementById(id);
const fuchs = document.querySelector("#fuchs svg");
const params = new URLSearchParams(location.search);

let grundplan;        // aus config.json
let plan;             // für heute, ggf. mit verlängerter erster Phase
let takt = null;      // Intervall-ID, solange die Routine läuft
let zuletzt = 0;      // Uhrzeit des letzten Takts
let gezeigt = "";     // zuletzt aufgebaute Ansicht
let blaseTimer = 0;

/* ---------- Uhr (echt, oder simuliert für Probelauf und Tests) ---------- */

let simulation = null;
function simuliere(ab, tempo) { simulation = { ab, tempo, t0: performance.now() }; }
function jetzt() {
  if (simulation) return simulation.ab + ((performance.now() - simulation.t0) / 1000) * simulation.tempo;
  const d = new Date();
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + d.getMilliseconds() / 1000;
}

/* ---------- Ton ---------- */

let audio;
function tonBereit() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback"; // iPhone: auch bei Stummschalter
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== "running") audio.resume().catch(() => {});
  } catch { /* ohne Klang geht es auch */ }
}
function klang(toene, laut = 0.3) {
  if (!audio) return;
  toene.forEach((hz, i) => {
    const t = audio.currentTime + 0.03 + i * 0.17;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "triangle"; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(laut, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.75);
  });
}
const KLANG = { bald: [660, 880], jetzt: [523, 659, 784, 1047], lob: [523, 659, 784, 1047, 1319] };

// Vorab erzeugte Ansagen (audio/, siehe scripts/ansagen.mjs): Text → AudioBuffer
const aufnahmen = new Map();
let aufnahmenGeladen;
async function ladeAufnahmen() {
  const index = await (await fetch("audio/index.json")).json();
  const decoder = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
  await Promise.all(Object.entries(index).map(async ([text, datei]) => {
    try {
      const antwort = await fetch(`audio/${datei}`);
      if (antwort.ok) aufnahmen.set(text, await decoder.decodeAudioData(await antwort.arrayBuffer()));
    } catch (fehler) { console.warn("Aufnahme fehlt:", text, fehler); }
  }));
}

// Entweder nur Aufnahmen oder nur die Gerätestimme: Auf dem iPhone übernimmt die Gerätestimme
// den Tonkanal und schaltet alles andere stumm, ohne dass der AudioContext es meldet.
let mitAufnahmen = false;
let stimmLauf = 0;    // wird erhöht, um laufende Ansagen abzubrechen
let tonFrei = false;  // Browser erlauben Ton oft erst nach der ersten Berührung
let quellen = [];
function schweig() {
  stimmLauf++;
  quellen.forEach((q) => { try { q.stop(); } catch { /* schon zu Ende */ } });
  quellen = [];
  if (!mitAufnahmen) window.speechSynthesis?.cancel();
}

/** Spricht die Texte nacheinander: mit den Aufnahmen, sonst mit der Stimme des Geräts. */
async function sprich(...texte) {
  const lauf = stimmLauf;
  const puffer = texte.map((t) => aufnahmen.get(t));
  if (audio && mitAufnahmen) {
    if (audio.state !== "running") {
      await Promise.race([audio.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 800))]);
    }
    if (lauf !== stimmLauf) return;
    if (audio.state === "running") {
      let t = audio.currentTime + 0.05;
      quellen = puffer.map((p) => {
        const q = audio.createBufferSource();
        q.buffer = p; q.connect(audio.destination); q.start(t);
        t += p.duration + 0.15;
        return q;
      });
      return;
    }
  }
  sprichGeraet(texte.join(" "));
}

const aussprachen = new Set(); // Referenz halten, sonst bricht Chrome lange Ansagen ab
function sprichGeraet(text) {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "de-DE"; u.rate = 0.95; u.pitch = 1.1;
  const stimme = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith("de"));
  if (stimme) u.voice = stimme;
  u.onend = u.onerror = () => aussprachen.delete(u);
  aussprachen.add(u);
  speechSynthesis.resume();
  speechSynthesis.speak(u);
}
window.speechSynthesis?.getVoices(); // stößt das Laden der Stimmen an

function sage(ansage) {
  if (tonFrei) {
    klang(KLANG[ansage.art]);
    setTimeout(() => { if (takt) sprich(ansage.text); }, KLANG[ansage.art].length * 170 + 350);
  }
  blase(ansage.text, true);
}

/* ---------- Bildschirm wach halten ---------- */

let wachhalter = null;
async function bleibWach() {
  if (!takt || document.visibilityState !== "visible" || (wachhalter && !wachhalter.released)) return;
  try {
    const w = await navigator.wakeLock.request("screen");
    if (takt) wachhalter = w; else w.release();
  } catch { /* nicht unterstützt oder Energiesparmodus */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !grundplan) return;
  // Das Handy hält die App oft über Nacht offen: Ein neuer Tag beginnt wieder am Anfang.
  if (!simulation && laufTag && laufTag !== heute()) { laufTag = ""; startseite(); }
  if (takt) { tonBereit(); bleibWach(); tick(); } else autostart();
});

/* ---------- Darstellung ---------- */

const mische = (a, b, x) => "#" + [1, 3, 5].map((i) => {
  const p = parseInt(a.slice(i, i + 2), 16), q = parseInt(b.slice(i, i + 2), 16);
  return Math.round(p + (q - p) * x).toString(16).padStart(2, "0");
}).join("");
const FARBEN = { // Morgengrauen → Sonnenaufgang → Tag
  "--himmel-oben": ["#2a2360", "#3f4a9c", "#1c64ab"],
  "--himmel-mitte": ["#7a4a94", "#b0629c", "#4f9bd6"],
  "--himmel-unten": ["#f49a7c", "#ffc08a", "#c9ebf5"],
  "--h1": ["#54508f", "#5d7598", "#4f9a86"],
  "--h2": ["#3d5f7d", "#3d7d78", "#38835c"],
  "--h3": ["#2b5a55", "#2a6a50", "#24683f"],
};
function himmel(x) {
  const s = document.documentElement.style, i = x < 0.5 ? 0 : 1, y = x * 2 - i;
  for (const [k, f] of Object.entries(FARBEN)) s.setProperty(k, mische(f[i], f[i + 1], y));
  s.setProperty("--sterne", Math.max(0, 1 - x * 2.5));
  document.querySelector("meta[name=theme-color]").content = s.getPropertyValue("--himmel-oben");
}

function blase(text, laut = false) {
  clearTimeout(blaseTimer);
  $("blase").textContent = text;
  $("blase").classList.toggle("laut", laut);
  const hatSchritte = $("schritte").childElementCount > 0;
  $("blase").hidden = !text || (hatSchritte && !laut);
  $("schritte").hidden = !$("blase").hidden;
  if (laut && takt) blaseTimer = setTimeout(() => blase($("blase").dataset.ruhig), 9000);
}

function schritteBauen(liste) {
  $("schritte").replaceChildren(...liste.map((s) => {
    const li = document.createElement("li"), b = document.createElement("button"), icon = document.createElement("span");
    b.type = "button"; b.setAttribute("aria-pressed", "false");
    icon.textContent = s.symbol ?? "⭐";
    b.append(icon, s.text);
    b.onclick = () => {
      const fertig = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", fertig);
      icon.textContent = fertig ? "✅" : s.symbol ?? "⭐";
      if (fertig) { klang([784, 1175], 0.15); hopp(); }
      pruefeSchritte();
    };
    li.append(b);
    return li;
  }));
}

/** Alles abgehakt? Nach einem kurzen Moment (falls es ein Vertipper war) beginnt die nächste Phase. */
let schrittTimer = 0;
function pruefeSchritte() {
  clearTimeout(schrittTimer);
  const { index } = zustand(plan, jetzt());
  const alle = () => [...$("schritte").querySelectorAll("button")].every((b) => b.getAttribute("aria-pressed") === "true");
  if (!alle() || index + 1 >= plan.phasen.length) return;
  schrittTimer = setTimeout(() => {
    const t = jetzt();
    if (!takt || zustand(plan, t).index !== index || !alle()) return;
    plan = zieheVor(plan, index, t);
    merkeLauf({ ...lauf, vorgezogen: [...lauf.vorgezogen, [index, t]] });
    pfadBauen();
    schweig();
    tick();
    sage({ art: "jetzt", text: plan.phasen[index + 1].ansageJetzt });
  }, 1200);
}

const PFOTEN = 4;
function pfadBauen() {
  const halt = (symbol, zeit) => {
    const li = document.createElement("li"), i = document.createElement("i");
    li.className = "halt"; i.textContent = symbol; li.append(i, formatZeit(zeit));
    return li;
  };
  const teile = plan.phasen.flatMap((p) => {
    const weg = document.createElement("li");
    weg.className = "weg"; weg.setAttribute("aria-hidden", "true");
    weg.innerHTML = '<svg><use href="#pfote"/></svg>'.repeat(PFOTEN);
    return [halt(p.symbol ?? "⭐", p.start), weg];
  });
  $("pfad").replaceChildren(...teile, halt(plan.schluss.symbol ?? "🏁", plan.ende));
}
function pfadZeigen(t) {
  const halte = $("pfad").querySelectorAll(".halt");
  [...plan.phasen.map((p) => p.start), plan.ende].forEach((z, i) => halte[i].classList.toggle("da", t >= z));
  $("pfad").querySelectorAll(".weg").forEach((weg, i) => {
    const p = plan.phasen[i], anteil = (t - p.start) / (p.ende - p.start);
    [...weg.children].forEach((s, k) => s.classList.toggle("an", anteil >= (k + 1) / (PFOTEN + 1)));
  });
}

/** Ein Strahl pro Minute (höchstens 60). Vergangene Minuten leuchten golden. */
function sonneZeigen(von, bis, t) {
  const n = Math.max(1, Math.min(60, Math.round((bis - von) / 60)));
  const g = $("strahlen");
  if (g.childElementCount !== n) {
    const breite = Math.min(17, 430 / n);
    g.innerHTML = Array.from({ length: n }, (_, i) =>
      `<line class="strahl" x1="0" x2="0" y1="${-112 - breite / 2}" y2="${-154 + breite / 2}" stroke-width="${breite}" transform="rotate(${((i + 0.5) * 360) / n})"/>`).join("");
  }
  const vorbei = ((t - von) / (bis - von)) * n;
  [...g.children].forEach((s, i) => {
    s.classList.toggle("an", i + 1 <= vorbei);
    s.classList.toggle("aktiv", i === Math.floor(vorbei));
    s.classList.toggle("endspurt", n > 5 && (i + 0.5) / n > 1 - 300 / (bis - von));
  });
}
function zahlZeigen(rest) {
  let zahl, einheit;
  if (rest > 5940) { zahl = formatZeit(Math.ceil(rest / 60) * 60); einheit = "Stunden"; }
  else if (rest > 60) { zahl = Math.ceil(rest / 60); einheit = "Minuten"; }
  else { zahl = Math.max(1, Math.ceil(rest)); einheit = zahl === 1 ? "Sekunde" : "Sekunden"; }
  setzeZahl("noch", zahl, einheit);
}
function setzeZahl(vor, zahl, einheit) {
  $("vor").textContent = vor; $("zahl").textContent = zahl; $("einheit").textContent = einheit;
  $("zahl").classList.toggle("lang", String(zahl).length > 3);
  $("sonnentext").textContent = `${vor} ${zahl} ${einheit}`.trim();
}

/** Baut die Ansicht nur dann neu auf, wenn sich die Phase geändert hat. */
function wechsle(schluessel, { ansicht, titel, bild, schritte = [], ruhig = "" }) {
  if (gezeigt === schluessel) return;
  gezeigt = schluessel;
  document.body.dataset.ansicht = ansicht;
  $("titel").textContent = titel;
  fuchs.dataset.bild = bild ?? "";
  schritteBauen(schritte);
  $("blase").dataset.ruhig = ruhig;
  blase(ruhig);
}

function zeichne(t) {
  const { index, ueberzogen } = zustand(plan, t);
  const p = plan.phasen[index];
  $("uhr").textContent = `${formatZeit(t)} Uhr`;
  $("probe").hidden = !simulation;
  pfadZeigen(t);
  himmel(Math.min(1, Math.max(0, (t - plan.start) / (plan.ende - plan.start))));
  wechsle(`phase${index}`, { ansicht: "lauf", titel: p.titel, bild: p.bild, schritte: p.schritte, ruhig: p.spruch ?? p.ansageJetzt });
  $("fertig").hidden = index !== plan.phasen.length - 1;
  document.body.classList.toggle("ueberzogen", ueberzogen !== null);
  sonneZeigen(p.start, p.ende, Math.min(t, p.ende));
  if (ueberzogen === null) zahlZeigen(p.ende - t);
  else setzeZahl("schon", formatDauer(ueberzogen), "Minuten drüber");
}

function hopp() {
  fuchs.classList.remove("hopp"); void fuchs.getBoundingClientRect(); fuchs.classList.add("hopp");
}
function konfetti() {
  const farben = ["#ffc933", "#ff8d78", "#22a6a1", "#fff4e2", "#d8375f"];
  $("konfetti").innerHTML = Array.from({ length: 60 }, (_, i) =>
    `<i style="left:${Math.random() * 100}%;background:${farben[i % 5]};animation-duration:${2.5 + Math.random() * 3}s;animation-delay:${Math.random()}s"></i>`).join("");
  setTimeout(() => $("konfetti").replaceChildren(), 7000);
}

/* ---------- Ablauf ---------- */

function tick() {
  const t = jetzt();
  if (t >= plan.ende + plan.schluss.maxUeberzug) { vergissLauf(); startseite(); return; } // vergessen auszuschalten
  zeichne(t);
  faelligeAnsagen(plan, zuletzt, t).forEach((a, i) => setTimeout(() => { if (takt) sage(a); }, i * 1500));
  zuletzt = t;
}
function anhalten() {
  clearTimeout(schrittTimer);
  clearInterval(takt); takt = null;
  wachhalter?.release().catch(() => {}); wachhalter = null;
}

// Merkt sich den heutigen Start: Lädt das Handy die App nach Ende des Startfensters
// neu oder wird versehentlich ✕ gedrückt, kann man trotzdem weitermachen.
const heute = () => new Date().toDateString();
let lauf;             // { start, vorgezogen: [[Phase, Uhrzeit], …] }
function merkeLauf(neu) {
  lauf = neu;
  if (simulation) return;
  try { localStorage.setItem("lauf", JSON.stringify({ tag: heute(), ...lauf })); } catch { /* privater Modus */ }
}
function vergissLauf() {
  if (simulation) return;
  try { localStorage.removeItem("lauf"); } catch { /* privater Modus */ }
}
function offenerLauf(t) {
  if (simulation) return null;
  try {
    const alt = JSON.parse(localStorage.getItem("lauf"));
    if (alt?.tag !== heute() || alt.start > t || t >= grundplan.ende + grundplan.schluss.maxUeberzug) return null;
    return { start: alt.start, vorgezogen: alt.vorgezogen ?? [] };
  } catch { return null; }
}

let laufTag = "";     // Tag, an dem die gezeigte Routine gestartet wurde

function beginne(t, begonnen) {
  merkeLauf(begonnen ?? { start: t, vorgezogen: [] });
  laufTag = heute();
  plan = lauf.vorgezogen.reduce((p, [index, zeit]) => zieheVor(p, index, zeit), planAb(grundplan, lauf.start));
  pfadBauen();
  zuletzt = t;
  gezeigt = "";
  tonFrei = false;
  takt = setInterval(tick, 250);
  bleibWach();
  tick();
  blase(plan.gruss, true);
}

/** Ab jetzt darf es klingen. Auf dem iPhone muss das direkt aus einer Berührung heraus passieren. */
function begruesse() {
  tonFrei = true;
  $("ton").hidden = true;
  mitAufnahmen = alleAufnahmen();
  sprich(plan.gruss);
}
const alleAufnahmen = () => sprechtexte(plan).every((text) => aufnahmen.has(text));

function starten() {
  tonBereit();
  const t = jetzt();
  const begonnen = offenerLauf(t);
  const erlaubt = startErlaubt(grundplan, t);
  if (begonnen === null && erlaubt !== "ja") { nichtJetzt(erlaubt); return; }
  beginne(t, begonnen);
  begruesse();
}

/** Beim Öffnen der App: Passt die Uhrzeit, geht es von selbst los. */
async function autostart() {
  const t = jetzt();
  const begonnen = offenerLauf(t);
  if (takt || gezeigt !== "start" || document.visibilityState !== "visible") return;
  if (begonnen === null && startErlaubt(grundplan, t) !== "ja") return;
  beginne(t, begonnen);
  const dieser = takt;
  const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
  await Promise.race([aufnahmenGeladen, warte(4000)]);
  if (takt !== dieser || tonFrei) return;
  tonBereit();
  for (let i = 0; i < 6 && audio?.state !== "running"; i++) await warte(100);
  if (takt !== dieser || tonFrei) return;
  const beruehrt = navigator.userActivation?.hasBeenActive ?? false;
  if (audio?.state === "running" && (alleAufnahmen() || beruehrt)) begruesse();
  else $("ton").hidden = false;
}

// Irgendein Tipp genügt, um den Ton freizugeben oder nach einer Unterbrechung zurückzuholen.
for (const art of ["touchend", "click"]) {
  document.addEventListener(art, () => {
    if (!takt) return;
    tonBereit();
    if (!tonFrei) begruesse();
  }, { capture: true });
}

function nichtJetzt(grund) {
  const { von, bis } = grundplan.fenster;
  $("blase").replaceChildren(grund === "zuFrueh"
    ? `Pssst, noch ein bisschen schlafen! Ab ${formatZeit(von)} Uhr kannst du starten.`
    : `Starten kannst du morgens von ${formatZeit(von)} bis ${formatZeit(bis)} Uhr.`);
  if (grund === "zuFrueh") return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "probelauf"; b.textContent = "Probelauf (2 Minuten)";
  b.onclick = () => { simuliere(grundplan.start, Math.max(1, (grundplan.ende - grundplan.start) / 120)); starten(); };
  $("blase").append(b);
}

/** „Fertig!“ in der letzten Phase: Lob, wenn es rechtzeitig war, sonst kommentarlos zurück. */
function fertig() {
  if (!takt) return;
  const rechtzeitig = jetzt() < plan.ende;
  vergissLauf();
  if (!rechtzeitig) { startseite(); return; }
  anhalten();
  schweig();
  $("fertig").hidden = $("ton").hidden = true;
  const { titel = "Geschafft!", lob } = plan.schluss;
  wechsle("ende", { ansicht: "ende", titel, bild: "ende", ruhig: lob });
  setzeZahl("", "🌟", "");
  pfadZeigen(plan.ende);
  sonneZeigen(plan.phasen.at(-1).start, plan.ende, plan.ende);
  klang(KLANG.lob);
  setTimeout(() => { if (gezeigt === "ende") sprich(lob); }, 900);
  hopp();
  konfetti();
}

function startseite() {
  anhalten();
  $("ton").hidden = true;
  schweig();
  simulation = null;
  testUhr();
  plan = grundplan;
  pfadBauen();
  $("fertig").hidden = true;
  document.body.classList.remove("ueberzogen");
  const name = plan.name;
  wechsle("start", { ansicht: "start", titel: name ? `${name}${/[sßxz]$/i.test(name) ? "’" : "s"} Morgen` : "Guten Morgen", bild: "schlaf", ruhig: "Weck mich mit dem Startknopf!" });
  himmel(0);
  pfadZeigen(-1);
  $("uhr").textContent = `${formatZeit(jetzt())} Uhr`;
  $("probe").hidden = true;
}

/** Zum Testen: ?jetzt=07:19:50 stellt die Uhr, &tempo=10 lässt sie schneller laufen. */
function testUhr() {
  if (params.has("jetzt")) simuliere(parseZeit(params.get("jetzt")), Number(params.get("tempo")) || 1);
}

$("start").onclick = starten;
$("stopp").onclick = startseite;
$("fertig").onclick = fertig;
$("fuchs").onclick = () => { hopp(); klang([880, 1175, 988], 0.12); };
setInterval(() => { if (!takt && gezeigt === "start") $("uhr").textContent = `${formatZeit(jetzt())} Uhr`; }, 1000);

try {
  const antwort = await fetch("config.json");
  if (!antwort.ok) throw new Error("config.json wurde nicht gefunden.");
  grundplan = erstellePlan(await antwort.json());
  startseite();
  aufnahmenGeladen = ladeAufnahmen().catch(console.warn);
  autostart();
} catch (fehler) {
  $("blase").textContent = `Fehler in der Konfiguration: ${fehler.message}`;
  $("start").disabled = true;
  console.error(fehler);
}

navigator.serviceWorker?.register("sw.js").catch(console.error);
