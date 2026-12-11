# Poids du site (lot 8, 11/12/2026)

## Mesures

`node tools/publication.mjs` (poids publié) et `node tools/mesure-poids.mjs [--copie=dossier] --nom=<étiquette>` :
premier vol C172 sur la Campagne en 4G simulée (1,1 Mo/s partagé, 60 ms de latence), mode test (qualité « Bas », sans
arbres EZ-Tree), cache vide puis plein (service worker). Le serveur de test de la copie du chantier sert la copie
mesurée (`ESME_SERVE_ROOT`) avec les en-têtes de cache de GitHub Pages (`ESME_NET_PAGES` : max-age=600, réponses 304).
« En ligne » : octets réellement transférés, gzip compris là où GitHub Pages compresse (html, js, css, json, csv,
.bin, .glb : en-têtes du site relevés le 11/12/2026 ; pas les .obj, servis en `application/x-tgif`, ni images, vidéos,
sons). PC : Chromium sur la carte graphique (RTX 5070 Ti) ; iPhone : WebKit en profil iPhone 13 (Windows).

| Premier vol C172 Campagne | Avant (main 618627f) | Après (lot 8) |
|---|---|---|
| PC, cache vide : en ligne | 31,4 Mo | **17,9 Mo** |
| PC, cache vide : menu / vol | 17,8 s / 47,2 s | 17,8 s / **35,3 s** |
| PC, cache plein : en ligne, vol | 1,3 Mo, 8,0 s | 1,2 Mo, 8,1 s |
| iPhone, cache vide : en ligne | 27,4 Mo | **16,1 Mo** |
| iPhone, cache vide : menu / vol | 18,0 s / 48,4 s | 18,0 s / **44,7 s** |
| iPhone, cache plein : en ligne | 6,6 Mo | 6,6 Mo (WebKit de Windows : service worker non gardé, rien à conclure) |

Détail PC cache vide, avant -> après : sons 9,7 -> 2,2 Mo, modèles 13,1 -> 5,0 Mo (dont KarTech.obj 7,0 -> 1,8 Mo),
image du mode troll 2,3 -> 0 Mo, code 2,0 Mo et autres images inchangés.

Poids publié : 176,5 Mo (tout le dépôt, publié jusqu'ici) -> **121,9 Mo** (copie filtrée).

## Ce qui a été fait

1. Copie publiée filtrée, publication par GitHub Actions (`tools/publication.mjs`, `.github/workflows/publication.yml` ;
   mise en service : réglage du dépôt, en tête du fichier).
2. Sons en Opus (.ogg) et AAC (.m4a), originaux hors publication (`tools/sons.mjs`, `js/AudioUnlock.js`) ; 8 sons gardés
   sans perte en FLAC (`js/SoundFormats.js` : raccord de boucle ou niveau hors tolérance des tests).
3. OBJ du décor en copie gzip décompressée dans le navigateur (`tools/obj-gz.mjs`, `js/Utils3d.js`).
4. Image du mode troll chargée à son premier affichage (`index.html`).
5. Table des empreintes limitée aux fichiers publiés (`tools/asset-hashes.mjs`).
6. Historique git : proposition dans `docs/historique-git.md` (rien d'exécuté).

## Écarté, mesures à l'appui

- **meshopt sur les GLB** : GitHub Pages compresse déjà les .glb en gzip. Sans perte (sommets en flottants), meshopt
  + gzip ne fait pas mieux que gzip seul : Cessna 1,55 -> 2,50 Mo, porte-avions 3,85 -> 4,36 Mo, F-15 2,93 -> 2,83 Mo.
  Avec quantification (seule variante qui gagne : F-15 3,13 -> 1,88 Mo, Cessna 1,40 -> 1,64 Mo, plus gros), les sommets
  deviennent des entiers, lus en flottants par le jeu (collisions, `MergeStatic`, `Normals`) et l'image n'est plus
  identique au pixel.
- **Textures KTX2** : avec perte (texte des instruments et des cabines), et le gain attendu porte sur la mémoire de la
  carte graphique (iPhone) plus que sur le téléchargement (UASTC est plus lourd que JPEG ; ETC1S plus léger mais visiblement
  dégradé), plus ~0,5 Mo de transcodeur Basis. Proposé comme chantier à part (mémoire de l'iPhone), avec captures comparées.
