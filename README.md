# CopyCam Marqueurs (prototype)

Page web pour téléphone : on pose des marqueurs pendant le tournage, datés au timecode de la
caméra, puis on les envoie à CopyCam sur le PC, qui les rattachera aux clips.

- Fonctionne hors ligne une fois ouverte (service worker). Aucune donnée ne quitte le téléphone,
  sauf quand on l'envoie soi-même au PC ou qu'on exporte le fichier.
- Pas de compilation : HTML, CSS et JavaScript. Lecture automatique par
  [Tesseract.js](https://github.com/naptha/tesseract.js) (copie locale dans `vendor/`).
- Tests : `node --test tc.test.js ltc.test.js lecture.test.js`.

## Marqueurs

- **Appui court** : un marqueur, daté au moment où le doigt touche l'écran.
- **Appui long** (½ s) : une plage, de l'appui au relâcher.
- **Note** sur le dernier marqueur.
- **Plusieurs caméras** (Réglages, « A, B ») calées sur le même TC : des puces au-dessus des
  boutons choisissent les caméras concernées par les marqueurs suivants.
- Les TC des marqueurs sont **recalculés à chaque synchro** : un marqueur posé avant la
  première synchro reçoit un TC, et la dérive mesurée entre deux synchros est répartie sur les
  marqueurs posés entre elles.

## Synchro du TC (onglet Synchro)

- **Lecture automatique** : Ouvrir la caméra → viser l'écran de la caméra → **Zone du TC** →
  tracer un rectangle serré autour des chiffres (mémorisé) → **Lire le TC automatiquement**, téléphone
  immobile 3 s. La page lit une vingtaine d'images, écarte les lectures incohérentes et se cale
  sur le changement de seconde (±17 ms avec une vidéo à 30 i/s). Valider.
  La première fois, ~15 Mo sont téléchargés puis gardés pour le hors ligne.
- **Photo + saisie** : Figer → taper le TC lu sur l'image figée → Valider.
- **LTC au micro** : générateur LTC branché sur l'entrée micro (ou approché du téléphone) →
  Écouter le micro → Valider quand le LTC est reconnu.
- **Heure du jour** : si la caméra est réglée en TC « heure du jour ».

Refaire une synchro plus tard dans la journée affiche la dérive de la caméra (écart en images).
Les cadences drop-frame ne sont pas gérées.

## Envoi au PC

Sur le PC : `.venv\Scripts\python tools\recepteur_marqueurs.py` (dépôt CopyCam). Une page
s'ouvre avec un QR code ; le scanner avec l'appareil photo du téléphone ouvre cette page avec
l'adresse du PC remplie. Onglet Envoi → **Envoyer au PC**. Sur Windows, le port 8765 doit être
ouvert dans le pare-feu pour le réseau local.

Sans réseau commun : **Exporter le fichier** ou **Partager…** (AirDrop, mail…).

## Protocole de test

### A. Précision

1. Réglages : caméra(s), cadence identique à la caméra, cocher **Mode mesure**.
2. Faire une synchro (lecture automatique, photo, ou LTC).
3. Filmer le téléphone avec la caméra : à chaque appui, l'écran flashe en blanc avec le TC
   calculé en gros. Poser 10 à 20 marqueurs espacés.
4. Au montage : pour chaque flash, comparer le TC source de l'image où il apparaît au TC écrit
   dans le flash. L'écart moyen = erreur de synchro. S'il est constant, le reporter en
   **Latence** (Réglages, ms = images × 1000 / cadence) et refaire.
5. Comparer les trois méthodes de synchro.

### B. Lecture automatique

Tester sur l'écran de la caméra et sur un générateur (Tentacle…) : distance, reflets, angle.
Noter le nombre de lectures concordantes et la précision affichés.

### C. Hors ligne

Ajouter la page à l'écran d'accueil, la rouvrir en mode avion : elle doit s'afficher avec ses
marqueurs, et la lecture automatique doit marcher si elle a déjà servi une fois en ligne.
Sur iPhone, l'appli installée ne partage pas ses données avec Safari : il faut y taper l'adresse
`http://…/p/…` affichée par le récepteur.

## Publication

Depuis le dépôt CopyCam : `.venv\Scripts\python tools\publier_page_marqueurs.py -m "…"`.
