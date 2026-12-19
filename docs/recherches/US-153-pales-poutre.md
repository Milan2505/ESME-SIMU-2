# US-153 : contact des pales avec la poutre de queue du R44, recherche de sources et critères

Recherche du 16/12/2026 (décision de Milan du même jour : vraie fonction à ajouter ; étape 1 : sources, mesures du modèle,
proposition et critères à relire avant tout code). Aucun fichier du jeu modifié.

## 1. La question

Carte US-153 (`docs/backlog.md`) : des pales qui fléchissent jusqu'à la poutre doivent la toucher, avec leurs conséquences
(rotor anticouple ou poutre perdus, lacet, perte de l'appareil), à l'image, au son et au débriefing. `docs/lot-14-r44.md`
(E3, E5, D41) : « pales dans la poutre non modélisées (disque au plus ~7° en arrière, sous la butée) » ; le mast bumping
(faible G, D41) casse le mât, rien ne touche la poutre.

Questions : dans quelles conditions chiffrées les pales du R44 touchent-elles la poutre (régime, battement, butées,
facteur de charge, flexion, vitesse, cyclique) ? Qu'arrive-t-il ensuite ? Que calcule déjà le modèle près de ces
conditions ?

## 2. Sources

Marques de lecture (celles de `docs/lot-14-sources.md` § 0) : **relu** = texte du document lui-même extrait et lu le
16/12/2026 (par moi ou par un des trois agents de recherche lancés pour cette note) ; **revérifié** = passage relu une
seconde fois par moi dans le texte extrait ; **cité** = vu seulement chez un tiers ou dans un extrait de moteur de
recherche. Copies de travail des documents : dossier temporaire de la session (non versionné).

### 2.1 Robinson, approuvé FAA

| # | Source | Lecture | Ce qu'elle chiffre (ou non) |
|---|---|---|---|
| R1 | POH R44 II (RTR 462) **SN-24** « Low RPM rotor stall can be fatal » (sept. 1986, rév. juin 1994), section 10, p. 2/2 de la notice | relu, revérifié | Mécanisme : pale reculante qui décroche la première, « rapid aft tilting of the rotor disc », nez qui pique, plus le cyclique arrière du pilote : « will frequently allow the rotor blades to blow back and chop off the tailboom as the stalled helicopter falls. Due to the magnitude of the forces involved and the flexibility of rotor blades, rotor teeter stops will not prevent the boom chop. The resulting boom chop, however, is academic, as the aircraft and its occupants are already doomed by the stalled rotor before the chop occurs. » Angle de décrochage « about 15 degrees » ; au-dessus de 40-50 ft, le plus souvent mortel. **Aucun régime ni angle de contact.** |
| R2 | POH R44 II **SN-10** (oct. 1982, rév. juin 1994) | relu, revérifié | « If the RPM drops 10%, there is 10% less power » ; « When it stalls, the blades will either "blow back" and cut off the tailcone or it will just stop flying » : **contact fréquent, pas certain**. |
| R3 | POH R44 II **SN-11** (oct. 1982, rév. nov. 2000 et juil. 2025) | relu | Faible G : « Severe in-flight low-G mast bumping usually results in main rotor shaft separation and/or rotor blade contact with the fuselage » ; « almost always fatal ». Aucun facteur de charge chiffré. |
| R4 | POH R44 II **SN-29** (mars 1993, rév. juin 1994) | relu | Poussée rapide : « low "G" condition which could cause mast bumping, resulting in separation of the rotor shaft or one blade striking the fuselage » ; « In less than one second the pilot could stall his rotor ». |
| R5 | POH R44 II **SN-32** (mars 1998, rév. juin 2020, juil. 2025) | relu | Turbulence : 60-70 kt, « Low-G mast bumping is significantly less likely at lower airspeeds » ; plus sensible à faible masse. |
| R6 | POH R44 II **SN-34** (mars 1999, rév. avr. 2009) | relu | « tail rotor thrust is proportional to the square of RPM, if the RPM drops below 80% nearly one-half of the tail rotor thrust is lost and the helicopter will rotate nose right ». |
| R7 | POH R44 II **SN-42** (mai 2013, rév. juil. 2019) | relu | Régime bas et fort couple : lacet à droite incontrôlable. |
| R8 | POH R44 II **p. 4-11** (7 mai 2019) | relu | « Catastrophic rotor stall could occur if the rotor RPM ever drops below 80% plus 1% per 1000 feet of altitude » (déjà au modèle : `stallFloor`, D35). |
| R9 | POH R44 II **p. 3-1** (21 oct. 2016) | relu | « Do not apply aft cyclic during touchdown or ground slide to prevent possible blade strike to tailcone. » Sans chiffre. |
| R10 | POH R44 II **p. 4-14** (11 mai 2020) et conseil 14 p. 10-3 | relu | Arrêt : « Do not slow rotor by raising collective during shutdown. Blades may flap and strike tailcone » ; p. 10-3 : le pas « can disengage the droop stop friction and allow the blades to strike the tailcone ». Sans chiffre. |
| R11 | POH R44 II **p. 10-1**, conseil 1 | relu | Poussée sur le cyclique : faible G « which can result in a main rotor blade striking the cabin ». |
| R12 | POH R44 II **p. 3-10 / 3-11** (11 mai 2020), **p. 2-2** (7 mai 2019) | relu | LOW RPM sous 97 % : « immediately lower collective, roll throttle on and, in forward flight, apply aft cyclic » ; rotor 101-102 % moteur en marche, 90-108 % moteur coupé. |
| R13 | POH R44 II **p. 1-3** (vue en trois plans, rév. 26 janv. 2024) et **p. 1-4** | relu (page en image) | Rayon 198 in, hauteur hors tout 129 in, longueur 459 in ; rotor « free to teeter and cone, rigid inplane ». **Aucune garde pale-poutre.** |
| R14 | POH R44 II **p. 7-2** (5 mars 2015) | relu | Articulations de conicité et de balancier ; « Droop stops […] provide a teeter hinge friction restraint which normally prevents the rotor from teetering while starting or stopping ». Aucun angle. |
| R15 | POH R22 (RTR 061), p. 4-14 / 4-15 | relu | « Main rotor stall can ultimately result in contact between the main rotor and airframe » ; faible G = « load factor below 1.0 ». |
| R16 | Robinson **R44 SB-5** (26 avr. 1995) | relu | Perte d'une butée de balancier élastomère : « would allow a main rotor blade to contact tailcone when starting or stopping main rotor during windy conditions ». Aucun angle. |
| R17 | Robinson **R44 Maintenance Manual** (oct. 2026, livre complet, en ligne sans compte) | relu (recherche par mots) | § 2.530 « Main Rotor Strike », § 2.550 « Hard Landing » ; friction du balancier 5-20 ft-lb ; pièces : butées de battement C150-1, de balancier D151-2. **Aucun angle de butée, de conicité ni garde pale-poutre** (mots cherchés : teeter stop, static stop, droop, tusk, bump, degree, clearance, tip height, deflect). Contrairement à ce que disait `docs/lot-14-sources.md` § 12, le MM est public ; il ne chiffre pas pour autant les butées. |

### 2.2 FAA et EASA

| # | Source | Lecture | Ce qu'elle chiffre (ou non) |
|---|---|---|---|
| F1 | FAA **Helicopter Flying Handbook** FAA-H-8083-21B, **p. 11-16** | relu, revérifié | Rotor décroché : « allow the rotor blades to blow back and contact the tail boom, in some cases actually severing the tail boom. Since the tail rotor is geared to the main rotor, in many helicopters the loss of main rotor rpm also causes a significant loss of tail rotor thrust and a corresponding loss of directional control. Rotor stalls in helicopters are not recoverable. » Au-dessus de ~50 ft : probablement mortel. |
| F2 | HFH **p. 11-14 / 11-15** | relu | Faible G : « less than one G » ; « the energy and inertia in the rotor system can sever the mast or allow rotor blades to strike the tail or other portions of the helicopter ». |
| F3 | HFH **p. 4-3** | relu | « In straight and level flight, blade flapping is minimal, perhaps 2° under usual flight conditions » ; contact de la butée statique avec le mât au-delà du battement prévu. Générique. |
| F4 | HFH **p. 11-5, 11-9, 11-13** | relu | Glissade au sol avec cyclique arrière ; atterrissage dur, « blades flexing down and contacting the tail boom » ; décrochage en autorotation en stationnaire, « possibly resulting in blade strikes to the tail boom » ; collectif baissé trop vite : pale dans le fuselage. Sans chiffre. |
| F5 | **SFAR 73**, 60 FR 11254 (1er mars 1995) | relu | « 30 fatal accidents since 1982 in which main rotor/airframe contact occurred » (R22/R44) ; causes : « low rotor RPM or low "G" ». |
| F6 | **AD 95-04-13** (60 FR, 2 mars 1995) et **AD 95-26-05** (R44, 60 FR 66489, 22 déc. 1995) | relu | Deux R44 avec pales dans le fuselage depuis avril 1994 ; « To prevent main rotor stall or mast bumping, which could result in the M/R blades contacting the fuselage » ; faible G = « load factor below 1.0 » ; 60 KIAS à 0,7 Vne en turbulence. |
| F7 | **EASA TCDS IM.R.121**, issue 07 (8 janv. 2025) | relu | Rotor « free to teeter and cone » ; débattements du cyclique (avant/arrière 13,50-14,25°, gauche 7,5-8,5°, droite 6,0-7,0°). **Aucun angle de balancier.** |

### 2.3 Enquêtes d'accident

| # | Source | Lecture | Ce qu'elle chiffre (ou non) |
|---|---|---|---|
| E1 | **AAIB Bulletin 5/2005, G-OUEL** (R44, 30 juil. 2003), p. 107-108, rapport d'essais en vol Robinson / FAA de 1995 cité | relu, revérifié | **Seule source chiffrée du contact** : « R44 rotor head clearances allow the MR hub to teeter up to 15.1°; the teeter stops make initial contact at 7.4° and compress at larger angles. The clearances also allow for upward blade coning of around 16°; droop stop contact occurs at 1.2° downward coning. **Blade contact with the tailboom would occur at a downward flapping angle (teeter angle minus upward coning angle) of approximately 15°.** » « The maximum aft flapping angle during the flight tests was **7.2°**, given by a teeter angle of 8.2° with a 1° upward coning angle, producing a blade/tailboom clearance of **26 inch**. » « The lowest rotor RPM experienced was **80%**, in a test where the engine power was chopped in level cruise at **105 kt** and the collective was maintained at its original setting for **1.1 seconds** after the chop and then fully lowered in a further **0.9 seconds**. » Conclusion du constructeur : pas de décrochage, de butée dépassée ni de contact « within its approved limitations ». p. 108 : « For the R44 the RPM reduction is **reportedly irreversible below about 72%** » ; un retard de deux secondes à baisser le collectif après l'alarme peut mener « not significantly above » ce seuil. Épave : trois coups de pale sur le côté gauche de la poutre, poutre en 7 morceaux ; pales coniques vers le haut ~21° au choc ; les deux butées de balancier presque coupées ; mât peu marqué (régime bas plutôt que faible G). Le rapport Robinson lui-même (« R44 Rotor Decay and Blade Flapping Survey », 1995) n'est pas public : **cité** au travers de l'AAIB. |
| E2 | **NTSB SIR-96/03** (2 avr. 1996), texte d'origine archivé (UNT) | relu, revérifié (p. 26-27) | 31 R22 et 3 R44 avec perte de contrôle du rotor et pales dans la poutre ou le fuselage (1981-1995) ; R22 : « teeter limit (12°) » (p. 26) ; « the low inertia main rotor blade can diverge from normal rotation to strike the body of the helicopter in just a few revolutions of the blade. This would take less than 0.5 seconds » à 530 tr/min (p. 27) ; étude Bell 1976 citée : « Blade flapping increases rapidly from acceptable to excessive angles in only one or two rotor revolutions ». Annexe B : R44 D-HTOP (pales dans la cabine puis « yawed sharply », poutre rompue), D-HPHS (pale dans la cabine et dans la 2e baie de la poutre, poutre séparée), D-HFSD (mât rompu). Tableaux de RTR-073 (annexe C, images) **non lus**. |
| E3 | **TAIC AO-2014-006, ZK-HBQ** (R44 II, 7 oct. 2014), § 4.6.11-4.6.13 | relu, revérifié | Basculement latéral en croisière ~3° (« at 40 knots… about 4 degrees, and at 120 knots… about 2 degrees », RTR473) ; « about 4.4 degrees of movement before the main rotor blade spindles contact the teeter stops at a combined total of **7.4 degrees** » ; « maximum amount of teetering […] before the blade spindles strike the driveshaft or mast, is **15.1 degrees** » ; Georgia Tech 1995 (R22) : « once the G-loading reduces to **less than 0.5G**, and the teeter stops are contacted a 10th of a second later » ; essais Robinson : poussées à +0,3 à +0,6 g, butées dépassées (R44, R66) ; à faible G, conicité réduite d'environ 5°. Faible G : la pale qui avance plonge vers la **cabine** ; régime bas : le disque bascule en arrière et les pales touchent la **poutre**. |
| E4 | **TAIC AO-2018-006, ZK-HTB** (R44, 2018), § 3.19 | relu, revérifié | Pale dans la cabine : angle requis « about 55° » ; « maximum allowable 10° downward movement of the blade about the coning and teeter hinges ». |
| E5 | **TAIC 11-003, ZK-HMU** (R22, 2011) ; **AO-2015-002, ZK-IPY** (R44, 2015) ; **AO-2013-003, ZK-IHU** (R66, 2013) | relu | R22 : poutre touchée, rotor anticouple séparé ; R44 ZK-IPY : pale dans la cabine, régime bas peu probable, mécanisme du régime bas décrit (« stalled retreating blade potentially striking the mast and/or the airframe ») ; R66 : poussées mini +0,33 à +0,4 g aux essais. |
| E6 | **TAIC, liste de surveillance 2024** (Robinson en Nouvelle-Zélande) | relu | 15 accidents de mast bumping depuis 1991 ; aggravants : forte puissance, grande vitesse, faible masse. |
| E7 | **NTSB WPR24FA200, N323TT** (R44 II, 19 juin 2024) | relu | Panne moteur en croisière à ~745 ft sol : « During the descent, the main rotor blades impacted the tailcone, severing the empennage » ; « indicative of main rotor blade blow back and stall due to low rotor rpm » ; pales pliées vers le bas avec plis de corde ; ~2 ft de poutre retrouvés à 338 ft. **Aucun régime chiffré.** |
| E8 | **NTSB CEN22FA151, N514CD** (R44, 2022) ; **WPR15FA051, N3234U** (R44 II, 2014) | relu | 4 ft de poutre séparés, butées de balancier « severely damaged » (régime bas ou gestes) ; biellette de pas détachée puis pale dans la queue et mast bump. |
| E9 | **AAIB Bulletin 2/2013, G-CHZN** (R22, 2012) | relu | « the retreating blade stalling first, causing it to drop and strike the tail boom » (accidents de R22 au régime bas) ; réaction à la coupure : moins de ~1,5 s en croisière, 1 s en montée ; temps de réaction mesurés au simulateur 4,1 s en moyenne. |
| E10 | **BEA F-HLOU** (R44 II, 2023) ; **BEA F-GOLT** (R44, 2015) | relu | F-HLOU : LOW RPM, rotor qui ralentit, chute : **pas** de pale dans la poutre (l'autre issue de SN-10) ; F-GOLT : au sol, poutre sectionnée par le rotor après un basculement arrière. |
| E11 | **ATSB AO-2016-156, VH-ZNZ** (R44 II, 2016) ; AO-2022-045, AO-2020-061 ; **BST A09P0210** | cité (sites en 403) | Pale dans la poutre à faible puissance et faible régime (VH-ZNZ) ; mast bump et balancier extrême. |

### 2.4 Études

| # | Source | Lecture | Ce qu'elle chiffre (ou non) |
|---|---|---|---|
| S1 | Dooley, « Rotor Blade Flapping Criteria Investigation », USAAMRDL-TR-76-33, Bell, déc. 1976 | relu (texte bruité) | Garde pale-cellule mini de conception : **9 in** dans tout le domaine ; conditions critiques : centrage extrême, faible ou négatif G, grands gestes brusques, décrochage de pale reculante. Bipale Bell, pas le R44. |
| S2 | Kunze, Keßler, Pahlke, « Numerical Investigation of Helicopter Mast-Bumping Susceptibility in Low-G Conditions », DLR, ERF 2025 | relu | Seuil générique ±7,5° (« typical flapping clearances in semi-rigid rotor designs ») ; nombre de Lock 4,97 attribué au R22. |
| S3 | Stepniewski, « Rotary-Wing Aerodynamics » vol. I, NASA CR-3082 (1979), éq. (1.6)-(1.7) p. 9 | relu | Conicité β0 = (9/8) Lb / CF, force centrifuge CF ∝ Ω² : à charge donnée, conicité et flèche en **1/Ω²** (déduction, pas une valeur du R44). |
| S4 | Groom et al., AFMC 2016 ; Keller, thèse Penn State 2001 (« blade sailing ») | relu (Keller en partie) | Rotors articulés à très bas régime (8-25 % NR) par vent fort : flèche vers le bas 8-23 % R ; mécanisme « low rotor speed and low centrifugal stiffening ». Hors du domaine de vol ; seul le mécanisme s'applique. |
| S5 | Flight Safety Foundation, Helicopter Safety nov.-déc. 1997 (résumé de SIR-96/03) | relu | Reprend le 12° du R22 et les seuils d'alarme 91 -> 95 -> 96-97 %. |
| S6 | Sridharan, Chopra, Turnour (AHS 2018) ; Sarathy, Schrage (AHS 1997) ; Robinson « Low-G Mast Bumping Research » (2022) ; Dooley et Ferguson (USARTL-TR-78-9) | cité | Payants, en 404 ou DTIC fermé : aucun chiffre obtenu. |

### 2.5 Cherché sans résultat

- **Flexion des pales du R44** (rigidité, flèche selon le régime, flexion sous décrochage) : MM, POH, TCDS, études libres,
  mots « blade bending », « deflection », « flexibility », « droop » : rien. SN-24 dit seulement que la flexibilité met la
  butée hors de cause.
- **Régime chiffré au moment d'un contact pale-poutre** : aucun rapport lu ne le donne (recherche de « % » et « rpm » dans
  tous les rapports téléchargés) ; seuls chiffres voisins : 80 % au plus bas des essais Robinson sans contact, ~72 %
  irréversible (E1), alarme 97 %, ligne de décrochage 80 % + 1 %/1 000 ft (R8).
- **Conicité du R44 selon le régime et la charge** : seulement « 1° upward » à l'essai (E1) et « réduite d'environ 5° »
  à faible G (E3).
- **Délai entre le décrochage et le contact** : seulement « un ou deux tours », « moins de 0,5 s » à 530 tr/min (R22, E2).
- **Garde pale-poutre au sol, flèche des pales à l'arrêt** : rien (MM, POH).
- **Bulletin SAIB FAA ou EASA sur les butées du R44** : rien.

## 3. Ce que le modèle calcule aujourd'hui (mesuré le 16/12/2026)

Banc Node `tests/helpers/r44-perf.js` (aucun navigateur), par deux scripts de mesure copiés dans `tools/` le temps de la
mesure puis retirés (rien n'est commité ; leur logique est décrite ici). Grandeurs relevées à chaque pas :

- **battement vers l'arrière** : angle entre la normale au disque et le mât, projeté dans le plan longitudinal (+ = bord
  arrière du disque vers le bas, côté poutre) ; **écart** : `flapping` (angle total disque / mât, borné à `teeterStop`) ;
- **garde** : hauteur du bout de pale (dans le plan du disque, droit vers l'arrière, moins `bladeDroop` 0,15 m le long de
  la normale, comme les pales au sol de `_checkHazards`) au-dessus du haut de la poutre du modèle 3D.

### 3.1 Géométrie du modèle 3D

`asset/r44/r44.glb`, maillage `m0__fuselage` (le haut de la poutre n'a de sommets qu'à ses deux bouts : z = -0,45 m,
y = -0,20 ; z = 3,55 m, y = 0,436 ; feu anticollision posé dessus à z = 2,17 m, y = 0,454) ; moyeu à (0 ; 1,605 ; -2,218) ;
bout de pale à 5,03 m.

- Garde à plat (disque perpendiculaire au mât, avec `bladeDroop`) : **1,26 m** sous le bout de pale (z = 2,81 m).
- Battement vers l'arrière qui pose le bout de pale sur la poutre : **14,8°** avec `bladeDroop`, **16,6°** sans.
- Robinson (E1) : contact à **~15°** de battement vers le bas ; garde de **26 in (0,66 m)** à 7,2°. Le modèle 3D, à 7,2°,
  donne **0,64 m** (avec `bladeDroop`). **La géométrie du modèle 3D est cohérente avec le chiffre de Robinson à 2° près.**

### 3.2 Battement en vol normal

Palier stabilisé à 3 000 ft, aide en marche : écart total **3,9°** à 40 kt, **2,7 à 3,3°** à 100 kt (726 à 1 134 kg), 2,6 à
5,8° à 120 kt ; garde 0,79 à 1,22 m. Sources : ~3° en croisière, 4° à 40 kt, 2° à 120 kt (E3), « perhaps 2° » (F3). **Accord.**

### 3.3 Essai Robinson / FAA (coupure à 105 kt) et retards plus longs

Palier à 105 KIAS, 3 000 ft, moteur coupé, collectif tenu puis baissé en 0,9 s, vitesse tenue à 100 KIAS au cyclique (aide
en marche) :

| Collectif tenu | 930 kg : régime mini, décrochage, battement arrière maxi | 1 134 kg : idem |
|---|---|---|
| **1,1 s (essai Robinson, E1 : 80 %)** | **82,1 %**, 0, 5,5° | **82,7 %**, 0,64, 5,9° |
| 1,5 s | 78,5 %, 1, 9,7° | 73,4 %, 1, 9,9° |
| 2 s | 58,6 %, 1, 7,2° | 69,4 %, 1, 9,9° |
| 3 s | 56,8 %, 1, 10,0° | 63,8 %, 1, 10,0° |
| 6 s | 34,4 %, 1, 10,0° | 45,0 %, 1, 9,1° |

- **L'essai de Robinson est reproduit** : 82 % contre 80 % (masse de l'essai non dite), battement 5,5-5,9° sous le
  maximum de 7,2° des essais.
