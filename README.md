# Emilias Morgen 🦊

Eine kleine Web-App (PWA), die ein Kind durch die Morgenroutine begleitet. Nach dem Tipp auf **Start** weckt sie den Fuchs und zeigt:

- die aktuelle Phase und wie viele Minuten noch bleiben,
- eine Sonne mit einem Strahl pro Minute: Vergangene Minuten leuchten golden, die letzten fünf sind korallrot,
- unten den Weg durch den ganzen Morgen.

Fünf Minuten vor jeder weiteren Phase sagt sie „Noch 5 Minuten bis …“, zum Beginn „Jetzt …“.

Starten kann man von 6:00 bis 7:30 Uhr. Wer vor 7:00 Uhr startet, hat eine längere erste Phase, sonst geht es in der gerade laufenden Phase los. In der letzten Phase beendet der Knopf **Fertig!** die Routine: vor 7:40 Uhr mit Lob, danach ohne Kommentar. Ab 7:40 Uhr zählt die App hoch, wie lange die Zeit schon überschritten ist.

## Auf dem Handy installieren

- **iPhone:** Seite in Safari öffnen → Teilen → *Zum Home-Bildschirm*
- **Android:** Seite in Chrome öffnen → Menü → *App installieren*

Die App muss im Vordergrund bleiben: Bei gesperrtem Bildschirm oder in einer anderen App gibt es keine Ansagen. Solange die Routine läuft, hält sie den Bildschirm wach, sofern das Gerät das unterstützt. Bitte die Lautstärke aufdrehen.

## Ablauf anpassen

Alles steht in [`config.json`](config.json). Jede Phase dauert bis zum Beginn der nächsten, die letzte bis `ende.zeit`. Eine Uhrzeit steht also immer nur an einer Stelle.

| Feld | Bedeutung |
| --- | --- |
| `name` | Name des Kindes (für Titel und Ansagen) |
| `stimme.id`, `modell` | Stimme und Modell bei ElevenLabs |
| `vorwarnungMinuten` | Wie lange vorher „Noch … Minuten“ kommt (0 = nie) |
| `startfenster.von`, `bis` | Wann der Start-Knopf funktioniert |
| `gruss` | Erste Ansage nach dem Start |
| `phasen[].start` | Beginn, z. B. `"07:25"` |
| `phasen[].titel`, `symbol` | Überschrift und Emoji |
| `phasen[].bild` | Was der Fuchs macht: `zaehne`, `fruehstueck`, `jacke` oder weglassen |
| `phasen[].ansageBald`, `ansageJetzt` | Gesprochene Texte; `{minuten}` und `{name}` werden ersetzt |
| `phasen[].schritte` | Optional: Aufgaben zum Abhaken. Sind alle erledigt, beginnt sofort die nächste Phase |
| `phasen[].spruch` | Optional: Text in der Sprechblase |
| `ende.zeit` | Bis wann alles fertig sein soll |
| `ende.titel`, `symbol`, `lob` | Überschrift, Emoji und gesprochenes Lob |
| `ende.maxUeberzugMinuten` | Danach schaltet sich die Routine selbst ab, falls niemand „Fertig!“ drückt |

### Stimme

Die Ansagen sind mit [ElevenLabs](https://elevenlabs.io) vorab erzeugt und liegen in `audio/`. Uhrzeiten kann man einfach ändern. Ändert sich dagegen ein gesprochener Text, der Name oder `vorwarnungMinuten`, spricht wieder die Stimme des Geräts (für alle Ansagen), bis die Ansagen neu erzeugt sind:

```bash
npm run ansagen               # fehlende Ansagen erzeugen
npm run ansagen -- --stimme   # andere Stimme aussuchen
```

Der API-Schlüssel wird dabei verdeckt abgefragt und nicht gespeichert. Er darf nie in dieses Repository.

Den Namen unter dem App-Symbol legt `manifest.webmanifest` fest (auf dem iPhone `apple-mobile-web-app-title` in `index.html`).

## Ausprobieren und entwickeln

Außerhalb des Startfensters bietet **Start** zwei Simulationen an:

- **Simulation (2 min):** der ganze Morgen im Zeitraffer, mit den Uhrzeiten aus der Konfiguration.
- **Simulation (Echtzeit):** der ganze Morgen in voller Länge und mit der echten Uhrzeit. Die erste Phase beginnt sofort, alle weiteren Zeiten verschieben sich entsprechend.

Außerdem lässt sich die Uhr über die Adresse stellen: `?jetzt=07:19:50`, wahlweise mit Zeitraffer `&tempo=10`.

```bash
npm start   # http://localhost:8123
npm test    # Tests der Ablauf-Logik (Node ab Version 18)
```

Kein Build, keine Abhängigkeiten. `scripts/ansagen.mjs` erzeugt die Ansagen. `routine.js` enthält die Ablauf-Logik, `app.js` Anzeige und Ton, `sw.js` den Offline-Betrieb.
