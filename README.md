# DMsEdge

DM-Screen für Foundry VTT (dnd5e) in einem eigenen Fenster, gedacht für das Corsair Xeneon Edge.
Gruppenkarten (inklusive Wildshape), Kampf, Zustände, Szenen und Syrinscape-Sounds. Kein lokaler Server nötig.

## Installieren

Manifest-URL:

    https://raw.githubusercontent.com/V3rotti/DMsEdge/main/module.json

Für die Sounds muss zusätzlich das Modul "Syrinscape Controller" aktiv und eingerichtet sein.

## Benutzen

1. Als GM in den Token-Werkzeugen links auf "DMsEdge öffnen" klicken (Popups für Foundry erlauben).
2. Das Fenster auf den Zweitbildschirm ziehen und "Vollbild" antippen.
3. Im Reiter "Audio" einmal die eigene `soundboard.json` laden. Sie bleibt in diesem Browser gespeichert.

Das Fenster arbeitet nur, solange Foundry geöffnet ist.

## soundboard.json

    [{ "group": "Kampf", "name": "Bosskampf", "kind": "moods", "id": 123456 }]

`kind` ist `moods` oder `elements`.