- Au-delà de 1,5 s, le régime s'effondre plus vite que ne le laisse penser l'AAIB (2 s : « not significantly above »
  72 % ; modèle : 58,6 à 69,4 %). Écart qualitatif (la phrase de l'AAIB n'est pas une mesure).
- (Avec la vitesse ramenée à 70 KIAS au cyclique, le régime ne descend pas sous 95 % pendant 2 s, mais le cabré de
  105 à 70 KIAS charge le rotor au-delà de sa borne : `rotorStall` à 1 à 95 % de régime : décrochage par la charge, pas
  par le régime.)

### 3.4 Irréversibilité (AAIB : ~72 %)

Même coupure, collectif tenu jusqu'à X % puis baissé en 0,5 s, 100 KIAS tenus : le régime **remonte toujours** au-dessus de
90 % en 4,5 à 16,5 s, même depuis 51,5 % (930 kg) et 52,2 % (1 134 kg). **Écart avec E1** (« reportedly irreversible below
about 72% ») : le modèle n'a pas de régime irréversible. Hors du périmètre strict d'US-153 (voir § 4.6).

### 3.5 Rotor décroché (SN-24) : collectif tenu moteur coupé

Palier à 3 000 ft, moteur coupé, collectif tenu 15 s ; aide en marche (vitesse tenue au cyclique) :

