# Carte « Provence » : sources de l'aérodrome d'Aix-les-Milles (LFMA)

Lot 7 de la feuille de route. Ce document liste les sources de `data/provence/lfma.json`, leurs licences et leurs dates,
ce qui n'a pas pu être relu, et propose comment brancher ces données dans le jeu (`Airport.js`, `ATC.js`,
`Initiation.js`, `VOR.js`, `ILS.js`). Ces fichiers ne sont pas modifiés par ce chantier.

> **Pas pour la navigation réelle.** Les valeurs ont été relevées pour un jeu, dans l'AIP en vigueur le 29/11/2026.
> Elles changent à chaque cycle AIRAC. Pour voler, il faut consulter l'AIP en vigueur du SIA et les NOTAM.

## Sources

Toutes les sources ont été téléchargées le 29/11/2026, cycle AIRAC du **26 NOV 2026** (AIRAC AMDT 12/26). La commande
exacte se trouve dans `tools/provence-lfma.mjs telecharger`. Les fichiers bruts (PDF, texte extrait, extraction OSM)
sont rangés hors du dépôt dans `ESME-SIMU-2-sources/lfma/` et ne sont pas publiés.

| Document | Adresse (SIA, DVD du cycle) | Dates des pages relues |
|---|---|---|
| eAIP France, AD 2 LFMA (texte, ADC, APDC, GMC, DATA, SID, STAR) | `…/eAIP_26_NOV_2026/FRANCE/AIRAC-2026-11-26/pdf/FR-AD-2.LFMA-fr-FR.pdf` | AD 2.1 à 2.11 : AMDT 01/26 (22 JAN 2026) ; AD 2.12 à 2.17 : AMDT 11/26 (29 OCT 2026) ; AD 2.18 à 2.25, ADC, DATA, SID, STAR : AMDT 10/26 (01 OCT 2026) ; APDC, GMC : 22 JAN 2026 |
| Carte VAC LFMA (APP 01, ATT 01, APDC 01, GMC 01, TXT 01 à 05) | `…/eAIP_26_NOV_2026/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.LFMA.pdf` | APP, ATT, TXT : carte du 01 OCT 2026, AMDT 11/26 |
| eAIP ENR 4.1 (radiobalises) | `…/pdf/FR-ENR-4.1-fr-FR.pdf` | p. ENR 4.1-5 (AMDT 11/26) |
| eAIP ENR 2.1 (TMA PROVENCE) | `…/pdf/FR-ENR-2.1-fr-FR.pdf` | TMA PROVENCE parties 1 à 3 |
| eAIP AD 2 LFML.18 (fréquences PROVENCE) | `…/pdf/FR-AD-2.LFML-fr-FR.pdf` | p. AD-2.LFML-10 (AMDT 11/26) |
| OpenStreetMap, objets `aeroway` autour de la piste (API Overpass) | `https://overpass-api.de/api/interpreter` (requête dans le script) | base OSM du 29/11/2026 07:58 UTC |

Licences :
- **AIP / VAC** : © Service de l'Information Aéronautique (SIA), consultation libre en ligne. Le jeu reprend des valeurs
  factuelles (coordonnées, altitudes, fréquences, noms de points), jamais les cartes elles-mêmes. Les conditions
  exactes de réutilisation du SIA n'ont **pas été relues**. À vérifier avant d'afficher dans le jeu une mention plus
  précise que « Données : SIA, AIP France, AIRAC 26 NOV 2026, pas pour la navigation ».
- **OpenStreetMap** : ODbL 1.0. La section `sol` du JSON en est une base dérivée. Il faut afficher l'attribution
  « © les contributeurs d'OpenStreetMap » dans le jeu et le README, avec un lien vers
  https://www.openstreetmap.org/copyright. Chaque objet garde son identifiant OSM (`way/…`, `node/…`).

## Ce qui a changé par rapport à la décision du lot 7 : la piste s'appelle 14/32

Depuis l'AIRAC du **01 OCT 2026** (AMDT 10/26, ADC : « CHG : VAR, QFU, LDA RWY 14 »), la piste d'Aix-les-Milles
s'appelle **14/32** et non plus 15/33. La raison est la variation magnétique, aujourd'hui de 2,6° E (2025). Pour une
orientation vraie de 145,65°, l'orientation magnétique est de 143°, d'où le nom 14. La décision du lot 7 parlait de
« piste 15/33 » : c'est l'ancien nom de la **même** piste. Le JSON suit l'AIP en vigueur (14/32), et la note figure dans
`pistes[0].remarque`.

