# Poids du site (lot 8)

Mesures : `node tools/publication.mjs` (poids publié) et `node tools/mesure-poids.mjs --nom=<étiquette>` (premier vol
C172 sur la Campagne en 4G simulée : 1,1 Mo/s partagé, 60 ms de latence ; mode test, qualité « Bas », sans arbres
EZ-Tree ; octets comptés par le serveur de test, qui ne compresse que les .bin, GitHub Pages compressant aussi html, js,
css et json). PC : Chromium sur la carte graphique (RTX 5070 Ti) ; iPhone : WebKit en profil iPhone 13 (Windows).

## Avant (11/12/2026, main 618627f, Version 0.725)

Poids : 176,5 Mo suivis par git, **158,4 Mo publiés** une fois retirés sources, outillage, tests et documentation
(GitHub Pages publiait jusqu'ici tout le dépôt : 176,5 Mo).

| Profil | Cache | Menu | Vol | Téléchargé | Détail |
|---|---|---|---|---|---|
| PC | vide | 19,1 s | 43,8 s | 44,1 Mo | modèles 20,1, sons 9,7, code 7,4, images 6,6 |
| PC | plein | 14,2 s | 15,7 s | 11,8 Mo | code 4,2, modèles 3,8, images 3,7 |
| iPhone | vide | 17,7 s | 41,3 s | 38,5 Mo | modèles 19,0, sons 8,1, code 5,8, images 5,5 |
| iPhone | plein | 21,0 s | 35,0 s | 13,2 Mo | code 5,8, images 3,7, modèles 3,6 |

Constat : cache plein, 12 à 13 Mo redescendent encore (service worker : copie servie du cache, puis revérifiée en
arrière-plan, `cachedThenRefreshed` de `sw.js`, pour les fichiers sans empreinte `?h=`).

## Étapes du lot

1. Copie publiée filtrée et publication par GitHub Actions (`tools/publication.mjs`, `.github/workflows/publication.yml`) : fait.
2. Sons Opus + AAC, originaux hors publication : en attente (outil d'encodage à installer, voir le compte rendu).
3. Modèles GLB meshopt + KTX2 : en attente (même raison).
4. Historique git : proposition dans `docs/historique-git.md` (rien d'exécuté).
