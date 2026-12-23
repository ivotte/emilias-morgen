import { erstellePlan, faelligeAnsagen, formatZeit, parseZeit, zustand } from "./routine.js";

const $ = (id) => document.getElementById(id);
const fuchs = document.querySelector("#fuchs svg");
const params = new URLSearchParams(location.search);

let plan;
let takt = null;      // Intervall-ID, solange die Routine läuft
let zuletzt = 0;      // Uhrzeit des letzten Takts
let startZeit = 0;    // Uhrzeit, zu der „Start“ gedrückt wurde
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
const KLANG = { bald: [660, 880], jetzt: [523, 659, 784, 1047], ende: [523, 659, 784, 1047, 1319] };

const aussprachen = new Set(); // Referenz halten, sonst bricht Chrome lange Ansagen ab
function sprich(text) {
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
  klang(KLANG[ansage.art]);
  setTimeout(() => takt || ansage.art === "ende" ? sprich(ansage.text) : null, KLANG[ansage.art].length * 170 + 350);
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
  if (document.visibilityState === "visible" && takt) { tonBereit(); bleibWach(); tick(); }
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
    };
    li.append(b);
    return li;
  }));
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
    s.classList.toggle("endspurt", n > 5 && bis - von <= 3600 && i >= n - 5);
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
  const z = zustand(plan, t);
  $("uhr").textContent = `${formatZeit(t)} Uhr`;
  $("probe").hidden = !simulation;
  pfadZeigen(t);
  himmel(Math.min(1, Math.max(0, (t - plan.start) / (plan.ende - plan.start))));

  if (z.art === "warten") {
    wechsle("warten", { ansicht: "lauf", titel: "Gleich geht’s los", ruhig: `Um ${formatZeit(plan.start)} Uhr starten wir!` });
    sonneZeigen(startZeit, plan.start, t);
    zahlZeigen(plan.start - t);
  } else if (z.art === "phase") {
    const p = plan.phasen[z.index];
    wechsle(`phase${z.index}`, { ansicht: "lauf", titel: p.titel, bild: p.bild, schritte: p.schritte, ruhig: p.spruch ?? p.ansageJetzt });
    sonneZeigen(p.start, p.ende, t);
    zahlZeigen(p.ende - t);
  } else {
    wechsle("ende", { ansicht: "ende", titel: plan.schluss.titel ?? "Geschafft!", bild: "ende", ruhig: plan.schluss.ansage });
    sonneZeigen(plan.phasen.at(-1).start, plan.ende, plan.ende);
    setzeZahl("", "🌟", "");
  }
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
  zeichne(t);
  const ansagen = faelligeAnsagen(plan, zuletzt, t);
  zuletzt = t;
  const fertig = t >= plan.ende;
  if (fertig) anhalten();
  ansagen.forEach((a, i) => setTimeout(() => sage(a), i * 1500));
  if (fertig && ansagen.length) konfetti();
}
function anhalten() {
  clearInterval(takt); takt = null;
  wachhalter?.release().catch(() => {}); wachhalter = null;
}
function starten() {
  tonBereit();
  const t = jetzt();
  if (t >= plan.ende) { vorbei(); return; }
  startZeit = zuletzt = t;
  gezeigt = "";
  takt = setInterval(tick, 250);
  bleibWach();
  tick();
  const z = zustand(plan, t);
  const text = z.art === "phase" ? plan.phasen[z.index].ansageJetzt : `Um ${formatZeit(plan.start)} Uhr geht es los.`;
  // Direkt im Tipp auf „Start“ sprechen: Nur so erlaubt das iPhone spätere Ansagen.
  sprich(`Guten Morgen${plan.name ? ", " + plan.name : ""}! ${text}`);
  blase(text, true);
}
function vorbei() {
  $("blase").replaceChildren(`Für heute sind wir fertig. Morgen um ${formatZeit(plan.start)} Uhr geht’s weiter! `);
  const b = document.createElement("button");
  b.type = "button"; b.className = "probelauf"; b.textContent = "Probelauf (2 Minuten)";
  b.onclick = () => { simuliere(plan.start - 60, Math.max(1, (plan.ende - plan.start + 60) / 120)); starten(); };
  $("blase").append(b);
}
function startseite() {
  anhalten();
  window.speechSynthesis?.cancel();
  simulation = null;
  testUhr();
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
$("fuchs").onclick = () => { hopp(); klang([880, 1175, 988], 0.12); };
setInterval(() => { if (!takt && gezeigt === "start") $("uhr").textContent = `${formatZeit(jetzt())} Uhr`; }, 1000);

try {
  const antwort = await fetch("config.json");
  if (!antwort.ok) throw new Error("config.json wurde nicht gefunden.");
  plan = erstellePlan(await antwort.json());
  pfadBauen();
  startseite();
} catch (fehler) {
  $("blase").textContent = `Fehler in der Konfiguration: ${fehler.message}`;
  $("start").disabled = true;
  console.error(fehler);
}

navigator.serviceWorker?.register("sw.js").catch(console.error);
