# DMsEdge

DM-Screen für Foundry VTT (dnd5e) und Syrinscape, gedacht für das Corsair Xeneon Edge.

Zwei Arten, ihn zu nutzen:

| | Foundry-Fenster | Helfer + Browser oder iCUE-Widget |
|---|---|---|
| Einrichtung | nur das Foundry-Modul | zusätzlich der Helfer auf dem PC |
| Funktioniert ohne Foundry | nein | ja (Sounds) |

## Foundry-Modul

Manifest-URL:

    https://raw.githubusercontent.com/V3rotti/DMsEdge/main/module.json

Als GM in den Token-Werkzeugen "Open DMsEdge" wählen. Für Sounds muss "Syrinscape Controller" aktiv sein.

## Exalted Scenes

Der Reiter "Exalted" zeigt Szenen (vorbereitete und je Ordner), stoppt die Anzeige und steuert Diashows und Sequenzen. Antippen, dann bestätigen.

## Helfer

Braucht Node.js 20 oder neuer. Im heruntergeladenen Repository:

    powershell -ExecutionPolicy Bypass -File helper\install.ps1

Der Helfer wird nach `%LOCALAPPDATA%\DMsEdge\app` kopiert, startet unsichtbar mit Windows und zeigt
unter http://127.0.0.1:47800/setup den Kopplungsschlüssel. Entfernen: `helper\uninstall.ps1`.

- Dashboard im Browser: http://127.0.0.1:47800
- In Foundry in den Moduleinstellungen "Connect to the DMsEdge helper" einschalten und den Schlüssel eintragen.
- Daten liegen in `%APPDATA%\DMsEdge` (`config.json`, `soundboard.json`, `helper.log`).
- Sounds aus Stream-Deck-Profilen übernehmen: `node helper\import-streamdeck.mjs`

Ohne Foundry gehen die Befehle direkt an Syrinscape. Hörbar ist nur etwas, wenn ein Syrinscape-Player läuft.

## Stagehand

Ist Stagehand for Exalted Scenes aktiv, zeigt die Overview nur die Charaktere, die unter "Who's here tonight" angehakt sind, und der Exalted-Reiter dessen Werkzeuge: Anwesenheit, zweites Bild, Kampfkarte und Points of Interest. Porträts verschieben, Atmosphäre und das Einrichten bleiben in Foundry.

## Discord

Mute und Deafen (links in der Overview) über den Helfer, ohne Foundry. Einmalig: eigene App unter discord.com/developers anlegen, "Public Client" einschalten, Redirect `http://127.0.0.1` eintragen und die Client ID als `clientId` in `%APPDATA%\DMsEdge\discord.json` speichern. Ein Client Secret wird nicht gebraucht.

## iCUE-Widget

Der Pfeil rechts in der Kopfzeile blättert zur nächsten iCUE-Seite, weil Wischen über dem Widget nicht bei iCUE ankommt. Dafür in den iCUE-Geräteeinstellungen die Tastenkombination für die nächste Seite auf Strg+Alt+Umschalt+Rechts legen (oder `pageHotkey` in `%APPDATA%\DMsEdge\config.json` an die eigene anpassen).

`widget/dist/dmsedge.icuewidget` in iCUE über "+" importieren und in den Widget-Einstellungen den
Kopplungsschlüssel eintragen. Der Helfer muss laufen. Neu bauen: `node widget/build.mjs`, dann
`npx icuewidget-cli package widget/dist/DMsEdge`.
