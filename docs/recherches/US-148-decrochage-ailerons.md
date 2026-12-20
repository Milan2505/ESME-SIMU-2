# US-148 : décrochage du 172P, ailerons braqués aile décrochée : recherche de sources

Recherche du 16/12/2026 (décision de Milan : sources d'abord, code ensuite ; critères relus par Milan avant tout code).
Mesures : `node tools/mesure-decrochage-ailerons.mjs` (modèle réaliste, sans navigateur, ~2 s).

## La question

Point ouvert de la feuille de route (`docs/feuille-de-route.md`, décrochage du modèle réaliste, 29/11/2026) : aile
décrochée, ailerons braqués, le 172P part en inclinaison de 65 à 180°. Le sens est celui de l'AFH (« Stall
Characteristics », cité p. 5-14), l'amplitude n'est pas sourcée. Existe-t-il une valeur chiffrée applicable au 172P
(inclinaison, vitesse de roulis, perte d'altitude, efficacité des ailerons à l'incidence de décrochage) pour juger cette
amplitude ?

## Réponse courte (mise à jour après la lecture des figures de NASA TP-1927, 16/12/2026)

**Oui, en partie : les courbes d'essai en vol d'un Cessna 172 de la NASA (TP-1927, fig. 7, 16, 17 et 18) chiffrent
l'inclinaison et la vitesse de rotation d'un 172 décroché manche tenu en butée, ailerons presque au neutre (fig. 7) et
ailerons à fond contre ou avec la vrille, palonnier à fond (fig. 16 à 18).** Le 172 de la NASA n'est pas un 172P (modèle
de 150 ch, volets à 40°, perches en bout d'aile qui augmentent l'inertie en roulis de 23,5 %) mais il a la même aile et
les mêmes ailerons ; voir « Figures de NASA TP-1927 » plus bas. Deux écarts nets avec le modèle :

- **décrochage à pleine puissance, manche tenu 9 s, ailerons et palonnier presque au neutre** : le 172 de la NASA s'incline
  de 40° au plus, roule à 30°/s au plus, revient de lui-même vers les ailes à plat manche toujours en butée, sans vrille
  (cap -70°) ; le modèle, avec les mêmes positions de commandes, part sur le dos (179°), roule jusqu'à 235 à 260°/s et
  tourne de 175 à 180° de cap ;
- **entrée en vrille, ailerons à fond contre la vrille** : sur le 172 de la NASA, la rotation reste lente (75°/s au plus
  contre 200°/s ailerons au neutre et plus de 250°/s ailerons avec la vrille ; ~30° d'inclinaison 3,8 s après le
  palonnier) ; dans le modèle, c'est l'inverse : ailerons contre, la rotation est la plus rapide (427°/s, sur le dos en
  2 s). Ailerons avec la vrille, le modèle est proche de l'avion (~150° en 3 s dans les deux cas).

Aucune correction n'est codée. Critères A à D relus par Milan le 16/12/2026 ; la correction tentée le même jour bute sur
un conflit avec les vrilles du POH et avec l'absence des effets de l'hélice dans le modèle : voir « Tentative de correction ».

Constats de la première recherche (avant la lecture des figures), toujours valables :
1. la base de certification du 172P (CAR 3.120(c)) exige que les ailerons ne s'inversent pas **jusqu'au tangage à piquer**.
   C'est une exigence de sens, sans chiffre. Le modèle l'enfreint : un braquage tenu, même au quart de la course, fait
   repartir le roulis à l'opposé de la commande 0,4 à 1,0 s après le braquage, avant que le manche touche la butée
   (0,8 à 1,3 s) et avant que le nez tombe (1,3 à 2,1 s) ;
2. la méthode d'essai du 14 CFR 23.203 (virage décroché : 60° au plus dans le sens du virage, 30° dans l'autre ; virage
   accéléré : 90° et 60°) est **respectée** par le modèle (34° au plus et 17° au plus avec une sortie normale).

## Sources consultées

« Lu » : texte lu sur le document lui-même (PDF officiel ou scan). « Transcription » : texte lu sur une copie en ligne non
officielle. « Cité » : seulement rapporté par un tiers.