| Masse, vitesse | Décroché plein | Régime mini | Battement arrière maxi | Garde mini | Hauteur perdue | Crash |
|---|---|---|---|---|---|---|
| 930 kg, 60 KIAS | 4,5 s (80,5 %) | 62,8 % | 7,9° | 0,58 m | 387 ft | non |
| 930 kg, 100 KIAS | 2,2 s (79,7 %) | 52,3 % | 7,8° | 0,59 m | 722 ft | non |
| 1 134 kg, 60 KIAS | 3,7 s (81,4 %) | 72,3 % | 7,8° | 0,59 m | 446 ft | non |
| 1 134 kg, 100 KIAS | 1,9 s (81,1 %) | 61,8 % | 7,9° | 0,58 m | 716 ft | non |

Aide coupée, cyclique tenu au trim ou tiré en arrière : battement arrière 7,5 à 10,0° (butée), garde 0,41 à 0,62 m ; le
banc sans aide finit sur le dos en 2,3 à 10,5 s (banc instable, pas un résultat physique).

**Constat principal** : rotor décroché, régime à 52 %, l'appareil tombe à des centaines de pieds par 15 s sans que rien
ne touche ; le disque recule de ~8° (`stallBlowback` 6° plus le recul normal), et l'écart est **borné à la butée du
balancier, 10°** (`teeterStop`, D11, D41) : **le battement ne peut jamais atteindre les ~15° du contact**. Garde la plus
faible de toutes les mesures : **0,40-0,41 m**, disque sur la butée.

