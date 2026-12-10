---
paths:
  - "js/Lighting.js"
  - "js/SkyAtmosphere.js"
  - "js/AtmosphereRenderer.js"
  - "js/Overlay.js"
  - "js/Cloud*.js"
  - "js/VolumetricClouds.js"
  - "js/Terrain.js"
  - "js/Airport*.js"
  - "js/Carrier.js"
  - "js/City.js"
  - "js/Scenery.js"
  - "js/Nature.js"
  - "js/Storm.js"
  - "js/NightSky.js"
  - "js/Graphics.js"
  - "js/TemporalAA.js"
  - "js/BlueNoise.js"
  - "js/Billboards.js"
  - "js/CrashEffect.js"
  - "js/Wind.js"
  - "js/Turbulence.js"
  - "js/Metar.js"
  - "js/PlaneCollision.js"
  - "js/Provence.js"
  - "js/ReliefTiles.js"
  - "js/LandCover.js"
  - "js/Roads.js"
  - "data/**"
  - "tools/provence-*.mjs"
  - "tools/nuages/**"
  - "tools/scintillement.mjs"
  - "tools/captures.mjs"
  - "tools/mesure-*.mjs"
  - "tools/stabilite.mjs"
---

# Carte : rendu, nuages, éclairage, ciel, terrain, aérodromes, cartes, météo