## Valeurs relevées

Le détail est dans `data/provence/lfma.json` : chaque objet a un champ `source` avec le document, la rubrique et la page.

- **ARP** : 43°30'19"N 005°22'02"E (WGS84) ; **altitude** 368 ft (QFE + 14 hPa) ; ondulation du géoïde 162 ft ;
  **variation magnétique** 2,602° E (2025, +0,117°/an). Source : AD 2 LFMA.2.
- **Piste 14/32** : revêtue, 1604 × 30 m, PCN 15 F/D/W/U, bande de 1724 × 150 m, orientations vraies 145,65° / 325,65°,
  magnétiques 143° / 323°. Source : AD 2 LFMA.12.
  - Seuil 14 : 43°30'37.56"N 005°21'45.33"E, 341 ft.
  - Seuil 32 : 43°30'04.16"N 005°22'16.69"E, 360 ft.
  - Seuil décalé 32 : 43°30'07.49"N 005°22'13.57"E, 358 ft.
  - Les deux seuils sont à l'intérieur de la piste : 123 m de piste avant le seuil 14, 1248 m entre les seuils, 232 m
    après le seuil 32.
  - Distances déclarées (AD 2 LFMA.13) : piste 14, TORA 1372, TODA 1372, ASDA 1475 (prolongement d'arrêt de 103 m),
    LDA 1248 ; piste 32, TORA, TODA et ASDA 1481, LDA 1124. De nuit : 1248 m (piste 14) et 1124 m (piste 32).
  - PAPI 3° des deux côtés, MEHT 46 ft (AD 2 LFMA.14).
  - **Piste 32 préférentielle** (VAC TXT 01).
- **Piste en herbe parallèle : aucune.** Les aires « en herbe » NOVEMBRE et SIERRA sont des aires de stationnement
  (APDC 01).
- **Fréquences** (AD 2 LFMA.18, VAC APP 01) :

  | Service | Indicatif | Fréquence | Horaires |
  |---|---|---|---|
  | Sol | AIX Sol / AIX Ground | 121.605 | HO |
  | Tour | AIX Tour / AIX Tower | 118.755 | HO |
  | Gonio (VDF) | AIX Gonio / AIX Homer | 118.755 | HO |
  | ATIS | AIX | 136.230 (tél. 04 42 16 06 85) | H24 |
  | Auto-information (A/A) | AIX | 118.755, en français seulement | HX, quand le contrôle est absent |
  | Approche | PROVENCE Approche | 124.355 | au-dessus de 2500 ft, sur instruction ATC |
  | Information (SIV) | PROVENCE Information | 124.355 (SIV 2, AD 2 LFML.18) | H24 |

  Horaires ATS : été, LUN-SAM 0600-1730 et DIM 0600-1700 UTC ; hiver, tous les jours 0700-1700 UTC.
- **Tour de piste** (VAC TXT 01 et 02) : à l'**est** des installations, **1500 ft AMSL (1100 ft au-dessus du terrain)**,
  en passant à la verticale du centre commercial. On vole donc main gauche en 14 et main droite en 32.
  - Départ en 14 : monter dans l'axe, puis virer à gauche au-delà de la prison de Luynes.
  - Départ en 32 : monter dans l'axe, puis virer à droite.
  - Arrivée en 32 : éviter la prison de Luynes par le sud.
  - Après l'atterrissage, dégager la piste par le 2e TWY.
  - Premier contact au moins 3 min avant d'entrer dans la CTR.
  - Autres circuits, à l'ouest, sur clairance seulement : 2000 ft, ou 900 ft pour la basse hauteur et les hélicoptères.
- **Points de compte rendu VFR** (VAC TXT 03, relèvements MRM de la VAC APP 01) :

  | Point | Repère | Coordonnées | Depuis MRM | Usage |
  |---|---|---|---|---|
  | AN | tour de guet incendie à l'ouest d'Éguilles (travers est) | 43°33'50"N 005°20'11"E | 360° 11.2 NM | entrée et sortie |
  | AT | carrefour à l'est d'Éguilles | 43°34'21"N 005°23'31"E | 011° 12.1 NM | entrée et sortie |
  | AE | cheminée de Gardanne (au nord) | 43°28'48"N 005°29'07"E | 046° 9.3 NM | entrée et sortie |
  | AR | bretelle de l'A8, Aix Ouest | 43°31'37"N 005°24'08"E | 018° 10 NM | entrée et sortie ; panne radio |
  | AS | ouest de Cabriès | 43°26'42"N 005°22'20"E | 024° 4.5 NM | sur instruction ATC |
  | AW | aqueduc de Roquefavour | 43°30'58"N 005°18'43"E | 353° 8.3 NM | sur instruction ATC |

  La VAC ne publie pas d'altitude d'entrée propre à chaque point. En panne radio : afficher A7600, rejoindre AR à
  2200 ft AMSL au plus, puis suivre le 228° jusqu'à la verticale et faire un circuit à l'ouest (VAC TXT 04).
- **Espaces** :
  - CTR AIX : classe D, du sol à 2500 ft AMSL ; contour en 9 points (AD 2 LFMA.17), recopié dans le JSON.
  - Au-dessus de la CTR : TMA PROVENCE en classe D de 2500 à 4500 ft, puis en classe C de 4500 ft au FL 115
    (ENR 2.1, VAC APP 01) ; contours non relevés.
- **Radionavigation** :
  - NDB **ALM 413 kHz** sur le terrain : 43°30'28.0"N 005°22'00.7"E, à 128° et 454 m du seuil 14, portée 20 NM, H24
    (AD 2 LFMA.19).
  - VOR-DME voisins (ENR 4.1) : **MRM 108.80** (Marseille Provence, 43°22'38.4"N 005°19'35.2"E, à 14 km au sud de
    l'ARP, dans la zone de 40 × 40 km), MTG 117.30 (Martigues), LUC 113.00 (Le Luc, à 40 NM).
  - **Pas de VOR « AIX » ni d'ILS** à Aix-les-Milles : AD 2 LFMA.19 ne publie que le NDB ALM. Le VOR « AIX LES BAINS »
    d'ENR 4.1 est celui de Chambéry. Le gonio (VDF) est sur 118.755.
- **Sol** (OpenStreetMap, plan simplifié) : 37 tronçons de voies de circulation et de voies de parking, 4 aires de
  trafic, points d'attente A, B, C, D, P2 et P3, 25 postes (1N à 10N, S2 à S16), tour, 3 manches à air, hangars,
  aérogares et aires pour hélicoptères. L'axe de la piste OSM passe sur les seuils de l'AIP. Le bout sud-est OSM est à
  3 m du bout calculé, mais le bout nord-ouest OSM s'arrête ~50 m trop tôt : pour la piste, prendre l'AIP. Noms de l'AIP
  pour les aires (APDC 01, GMC 01) : NOVEMBRE-WHISKY, SIERRA-WHISKY, NOVEMBRE-ECHO (postes N1 à N6), SIERRA-ECHO (S1 à
  S12), NOVEMBRE et SIERRA en herbe, aire d'essai moteur avec mur antibruit (30 × 27 m), zone de travail des
  hélicoptères. Les numéros des postes OSM (1N…10N, S13…S16) ne sont pas exactement ceux de l'AIP (N1…N6, S1…S12).

## Ce qui n'a pas pu être relu

- **Licence de réutilisation des données du SIA** : non relue (voir plus haut).
- **Secteur du SIV PROVENCE au-dessus d'Aix** : la fréquence 124.355 (SIV 2) vient d'AD 2 LFML.18, mais la carte des
  secteurs SIV n'a pas été relue. Les autres fréquences de PROVENCE Information sont 132.955 (SIV 1 et 4), 132.305
  (SIV 3 et 6) et 126.260 (SIV 5).
- **Contours de la TMA PROVENCE et des zones R 276, R 71 C, CTR et CTA de Salon, parachutage 401 et 445** : visibles
  sur la VAC APP 01, mais trop complexes pour un relevé simple. Seuls leurs noms et leurs tranches d'altitude sont
  dans le JSON.
- **SAL 115.15** (Salon, défense) : présent sur la VAC APP 01, absent de la liste civile d'ENR 4.1 ; non relu.
- **Approches aux instruments** : le fascicule AD 2 LFMA ne contient que les départs omnidirectionnels et les STAR
  RNAV (GNSS seulement), sans carte d'approche. Aucune IAC n'a été relue.
- **Position du centre commercial** survolé en vent arrière (la Pioline, carte ATT 01) : lue graphiquement à ~1,5 à
  2 km à l'est de l'axe, non mesurée.
- **Taxiways A à D** : les noms sont pris sur l'ADC et la GMC, et la position des points d'attente sur OSM. Les voies
  OSM n'ont pas de nom (`ref` vide), seuls les points d'attente en ont un.

## Ce que fait le jeu (branchement du 29/11/2026)

- **Nom des pistes : 14/32 dans le jeu**, celui de l'AIP en vigueur (décision du 29/11/2026). Le jeu n'a pas de
  variation magnétique et nommerait la piste d'après le cap vrai (145,65° -> 15/33) : nom imposé (`runwayNames`).
- **Piste** : bouts de la piste revêtue (`pistes[0].bouts_calcules`), 1 604 × 30 m ; seuils du jeu aux bouts de la piste
  revêtue (pas de seuil décalé) ; plateforme plane à **107 m** (moyenne des seuils, 341 et 360 ft), relief aplani autour.
- **Plan au sol** : celui d'Airport.js (bretelle au milieu de la piste, parking et hangars au nord-est, côté des postes
  réels), tourné de 34,35° ; boîtes de collision orientées.
- **Radionavigation** : NDB ALM à sa place réelle ; NAV sur le VOR MRM (108.80, sa place réelle) ; pas d'ILS.
- **Repère** : celui du relief (`js/ReliefTiles.js`, conique conforme tangente à l'ARP), pas le plan tangent proposé
  ci-dessous ; l'occupation du sol est lue dans ce même repère.
- **Poids** (`tests/provence.test.js`) : 11,9 Mo publiés dans `data/provence/` (relief 4 niveaux, sol, lfma.json) ;
  **8,9 Mo téléchargés** au chargement de la carte (relief de 12,5 m : 500 tuiles, sol : 4 fichiers), iPhone compris ;
  rien sur les autres cartes (`tests/e2e/provence.spec.js`).

## Brancher ces données dans le jeu (propositions)

Le monde du jeu utilise x vers l'est et z vers le sud (le nord est à −z, `VOR.js`), en mètres. Caps, radials et
pistes y sont comptés depuis le **nord vrai** : il n'y a pas de variation magnétique dans le simulateur
(`Avionics.js`, `Panel172.js`).

1. **Repère de la carte.** Il faut un plan local tangent centré sur l'ARP :
   - x = (lon − lon₀)·cos(lat₀)·R·π/180 ;
   - z = −(lat − lat₀)·R·π/180.

   Cette formule est assez précise près du terrain, mais l'erreur atteint quelques dizaines de mètres aux coins de la
   zone de 40 × 40 km. Le mieux est que la conversion vive au même endroit que celle du relief (`tools/` du chantier
   Terrain). **Attention avec le Lambert-93** (RGE ALTI de l'IGN) : à 5,37° E, le nord du quadrillage s'écarte du
   nord vrai de ~1,7° (convergence des méridiens). Pour garder des caps vrais, il faut reprojeter les dalles dans le
   plan tangent ou tourner tout le monde de cet angle.
2. **`Airport.js`.**
   - Aujourd'hui, tous les terrains partagent le même plan (piste de 1000 m) et ne tournent que par quarts de tour, pour
     que les boîtes de collision restent alignées. LFMA demande une rotation quelconque : axe à 145,65° vrai, soit
     `rotation = −145,65°` en radians, avec la convention de `toWorld`.
   - `zoneAt` et les tests de collision passent déjà par `toLocal`. Il reste à garder les boîtes dans le repère de
     l'aérodrome et à tester le point ramené dans ce repère, plutôt que des boîtes passées au repère monde
     (`_worldObstacles`).
   - Il faut une configuration `provence` à part (et non `montval`) : piste de 1604 × 30 m entre les bouts calculés
     (`pistes[0].bouts_calcules`) ; seuils 14 et 32 et seuil décalé 32 marqués aux positions de l'AIP ; PAPI aux
     seuils ; aire de trafic, voies et postes tirés de `sol` (polygones et polylignes OSM) ; noms de postes de l'AIP
     (N1 à N6, S1 à S12) pour la tour.
   - Les départs se font aux postes S (aire SIERRA-ECHO) et au point d'attente de la piste 32.
   - Le NDB `ALM 413` va à sa vraie position (`radionav`, ident ALM). Il faut supprimer les locators fictifs `AW` et
     `AE` de `montval` : sur la carte Provence, ces noms sont ceux de deux vrais points VFR.
   - Altitude du terrain : 368 ft. Seuils à 341 et 360 ft : la pente de la piste suit le relief de l'IGN, à aplanir à
     la cote des seuils plutôt qu'à plat.
3. **`ATC.js`.**
   - `aerodrome.frequencies` = { ground: '121.605', tower: '118.755', approach: '124.355', info: '124.355' }. ATIS
     sur 136.230 : il faut ajouter une clé, car l'ATIS lit aujourd'hui `_freqTok('ground' | 'tower')` sans fréquence
     propre.
   - Indicatifs « AIX Sol », « AIX Tour », « PROVENCE Approche », « PROVENCE Information » (`speech` : « Aix »).
   - `ZONE_NM = 1` est trop petit pour la CTR AIX (~5 × 9 NM, plafond 2500 ft). Il faudrait passer `zoneAt` en
     polygone : `espaces[0].contour`, test point dans polygone, plus le plafond. On peut aussi garder un rayon par
     aérodrome (~4 NM) en première étape.
   - Points d'entrée : nouveaux messages « AIX Tour, F-xxxx, à AN, 2500 pieds, pour un atterrissage » et instruction
     « rappelez AR » ou « rappelez vent arrière main droite piste 32 ». AS et AW ne sont proposés que sur instruction.
   - Circuit annoncé à 1500 ft QNH, à l'est.
   - Piste en service par défaut : 32 (préférentielle) sauf vent arrière de plus de 5 kt (règle à confirmer).
   - Après l'atterrissage : « dégagez au deuxième taxiway ».
   - Hors horaires ATS : auto-information sur 118.755 (fréquence de la tour).
4. **`Initiation.js`.**
   - Les sommets de `CIRCUIT` sont donnés en hauteur au-dessus du terrain : passer la hauteur du circuit de 1000 à
     **1100 ft** sur cette carte (1500 ft QNH). Le côté vient déjà de `runway.circuitSide` : main droite en 32, main
     gauche en 14.
   - La branche vent arrière passe à la verticale du centre commercial (~1,5 à 2 km de l'axe, non mesuré). Les 1000 m
     d'ESME conviennent, mais la vallée de l'Arc et Luynes sont à l'est, et le relief vient de l'IGN.
   - En 14, le virage vent traversier se fait au-delà de la prison de Luynes. En 32, il faut l'éviter par le sud en
     arrivée.
   - Une table `circuit` par aérodrome (hauteur, éloignement, points de virage), lue par `Initiation.js` à la place des
     constantes, éviterait de dupliquer la leçon.
5. **`VOR.js`.** La classe prend `{ x, y, z, ident, frequency }`. Il faut brancher **MRM 108.80** à sa vraie position,
   à ~14 km au sud de l'ARP, comme VOR de la carte à la place du `MTV` fictif. Les radials de MRM sont publiés en
   magnétique (VAC : « 360° 11.2 NM MRM ») et le jeu compte en vrai : il faut soit retirer 2,6° à l'affichage, soit
   assumer des radials vrais et le dire dans la leçon VOR.
6. **`ILS.js`.** **Aix-les-Milles n'a pas d'ILS.** La leçon ILS sur la carte Provence demande de choisir entre deux
   options :
   - **(a)** un ILS fictif sur la piste 32, marqué « fictif » dans le jeu et le manuel ;
   - **(b)** l'ILS de Marseille Provence (LFML), à ~14 km à l'ouest-sud-ouest, si la carte le contient (non relu).

   Les radiobornes de `MARKERS` (OM à 7200 m) seraient elles aussi fictives à Aix.

## Mettre à jour à un nouveau cycle AIRAC

1. Changer `AIRAC` dans `tools/provence-lfma.mjs`.
2. Lancer `node tools/provence-lfma.mjs telecharger`.
3. Relire les rubriques citées dans les `source` du JSON, puis corriger les valeurs et les dates des sources.
4. Lancer `node tools/provence-lfma.mjs sol` pour rafraîchir OSM, puis `npm run check`. `tests/provence-lfma.test.js`
   vérifie la cohérence : QFU opposés, longueurs contre la distance des seuils, altitudes, fréquences, points VFR contre
   MRM, sources présentes.