### 3.6 Autres vols près des limites

- Faible G (banc `lowG`, 100 KIAS, aide coupée, 726 / 930 / 1 134 kg) : cyclique latéral franc -> mast bumping (crash,
  D41) ; sortie du POH (cyclique arrière doux) : écart 7,1 à 9,4°, pas de crash ; poussée gardée sans geste : 8,0 à 8,8°.
- Cyclique arrière à fond 3 s à 100 / 120 KIAS (aide coupée) : 2,8 / 3,7 g, écart à la butée (10°), garde 0,40-0,41 m.
- Manche en rond à fond, 100 KIAS : aide coupée, mast bumping ; aide en marche, pas de crash (D41).
- Arrondi d'autorotation aux gestes du POH (`flare`) : battement arrière maxi **9,6-9,7°** (cyclique arrière à fond),
  garde 0,43 m, régime 94-96 % au toucher. Robinson n'a pas dépassé 7,2° dans ses essais (E1), mais rien ne dit que ces
  essais comprenaient un arrondi jusqu'au sol : à noter, sans conclure.
- Collectif à fond depuis un stationnaire (`fullCollective`, 930 kg) : régime 49,7 % (10 ft, atterrissage trop dur) et
  43,9 % (400 ft).
- Rotor anticouple : poussée ∝ (régime)² (`tailThrust`), comme SN-34 (R6).

## 4. Proposition de fonction

### 4.1 Ce que disent les sources, en résumé

1. Le contact pale-poutre en vol vient surtout du **rotor décroché à bas régime** : la pale reculante décroche, le disque
   bascule en arrière (« blow-back »), le nez pique, le cyclique arrière du pilote l'aggrave, et les pales coupent la
   poutre ; **les butées du balancier ne l'empêchent pas** (flexibilité des pales) ; **le contact est fréquent, pas
   certain** (SN-10 : ou le rotor « just stop flying ») ; l'appareil est déjà perdu avant (R1, R2, F1, E1, E7, E9, E10).
2. Le **faible G** casse plutôt le mât et envoie la pale qui avance dans la **cabine** (R3, R4, R11, E3, E4) ; la poutre
   peut être touchée aussi (F2, E2). Le jeu le rend déjà par la rupture du mât (D41).
3. **Géométrie** : contact à **~15°** de battement vers le bas (balancier moins conicité) ; butées élastomères dès
   **7,4°**, butée dure à **15,1°** ; 7,2° au plus dans les essais, garde 26 in (E1, E3). Le modèle 3D du jeu donne 14,8 à
   16,6° (§ 3.1).
4. **Régime** : pas de contact dans les essais Robinson, régime au plus bas **80 %** (E1) ; décrochage catastrophique sous
   **80 % + 1 %/1 000 ft** (R8) ; irréversible sous **~72 %** (E1, « reportedly »).
5. **Vitesse du phénomène** : « un ou deux tours », « moins de 0,5 s » (E2) ; vibrations violentes juste avant le contact
   (E1 : vidéo d'un R44 en 2004).
6. **Conséquences** : poutre coupée (souvent en deux endroits, côté gauche), rotor anticouple et empennage perdus, lacet
   brusque, perte de contrôle, chute mortelle (R1, R2, F1, E1, E2 D-HTOP, E7, E8). Le rotor anticouple perd déjà la moitié
   de sa poussée sous 80 % (R6, F1).

### 4.2 Conditions du contact (en vol) : deux options pour Milan

Les deux options partagent : **en vol** (patins sans appui), **rotor tournant**, et **jamais tant que le régime est à 80 %
ou plus** (essais Robinson, E1).

**Option A, géométrique (recommandée)** : battement vers le bas au-dessus de la poutre

  β = battement vers l'arrière du disque (borné par la butée, comme aujourd'hui) + flexion de la pale reculante décrochée

  flexion = K × part décrochée (`rotorStall`) × ((Ω100 / Ω)² - 1)

  contact quand β ≥ **15°** (E1, relu ; le modèle 3D le confirme, § 3.1).

