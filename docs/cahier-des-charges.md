# Cahier des charges du simulateur de vol ESME

Écrit au sprint 0 (11/12/2026) d'après la méthode de travail (`docs/methode.md` § 3), `CLAUDE.md` et le backlog
(`docs/backlog.md`). Registre des risques : [docs/risques.md](risques.md).

## 1. Objectif produit

« Un simulateur réaliste que mes amis lancent sur n'importe quel appareil et pilotent ensemble sans bug. »

Trois mots portent l'objectif, et chaque exigence ci-dessous se rattache à l'un d'eux :

- **réaliste** : chaque valeur de vol vient d'une source primaire (POH du 172P D1251-13, TCDS 3A12, POH du R44,
  documents publics du F-15), sinon elle est marquée « non relu » (EF-17) ;
- **n'importe quel appareil** : PC, iPhone, iPad, Android, dans le navigateur, sans installation (ENF-1 à ENF-6) ;
- **ensemble sans bug** : multijoueur sans serveur et jamais d'écran noir (ENF-7, ENF-8, EF-3).

## 2. Rôles

| Rôle | Qui | Responsabilités |
| --- | --- | --- |
| Product Owner (maîtrise d'ouvrage, MOA) | Milan | Fixe l'objectif de chaque sprint, trie le backlog, relit les critères d'acceptation avant le code (niveaux A et B), tranche les questions ouvertes, accepte en revue (bêta PC et iPhone), relit le registre des risques à chaque rétrospective |
| Équipe (maîtrise d'œuvre, MOE) | Claude Code (sessions et agents) | Découpe et estime les récits, écrit tests et code, vérifie (`npm run check`, `npm run check:full`, tests longs), fusionne par `npm run fusion` seulement, tient backlog, notes de sprint et registre des risques à jour |
| Utilisateurs | Les amis de Milan | Jouent la version publiée (PC, iPhone, iPad, Android), envoient leurs rapports (panneau P, envoi automatique), sont interrogés pour l'étude des besoins (méthode § 7) |

## 3. Exigences non fonctionnelles

Les cibles sont fixées par Milan ; « état mesuré » donne la dernière mesure connue, avec sa date et sa source. Une
exigence sans mesure le dit. Toute modification qui touche une ENF la mesure avant et après (Definition of Done).

| Id | Exigence | Cible | État mesuré | Moyen de mesure | US liés |
| --- | --- | --- | --- | --- | --- |
| ENF-1 | Mémoire iPhone | 400 Mo au plus au total ; postes : textures 200 Mo, canvas 2D 64 Mo, sons décodés 32 Mo, cibles de rendu et tampon d'affichage 32 Mo, voix neuronales 0 (`IPHONE_BUDGET`, `js/MemoryInventory.js` ; `.claude/rules/chargement-diagnostic.md`) | Tenu à chaque étape du parcours iPhone, cartes Campagne et Provence (`iphone.spec.js` vert sur main) **au préréglage Bas** (celui du mode test) aujourd'hui ; **en Moyen après US-184** (poste « cibles de rendu et tampon d'affichage » sous 32 Mo à chaque étape, Provence, rapport de pixels 1,5 imposé ; total en Moyen : US-177 ; décision de Milan du 23/12/2026). Limite connue : le tas JavaScript n'est pas compté (25,6 Mo de grille du relief Provence hors inventaire, US-013) | `tests/e2e/iphone.spec.js` (projet `webkit-iphone`, profil iPhone 13, dans `npm run test:e2e`) ; `window.__sim.memory` ; `tests/memory-inventory.test.js` ; arrêts brutaux : `tests/journal.test.js` | US-013, US-005.1, US-005.12, US-005.16, US-005.17, US-005.18, US-004.5, US-020, US-023, US-050, US-138 (iPad : budget à mesurer, arrêts brutaux à 593 et 624 Mo), US-184 et US-177 (Moyen sur iPhone) |
| ENF-2 | Fluidité téléphone | 30 images/s tenues en vol (préréglage automatique du téléphone) | Non mesuré sur appareil réel. Mesures émulées seulement (processeur ralenti, `mesure-premier-vol --cpu=3`) ; WebKit de Windows trop lent pour juger (~10 i/s) | `tools/mesure-vol.mjs` (`--preset=bas`, `--profil`) ; qualité automatique (`js/QualityAuto.js`) et diagnostic en temps réel (`npm run test:anomalies`) ; mesure sur appareil réel à créer (US-115) | US-005.3, US-005.4, US-005.6, US-005.13, US-005.15, US-005.19, US-014, US-016.14, US-036, US-115, US-134 |
| ENF-3 | Fluidité PC à carte dédiée | 60 images/s tenues en préréglage Ultra (décision de Milan du 11/12/2026, confirmée) | Pas de mesure systématique. La RTX 5070 Ti part en Ultra (`tests/quality-auto.test.js`) ; rapport v653 : 114 images longues sur portable sur batterie (US-022) | `tools/mesure-vol.mjs` en Ultra, sous le verrou GPU, poste libre ; `npm run test:anomalies` (aucune alerte de fluidité sur 10 min par carte et par préréglage) | US-005.7, US-005.8, US-005.9, US-005.10, US-005.11, US-005.14, US-005.15, US-005.18, US-005.19, US-016, US-022 |
| ENF-4 | Image longue | Aucune image de plus de 100 ms en vol sur PC (première minute de vol, C172, F-15 et R44, 4 cartes) | Rouge : programmes graphiques compilés pour la première fois en vol (US-014) ; gel d'une seconde à l'entrée sur la carte Mer corrigé sur branche (US-003, non fusionné) | `npm run test:images` (`tests/e2e/images-vol.spec.js`, poste libre exigé) ; `tests/e2e/entree-carte.spec.js` (branche de US-003) ; `FreezeWatch` et journal ESME | US-003, US-010, US-012.4, US-014, US-021, US-022, US-024, US-051, US-134 (gel de 13 s sur iPad, rapport v767), US-135 |
| ENF-5 | Premier vol en 4G | 45 s au plus de l'ouverture de la page aux premières images du vol, cache vide, 4G simulée (décision de Milan du 11/12/2026) | Après le lot 8 (branche `chantier/lot-08-poids`, non fusionné), Cessna sur Campagne : **PC 35,3 s** (47,2 s avant), **iPhone 44,7 s** (48,4 s avant ; marge de 0,3 s seulement). Téléchargé : PC 17,9 Mo, iPhone 16,1 Mo (`docs/poids-du-site.md` de la branche) | `node tools/mesure-poids.mjs` (arrive avec US-004.1) : 4G simulée 1,1 Mo/s partagés, latence 60 ms, mode test qualité Bas, en-têtes de cache de GitHub Pages ; robustesse : `npm run test:chargement` | US-004.1, US-004.2, US-004.4, US-005.2, US-005.17, US-012.4, US-028, US-049, US-136 |
| ENF-6 | Navigateurs | Chrome PC, Safari iPhone et iPad, Chrome Android | Chromium (PC) et WebKit en profil iPhone 13 sous Windows dans `npm run test:e2e` ; iPad : cas du contexte perdu (`contexte-perdu.spec.js`) et entrée sur Mer (US-003). Aucun profil Android dans les tests ; aucun vrai Safari vérifié (sons m4a, US-004.3) | `npm run test:e2e` (projets `chromium` et `webkit-iphone`) ; profil Android à créer (US-116) ; essais de Milan en revue (bêta PC et iPhone) | US-003, US-004.3, US-005.5, US-005.16, US-012, US-015.14, US-019, US-032, US-055, US-116 |
| ENF-7 | Multijoueur | 16 joueurs par partie | Plafond codé (`MAX_PLAYERS = 16`, `js/Multiplayer.js`) ; jamais essayé au-delà de 2 joueurs en test (`multijoueur-fluide.spec.js`, `multijoueur-hostile.spec.js`) ; test multijoueur instable sous charge (US-011) | Test de charge à créer : 16 clients MQTT simulés sur relais local (US-107, méthode § 5) ; `tests/multiplayer-messages.test.js` | US-011, US-015, US-015.11, US-015.16, US-107, US-111 |
| ENF-8 | Disponibilité | Jamais d'écran noir ; repli sur un préréglage plus bas plutôt qu'un arrêt | Contexte WebGL perdu repris en vol sur ordinateur, rechargement propre vers le menu sinon (`contexte-perdu.spec.js`) ; rechargements automatiques bornés (`rechargements.spec.js`) ; iPhone plafonné à Haut (06/12/2026, `tests/f15-nan-iphone.test.js`) puis à Moyen (US-184, décision de Milan du 23/12/2026, `tests/cibles-iphone.test.js`) ; baisse automatique du préréglage en vol (`js/QualityAuto.js`). Ouverts : erreurs WebGL 1281 et 1280 (US-018, US-019), message « incompatible » jamais testé (US-005.5) | `tests/e2e/contexte-perdu.spec.js`, `prereglages-vol.spec.js`, `webgl-soleil.spec.js`, `rechargements.spec.js` ; sonde d'image (`OutputProbe` : NaN, luminance) dans `npm run test:anomalies` ; test de fumée en ligne (US-009) ; arbre de défaillance « écran noir chez un ami » : `docs/risques.md` § 3 | US-005.5, US-005.13, US-009, US-018, US-019, US-108, US-109, US-110, US-112 |

## 4. Exigences fonctionnelles

Chaque exigence renvoie aux récits qui la livrent (Fait) ou la complètent (ouverts). Les numéros US-107 à US-116 sont
proposés dans `docs/risques.md` § 5 et restent à reporter dans le backlog, à la suite de US-106.

| Id | Exigence | Contenu | US liés |
| --- | --- | --- | --- |
| EF-1 | Trois appareils | Cessna 172P (1981, O-320-D2J 160 ch, 2 400 lb ; modèle réaliste 6 axes par défaut, modèle simplifié au choix), F-15C Eagle, Robinson R44, chacun avec cabine 3D, sons, systèmes et alarmes | Fait : US-067, US-072 à US-080, US-088, US-090. Ouverts : US-006 (R44 contre son manuel), US-023, US-030, US-031, US-033 (F-15 réaliste), US-037, US-040, US-057 |
| EF-2 | Cartes | Campagne, Ville, Mer avec porte-avions (catapulte, brins d'arrêt), Provence autour de LFMA (relief IGN, OSM, tour de piste publié) | Fait : US-091. Ouverts : US-003, US-019, US-030, US-046, US-047, US-048, US-061 |
| EF-3 | Multijoueur sans serveur | Parties par relais MQTT publics, sans serveur à soi ; jusqu'à 16 joueurs (ENF-7) ; mode Wardog (combat) ; créer et rejoindre une partie depuis une liste vivante, partie privée à code, lien d'invitation | Fait : US-094. Ouverts : US-011, US-015 (US-015.1 à .18), US-024, US-064, US-107, US-111 |
| EF-4 | Instruments et navigation | Tableau du 172P, ILS, VOR, NDB et ADF KR 87, radiobornes, pilote automatique KAP 140, HUD et écrans du F-15 | Fait : US-085, US-086, US-088, US-105. Ouverts : US-034.5, US-039, US-059, US-060 |
| EF-5 | Leçons et initiation | Initiation complète sur le modèle réaliste (Campagne et Provence), leçons (décrochages, virages à 45°, pannes, VOR, ILS, vent de travers, vrille, nuit), note, mention, progression, démonstration (« Montrer ») | Fait : US-078, US-089, US-097. Ouverts : US-006.5 (autorotation), US-026, US-034.14, US-042, US-043, US-058 |
| EF-6 | Contrôle aérien et voix | ATC (Campagne et Provence), transpondeur, voix radio neuronales avec repli sur la voix de l'ordinateur | Fait : US-092. Ouverts : US-005.1, US-045.2, US-047, US-055.2 |
| EF-7 | Météo et environnement | Météo réglable et METAR réel (aussi en multijoueur), vent, turbulence de Dryden, cisaillement, thermiques, givrage carburateur, nuages (volumiques, léger, simple), cycle jour et nuit, vol de nuit à LFMA | Fait : US-082, US-083, US-084, US-097. Ouverts : US-016 (nuages zéro défaut), US-034.6, US-038, US-045 |
| EF-8 | Pannes et check-lists | Pannes programmables et poste instructeur (C172, F-15, R44), check-list interactive du C172, check-lists d'urgence du POH | Fait : US-095, US-096. Ouverts : US-025, US-033.8, US-034.3, US-034.4, US-044 |
| EF-9 | Rejeu et carnet de vols | Enregistrement, carnet de 20 vols, rejeu 3D, courbes, débriefing aux écarts sourcés, export CSV | Fait : US-087. Ouverts : US-034.7, US-041 |
| EF-10 | Commandes | Clavier, souris, tactile (iPhone, iPad), manettes et périphériques USB (yoke, HOTAS, palonnier) avec préréglages | Fait : US-081. Ouverts : US-015.14, US-031, US-032 |
| EF-11 | Caméras | Cabine, extérieure, tour, spectateur, fixe, cinéma, suivi d'un joueur | Fait : US-098. Ouvert : US-034.12 |
| EF-12 | Hangar et livrées | Choix et changement d'appareil au hangar, livrées, avions garés | Ouverts : US-012 (hangar fiable et rapide), US-049, US-050 |
| EF-13 | Réglages et qualité | Préréglages Très bas à Ultra, qualité automatique selon l'appareil et les images par seconde, mode mémoire réduite | Fait : US-092, US-100. Ouverts : US-005.3, US-005.13, US-005.15, US-005.16 |
| EF-14 | Diagnostic et rapports | Journal ESME, diagnostic en temps réel, panneau P, relevé F9, envoi anonyme des rapports, diagnostic de nuit | Fait : US-099, US-103, US-104. Ouverts : US-020, US-027, US-036, US-053, US-135, US-137 |
| EF-15 | Chargement robuste et hors ligne | Chargement qui résiste au réseau mobile (essais, reprise, message qui nomme le fichier), service worker, jeu hors ligne après une visite | Fait : chargement robuste du 02/12/2026 (`npm run test:chargement`). Ouverts : US-004.4, US-009, US-136 |
| EF-16 | Langue et réalité virtuelle | Interface en anglais ; vol en réalité virtuelle (WebXR) | Ouverts : US-055, US-056 |
| EF-17 | Réalisme sourcé | Toute valeur de vol, de système ou de procédure cite sa source primaire (figure, page) ; sinon « non relu » dans le code ; tolérances des tests de performances jamais assouplies | Fait : US-067, US-074, US-076. Ouverts : US-034 (chasse aux « non relu »), US-037, US-057 |

## 5. Contraintes

- Site 100 % statique (GitHub Pages, branche `main`), modules ES, aucun outil de construction ; `package.json` ne sert
  qu'aux vérifications.
- Variante de référence : Cessna 172P partout (modèle 3D, sons, moteur, masse et centrage, performances).
- Code, commentaires, interface et documents en français (anglais : EF-16, US-055).
- Fusion dans `main` seulement par `npm run fusion` après un `npm run check:full` vert sur le commit exact.
