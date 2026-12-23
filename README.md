# Emilias Morgen 🦊

Eine kleine Web-App (PWA), die ein Kind durch die Morgenroutine begleitet. Nach dem Tipp auf **Start** weckt sie den Fuchs und zeigt:

- die aktuelle Phase und wie viele Minuten noch bleiben,
- eine Sonne mit einem Strahl pro Minute: Vergangene Minuten leuchten golden, die letzten fünf sind korallrot,
- unten den Weg durch den ganzen Morgen.

Fünf Minuten vor jeder Phase sagt sie „Noch 5 Minuten bis …“, zum Start „Jetzt …“.

## Auf dem Handy installieren

- **iPhone:** Seite in Safari öffnen → Teilen → *Zum Home-Bildschirm*
- **Android:** Seite in Chrome öffnen → Menü → *App installieren*

Die App muss im Vordergrund bleiben: Bei gesperrtem Bildschirm oder in einer anderen App gibt es keine Ansagen. Solange die Routine läuft, hält sie den Bildschirm wach, sofern das Gerät das unterstützt. Bitte die Lautstärke aufdrehen.

## Ablauf anpassen

Alles steht in [`config.json`](config.json). Jede Phase dauert bis zum Beginn der nächsten, die letzte bis `ende.zeit`. Eine Uhrzeit steht also immer nur an einer Stelle.

| Feld | Bedeutung |
| --- | --- |
| `name` | Name des Kindes (für Titel und Ansagen) |
| `vorwarnungMinuten` | Wie lange vorher „Noch … Minuten“ kommt (0 = nie) |
| `phasen[].start` | Beginn, z. B. `"07:25"` |
| `phasen[].titel`, `symbol` | Überschrift und Emoji |
| `phasen[].bild` | Was der Fuchs macht: `zaehne`, `fruehstueck`, `jacke` oder weglassen |
| `phasen[].ansageBald`, `ansageJetzt` | Gesprochene Texte; `{minuten}` und `{name}` werden ersetzt |
| `phasen[].schritte` | Optional: Aufgaben zum Abhaken |
| `phasen[].spruch` | Optional: Text in der Sprechblase |
| `ende` | Uhrzeit, Titel, Emoji und Ansage zum Schluss |

Den Namen unter dem App-Symbol legt `manifest.webmanifest` fest (auf dem iPhone `apple-mobile-web-app-title` in `index.html`).

## Ausprobieren und entwickeln

Nach dem Ende der Routine bietet **Start** einen Probelauf in zwei Minuten an. Außerdem lässt sich die Uhr über die Adresse stellen: `?jetzt=07:19:50`, wahlweise mit Zeitraffer `&tempo=10`.

```bash
npm start   # http://localhost:8123
npm test    # Tests der Ablauf-Logik (Node ab Version 18)
```

Kein Build, keine Abhängigkeiten. `routine.js` enthält die Ablauf-Logik, `app.js` Anzeige und Ton, `sw.js` den Offline-Betrieb.