- La forme en 1/Ω² vient de la force centrifuge (S3, déduit) ; la flexion n'existe que si le rotor est décroché (R1 :
  « flexibility of rotor blades » sous les efforts du décrochage) et vaut zéro au régime normal (un décrochage par la
  charge à 95-100 %, cabré brutal, ne plie pas les pales jusqu'à la poutre).
- **K = 7,75° : non relu** (aucune source ne chiffre la flexion, § 2.5). Calé pour que : (a) disque sur la butée (10°) :
  pas de contact à 80 % ou plus (10 + 7,75 × 0,5625 = 14,4°) ; (b) disque au recul du décrochage sans geste (~7,8°,
  § 3.5) : contact vers **72 %** (E1).
- Effets : le cyclique arrière rapproche le contact (SN-24) : disque sur la butée, contact dès ~78 % ; aide en marche
  (vitesse tenue), vers 72 %.

**Option B, seuil** : contact quand le rotor est décroché (part ≥ 0,5) et le régime sous **72 %** (E1), sans géométrie.
Plus simple à relire, mais ignore le cyclique arrière et la vitesse (SN-24).

Dans les deux cas, le contact vient **1,5 tour de rotor** après que la condition est remplie (E2 : « un ou deux tours » ;
1,5 : non relu).

Ce que donneraient A et B **sans toucher au modèle** (relevé à chaque pas des bancs, vol inchangé) :

| Vol | A (K 7,75°) | B |
|---|---|---|
| Essai Robinson, 930 / 1 134 kg (collectif tenu 1,1 s) | aucun contact | aucun |
| Collectif tenu 1,5 s, 930 / 1 134 kg | aucun / contact à 73,7 % | aucun / aucun |
| Collectif tenu 2 à 6 s | contact à 57-73 % | contact à 68-72 % |
| SN-24, 930 kg, 60 / 100 KIAS, aide | contact à 65,1 / 64,7 % (8,2 / 4,9 s) | 72 % (6,4 / 2,7 s) |
| SN-24, 1 134 kg, 60 KIAS, aide (régime mini 72,3 %) | aucun | aucun |
| SN-24, 1 134 kg, 60 KIAS, aide + manche tiré | aucun (β 14,1°) | 72 % |
| SN-24, 1 134 kg, 100 KIAS, aide (et manche tiré) | 65,5 % (70,9 %) | 72 % |
| Palier 40 et 100 kt, toutes masses ; tempête 120 s (aide) | aucun | aucun |
| Arrondi du POH 726 / 930 / 1 134 kg, autorotation sans arrondi, entrées en autorotation (panne, entraînement) | aucun | aucun |
| Faible G (latéral, arrière, rien), manche en rond (aide ou non), tiré-poussé | aucun (le mât casse comme aujourd'hui, D41) | aucun |
| Collectif à fond depuis 10 et 400 ft (930 kg) | contact à 64 % | contact à 72 % |
| Roulis dynamique, mise en route et arrêt, décollage | aucun | aucun |
| Banc « palier » à 120 kt (`holdVs` sans limite de puissance : collectif à fond, rotor décroché, artefact connu du banc) | contact | contact |

### 4.3 Conséquences

- **Comportement en vol** (proposé) : au contact, la poutre est coupée au droit du bout de pale (~5 m derrière le mât,
  juste derrière le feu anticollision ; non relu : les enquêtes montrent des coupes de la 2e à la 7e baie). Rotor
  anticouple, dérive et stabilisateur perdus : `tailThrust`, `finStability`, `stabilizerStability` à 0, amortissement en
  lacet réduit à sa part sans rotor anticouple (non relu). Masse et centrage de l'empennage perdu : **non relus** (aucune
  masse publiée) ; proposé : ne pas les changer. Le vol continue (chute, lacet, roulis) jusqu'au sol, où le crash porte
  la raison « Les pales ont sectionné la poutre de queue (rotor décroché à bas régime) ». Variante : crash immédiat au
  contact, comme la rupture du mât (D41), plus simple mais sans lacet ni chute visibles. **À trancher par Milan.**
- **Image** : la partie arrière de la poutre (rotor anticouple `m71`-`m73`, dérive `m0__derive`, `m0__pate`,
  `m0__protection`, bout de `m0__fuselage`) se détache et tombe ; secousse de la caméra. Le maillage `m0__fuselage` contient
  toute la poutre : il faut le couper (plan de coupe local du matériau, ou maillage séparé à la préparation du modèle) ;
  rendu touché : `npm run check:full` et `test:images` à l'étape 2.
- **Son** : choc métallique violent au contact, son du rotor anticouple coupé, rotor principal déséquilibré ; vibrations
  violentes juste avant (E1 : vidéo de 2004), par le `buffet` du R44 quand β approche 15° (début et amplitude : non
  relus, comme `mastWarnSpan` de D41).
- **Débriefing** (`FlightReview.js`) : constat « pales dans la poutre » avec la chronologie relevée (klaxon LOW RPM,
  collectif encore levé, régime au contact, cyclique arrière) et l'explication, au « vous » :

  > Pales dans la poutre de queue : le régime du rotor est tombé trop bas, le rotor a décroché. La pale reculante décroche
  > la première, le disque bascule en arrière et les pales, souples à bas régime, coupent la poutre ; les butées du
  > balancier ne l'empêchent pas. L'appareil était déjà perdu avant le contact (SN-24, SN-10 ; FAA HFH p. 11-16). Au klaxon
  > LOW RPM (97 %), baissez le collectif tout de suite, gaz en grand et, en vol en avant, cyclique en arrière
  > (POH p. 3-10) ; en essai, collectif baissé en 2 s après la coupure : régime au plus bas 80 % (AAIB 5/2005, essais
  > Robinson). Le décrochage est catastrophique sous 80 % plus 1 % par 1 000 ft (POH p. 4-11).

  (Relecture du 19/12/2026 : « doucement » retiré après « cyclique en arrière », absent du POH p. 3-10, « apply aft
  cyclic ».)

### 4.4 Lien avec l'aide au pilotage (D41)

D41 : aide coupée, le joueur peut casser le mât ; aide en marche, elle borne le cyclique pour l'en empêcher. Ici la cause
est le **collectif** (régime), que l'aide ne pilote pas. Proposé, à trancher par Milan :

1. l'aide **n'empêche pas** le contact (elle ne baisse pas le collectif à la place du joueur ; l'alarme LOW RPM avertit) ;
2. rotor décroché, l'aide **n'ajoute pas de cyclique arrière** au-delà de son recul propre (SN-24 : le cyclique arrière
   précipite le contact) ; mesuré : aide en marche, 7,8-7,9° ; cyclique tiré, jusqu'à la butée ;
3. le mast bumping (faible G) reste tel quel (D41) ; au débriefing de la rupture du mât, ajouter que les pales peuvent
   toucher la cabine ou la poutre (SN-11, conseil 1 p. 10-1, E3).

### 4.5 Hors du périmètre proposé (sans chiffre)

Au sol : cyclique arrière au toucher ou en glissade (R9, F4), atterrissage dur (F4), collectif levé à l'arrêt ou vent fort
au démarrage (R10, R16). Aucune source ne les chiffre ; l'arrondi du POH arrive déjà à 9,6° de battement arrière au banc
(§ 3.6) : une règle au sol sans chiffre risquerait de punir l'arrondi correct de la leçon. Proposé : récit séparé si Milan
le souhaite.

### 4.6 Écarts relevés en passant (pas dans US-153)

- **Irréversibilité** (§ 3.4) : le modèle récupère toujours, même depuis 52 % (E1 : ~72 %). Avec la fonction, un régime
  sous ~72 % rotor décroché finit dans la poutre (option A ou B), ce qui rejoint l'issue des sources sans toucher au
  décrochage ; le reste (rotor qui ne remonte pas) serait un autre récit.
- **Butée du balancier** (`teeterStop` 10°, D11 / D41, « non relu ») : les sources donnent maintenant **7,4°** (butées
  élastomères) et **15,1°** (butée dure) (E1, E3) ; 10° est entre les deux. Le seuil du rotor déchargé (`unloadedLoad`
  0,5 g, « non relu ») a un appui : Georgia Tech 1995, butées touchées 0,1 s après le passage sous 0,5 g (E3, R22). Ne pas
  changer dans US-153 ; Milan peut décider de mettre à jour les commentaires « non relu » de D41.
- **Décroissance du régime** au-delà de 1,5 s de retard plus rapide que la phrase de l'AAIB (§ 3.3) : à garder en tête.
- **`docs/lot-14-sources.md` § 12** dit le MM « non public » : il est en ligne (R17), sans les chiffres cherchés.

### 4.7 Valeurs sans source chiffrée (« non relu » dans le code)

| Valeur | Proposée | Ce qui a été cherché |
|---|---|---|
| Flexion K de la pale décrochée | 7,75° × ((Ω100/Ω)² - 1) × part décrochée | Flexion, rigidité, flèche des pales du R44 : MM, POH, TCDS, études libres (§ 2.5) |
| Délai du contact | 1,5 tour | « un ou deux tours » (R22, E2) ; rien pour le R44 |
| Endroit de la coupe | au bout de pale, ~5 m derrière le mât | rapports : 2e à 7e baie, coupes multiples (E1, E2, E7, E8) |
| Effets de l'empennage perdu | `tailThrust`, `finStability`, `stabilizerStability` à 0 ; amortissement de lacet réduit | aucune donnée de vol après coupure |
| Masse et centrage de l'empennage perdu | inchangés | masse de la poutre et de l'empennage non publiée (POH section 6, MM) |
| Avertissement (vibrations) avant le contact | début et amplitude à choisir, comme D41 | seulement « extremely violent airframe vibration immediately preceded » (E1) |
| 15° appliqué au modèle 3D (sans conicité calculée) | battement vers l'arrière seul, `bladeDroop` gardé pour le sol | conicité du R44 en vol : seulement « 1° » à l'essai (E1) |
| Régime perdu au coup des pales sur la poutre (`boomStrikeLoss`) | 5 % (ajouté au § 7.1, gardé par Milan le 19/12/2026) | énergie absorbée par la coupe : aucune donnée (rapports E1, E2, E7, E8 : poutre coupée, sans chiffre) |

## 5. Critères d'acceptation proposés (Gherkin, à relire par Milan)

Banc : `tests/helpers/r44-perf.js` ; test Node portant US-153 dans `tests/perf-r44.test.js` (ou un fichier dédié), qui cite
ses sources. Option A ; avec l'option B, seuls les scénarios 3 et 4 changent (« régime sous 72 % rotor décroché » au lieu
de β ≥ 15°).

```gherkin
Fonctionnalité : contact des pales du R44 avec la poutre de queue (US-153)

  Scénario : l'essai de coupure de Robinson ne touche pas la poutre (AAIB Bulletin 5/2005 p. 107-108, essais Robinson / FAA 1995)
    Étant donné le R44 à 930 kg puis à 1 134 kg, en palier à 105 KIAS à 3 000 ft
    Quand le moteur est coupé, le collectif tenu 1,1 s puis baissé à fond en 0,9 s, la vitesse tenue au cyclique
    Alors le régime du rotor ne descend pas sous 80 % - 3 (essai : 80 % au plus bas, masse non dite ; ±3 : tolérance du jeu, non relue ; mesuré 82,1 et 82,7 %)
    Et le battement vers l'arrière ne dépasse pas 7,2° (essai : maximum de tous les essais)
    Et les pales ne touchent pas la poutre

  Scénario : jamais de contact à 80 % de régime ou plus (AAIB 5/2005 p. 107-108 ; POH R44 II p. 4-11)
    Étant donné le R44 dans chacun des vols du banc : palier de 40 à 100 KIAS (726, 930, 1 134 kg), arrondi d'autorotation
      du POH, entrées en autorotation (panne et entraînement), faible G (cyclique latéral, sortie du POH, rien), manche
      tourné en rond à fond (aide en marche et coupée), tiré-poussé de l'aide, tempête de 120 s
    Quand le vol est joué
    Alors les pales ne touchent jamais la poutre tant que le régime est à 80 % ou plus
    Et le mast bumping reste la seule rupture en faible G (D41 inchangée)

  Scénario : rotor décroché en vol en avant, collectif tenu : les pales coupent la poutre (SN-24, SN-10 ; FAA HFH p. 11-16 ; AAIB 5/2005 p. 108)
    Étant donné le R44 à 930 kg en palier à 60 puis à 100 KIAS à 3 000 ft, aide en marche
    Quand le moteur est coupé et le collectif tenu
    Alors le rotor décroche (part décrochée 1) sous la ligne de 80 % + 1 %/1 000 ft (déjà vérifié, E3 du lot 14)
    Et les pales touchent la poutre avant que l'appareil ait perdu 1 000 ft, régime du rotor sous 75 %
    Et le contact vient au plus 2 tours de rotor après que le battement vers le bas a atteint 15° (NTSB SIR-96/03 p. 27 : « un ou deux tours »)

  Scénario : le cyclique arrière précipite le contact (SN-24)
    Étant donné le même vol à 930 kg et 100 KIAS
    Quand le joueur tire en plus le manche de 0,5 de sa course après la coupure
    Alors les pales touchent la poutre plus tôt que sans le geste (mesuré : 3,6 s contre 4,9 s après la coupure)

  Scénario : après le contact, l'appareil est perdu (SN-24 ; FAA HFH p. 11-16 ; SN-34 ; NTSB WPR24FA200 ; SIR-96/03 annexe B, D-HTOP)
    Étant donné un contact des pales avec la poutre en vol
    Alors la poutre est coupée : poussée du rotor anticouple nulle, dérive et stabilisateur perdus
    Et l'appareil part en lacet (vitesse de lacet au moins 2 fois celle d'avant le contact, seuil du jeu : non relu)
    Et le vol se termine par un crash dont la raison nomme les pales dans la poutre de queue
    Et le débriefing explique le contact avec SN-24, SN-10, HFH p. 11-16 et POH p. 3-10 / 4-11, au « vous »

  Scénario : la fonction ne change pas les vols sans contact
    Étant donné les tests perf-r44, failures-r44 (empreinte) et lessons-autorotation
    Quand ils sont joués avec la fonction
    Alors ils restent verts sans tolérance assouplie et l'empreinte du R44 est inchangée
```

Image et son (étape 2, vérifiés à l'œil et par `check:full`) : poutre et empennage qui se détachent, choc et rotor
anticouple coupé au son, vibrations avant le contact.

## 6. À décider par Milan

1. Option **A** (géométrique, K = 7,75° non relu) ou **B** (seuil 72 % rotor décroché).
2. Après le contact : **vol continué jusqu'au sol** (lacet et chute visibles) ou **crash immédiat** (comme D41).
3. Aide en marche : laisser le contact possible (proposé) ; ne pas ajouter de cyclique arrière rotor décroché (proposé).
4. Hors périmètre : cas au sol (§ 4.5), irréversibilité sous 72 % (§ 4.6), commentaires « non relu » de D41 (7,4° / 15,1°,
   0,5 g) maintenant appuyés par E1 et E3.
5. Points du récit : 5 estimés à la création ; avec image (poutre coupée dans le modèle 3D), son et débriefing, **8** paraît
   plus juste.

## 7. Décisions de Milan du 19/12/2026

1. **Option A, géométrique** : β = battement vers l'arrière du disque (borné par la butée) + K × part décrochée
   (`rotorStall`) × ((Ω100/Ω)² - 1), **K = 7,75° « non relu »** ; contact quand β ≥ **15°** (AAIB 5/2005) ; jamais à
   **80 %** de régime ou plus ; en vol seulement, rotor tournant ; contact **1,5 tour** de rotor après la condition
   (« non relu »).
2. **Après le contact : vol continué jusqu'au sol** (poutre coupée, rotor anticouple, dérive et stabilisateur perdus,
   lacet et chute), puis crash au sol avec la raison « Les pales ont sectionné la poutre de queue (rotor décroché à bas
   régime) » et l'explication du § 4.3 au débriefing, au « vous ».
3. **Aide au pilotage** : elle n'empêche pas le contact (elle ne touche pas au collectif ; l'alarme LOW RPM avertit) ;
   rotor décroché, elle n'ajoute pas de cyclique arrière au-delà de son recul propre.
