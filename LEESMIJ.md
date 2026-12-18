# MacroApp voor je telefoon

Deze versie draait helemaal op je telefoon. Er is geen pc of server nodig.
Je gegevens staan in Chrome op je Pixel, de app werkt ook zonder internet,
en je installeert hem als een gewone app.

Eén keer moet je de bestanden online zetten, want een app installeren gaat alleen via https.
Dat kan gratis met GitHub Pages. Alleen de code komt online, je gegevens niet.

## 1. Online zetten met GitHub Pages (eenmalig, ±5 minuten)

1. Ga op je pc naar https://github.com/new (log in of maak een gratis account).
2. Vul bij *Repository name* bijvoorbeeld `macroapp` in, kies **Public** en klik **Create repository**.
3. Klik op de link **uploading an existing file**.
4. Sleep **alle bestanden en mapjes uit deze map** (`D:\MacroApp\mobiel`) naar het venster
   en klik **Commit changes**.
5. Ga naar **Settings → Pages**. Kies bij *Branch* `main` en `/ (root)` en klik **Save**.
6. Na een minuut staat de app op `https://<jouw-gebruikersnaam>.github.io/macroapp/`.

## 2. Installeren op je Pixel

1. Open dat adres in **Chrome** op je telefoon.
2. Tik op **⋮ → App installeren** (of *Toevoegen aan startscherm*).
3. De app staat nu tussen je andere apps en opent zonder adresbalk.

## 3. Eerste keer instellen (in de app, tab Profiel)

- **Dagdoelen**: controleer energie, eiwit, koolhydraten en vet.
- **Eigen producten**: voeg je weight gainer toe met de waarden van het etiket ("per portie").
- **AI-invoer (optioneel)**: plak je Anthropic API-sleutel (https://console.anthropic.com).
  Dan begrijpt de app vrijere zinnen. De sleutel blijft op je telefoon.
- **NEVO (optioneel)**: download de dataset op https://www.rivm.nl/nevo-online
  (gratis, na akkoord met de voorwaarden) en kies het zip-bestand bij *Productdatabase*.
  Dan heb je officiële waarden van ruim 2.300 producten in plaats van de benaderde startlijst.

Gebruikte je de pc-versie al? Maak daar een export (Profiel → Exporteer al je gegevens),
zet het bestand op je telefoon en kies **Backup → Terugzetten**.

## Backup

Je gegevens staan alleen op deze telefoon. Als je Chrome-gegevens wist of je telefoon kwijtraakt,
zijn ze weg. Tik daarom af en toe op **Profiel → Backup maken** en bewaar het bestand in Google Drive.
Na 2 weken zonder backup herinnert de app je eraan.

## Delen met anderen

Iemand anders kan hetzelfde adres openen en de app installeren. Iedereen krijgt dan een eigen,
lege versie: gegevens en API-sleutel staan per telefoon en worden niet gedeeld.

## Updaten

Pas je iets aan, upload dan de gewijzigde bestanden opnieuw naar GitHub en verhoog `VERSION`
bovenin `sw.js` (bv. `macroapp-v2`). De telefoon haalt de nieuwe versie op zodra je de app
met internet opent.

## Op de pc uitproberen

Open een terminal in deze map en start `python -m http.server 8080`.
Ga dan naar http://localhost:8080. Let op: dat is een aparte opslag, los van je telefoon.

## Bestanden

```
index.html            de app
app.js                schermen en knoppen
engine.js             opslag (IndexedDB), zoeken, herkennen, coach, NEVO-import, backup
seed-foods.js         startlijst (benaderde waarden)
style.css             opmaak
sw.js                 zorgt dat de app offline werkt
manifest.webmanifest  naam en iconen voor installeren
icons\                app-iconen
vendor\fflate.min.js  uitpakken van zip-bestanden (MIT-licentie, zie fflate-LICENSE.txt)
```

Bron voedingswaarden na import: NEVO-online versie 2025/9.0, RIVM, Bilthoven.
