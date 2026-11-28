# Ramz (رمز)

Java-Editor fürs iPad mit echtem Java 25 im Browser. Stand: Testseite.

Online: GitHub Pages dieses Repos (Branch `main`, Ordner `/`).

## Aufbau

| Datei | Inhalt |
|---|---|
| `index.html`, `style.css` | Oberfläche |
| `app.js` | Bedienung der Testseite |
| `engine.js` | startet Java, übersetzt, führt aus, stoppt, Dateien |
| `tests.js` | Selbsttest |
| `vendor/java-web/` | Java im Browser, unverändert aus npm `@project516/java-web` 0.1.3 |
| `fonts/` | JetBrains Mono |

Kein Build-Schritt: Datei ändern, committen, fertig.

## Hinweise zum Ändern

- `engine.js` spricht direkt mit `vendor/java-web/java-web-worker.js`. Das Nachrichtenformat gehört zu Version 0.1.3. Nach einem Update zuerst den Selbsttest laufen lassen.
- Das Programm wird immer als `Main.java` übersetzt. Eine eigene `public class` mit anderem Namen funktioniert deshalb noch nicht.
- Dateien der Programme liegen im Browser-Speicher (IndexedDB `java-web`) des jeweiligen Geräts. Es gibt noch keine Sicherung.
- Der Server muss Teilabrufe (Range) für die `.jar`-Dateien beantworten.
- Noch nicht offline nutzbar.

## Lizenzen

- java-web: AGPL-3.0-only, Quellcode: https://github.com/Project516/java-web, Lizenztext in `vendor/java-web/LICENSE`
- OpenJDK-Klassenbibliothek: Lizenztexte in `vendor/java-web/jdk/legal/`
- JetBrains Mono: SIL Open Font License, `fonts/LICENSE.txt`

## Vergleich mit CheerpJ

`vergleich/` laesst java-web und CheerpJ 5 dieselben Pruefungen ausfuehren
(Seite: /ramz/vergleich/). CheerpJ wird dabei vom Server von Leaning
Technologies geladen. `vergleich/lib/junit.jar`: siehe HINWEIS.txt.