4. **Récit à 8 points**. Cas au sol (§ 4.5) et irréversibilité sous ~72 % (§ 3.4, § 4.6) : deux cartes P3 du backlog,
   US-158 et US-159.
5. Commentaires « non relu » de D41 (butée 10°, 0,5 g) : **inchangés** (hors périmètre).

Critères Gherkin du § 5 repris dans la carte US-153 de `docs/backlog.md` (« relu par Milan le 19/12/2026 »), avec le
scénario de l'aide (décision 3) et la fin du vol au sol (décision 2) ; tests : `tests/r44-pales-poutre.test.js`.

### 7.1 Mise en œuvre (étape 1, physique et crash)

- `js/HeliModel.js` (`R44_HELI.boomStrikeAngle`, `boomStrikeRpm`, `bladeFlex`, `boomStrikeRevs`, `boomYawDamping`,
  `boomStrikeLoss` ; état `aftFlap`, `boomFlap`, `boomRevs`, `tailboomCut` ; `_cutTailboom`, événement `'tailboom'`) :
  règle de la décision 1 ; poutre coupée : poussée et puissance du rotor anticouple nulles, dérive et stabilisateur sans
  effet, amortissement en lacet réduit à sa part sans rotor anticouple (0,3 de `yawDamping`, non relu) ; masse et
  centrage inchangés (non relus, § 4.7) ; crash au premier contact avec le sol (patins, pales, moyeu ou cabine) et toute
  autre fin du vol après la coupe portent la raison de la décision 2.