(Déplacé tel quel de CLAUDE.md le 05/12/2026 ; chargé automatiquement quand un fichier de cette partie est lu ou modifié.)
- Monde : `Lighting.js` (éclairage : IBL du ciel `SkyEnvironment` (PMREM recalculé seulement quand soleil ou météo changent), exposition automatique sur la carte graphique, occlusion ambiante à demi-résolution ; réglage « Éclairage » ; ombre du relief lointain : `Terrain.updateReliefShadow`), `SkyAtmosphere.js` (pur : atmosphère physique, Rayleigh, Mie, ozone, table de transmittance, couleur du soleil, radiance du ciel) et `AtmosphereRenderer.js` (table du ciel vu de la caméra, perspective aérienne dans les morceaux `fog_*` de three.js, dôme du ciel ; uniformes communs `uAtmo` + `uAtmoSky`, partagés par enveloppe de `UniformsUtils.clone` / `merge` ; réglage « Ciel et atmosphère » : coupé, léger par sommet, complet par pixel), `Overlay.js` (objets transparents dessinés après les nuages volumiques : étiquettes, repères, halos, fumées, HUD du F-15 et verre du collimateur ; en vue cabine, tous les transparents sans écriture de profondeur de l'avion piloté (verrières, vitres, bulle, verres des instruments : `updateCabinOverlay` dans simulator.js, `unmarkOverlay` en vue extérieure) ; `markOverlay`, passe OverlayPass de Graphics), `CloudField.js` (pur : nuages de la partie tirés de la graine du vent, la même pour tous les joueurs ; densité, visibilité de jeu `transmittance` : nuages, nappe, brume ; jamais du réglage de qualité ; chantier « rendu réaliste », `docs/rendu-realiste.md`), `Terrain.js` (relief procédural, dalles, lacs), `Airport.js` (aérodromes ESME et AIX : pistes, parking,
  hangars, départs, VOR, ILS), `Carrier.js` (porte-avions, carte Mer), `City.js` (carte Ville), `Scenery.js` (forêts
  EZ-Tree depuis le CDN, villages), `Nature.js` (rochers, fleurs), `Clouds.js`, `CloudLayer.js`, `Storm.js`,
  `NightSky.js`, `Graphics.js` (rendu, résolution, post-traitement ; cible de la scène et texture de profondeur toujours refaites ensemble, `_resetSceneTarget` : sinon profondeur d'une autre taille que la cible, erreur WebGL 1286 et écran noir ; cibles de rendu d'un effet coupé et cartes d'ombres rendues à la carte graphique, `releaseTargets` ; tramage bruit bleu de la passe finale avant la sortie 8 bits, `DITHER_GLSL` : pas de marches dans les dégradés du ciel et de la brume ; ombres douces à pénombre : PCSS posé dans le shader des ombres de three.js, `patchSoftShadow`), `TemporalAA.js` (lissage temporel de toute l'image, réglage `taa` : caméra décalée d'une fraction de pixel (±0,25 px, `JITTER_SCALE` ; image courante renforcée, `SHARPEN` : sans eux, paysage flou en vol), historique reprojeté par la profondeur, décor ou point lié à l'avion `anchor`, boîte de variance du voisinage ; reprojection relative à la caméra, `reprojectionMatrices` ; occlusion ambiante appliquée dans la passe TAA quand elle est active ; `graphics.resetTemporal()` au changement de vue et au retour du contexte WebGL), `BlueNoise.js` (pur : bruit bleu du décalage de la marche des nuages volumiques), `Billboards.js`, `CrashEffect.js`, `Wind.js`
  (vent et QNH à graine), `Turbulence.js` (pur : Dryden MIL-F-8785C, cisaillement, thermiques), `Metar.js` (pur :
  METAR -> météo du jeu ; météo réelle par VATSIM, LFMA puis LFML ; en multijoueur, vent tiré du METAR du créateur), `PlaneCollision.js`.
  Carte « Provence » (lot 7, `MAP === 'provence'`, données téléchargées sur cette carte seulement) : `Provence.js` (pur :
  repère, LFMA réel pour Airport.js (`lfmaAirportConfig` : piste 14/32 (nom de l'AIP imposé, `runwayNames`) tournée de 34,35°, 1 604 m, à 107 m, départ en
  vol), `loadProvence` -> relief (`ReliefGrid`, niveau 3 de 12,5 m) et sol (`CoverGrid`), aspect du sol `COVER_LOOK`),
  `ReliefTiles.js` (pur : projection et format des tuiles ERT1, `data/provence/relief/` par `tools/provence-relief.mjs`,
  IGN RGE ALTI), `LandCover.js` (pur : occupation du sol, bâtiments, lignes ; données OSM ODbL dans `data/provence/sol/`,
  produites par `tools/provence-osm.mjs` depuis l'extrait Geofabrik, lecteur `tools/osm-pbf.mjs`), `Roads.js` (routes,
  voies ferrées, rivières en rubans sur le relief) ; Terrain.js en mode réel (`real`, `setReal`, `bounds`, couleurs du
  sol `TERRAIN_COVER`), Scenery.js avec `cover` (bois réels, maisons sur les bâtiments réels), Airport.js paramétré
  (`elevation`, `runwayLength`, rotation quelconque : boîtes de collision orientées), sources dans `docs/provence-sources.md`.
  LFMA à la radio (`aerodrome` de `lfmaAirportConfig`, lu par ATC.js) : indicatifs `callsign` / `stationNames` (Aix Sol,
  Aix Tour, Provence Approche et Provence Information sur 124.355), zone de la Tour `zoneNm` (CTR AIX : 4 NM), points VFR
  `vfrPoints` (VAC TXT 03 : retour par le point d'entrée le plus proche, sortie par le point de la direction annoncée),
  tour de piste `circuit` (à l'est, 1 500 ft QNH ; repères prison de Luynes et centre commercial, relevés dans OSM par
  `tools/provence-reperes.mjs`) repris par l'initiation (`Initiation.circuitFor`, `circuitGeometry`). Leçons du lot 6 :
  carte Campagne seulement (boutons grisés sur Provence : départs, VOR et ILS d'ESME). Mesure des i/s en vol sur la vraie
  carte graphique, Campagne contre Provence : `tools/mesure-vol.mjs` (sous le verrou e2e ; `--profil=N` : fonctions les plus
  coûteuses, `--objets` : objets de la scène). Première minute de vol d'un joueur ordinaire (hors mode test : arbres,
  qualité automatique, fenêtre 851 × 985 à 1,5 point par pixel, temps réel ; images de plus de 50 et 100 ms, physique
  perdue, alimentation du poste, `--cpu=N` processeur ralenti, `--profil`, `--copie=` pour la référence) :
  `tools/mesure-premier-vol.mjs` (sous le verrou e2e ; un portable sur batterie fait des images 2 à 3 fois plus longues :
  toujours noter l'alimentation). Répartition des arbres (Scenery.update, Node) : `tools/mesure-repartition-arbres.mjs`.
  Wardog grisé sur Provence (un seul aérodrome).