| Source | Ce qu'elle chiffre | Ce qu'elle ne chiffre pas | Lecture |
|---|---|---|---|
| POH 172P (1981, pages du 30/05/1980, copie ManualsLib n° 2382555), p. 4-17 « Stalls » | avertisseur 5 à 10 kt avant le décrochage | caractère du décrochage dit « conventional », rien sur l'aile qui tombe ni sur les ailerons | OCR de la copie ManualsLib (comme `docs/lot-11-sources.md`) ; scan D1251-13 non relu |
| POH 172P, p. 4-18 « Spins » | entrée « ailerons in the direction of the desired spin » pour une entrée plus franche ; ailerons au neutre une fois en vrille ; 1 000 ft pour 1 tour et sa sortie, sortie en 1/4 de tour jusqu'à 2 tours | aucune inclinaison, aucune vitesse de roulis | OCR ManualsLib |
| FAA-H-8083-3C, *Airplane Flying Handbook*, ch. 5 (UPRT), « Stall Characteristics » : p. 5-15 de l'extrait du ch. 5 publié par la FAASTeam (le dépôt cite p. 5-14 : pagination d'une autre impression, à vérifier) | rien : décrochage par l'emplanture (vrillage), ailerons encore un peu efficaces tant que l'extrémité porte ; exemple : roulis à gauche, aileron à droite, l'aileron baissé de l'aile gauche la décroche davantage, « the wing [may] roll even more to the left » | aucune amplitude | lu (PDF FAASTeam du ch. 5, faasafety.gov) |
| AFH 3C, p. 5-19 et 5-20 du même extrait (décrochage en virage, pieds croisés) | 30° d'inclinaison au plus en dernier virage (conseil de pilotage) | amplitude du roulis au décrochage | lu |
| FAA-H-8083-25, *PHAK*, ch. 5, p. 5-24/5-25 | rien : l'emplanture décroche d'abord, l'efficacité des ailerons est gardée aux extrémités | aucune valeur | lu (PDF faa.gov du ch. 5) |
| AC 61-67C, *Stall and Spin Awareness Training* (25/09/2000) | rien de chiffré sur les ailerons : vrille du côté opposé à l'aileron dans un virage glissé, ailerons au neutre en sortie | aucune inclinaison | lu |
| AC 23-8C, *Flight Test Guide for Certification of Part 23 Airplanes* (16/11/2011), sect. 7 p. 92-96, sect. 8 p. 96-99 | limite de 15° de roulis (23.201) ; essais de vrille avec ailerons « with and against the spin » | rien sur l'inclinaison obtenue ailerons tenus au décrochage | lu |
| 14 CFR 23.201 (éd. 01/01/2016, amdt 23-62, p. 210) | (a) roulis produit et corrigé « by unreversed use of the rolling control […] up to the time the airplane stalls » ; (b) entrée à 1 kt/s, décroché = tangage à piquer incontrôlable ou manche en butée ; (d) 15° de roulis ou de lacet au plus « by the normal use of controls » | ailerons tenus après le décrochage | lu (PDF govinfo) |
| 14 CFR 23.203 (même éd., p. 211) | virage à 30°, 1 kt/s (virage) ou 3 à 5 kt/s (accéléré) ; sortie aux commandes normales sans dépasser 60° dans le sens du virage ou 30° dans l'autre (virage), 90° et 60° (accéléré) | — | lu |
| 14 CFR 23.221(a)(2) (même éd., p. 212 : option « spin resistant », amdt 23-42) | manche tenu en butée, ailerons et palonnier dans le bon sens : ailes à plat à 15° près, roulis de 30° d'un côté à 30° de l'autre ; palonnier à fond 7 s, ailerons au neutre puis braqués « in the most adverse manner » : pas de vrille | — | lu ; **ne s'applique pas au 172P** (option de certification, et voir NASA ci-dessous) |
| 14 CFR 23.2150 (éd. 2024, Part 23 amdt 23-64, p. 181) | rien : « controllable stall characteristics », pas de départ inopiné ; les chiffres sont renvoyés aux normes ASTM (F3173, payante) | — | lu |
| CAR 3 (Civil Air Regulations Part 3), § 3.120 « Stalling demonstration », § 3.122 « Turning flight stalls » : base de certification du 172P (TCDS 3A12) | 3.120(c) roulis produit et corrigé sans inversion des ailerons « up until the time the airplane pitches » ; (e) 15° de roulis ou de lacet au plus en sortie aux commandes normales, perte d'altitude de plus de 100 ft ou piqué de plus de 30° portés au manuel ; (f) alarme 5 à 10 mph ; (g) entrée à 1 mph/s, trim à 1,5 Vs1. 3.122 : virage à 30°, 75 % de puissance, sortie sans « uncontrollable rolling characteristics » | aucune inclinaison chiffrée en virage décroché, rien sur les ailerons tenus | transcription (letsflysandiego.com/car-part-3.htm, CAR 3 avec amendements jusqu'à 3-14 au moins) ; édition du 01/11/1949 lue aussi (stacheair.com : même 15°, rédaction d'avant l'amendement 3-4 de 1951) |
| FAA TCDS 3A12 | base de certification : CAR 3 jusqu'au 172P | — | cité (dépôt : rév. 69 p. 13-14 déjà utilisée ; base CAR 3 confirmée par NASA TP-1927 p. 3 et par le Federal Register du 14/01/2005, cité) |
| NASA TP-1927 (avion : Cessna 172 de Langley, d'après NASA SP-4529 p. 141-142), Stewart, Suit, Moul, Brown, *Spin Tests of a Single-Engine, High-Wing Light Airplane*, janvier 1982 (NTRS 19820008195) | avion d'essai : envergure 10,91 m, 16,17 m², NACA 2412, ailerons 20° haut / 15° bas, volets 40° : un 172 d'avant le P, certifié CAR 3, Ix +23,5 % (perches). p. 7-8, fig. 6-7 : moteur réduit, pas de décrochage (16° d'incidence au plus, il en faut ~18°, profondeur insuffisante) ; **pleine puissance : rupture douce, nez qui baisse, roulis à droite, ~35°/s de vitesse angulaire totale, cap -70°, aile droite tombée de 40° au plus**, sans vrille ; vrilles : ailerons contre la vrille 75°/s au plus, ailerons avec la vrille plus de 250°/s (palonnier à fond) | aucun décrochage ailerons braqués sans palonnier (les ailerons ne sont braqués qu'en vrille) | texte lu (OCR NTRS) ; figures 5, 6, 7, 16, 17, 18 et tableaux II à IV lus sur les images du scan (section « Figures de NASA TP-1927 ») |
| NASA SP-2003-4529, Chambers, *Concept to Reality*, p. 141-142 | 172 de recherche de Langley : 97 vrilles en 164 tentatives (59 %) avant modification, 0 sur 36 avec le bord d'attaque modifié | inclinaison au décrochage | lu |
| Stough, DiCarlo, Patton, *Spin Resistance Evaluation of a Light Airplane*, SAE 871021 (1987) ; Manuel, DiCarlo, Stough, Brown et al., *Investigations of Modifications to Improve the Spin Resistance of a High-Wing, Single-Engine, Light Airplane*, SAE 891039 (1989) | d'après les résumés : le 172 d'origine **ne satisfait pas** les critères de résistance à la vrille (ceux devenus le 23.221(a)(2)), le meilleur 172 modifié non plus en entier | lequel des critères échoue (tenue des ailes à 15° manche en butée, ou vrille ailerons braqués) : texte intégral payant (SAE), aucune copie libre sur NTRS | résumés lus (NTRS, SAE) ; textes intégraux non lus |
| Wikipedia, *Leading-edge cuff* (renvoie à SAE 891039) | le bord d'attaque modifié seul n'empêche pas le départ en vrille du 172 (stabilité de route insuffisante), avec quille ventrale : spirale | — | cité |
| Données du modèle : JSBSim c172p (`js/data/C172pAero.js` : ClDaStall, ClrStall) | efficacité des ailerons ×0,3 aile décrochée, puis inversée au-delà de 0,6 rad ; roulis dû au lacet ×30 à 35 aile décrochée | — | données de simulation, pas un essai en vol |

Cherché sans résultat utilisable : essais en vol ou études de simulateur du 172 publiant l'inclinaison au décrochage avec
ailerons braqués (recherches web « Cessna 172 stall flight test roll-off aileron », modèles de décrochage pour
simulateurs de la partie 60) ; Civil Aeronautics Manual 3 (scan ROSA P n° 65407, non lisible : images sans texte, accès
direct refusé) ; ASTM F3173 (payante).

## Mesures du modèle actuel

Banc de `tests/decrochage-realiste.test.js` : 2 400 lb, 1 000 m, air calme, aides coupées, lisse, entrée ailes à plat bille
au milieu à 1 kt/s depuis Vs + 10 kt, jusqu'au décrochage (`model.stalled`) ; puis manche jusqu'en butée et tenu 2 s, puis
sortie standard (incidence sous l'alarme, plein gaz, ailes à plat, bille au milieu).

**A. Ailerons tenus après le décrochage** (manche en butée 2 s, palonnier au neutre ou bille au milieu, centrages avant et
arrière, moteur réduit et 75 %) : le roulis part **à l'opposé de la commande** dans les 32 cas.

| Ailerons | Inclinaison à 1 s | à 2 s | Plus forte | Perte d'altitude |
|---|---|---|---|---|
| à fond | 37 à 47° | 72 à 164° | 175 à 180° (dos) dans les 16 cas | 370 à 953 ft |
| à mi-course | 13 à 19° | 32 à 77° | 98 à 180° | 376 à 1 205 ft |

**B. Cas de l'AFH (« Stall Characteristics »)** (roulis à gauche de 10°/s à la rupture, ailerons à droite à fond, manche tenu 2 s) : l'avion
continue à gauche, 40 à 45° à 1 s, 89 à 133° à 2 s, jusqu'au dos ; sens conforme à l'AFH.

**C. Méthode du 23.203** (virage coordonné à 30°, 1 kt/s ou 4 kt/s, sortie aux commandes normales dès le décrochage) :
32 à 34° dans le sens du virage, 17° au plus dans l'autre (bornes : 60° / 30°, et 90° / 60° en virage accéléré) ; perte
10 à 56 ft. Avec 1 s de retard à la sortie (inclinaison tenue aux ailerons, manche en butée) : 144 à 180°.

**D. CAR 3.120(c) : ailerons braqués et tenus pendant l'entrée** (bille au milieu ; le manche continue de tirer, puis
1 course/s jusqu'en butée après le décrochage) :

| Gaz | Ailerons | Mis | Roulis à l'opposé à | Manche en butée à | Nez qui tombe à | Inclinaison au tangage à piquer |
|---|---|---|---|---|---|---|
| réduit | à fond | au décrochage | 0,45 s | 0,83 s | 1,28 s | 66° à l'opposé |
| réduit | à fond | 1 s avant | 0,78 s | 1,08 s | 1,53 s | 41° à l'opposé |
| réduit | quart | au décrochage | 0,63 s | 0,83 s | 1,60 s | 11° à l'opposé |
| réduit | quart | 1 s avant | 0,97 s | 1,30 s | 2,02 s | 6° à l'opposé |
| 75 % | à fond | au décrochage | 0,38 s | 0,88 s | 1,37 s | 53° à l'opposé |
| 75 % | demi | au décrochage | 0,47 s | 0,88 s | 1,83 s | 28° à l'opposé |
| 75 % | quart | au décrochage | 0,62 s | 0,88 s | 2,13 s | 12° à l'opposé |

(temps comptés depuis la mise des ailerons ; tableau complet dans la sortie de l'outil.) Braqués 3 s avant le décrochage
nominal (vers 3 kt au-dessus), les ailerons à fond font eux-mêmes décrocher l'aile qui descend 0,2 à 0,3 s plus tard,
puis le roulis s'inverse à 0,7 à 1,0 s.

Mécanisme dans le code (`RigidBodyModel.js`, roulis) : aile décrochée, l'efficacité des ailerons tombe à 30 % (ClDaStall)
pendant que le lacet inverse des ailerons (Cnda) fait lacer l'avion ; le roulis dû au lacet est multiplié par 30 à 35 aile
décrochée (ClrStall, autorotation) et l'emporte. L'aileron ne change pas l'incidence locale de sa demi-aile dans le modèle.

## Figures de NASA TP-1927 (lues le 16/12/2026)

Lues sur les images du scan NTRS (pages extraites par pdf.js, hors du dépôt). Valeurs relevées sur les courbes : à ±2° près
pour les gouvernes, ±5° pour les angles, ±10°/s pour les vitesses de rotation. Conventions du rapport (liste des
symboles) : δa = (δa,R + δa,L)/2, positif = moment de roulis à gauche ; δr positif = moment de lacet à gauche ; p positif
= roulis à droite ; φ positif = aile droite basse. Le rapport prévient (« Instrumentation ») que les attitudes du
gyroscope ont un biais au décageage et sont faussées dès que l'assiette passe ±85° ; et (p. 8) que les résultats ne se
répètent pas toujours.

**Avion et chargement.** Tableau I (p. 19-20) : envergure 10,91 m, 16,17 m², NACA 2412, moteur de 111,9 kW (150 ch) à
2 700 tr/min, hélice bipale de 1,91 m, ailerons 20° vers le haut / 15° vers le bas, direction ±17,7°, profondeur 28° / 23°,
volets 0 à 40° : un Cessna 172 de 150 ch d'avant 1977 (le SP-4529 nomme le 172 de Langley). Certifié CAR 3 (p. 3).
Perches et caméras : Ix +23,5 %, Iz +13,5 % (p. 4). Fig. 5 (p. 31) : ~905 kg, centrage ~23 % de la corde moyenne
(catégorie utilitaire). Tableau II (p. 21) : plages des capteurs (roulis ±291°/s, lacet ±227°/s, ailerons -20,5 à 30,4°).
Tableaux III et IV (p. 22-27) : matrice et classement des vrilles (ailerons au neutre, avec, contre) ; aucun décrochage
ailerons braqués sans palonnier.

**Fig. 6 (p. 32-33), moteur réduit** : pas de décrochage (incidence 16° au plus, profondeur en butée insuffisante, p. 7) ;
inclinaison ~0° tout du long.

**Fig. 7 (p. 34-35), pleine puissance, ailes à plat, palonnier presque au neutre** (texte p. 7-8) :

| Temps | Profondeur δe | Ailerons δa | Direction δr | Incidence | Inclinaison φ | Roulis p | Ω |
|---|---|---|---|---|---|---|---|
| 0 à 15 s (décélération de 37 à ~27 m/s) | -8 à -12° | +1 à +3° (un peu à gauche) | ~-3° (un peu à droite) | 9 → 18° | ~0° | ~0 | ~0 |
| 16 s : manche en butée | -27° (butée) jusqu'à 25 s | +1 à +3° | ~-3° | 20 à 21° (17-19 s) | commence à monter vers 17,5 s | | |
| 19-20 s | butée | ~+2° | ~-3° | ~17° | **+40° (aile droite basse) à ~20 s** | **+30°/s au plus à ~19 s** | **~35°/s au plus** |
| 22-23 s | butée | ~+3° | ~-3° | ~15° | revenue vers 0° à ~23 s, **manche toujours en butée** | -15°/s à ~22 s | ~15°/s |
| 25-26 s : sortie | rendue (-3°) | ~0 | pied à droite -9° | 3° | ~0° | | |

Assiette : de +12° à -25° (à ~20,5 s), puis +20° à la ressource ; dérapage ±5 à 7° ; cap : environ -70° (texte p. 8) ;
pas de vrille ; facteur de charge 2 g à la ressource. Ailerons et palonnier sont donc presque au neutre : c'est le
décrochage manche tenu 9 s « commandes lâchées en roulis », pas un décrochage ailerons braqués.

**Fig. 16 (p. 55-56), vrille à gauche, ailerons à fond contre la vrille** (texte p. 11) : palonnier à gauche à fond à
~14 s, manche en butée à ~15 s, ailerons à fond à droite (δa -20°) à ~15,5 s, tenus jusqu'à ~22,5 s. Incidence 26 à 28°,
dérapage 20 à 30°, p jusqu'à ~-60°/s (roulis à gauche), lacet ~-50°/s, **Ω ~75°/s au plus** (texte : « only 75 deg/s
compared to 200 deg/s for neutral aileron spins ») ; **φ ~-30° (aile gauche basse) à ~17,8 s, 3,8 s après le palonnier**,
puis assiette -85° (gyroscope en butée : φ faux ensuite). Un tour en ~5,7 s.

**Fig. 17 (p. 57-58), ailerons à fond avec la vrille, 1 s après le palonnier** : palonnier à ~11,5 s, ailerons à gauche
(+20°) à ~12,7 s. p ~-100°/s à ~13,5 s, -200°/s au 2e tour ; Ω ~180°/s au 1er tour, 230 à 250°/s aux tours 4 à 6 (texte :
« over 250 deg/s ») ; **φ ~-160° à ~14,8 s (3,3 s après le palonnier)**. Six tours en ~13 s.

**Fig. 18 (p. 59-60), ailerons à fond avec la vrille, sans délai** : palonnier, manche et ailerons à ~8-8,3 s. p ~-100°/s
à ~10 s (2 s après), -200°/s aux tours 2-3 ; **φ ~-150° à ~11 s (3 s après)** ; assiette -80°. Premier tour à ~12,5 s.

### Comparaison au modèle (outil, parties E, E bis et F)

**E bis. Fig. 7 rejouée** : 905 kg, centrage 39,5 in (≈ 23 % de la corde moyenne si son bord d'attaque est à ~26 in :
conversion non relue), pleine puissance, entrée à 1 kt/s ailes à plat, puis manche en butée tenu 2, 5 ou 9 s, ailerons et
palonnier fixes ; puis sortie standard.

| Ailerons, direction (fixes) | Manche tenu | Inclinaison max | Roulis max | Cap |
|---|---|---|---|---|
| NASA fig. 7 : +2° (gauche), -3° (droite) | 9 s | **40°**, revenue vers 0° | **~30°/s** | **~70°** |
| modèle : 2° à gauche, 3° à droite | 2 s | 65° | 65°/s | 28° |
| modèle : 2° à gauche, 3° à droite | 9 s | **179°** | **258°/s** | **177°** |
| modèle : neutre, 3° à droite | 9 s | 180° | 248°/s | 179° |
| modèle : 2° à gauche, neutre | 9 s | 179° | 235°/s | 175° |
| modèle : 2° à gauche, bille au milieu | 5 s / 9 s | 29° / 179° | 35 / 347°/s | 15 / 174° |

Le roulis part du même côté que sur l'avion (aile droite basse), mais le modèle ne revient pas : l'aile décrochée entre
en autorotation et l'avion part en vrille ou sur le dos ; 780 à 1 540 ft perdus avec la sortie. Seules des commandes
exactement symétriques (0°, 0°) le gardent à plat (symétrie parfaite du modèle). Au banc de 2 400 lb (partie E), mêmes
commandes, 9 s : 141 à 180°, 179 à 267°/s.

**F. Fig. 16 à 18 rejouées** (905 kg, centrage 39,5 in, gaz 0,5 ; entrée à 1 kt/s jusqu'au décrochage, puis palonnier à
gauche à fond, manche en butée en moins de 0,5 s, ailerons à fond 1 s après ou sans délai) :

| Cas | NASA (172) | Modèle |
|---|---|---|
| palonnier seul, 1 s après | φ ~-5 à -10°, p ~-15 à -40°/s (fig. 16 et 17, avant les ailerons) | **65°**, p **-97°/s** |
| ailerons contre (fig. 16) | φ ~30° à 3,8 s, **Ω 75°/s au plus** | sur le dos à 2 s, **Ω 427°/s** |
| ailerons avec, 1 s après (fig. 17) | φ ~160° à 3,3 s, Ω 230-250°/s | 154° à 2 s, Ω 244°/s |
| ailerons avec, sans délai (fig. 18) | φ ~150° à 3 s, p ~-100°/s à 2 s | 150° à 3 s, p -99°/s à 2 s |
| ailerons au neutre (texte p. 11, fig. 11 non relue) | Ω ~200°/s | Ω 353°/s |

Ailerons avec la vrille, le modèle colle à l'avion. Ailerons contre la vrille, il fait l'inverse de l'avion : sur le 172,
les ailerons contre la vrille la freinent (75°/s contre 200°/s au neutre) ; dans le modèle, ils l'accélèrent (427°/s
contre 353°/s). Et au palonnier seul, à la rupture, le modèle roule environ 2 à 6 fois plus vite que l'avion dans la
première seconde (lecture des courbes imprécise à ce niveau).

## Conclusion

- **Amplitude ailerons tenus après le décrochage (65 à 180°, mesuré ici 72 à 164° à 2 s ailerons à fond).** Aucune
  source ne chiffre ce cas exact (ailerons braqués, palonnier au neutre). Mais les essais en vol du 172 de la NASA
  (TP-1927) chiffrent les cas voisins, et le modèle s'en écarte nettement :
  - manche tenu 9 s à pleine puissance, ailerons et palonnier presque au neutre : 40° et ~30°/s sur l'avion, retour vers
    les ailes à plat ; 179° et 235 à 347°/s dans le modèle, qui part en vrille ;
  - ailerons à fond contre la vrille : 75°/s au plus sur l'avion ; 427°/s dans le modèle (sens inversé) ;
  - ailerons à fond avec la vrille : le modèle est juste.

  C'est un 172 de 150 ch d'avant le P, alourdi en roulis par ses perches (Ix +23,5 %, ce qui le ralentit plutôt) : même
  aile, mêmes ailerons. **À Milan de dire si ces valeurs valent pour le 172P** (proposition : oui, avec les marges des
  critères A et B ci-dessous). Le critère 23.221(a)(2)(i) (15°, roulis 30°/30° manche en butée) reste écarté : option de
  certification que le 172 d'origine ne remplit pas selon la NASA (SAE 871021 et 891039).
- Les chiffres de la NASA visent la même cause que les 65 à 180° de la feuille de route : le roulis d'autorotation de
  l'aile décrochée (ClrStall ×30 à 35) l'emporte sur l'amortissement et sur les ailerons dès que l'avion lace un peu.
  **Rien n'est corrigé ; à Milan de décider.**
- Exigence de sens applicable (base de certification du 172P) : CAR 3.120(c), ailerons sans inversion jusqu'au tangage à
  piquer ; 23.201(a) dit la même chose jusqu'au décrochage (manche en butée ou nez qui tombe). Le modèle s'inverse avant
  ces deux instants (mesure D). Pas de chiffre, mais une fenêtre de temps vérifiable. Proposé ci-dessous comme critère,
  si Milan l'accepte comme source sans chiffre.
- Méthode du 23.203 : respectée ; à garder par un test de non-régression si Milan le veut.

Pistes restantes : SAE 871021 et 891039 (critères 23.221(a)(2) essayés sur le 172 de la NASA : on saurait si les ailes
tiennent à 15° manche en butée) restent payants ; aucune copie libre trouvée (NTRS, recherche web du 16/12/2026). Fig. 11
de TP-1927 (vrille ailerons au neutre) non relue : seul le chiffre du texte (200°/s) est utilisé.

## Critères proposés (à relire par Milan avant tout code)

Aucun n'est codé. Changeraient le modèle : 1 (CAR 3.120(c)), A (fig. 7) et B (fig. 16), et peut-être D. Décrivent ce que le
modèle fait déjà : 2, 3 et C. Les marges des critères A et B sont des propositions : le rapport ne donne qu'un essai par
cas et prévient que les résultats ne se répètent pas toujours.

```gherkin
Fonctionnalité: Ailerons du Cessna 172P au voisinage du décrochage (modèle réaliste)

  Contexte:
    Étant donné le Cessna 172P sur le modèle réaliste, 2 400 lb, centrage avant ou arrière du TCDS 3A12 (p. 13), lisse,
      à 1 000 m en air calme, aides coupées
    Et une entrée au décrochage ailes à plat, bille au milieu, à 1 kt/s depuis Vs + 10 kt (CAR 3.120(g) ; 14 CFR 23.201(b))

  # Critère 1 : source applicable sans chiffre (CAR 3.120(c), base de certification du 172P ; 14 CFR 23.201(a),
  # éd. 2016 p. 210). Le modèle actuel échoue (mesure D : inversion 0,4 à 1,0 s après le braquage).
  Plan du Scénario: Les ailerons ne s'inversent pas avant le tangage à piquer
    Quand le pilote braque les ailerons <course> d'un côté <moment> et les tient, bille au milieu
    Et tire le manche jusqu'en butée une fois l'avion décroché
    Alors jusqu'au premier des deux instants « manche en butée » et « tangage à piquer », l'avion ne s'incline jamais
      de plus de 1° à l'opposé de la commande
    Et l'inclinaison dans le sens commandé croît pendant la première demi-seconde

    Exemples:
      | course       | moment                          |
      | au quart     | à l'alarme                      |
      | au quart     | au décrochage                   |
      | à mi-course  | au décrochage                   |
      | à fond       | au décrochage                   |

  # Critère 2 : méthode d'essai du 14 CFR 23.203(b)(4) et (5), éd. 2016 p. 211 (le 172P relève du CAR 3, dont le
  # 3.122 ne chiffre rien : méthode, pas base de certification). Déjà vrai (mesure C : 34° et 17° au plus).
  Plan du Scénario: Virage décroché, sortie aux commandes normales
    Étant donné un virage coordonné à 30° <côté>, moteur <puissance>
    Quand la vitesse baisse de <décélération> kt/s en serrant le virage à la profondeur jusqu'au décrochage
    Et que le pilote sort aussitôt (incidence sous l'alarme, ailes à plat, bille au milieu, sans remettre de puissance)
    Alors l'inclinaison ne dépasse pas <sens du virage>° du côté du virage ni <sens opposé>° de l'autre côté

    Exemples:
      | côté   | puissance | décélération | sens du virage | sens opposé |
      | gauche | réduit    | 1            | 60             | 30          |
      | droite | 75 %      | 1            | 60             | 30          |
      | gauche | réduit    | 4            | 90             | 60          |
      | droite | 75 %      | 4            | 90             | 60          |

  # Critère 3 : sens seul (AFH FAA-H-8083-3C, « Stall Characteristics », p. 5-15 de l'extrait FAASTeam, cité p. 5-14
  # au dépôt). Déjà vrai (mesure B). Aucune borne d'amplitude ici : voir les critères A et B (NASA TP-1927).
  Scénario: Relever l'aile aux ailerons aile décrochée aggrave le roulis
    Étant donné l'avion décroché qui roule à gauche à 10°/s, manche tenu en butée
    Quand le pilote met les ailerons à droite à fond
    Alors l'inclinaison à gauche augmente pendant la seconde qui suit
```

Critères tirés des figures de NASA TP-1927 (Stewart et al., 1982 ; Cessna 172 de 150 ch, perches en bout d'aile),
**relus par Milan le 16/12/2026** (A à D tels quels, marges comprises) :

```gherkin
Fonctionnalité: Cessna 172P décroché manche tenu, comparé aux essais en vol du 172 de la NASA (modèle réaliste)

  Contexte:
    Étant donné le Cessna 172P sur le modèle réaliste à 905 kg, centrage 39,5 in (≈ 23 % de la corde moyenne, fig. 5
      p. 31 ; conversion non relue), lisse, à 1 000 m en air calme (NASA : ~2 400 m), aides coupées
    Et une entrée au décrochage ailes à plat à 1 kt/s environ (fig. 7 : de 37 à ~27 m/s en 15 s)

  # Critère A : NASA TP-1927 fig. 7 p. 34-35 et texte p. 7-8. Mesuré sur l'avion : 40° au plus, ~30°/s, cap ~-70°,
  # retour vers 0° manche toujours en butée, pas de vrille. Modèle actuel (E bis) : 179°, 258°/s, cap 177° : échoue.
  # Marges relues par Milan le 16/12/2026 : +50 % sur l'inclinaison et le roulis, +20° sur le cap.
  Scénario: Décrochage à pleine puissance, manche tenu 9 s, ailerons et palonnier presque au neutre
    Étant donné la pleine puissance
    Quand le pilote tient le manche en butée arrière 9 s, ailerons à 2° vers la gauche et direction à 3° vers la droite, fixes
    Alors l'inclinaison ne dépasse pas 60° (avion : 40°)
    Et la vitesse de roulis ne dépasse pas 45°/s (avion : ~30°/s)
    Et le cap ne tourne pas de plus de 90° (avion : ~70°)
    Et l'avion ne part pas en vrille : l'inclinaison repasse sous 15° avant la fin des 9 s

  # Critère B : NASA TP-1927 fig. 16 p. 55-56 et texte p. 11 (« only 75 deg/s compared to 200 deg/s for neutral
  # aileron spins »). Modèle actuel (F) : 427°/s, sur le dos en 2 s : échoue. Marges relues par Milan le 16/12/2026.
  Scénario: Entrée en vrille ailerons à fond contre la vrille
    Étant donné la puissance du palier à 29 m/s
    Quand le pilote met au décrochage le palonnier à gauche à fond et le manche en butée arrière
    Et les ailerons à fond à droite 1 s plus tard, le tout tenu 5 s
    Alors la vitesse angulaire totale ne dépasse pas 100°/s (avion : 75°/s)
    Et l'inclinaison à gauche ne dépasse pas 45° 3,8 s après le palonnier (avion : ~30°)

  # Critère C : NASA TP-1927 fig. 17 p. 57-58 et fig. 18 p. 59-60. Déjà vrai (F : 150° à 3 s, -99°/s à 2 s).
  Plan du Scénario: Entrée en vrille ailerons à fond avec la vrille
    Quand le pilote met au décrochage le palonnier à gauche à fond et le manche en butée arrière
    Et les ailerons à fond à gauche <délai> plus tard
    Alors l'inclinaison à gauche atteint au moins 120° dans les 3,5 s qui suivent le palonnier (avion : ~150 à 160°)
    Et la vitesse de roulis atteint au moins 80°/s vers la gauche 2 s après le palonnier (avion : ~100°/s)

    Exemples:
      | délai |
      | 0 s   |
      | 1 s   |

  # Critère D : NASA TP-1927 texte p. 11 (75°/s contre, 200°/s au neutre, plus de 250°/s avec). Sens seul. Modèle
  # actuel (F) : 427, 353 et 244°/s : ordre inversé pour les ailerons contre, échoue.
  Scénario: Les ailerons contre la vrille la freinent, avec la vrille l'accélèrent
    Quand la même entrée en vrille est faite ailerons contre, au neutre, puis avec la vrille
    Alors la vitesse angulaire totale la plus forte des 5 premières secondes croît dans cet ordre : contre, neutre, avec
```

Si Milan retient le critère 1, A, B ou D, la correction porterait sur la façon dont le modèle passe d'une aile attachée
à une aile décrochée sous l'effet des ailerons (efficacité ClDaStall et lacet inverse Cnda devant le roulis d'autorotation
ClrStall entre le décrochage et le tangage à piquer ; pour A, B et D, poids du roulis d'autorotation ClrStall ×30 à 35 et
effet des ailerons en vrille), sans casser les vrilles du banc (`tests/vrille*.js`) et en gardant verts
`tests/perf-c172.test.js` et `tests/flight-regression.test.js`.

## Tentative de correction (16/12/2026) : conflit, rien n'est codé

Banc : `tools/mesure-us148-criteres.mjs`. Il mesure les critères A à D sur le banc de `tests/decrochage-realiste.test.js`,
avec la même entrée au décrochage. Un argument facultatif remplace, le temps de l'essai, des tables de
`js/data/C172pAero.js`. Les tests A à D ont été écrits dans `tests/decrochage-realiste.test.js`, titres « US-148 : … »
citant la figure et la page. Avant toute correction, A, B et D étaient rouges, C vert. Décision de Milan du 16/12/2026
(« récit de fond ») : modèle inchangé dans US-148, tests commités en `todo` « US-156 », correction reprise par US-156.

Mesures du modèle actuel :

| Critère | Mesure | Résultat |
|---|---|---|
| A | 179,6°, 258,7°/s, cap 179,2° | manqué |
| B | Ω 426°/s ; 42,5° à 3,8 s | manqué |
| C | 177,5° et -109°/s (ailerons sans délai) ; 179° et -86°/s (1 s) | tenu |
| D | 426 / 352 / 244°/s | manqué |

**Ce qui fait tourner le modèle.** Au décrochage, le roulis dû au lacet l'emporte : Clr·r̂·ClrStall avec un multiplicateur
de 8 à 33 relevé en vol (Cl de 0,08 à 0,45). L'amortissement en roulis Clp·p̂ ne fait que -0,03 à -0,3, et les ailerons
pèsent 0,016 à 0,054 (Clδa·δa, ×0,3 à ×1). La vrille du modèle se passe à 13,5-14° d'incidence (αJ 0,28-0,29), juste là
où ClrStall saute de 1 à 35 (αJ 0,279 à 0,297). Le décrochage bénin et la vrille partagent donc la même zone de la table.
Quelques degrés par seconde de lacet suffisent à déclencher l'autorotation. Or un virage à 40 kt et 40° d'inclinaison
donne déjà 15 à 25°/s.

**Essayé** (constantes seules ; un crochet provisoire, retiré, ajoutait une table du lacet des ailerons aile décrochée) :
- niveaux, colonnes en lacet et lignes en αJ de ClrStall ;
- ClDaStall de 0 à 1,5 ;
- lacet des ailerons aile décrochée de -5 à +1 fois Cnδa ;
- ClbStall de 1 à 20.

Environ 1 600 combinaisons ont été essayées (balayages, recherche aléatoire puis affinage local). Chacune a été jugée sur
A à D et sur les quatre vrilles du POH de `tests/flying-qualities.test.js` : 1 tour en 1 250 ft au plus, 6 tours de
2 à 3 fois ce chiffre, sortie en moins d'1/4 de tour.

**Conflit 1 : le critère A ne dépend pas des constantes de décrochage en roulis et lacet.** Plusieurs réglages ont été
essayés, sans qu'aucun ne tienne A :
- aucune autorotation (ClrStall = 1 partout), sans lacet des ailerons, ailerons pleinement efficaces ;
- effet de dièdre ×3,5, ×10 ou ×20.

Avec la direction fixe à 3° à droite, le modèle s'incline de 44 à 66° et tourne de 102 à 167° de cap, et il ne revient
jamais sous 15°. Deux causes :
- **les effets de l'hélice sont absents du modèle réaliste.** Le couple, le facteur P et le souffle hélicoïdal ont été
  supprimés le 22/11/2026 (« au clavier, sans palonnier, l'avion ne faisait que virer à gauche »). Sur l'avion de la NASA,
  à pleine puissance, les 3° de direction à droite compensaient ces effets ; dans le modèle, c'est un ordre de lacet net ;
- **à pleine puissance, manche tenu, le modèle reste en décrochage profond** : incidence ~25°, deux demi-ailes décollées,
  pendant les 9 s. La NASA décrit au contraire un nez qui baisse (p. 7-8).

Un seul jeu de constantes tient A, B, C, D et les vrilles du POH (1 250 ft, à la limite). Il donne aux ailerons, aile
décrochée, un lacet de même sens que le roulis, 2,8 fois plus fort que le lacet inverse normal, sans effet en roulis. Les
2° d'ailerons y annulent par hasard les 3° de direction : à 1° ou 3° d'ailerons (fig. 7 : +1 à +3°), l'avion part sur le
dos (179°). Ce jeu colle à un seul essai sans rien expliquer ; il n'est pas retenu.

**Conflit 2 : les critères B et D se heurtent aux vrilles du POH.** La vrille d'un tour du POH (1 163 ft aujourd'hui,
1 250 au plus) demande une autorotation forte. Si on la réduit, cette vrille passe à 1 258-1 337 ft. Avec l'autorotation
actuelle, les ailerons ne pèsent presque rien. B et D ne tiennent avec les vrilles du POH que si le lacet des ailerons
aile décrochée prend le sens du roulis et vaut 2 à 3 fois le lacet inverse. Les ailerons y agissent alors comme une
direction. Aucune source ne l'appuie.

Meilleurs essais avec ce lacet borné :

| Lacet des ailerons aile décrochée | A | B | D | Vrille d'un tour |
|---|---|---|---|---|
| au plus 1 fois Cnδa en sens du roulis | 49°, cap 84°, pas de retour | Ω 83°/s, mais 86° à 3,8 s | tenu | 1 257 ft |
| au plus 1,5 fois | 28°, cap 58°, pas de retour | tenu | tenu | 1 250 ft |

**Ce qui reste à décider (Milan)** :
- a. **critère A avec la direction au neutre.** Le modèle n'a pas d'effets d'hélice à compenser. Le modèle actuel le
  manque aussi (179°) ; il ne le tient qu'en perdant l'autorotation, donc les vrilles du POH ;
- b. **remettre les effets de l'hélice** (couple, facteur P) dans le modèle réaliste, contre la décision du 22/11/2026 ;
- c. **refaire l'autorotation**, en s'appuyant sur la différence de portance des demi-ailes décollées (`clL`, `clR`, déjà
  calculées) plutôt que sur le multiplicateur de lacet de JSBSim. Il faudrait aussi le tangage à pleine puissance, avec
  les figures de la NASA et les vrilles du POH comme cibles. L'essai du 26/11/2026 amplifiait les petites vitesses de
  roulis (84° en 3,5 s moteur réduit) : gros chantier, toutes les vrilles du banc à recaler ;
- d. **laisser le modèle et clore US-148** avec l'écart mesuré ci-dessus.

Suite : essais d'US-156 du 20/12/2026 (autorotation par les demi-ailes, puis par bandes), arrêtés au plafond
d'essais : `docs/recherches/US-156-autorotation-c172.md`.