- **Coup des pales sur la poutre** (ajouté, non relu) : au contact, le rotor perd 5 % de son régime
  (`boomStrikeLoss`) et ce moment cinétique passe au fuselage (lacet, nez à gauche : le rotor tourne en sens inverse
  d'horloge vu de dessus). Mesure (relecture du 19/12/2026 ; 930 kg, moteur coupé, collectif tenu, lacet maxi après la
  coupe) : sans lui, 6,3°/s à 60 KIAS et 5,9°/s à 100 KIAS (moteur coupé, le rotor anticouple ne poussait presque plus ;
  crash à 72,0 et 38,1 s) ; avec lui, 31,5 et 31,1°/s (crash à 70,7 et 26,2 s), comme le « yawed sharply » de D-HTOP
  (E2, annexe B). Le critère relu par Milan (lacet au moins 2 fois celui d'avant le contact, ~0,3 et 0°/s) passe sans
  lui ; seul le plancher de 10°/s choisi par le jeu (test « après le contact » de `tests/r44-pales-poutre.test.js`, qui le
  dit dans son titre) en dépend. Seule la conservation du moment cinétique est physique ; la part perdue (5 %, sans
  source) reste « non relue » : **décision de Milan du 19/12/2026 : gardée** pour le lacet du choc (~31°/s ; sans elle
  ~6°/s).
- Aide (décision 3) : rotor décroché, le cyclique en tangage de l'aide est borné par celui du début du décrochage plus
  ce que le joueur tire en plus depuis. Au banc, l'aide poussait déjà le cyclique en avant pendant le décrochage
  (cyclique de +0,07 à -0,85 à 100 KIAS) : rien ne change avant le contact. Mesures de la relecture du 19/12/2026 (borne
  neutralisée au banc) : elle n'agit ni dans le tiré-poussé, ni dans le manche en rond, ni en tempête, ni dans le faible G
  cyclique arrière, ni dans l'arrondi (vols identiques à 10 chiffres) ; elle agit après le contact, rotor toujours
  décroché : 930 / 1 134 kg, 100 KIAS, manche tiré de 0,3, l'aide ajoutait sans elle jusqu'à 0,95 / 0,30 de la course
  en arrière, avec elle rien (test « poutre coupée, rotor toujours décroché » de `tests/r44-pales-poutre.test.js`).
  Faible G après la coupe (**décision de Milan du 19/12/2026 : rotor décroché, l'aide n'ajoute pas de cyclique
  arrière**, faible G compris) : appareil perdu (au plus bas des faibles G du banc : facteur de charge ~0 à 0,2, rotor 7 à 34 %), le mode faible G de l'aide
  (D41 : cyclique latéral de l'aide gardé, ou ailes remises à plat) et la borne du battement (rotor déchargé, ~8,5°)
  réduisaient ensemble le disque penché en avant et le latéral : 0,07 à 0,39 de la course ramenés en arrière au-delà de
  la borne du rotor décroché (100 KIAS, 60 s : 930 kg 0,07 manche lâché, 0,17 tiré de 0,3 ; 1 134 kg 0,00 et 0,39 ;
  11 à 22 s de faible G). Corrigé, poutre coupée seulement : l'avant du disque est gardé, le latéral réduit dans ce qui
  reste sous la borne du battement ; avant la coupe rien ne change (empreinte du R44 inchangée). Banc : `assistAftCut`
  compte aussi le faible G (`assistAftCutLowG`, `lowGAfterCut`) ; test « poutre coupée, rotor décroché, faible G de
  l'aide » de `tests/r44-pales-poutre.test.js` (rouge avant : 0,068 et 0,393). Écart longitudinal seul déjà au-delà
  de la borne du battement (`|backCap| > limit`, poutre coupée, rotor décroché) : **choix du 19/12/2026, la règle de
  Milan passe avant la borne du battement** : cyclique en tangage laissé à la borne du rotor décroché (rien de ramené en
  arrière), latéral du disque annulé. Ce cas a été vécu par l'ancien banc `assisted` (D12, 1 134 kg, 120 KIAS, mise
  en palier par `holdVs` : pales dans la poutre avant le geste, voir plus bas) : `|backCap|` jusqu'à 1,54 de la borne
  (relecture du 19/12/2026). Depuis le passage de ce banc à `holdVsMcp`, **aucun test ne joue ce cas** (relevé sur
  tous les tests Node : aucun pas avec `|backCap| > limit`) ; `tailboomCut` 726 à 1 134 kg, 60 et 100 KIAS, manche
  lâché, tiré de 0,3 et de 0,5, 180 s : `|backCap|` au plus 0,93 de la borne (remesuré avec la règle finale ci-dessous,
  manche poussé à fond compris : 0,933 au plus).
  **Borne du rotor décroché, règle finale** (relectures du 19/12/2026) : **avant la coupe, inchangée** (celle de
  736e48e : borne oubliée dès que le rotor ne décroche plus ; vol identique au bit près) ; **poutre coupée, borne gardée
  jusqu'au sol** (fin du vol), même pendant les répits du rotor, jamais réancrée (celle du décrochage en cours à la
  coupe, sinon celle du premier décrochage qui suit). Historique : (1) borne oubliée au répit : poutre coupée, 930 kg,
  60 KIAS, manche tiré de 0,5, à 19,1 s (rotor 87 %), le rotor cessait de décrocher deux sous-pas de 1/240 s, l'aide
  sautait de 0,27 à 0,59 de la course en arrière, le rotor décrochait de nouveau (`rotorStall` 0,0005) et la borne
  s'ancrait sur ce cyclique : 0,323 de la course ajoutés en arrière ; (2) premier correctif (b3a9401), borne relâchée à
  `HELI_LOWG_AFT` (0,3 de la course par seconde) quand le rotor ne décroche plus : rotor presque arrêté (~7 %, sur le
  seuil de 3 rad/s sous lequel `rotorStall` vaut 0), 930 kg, 100 KIAS, poutre coupée, manche poussé à fond par le pilote
  de test : décrochage qui bascule d'un sous-pas à l'autre (~190 fois), borne relâchée à chaque répit puis réancrée :
  0,39 de la course ajoutés, que le banc ne voyait pas (il réancrait aussi) ; et vol changé avant la coupe (930 kg,
  100 KIAS, collectif tenu 2,5 s puis baissé en 0,9 s, manche tiré de 0,3 : contact à 7,72 s au lieu de 6,58 s, 222 ft
  perdus au lieu de 98). Banc (`tailboomCut`) : après la coupe, `assistAftCut` est mesuré contre une ancre gardée
  (même règle que le jeu), à chaque pas jusqu'à la fin du vol, rotor décroché ou non ; `rotorMinCut` : régime mini après
  la coupe. Tests de `tests/r44-pales-poutre.test.js`, au banc à ancre gardée (736e48e / b3a9401 / règle finale) :
  « nouveau décrochage après un court répit du rotor » 0,332 / 0,337 / 0,005 (`restallsAfterCut` : 3 / 2 / 5
  nouveaux décrochages après la coupe) ; « rotor presque arrêté qui décroche et se reprend » (rotor mini 7,2 %,
  56 nouveaux décrochages) : manche lâché (pilote du faible G, qui pousse à fond) 0,784 / 0,395 / 0,000, poussé à fond dès
  la coupure 0,688 / 0,997 / 0,001 ; « poutre coupée, faible G de l'aide », 930 kg : 0,784 / 0,395 / 0,000 ; « vol avant
  la coupe inchangé » : contact, régime, hauteur perdue, assiette, inclinaison et vitesse verticale de 736e48e au
  millième (b3a9401 : contact à 7,725 s). Balayages (règle finale) : `tailboomCut` 726 / 930 / 1 134 kg × 60 / 100 KIAS ×
  manche lâché, tiré de 0,3, de 0,5, poussé à fond dès la coupure et 1 s après le contact, 180 s (29 vols ; 1 134 kg à
  60 KIAS : pas de contact) : apport arrière au plus 0,011 (736e48e : jusqu'à 1,293 ; b3a9401 : jusqu'à 1,172) ; 126 vols
  collectif retardé (726 / 930 / 1 134 kg, 60 / 100 KIAS, tenu 0,5, 1, 1,5, 2, 2,5, 3 et 4 s puis baissé en 0,9 s, manche
  0, +0,3, -0,3 ; 28 contacts) : chaque pas avant la coupe (position, attitude, vitesse, régime, cyclique, décrochage,
  battement, collectif) identique au bit près à 736e48e (b3a9401 : 1 vol sur 126 différent, celui du test). Empreinte du
  R44 inchangée. **Pourquoi le banc `assisted` (tiré-poussé de l'aide, D12) est passé à `holdVsMcp`** : à 120 KIAS,
  726 et 1 134 kg, sa mise en palier (`holdVs`, sans limite de puissance, artefact connu du § 4.2) levait le collectif
  à fond ; rotor décroché sous 80 %, les pales coupaient la poutre **pendant la mise en palier**, avant le geste (5,8 et
  7,8 s). Le test D12 de `perf-r44` (rotor déchargé, écart disque / mât) jugeait donc un appareil déjà perdu, poutre
  coupée : il était vert par hasard, et avec la borne gardée jusqu'au sol il passait au rouge (écart rotor déchargé
  9,11° > 9°) pour une raison étrangère à ce qu'il vérifie. Corrigé dans le banc, pas dans le jeu : mise en palier par
  `holdVsMcp` (puissance maxi continue, comme `stickCircle`) : plus de contact, écart 8,49 à 8,58° à 120 KIAS ; 60 KIAS
  inchangé au bit près, 100 KIAS et tempête changés de 0,005° au plus. Ce changement retire du même coup le seul vol des
  tests qui menait au cas `|backCap| > limit` (plus haut). Mutations de la relecture indépendante du 19/12/2026 que
  rien ne voyait, chacune couverte depuis par un test qui rougit avec elle : (M4) ancre oubliée à la coupe puis reprise
  au premier décrochage qui suit : test « manche en rond (tour de 2 s) dès la coupure » (930 kg, 60 et 120 KIAS,
  collectif tenu ; pilote `circle` de `tailboomCut`) : 1,037 et 1,131 de la course ajoutés en arrière avec la mutation
  (contact à 10,78 et 0,70 s), 0,000 sans ; l'apport y est mesuré contre l'ancre relevée sur le modèle au dernier pas
  avant la coupe (`assistAftCutAnchor`), l'ancre reconstruite au pas du relevé (`kept`) ne suivant pas un manche aussi
  rapide (0,068 et 0,067 sur ces vols sans la mutation, au-delà du pas du relevé de 0,02) ; (M7) terme du manche retiré de la borne
  (`stallCap = _stallPitch.cyclic`) : test « le geste du joueur passe » (banc `stallPull` : rotor décroché, avant la
  coupe, 60 KIAS, manche tiré de 0,3 en plus après l'ancre) : cyclique ramené en arrière de 0,266 (930 kg) et 0,248
  (1 134 kg) au-delà de l'ancre, 0,000 avec la mutation. Portes du contact prouvées par des tests qui rougissent sans elles : 80 % (banc au seuil abaissé à 4°, essai
  de coupure de Robinson) et « en vol » (au sol, moteur coupé, collectif levé de 0,3, patins chargés : battement calculé
  au-delà de 15° pendant ~20 s, aucun contact).
