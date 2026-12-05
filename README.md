# Korrektur-Timer

Pomodoro-Timer zum Korrigieren: Arbeiten in Stapel aufteilen, jede Arbeit abhaken, Restzeit im Blick.
Läuft komplett im Browser, speichert lokal und funktioniert offline.

- **App:** `index.html`
- **Über die App:** `about.html`

## Auf GitHub Pages veröffentlichen

1. Auf github.com oben rechts **+ → New repository**, Name z. B. `Korrektur-Timer`, **Public**, ohne README → **Create repository**.
2. Auf der leeren Repo-Seite **uploading an existing file** anklicken.
3. Den **Inhalt** des Ordners `Korrektur-Timer` (nicht den Ordner selbst) ins Fenster ziehen – inklusive der Unterordner `fonts`, `img` und `vendor`. → **Commit changes**.
4. **Settings → Pages**: unter *Branch* `main` und `/ (root)` wählen → **Save**.
5. Nach 1–2 Minuten ist die App erreichbar unter
   `https://<dein-github-name>.github.io/Korrektur-Timer/`

## Updates einspielen

Geänderte Dateien einfach erneut hochladen (gleicher Name überschreibt).
Damit der Offline-Speicher die neue Version sicher übernimmt, in `sw.js` die Zeile
`const VERSION = 'kt-v1';` hochzählen (`kt-v2`, …).

## Bedienung in Kürze

| Was | Wie |
|---|---|
| Neue Korrektur | `+` oben rechts |
| Start / Pause | Knopf oder **Leertaste** |
| Arbeit abhaken | „Arbeit fertig“ oder Punkt in der Stapel-Liste anklicken |
| Zahlen ändern, ohne Stand zu verlieren | „Bearbeiten“ im Dashboard |
| Klänge (Ticken, Endsignal) | Notensymbol oben rechts |
| Lautstärke | Regler unter dem Timer |
| Hell / Dunkel | Mond / Sonne |
| Auf anderes Gerät übertragen | Pfeil-Symbol oben → QR-Code scannen oder Link teilen/kopieren |

## Daten

Alles liegt im `localStorage` des Browsers (Schlüssel `korrektur-timer-v1`). Kein Server, keine Cookies, keine externen Dienste.
Anderer Browser oder anderes Gerät = eigener, getrennter Stand. Zum Wechseln den Stand über **Übertragen** mitnehmen: Der komplette Stand wird komprimiert in den `#sync=…`-Teil eines Links gepackt (wird nicht an GitHub übertragen). Auf dem Zielgerät den Link öffnen oder im Übertragen-Fenster einfügen – das ist auf dem iPad nötig, wenn die App als Symbol auf dem Home-Bildschirm liegt, weil diese einen eigenen Speicher hat.

## Technik & Lizenzen

- Reines HTML/CSS/JS, keine Build-Schritte. UI mit [Preact](https://preactjs.com) + [htm](https://github.com/developit/htm) (lokal in `vendor/`, MIT / Apache 2.0); QR-Codes mit [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
- Klänge werden live im Browser erzeugt (Web Audio), es gibt keine Audiodateien.
- Schriften lokal in `fonts/`: Manrope und Bricolage Grotesque (SIL Open Font License).
