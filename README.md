# ESME-SIMU-2

Simulateur de vol (Cessna 172) dans le navigateur, en Three.js. Site 100 % statique : aucun serveur à installer.

**Jouer en ligne : https://milan2505.github.io/ESME-SIMU-2/**

## Mise en ligne (GitHub Pages)

Le site est publié par GitHub Pages directement depuis la branche `main` (réglage du dépôt :
**Settings → Pages → Source : Deploy from a branch**, branche `main`, dossier `/ (root)`).
Chaque `push` sur `main` met le site à jour en une à deux minutes (onglet **Actions** : « pages build and deployment »).

Le fichier vide `.nojekyll` demande à GitHub de publier les fichiers tels quels, sans les transformer.

## Lancer en local

Les modules JavaScript ne se chargent pas en `file://` : il faut un petit serveur.

```
python -m http.server 8080
```

puis ouvrir http://localhost:8080 (ou F5 dans VS Code : tâche « Serveur local »).

## Multijoueur

Les joueurs échangent leurs positions par un relais MQTT public (WebSocket sécurisé, `broker.hivemq.com`, avec deux relais de secours), voir `js/Multiplayer.js`. Cela fonctionne depuis GitHub Pages comme en local, sans serveur à déployer. Le relais étant public, les positions et pseudos ne sont pas confidentiels.

## Crédits

- Cessna 172P : modèle 3D du simulateur FlightGear, équipe c172p (https://github.com/c172p-team/c172p), licence GPL-2.0 (asset/c172p-LICENCE.txt)
- Textures du terrain et ciel de nuit : Poly Haven (CC0)
- Mâts d'éclairage du parking : Kenney, City Kit Roads (CC0)
- Tours de contrôle et aérogares : base de modèles de scènes FlightGear, licence GPL-2.0 (`asset/airport/LICENSE.txt`)
- Sons : projets FlightGear c172p et A320-family (GPL-2.0) ; moteur enregistré dans la cabine d'un Cessna 172 par JLWSound (Freesound, CC0), voir `asset/sounds/LICENSE.txt`
- Données de vol du Cessna 172P (`js/Cessna172.js`, `js/Propulsion.js`, `js/WeightBalance.js`, `tests/perf-c172.test.js`) : manuel de vol Cessna 172P 1981 (POH D1192-13 : performances, limitations, masse et centrage), fiche moteur Lycoming O-320. Aucune donnée reprise du fichier JSBSim c172p de FlightGear dans ces fichiers
- Modèle de vol réaliste du Cessna (`js/RigidBodyModel.js`) : dérivées de stabilité, inerties, tables de décrochage et de vrille et train dans un fichier de données séparé, `js/data/C172pAero.js`, sous licence GPL-2.0 (en-tête du fichier) : modèle linéaire du Cessna 172 de l'université de l'Illinois (UIUC, distribué avec FlightGear) et fichier JSBSim c172p de l'équipe c172p de FlightGear
- Relief de la carte « Provence » (`data/provence/relief/`, fabriqué par `tools/provence-relief.mjs`) : © IGN – RGE ALTI®, Licence Ouverte Etalab 2.0 (https://www.etalab.gouv.fr/licence-ouverte-open-licence/) ; données modifiées : moyennes sur des mailles de 12,5 à 100 m, reprojection locale autour de LFMA, mer à 0 m
- Occupation du sol, bâtiments, routes, voies ferrées et cours d'eau de la carte « Provence » (`data/provence/sol/`, fabriqués par `tools/provence-osm.mjs`) et plan au sol de LFMA (`data/provence/lfma.json`, section `sol`) : © les contributeurs d'OpenStreetMap (https://www.openstreetmap.org/copyright), base de données sous licence ODbL 1.0 ; base dérivée : classes sur une grille de 28 m, bâtiments réduits à leur centre, leur taille et leur orientation, lignes simplifiées
- Aérodrome d'Aix-les-Milles (LFMA) de la carte « Provence » (`data/provence/lfma.json`, `js/Provence.js`) : position, orientation, longueur et altitude de la piste, fréquences, balises et procédures relevées dans l'AIP France du SIA (AD 2 LFMA, cycle AIRAC du 26 NOV 2026), voir `docs/provence-sources.md`. Données d'un jeu, pas pour la navigation aérienne réelle. Points VFR et tour de piste d'après la carte VAC LFMA (même cycle) ; repères du tour de piste (prison de Luynes, centre commercial : `data/provence/lfma.json`, section `reperes`, fabriqués par `tools/provence-reperes.mjs`) : © les contributeurs d'OpenStreetMap, ODbL 1.0