- Débriefing (`js/FlightReview.js`) : constat « pales dans la poutre » au contact (événement `poutre` du carnet), avec
  la chronologie (hauteur, régime au contact, klaxon LOW RPM, collectif encore levé, cyclique tiré) et le texte du
  § 4.3 ; sans contact relevé au carnet, le texte va au crash ; pas d'écart de faible G après le contact.
- Mesures au banc (`tests/helpers/r44-perf.js`, `tailboomCut`), 3 000 ft, aide en marche :

| Vol | Contact | Régime au contact | Hauteur perdue | Lacet avant -> après |
|---|---|---|---|---|
| Essai Robinson 930 / 1 134 kg (régime mini 80,9 / 80,7 %, battement maxi 5,9 / 5,8°) | aucun | - | - | - |
| Collectif tenu 1,5 s, 930 / 1 134 kg | aucun | - | - | - |
| Collectif tenu 2 s, 930 / 1 134 kg | 3,8 / 4,5 s | 63,8 / 65,8 % | 42 / 67 ft | ~1 -> 32-33°/s |
| SN-24 930 kg, 60 / 100 KIAS | 8,5 / 5,2 s | 64,1 / 63,1 % | 86 / 52 ft | 0,3 / 0 -> 31°/s |
| SN-24 930 kg, 100 KIAS, manche tiré de 0,5 | 3,9 s | 55,7 % | (montée de 61 ft) | 0,1 -> 28°/s |
| SN-24 1 134 kg, 60 KIAS (aide, et manche tiré) | aucun (β 12,0 / 14,1°) | - | - | - |
| SN-24 1 134 kg, 100 KIAS (et manche tiré) | 6,3 (4,7) s | 64,0 (63,4) % | 103 (-21) ft | 0,2 -> 32°/s |

  Contact 1,47 à 1,51 tour après que β a atteint 15°. Après le contact, collectif tenu, le régime remonte parfois en
  descente (pas d'irréversibilité, US-159) : le crash au sol vient 19 à 62 s plus tard depuis 3 000 ft.

### 7.2 Mise en œuvre (étape 2, son et message au joueur)

- Vibrations avant le contact (`R44_HELI.boomWarnSpan` 3°, `boomBuffet` 1 ; non relus, comme `mastWarnSpan` de D41) :
  `HeliModel.boomWarning` monte de 12 à 15° de battement vers le bas, dans les conditions du contact (en vol, rotor
  tournant, sous 80 %) ; buffet de la cabine plein au contact (E1 : « extremely violent airframe vibration immediately
  preceded »). Au banc : avertissement installé 0,5 à 1,5 s avant le contact ; aucun dans l'essai Robinson. Après la
  coupe, rotor déséquilibré : buffet 0,6 (`boomCutBuffet`, non relu).
- Son (`js/R44Sound.js`, synthétisé, valeurs non relues) : au contact, trois coups de pale (comme les trois marques sur
  la poutre de G-OUEL, E1) et sifflement du rotor anticouple arraché qui descend et s'éteint en 1,6 s ; ensuite, coups
  sourds par tour (boucle du contact rotor-mât, moitié de son volume).
- `simulator.js` : événement `tailboom` -> carnet de vols (`poutre`, régime au contact : débriefing), son, secousse de la
  caméra ; bandeau « POUTRE DE QUEUE COUPÉE — Les pales ont sectionné la poutre : vous n'avez plus de rotor
  anticouple. » (`#alarme-poutre`, sous les autres bandeaux) du contact au crash, en vol seulement ; ajouté aux bandeaux
  surveillés par `tests/e2e/alarmes.spec.js` (jamais allumé à tort).

### 7.3 Mise en œuvre (étape 3, image)

- Solution retenue, la plus sûre : **aucun fichier .glb modifié**. `m0__fuselage` (cabine et poutre d'un seul tenant) et
  `m0__protection` (garde de queue) sont coupés en JavaScript (`js/R44Tailboom.js`, `splitAtZ`) par le plan z = 2,81 m
  du modèle, là où passe le bout des pales droit vers l'arrière (moyeu z = -2,218 m + rayon 5,03 m, § 3.1). Les
  triangles traversés sont coupés en deux, positions, normales et coordonnées de texture interpolées. Moitié avant :
  nouvelle géométrie du même maillage ; moitié arrière : nouveau maillage du **même matériau** (livrée comprise, même
  programme de rendu : rien à compiler en vol). Les pièces entièrement derrière le plan (dérive, patin de queue, rotor
  anticouple et ses pales) partent avec elle. Coupe faite au premier contact seulement (moins d'une milliseconde, une
  fois par partie) : modèle, chargement, préparation des shaders et rendu d'un vol normal inchangés.
- Chute (image seulement, valeurs « non relu ») : le morceau part sans saut de là où il est, à la vitesse de
  l'appareil plus une poussée des pales (2 m/s vers la droite : le rotor tourne dans le sens inverse des aiguilles d'une
  montre vu de dessus ; 3 m/s vers le bas), bascule bout vers le bas (2,5 rad/s, plus un peu de lacet et de roulis),
  vitesse limite 40 m/s, posé quand le coin le plus bas de sa boîte touche le sol (relief ou pont du porte-avions).
  Caché au menu et au choix du départ ; reste au sol après le crash ; remis en place au départ suivant, au rejeu et en
  changeant d'appareil. Feu blanc de queue (z = 3,7 m) perdu avec la poutre (`AircraftLights.setLost`) ; rotor
  anticouple du modèle 3D ralenti seul (constante de temps 3 s, non relue).
- Hors périmètre : les autres joueurs voient la poutre entière (rien n'est transmis par le multijoueur).
- Tests : `tests/r44-poutre-image.test.js` (plan de coupe, aire conservée et attributs, deux GLB, détachement sans saut,
  chute, pose au sol, remise en place, feu de queue). `npm run test:images` et `check:full` : lancés par le train
  (rendu, `simulator.js` touchés).
