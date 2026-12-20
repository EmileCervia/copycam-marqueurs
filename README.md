# CopyCam Marqueurs (prototype)

Page web pour téléphone : on pose des marqueurs pendant le tournage, datés au timecode de la
caméra. Les marqueurs sont ensuite envoyés à CopyCam sur le PC, qui les rattache aux clips.

**Prototype** : sert à mesurer la précision de la synchro et à vérifier l'envoi vers le PC sur
iPhone et Android. Rien n'est stable.

- Fonctionne hors ligne une fois ouverte (service worker), aucune donnée ne quitte le téléphone
  sauf quand on l'envoie soi-même au PC ou qu'on exporte le fichier.
- Pas de dépendance, pas de compilation : HTML, CSS et JavaScript.
- Tests des calculs de TC : `node --test tc.test.js`.

## Synchro du TC

- **Caméra en heure du jour** : le TC est l'heure du téléphone.
- **Photo de l'afficheur** : onglet Synchro → Ouvrir la caméra → viser l'écran de la caméra qui
  affiche le TC → Figer → taper le TC lu sur l'image figée → Valider. Refaire une synchro plus
  tard dans la journée montre la dérive de la caméra (écart en images).

## Envoi au PC

Sur le PC : le récepteur de CopyCam (`tools/recepteur_marqueurs.py`, dépôt CopyCam). Une page s'ouvre avec
un QR code ; le scanner avec l'appareil photo du téléphone ouvre cette page avec l'adresse du PC
remplie. Onglet Envoi :

- **Envoyer au PC** : par lien (données compressées après le `#`), sans avertissement attendu ;
- **Envoyer (formulaire)** : envoi classique, Chrome peut avertir « formulaire non sécurisé ».

Sans réseau commun : **Exporter le fichier** ou **Partager…** (AirDrop, mail…).

## Protocole de test

### A. Précision de la synchro

1. Réglages : caméra, cadence identique à la caméra, cocher **Mode mesure**.
2. Synchro par photo de l'afficheur.
3. Lancer l'enregistrement de la caméra et la filmer en train de filmer le téléphone : à chaque
   appui sur un bouton, l'écran du téléphone flashe en blanc avec le TC calculé en gros.
4. Poser 10 à 20 marqueurs, espacés.
5. Au montage (Resolve), pour chaque flash : comparer le TC de l'image où le flash apparaît
   (TC source du clip) au TC écrit dans le flash. L'écart moyen = erreur de synchro ; s'il est
   constant, le reporter en **Latence** (Réglages, en ms = images × 1000 / cadence) et refaire.
6. Refaire une synchro photo 1 h ou plus tard : l'écart affiché = dérive de la caméra.

Noter pour chaque téléphone : modèle, navigateur, méthode affichée entre parenthèses dans la
liste des synchros (`captureTime`, `presentationTime` ou `clic`), écart moyen et dispersion.

### B. Envoi au PC

Sur iPhone (Safari) et Android (Chrome), avec la page ouverte depuis le QR code :

1. **Envoyer au PC** : la page du PC doit afficher « Reçu ✔ » et le terminal le résumé.
2. **Envoyer (formulaire)** : noter s'il y a un avertissement, et lequel.
3. Ajouter la page à l'écran d'accueil, la rouvrir en mode avion : elle doit s'afficher et les
   marqueurs doivent être là. Revenir sur le Wi-Fi, essayer l'envoi depuis l'appli installée.
   Sur iPhone, l'appli installée ne partage pas ses données avec Safari : le QR code ouvre
   Safari, pas l'appli. Il faut alors taper dans l'appli l'adresse `http://…/p/…` affichée par le
   récepteur.
