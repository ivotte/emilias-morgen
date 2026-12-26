// Reine Ablauf-Logik ohne Browser-Abhängigkeiten. Alle Zeiten sind Sekunden seit Mitternacht.

export function parseZeit(text) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(text).trim());
  if (!m || +m[1] > 23 || +m[2] > 59 || +(m[3] ?? 0) > 59) {
    throw new Error(`Ungültige Uhrzeit: „${text}“ (erwartet wird z. B. "07:25")`);
  }
  return +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0);
}

export function formatZeit(sek) {
  const min = Math.floor(sek / 60);
  return `${Math.floor(min / 60) % 24}:${String(min % 60).padStart(2, "0")}`;
}

const fuelle = (text, werte) => text.replace(/\{(\w+)\}/g, (ganz, k) => werte[k] ?? ganz);

/** Prüft die Konfiguration und macht daraus einen Ablaufplan mit allen Ansagen. */
export function erstellePlan(config) {
  if (!Array.isArray(config.phasen) || config.phasen.length === 0) {
    throw new Error("In der Konfiguration fehlt die Liste „phasen“.");
  }
  if (!config.ende?.zeit) throw new Error("In der Konfiguration fehlt „ende.zeit“.");

  const name = config.name ?? "";
  const vorwarnung = config.vorwarnungMinuten ?? 5;
  if (typeof vorwarnung !== "number" || !(vorwarnung >= 0)) {
    throw new Error("„vorwarnungMinuten“ muss eine Zahl ab 0 sein.");
  }
  const werte = { name, minuten: vorwarnung };
  const ende = parseZeit(config.ende.zeit);

  const phasen = config.phasen.map((p, i) => {
    const start = parseZeit(p.start);
    const bis = i + 1 < config.phasen.length ? parseZeit(config.phasen[i + 1].start) : ende;
    if (bis <= start) {
      throw new Error(`„${p.titel}“ beginnt um ${p.start}, muss aber vor ${formatZeit(bis)} Uhr beginnen.`);
    }
    return {
      ...p,
      start,
      ende: bis,
      schritte: p.schritte ?? [],
      ansageJetzt: fuelle(p.ansageJetzt ?? `Jetzt: ${p.titel}`, werte),
      ansageBald: fuelle(p.ansageBald ?? `Noch {minuten} Minuten bis: ${p.titel}`, werte),
    };
  });

  // Zum Start gibt es nur den Gruß, alle weiteren Phasen werden nach der Uhr angesagt.
  const ansagen = [];
  phasen.forEach((p, phase) => {
    if (phase === 0) return;
    ansagen.push({ zeit: p.start, art: "jetzt", phase, text: p.ansageJetzt });
    if (vorwarnung > 0) {
      ansagen.push({ zeit: p.start - vorwarnung * 60, art: "bald", phase, text: p.ansageBald });
    }
  });
  // Bei gleicher Uhrzeit kommt „Jetzt …“ vor „Noch fünf Minuten …“.
  ansagen.sort((a, b) => a.zeit - b.zeit || (a.art === "bald") - (b.art === "bald"));

  const fenster = {
    von: config.startfenster?.von ? parseZeit(config.startfenster.von) : phasen[0].start - 3600,
    bis: config.startfenster?.bis ? parseZeit(config.startfenster.bis) : ende - 60,
  };
  if (fenster.von > fenster.bis || fenster.bis >= ende) {
    throw new Error("„startfenster“: „von“ muss vor „bis“ liegen und „bis“ vor „ende.zeit“.");
  }

  return {
    name, gruss: fuelle(config.gruss ?? (name ? "Guten Morgen, {name}!" : "Guten Morgen!"), werte), phasen, start: phasen[0].start, ende, ansagen, fenster,
    schluss: {
      ...config.ende,
      lob: fuelle(config.ende.lob ?? "Super, {name}!", werte),
      maxUeberzug: (config.ende.maxUeberzugMinuten ?? 60) * 60,
    },
  };
}

/** Alle Texte, die gesprochen werden (für scripts/ansagen.mjs). */
export function sprechtexte(plan) {
  return [...new Set([plan.gruss, ...plan.ansagen.map((a) => a.text), plan.schluss.lob])];
}

/** Darf man jetzt starten? "zuFrueh" | "ja" | "zuSpaet" (die Minute von „bis“ zählt noch mit) */
export function startErlaubt(plan, jetzt) {
  if (jetzt < plan.fenster.von) return "zuFrueh";
  return jetzt < plan.fenster.bis + 60 ? "ja" : "zuSpaet";
}

/** Der Plan für einen konkreten Morgen: Wer früher startet, hat eine längere erste Phase. */
export function planAb(plan, startZeit) {
  if (startZeit >= plan.start) return plan;
  const [erste, ...rest] = plan.phasen;
  return { ...plan, start: startZeit, phasen: [{ ...erste, start: startZeit }, ...rest] };
}

/** Derselbe Ablauf, aber die erste Phase beginnt zu „startZeit“ (kann über Mitternacht hinausgehen). */
export function verschiebe(plan, startZeit) {
  const um = startZeit - plan.start;
  return {
    ...plan,
    start: plan.start + um,
    ende: plan.ende + um,
    fenster: { von: plan.fenster.von + um, bis: plan.fenster.bis + um },
    phasen: plan.phasen.map((p) => ({ ...p, start: p.start + um, ende: p.ende + um })),
    ansagen: plan.ansagen.map((a) => ({ ...a, zeit: a.zeit + um })),
  };
}

/**
 * Phase „index“ ist schon fertig: Die nächste beginnt sofort und dauert dafür länger.
 * Ihre eigenen Ansagen nach der Uhr entfallen, alle späteren bleiben.
 */
export function zieheVor(plan, index, jetzt) {
  if (index + 1 >= plan.phasen.length) return plan;
  const phasen = plan.phasen.map((p, i) =>
    i === index ? { ...p, ende: jetzt } : i === index + 1 ? { ...p, start: jetzt } : p);
  return { ...plan, phasen, ansagen: plan.ansagen.filter((a) => a.phase !== index + 1) };
}

/** Aktuelle Phase; nach dem Ende bleibt es die letzte, mit den überzogenen Sekunden. */
export function zustand(plan, jetzt) {
  if (jetzt >= plan.ende) return { index: plan.phasen.length - 1, ueberzogen: jetzt - plan.ende };
  return { index: plan.phasen.findIndex((p) => jetzt < p.ende), ueberzogen: null };
}

/** Überzogene Zeit als Minuten:Sekunden, z. B. "2:05" */
export function formatDauer(sek) {
  return `${Math.floor(sek / 60)}:${String(Math.floor(sek % 60)).padStart(2, "0")}`;
}

/**
 * Ansagen, die seit dem letzten Takt fällig wurden. War das Handy zwischendurch
 * gesperrt, werden veraltete Ansagen verschluckt, die aktuelle Phase aber nachgeholt.
 */
export function faelligeAnsagen(plan, zuletzt, jetzt) {
  const { index, ueberzogen } = zustand(plan, jetzt);
  return plan.ansagen.filter((a) => {
    if (a.zeit <= zuletzt || a.zeit > jetzt) return false;
    if (a.art === "jetzt") return a.phase === index && ueberzogen === null;
    return jetzt - a.zeit <= 45;
  });
}
