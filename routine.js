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
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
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

  const ansagen = [];
  phasen.forEach((p, phase) => {
    ansagen.push({ zeit: p.start, art: "jetzt", phase, text: p.ansageJetzt });
    if (vorwarnung > 0) {
      ansagen.push({ zeit: p.start - vorwarnung * 60, art: "bald", phase, text: p.ansageBald });
    }
  });
  const schluss = fuelle(config.ende.ansage ?? "Geschafft!", werte);
  ansagen.push({ zeit: ende, art: "ende", text: schluss });
  // Bei gleicher Uhrzeit kommt „Jetzt …“ vor „Noch fünf Minuten …“.
  ansagen.sort((a, b) => a.zeit - b.zeit || (a.art === "bald") - (b.art === "bald"));

  return { name, phasen, start: phasen[0].start, ende, ansagen, schluss: { ...config.ende, ansage: schluss } };
}

/** Wo stehen wir gerade? art: "warten" | "phase" | "ende" */
export function zustand(plan, jetzt) {
  if (jetzt < plan.start) return { art: "warten" };
  if (jetzt >= plan.ende) return { art: "ende" };
  return { art: "phase", index: plan.phasen.findIndex((p) => jetzt < p.ende) };
}

/**
 * Ansagen, die seit dem letzten Takt fällig wurden. War das Handy zwischendurch
 * gesperrt, werden veraltete Ansagen verschluckt, die aktuelle Phase aber nachgeholt.
 */
export function faelligeAnsagen(plan, zuletzt, jetzt) {
  const jetztIndex = zustand(plan, jetzt).index;
  return plan.ansagen.filter((a) => {
    if (a.zeit <= zuletzt || a.zeit > jetzt) return false;
    if (a.art === "jetzt") return a.phase === jetztIndex;
    return jetzt - a.zeit <= 45;
  });
}
