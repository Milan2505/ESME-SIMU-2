# US-162 : sources du tangage moteur à fort angle et des ailerons sur l'aile décrochée du 172

Recherche du 20/12/2026 (décision de Milan du 20/12/2026 : « Recherche de sources », après l'arrêt d'US-156 au plafond
d'essais, `docs/recherches/US-156-autorotation-c172.md`). Trois recherches indépendantes, fusionnées ici : rapports NASA
et NACA ; modèle JSBSim c172p et rapports de soufflerie ; constructeurs, autorités et livres. Aucun fichier du code n'est
changé.

Conventions de lecture :
- « imprimé » : valeur lue dans un tableau du document ;
- « lu sur la figure, ±x » : valeur relevée sur une courbe du scan, à la précision dite ; quand deux recherches ont relevé
  la même courbe, les deux lectures sont données (« deux lectures ») ;
- « texte » : phrase du document, citée ;
- « calcul fait ici » : opération faite dans cette note sur des valeurs sourcées, pas une valeur du document.

## La question

US-156 bute sur deux manques :
1. **critère A** : au décrochage à pleine puissance, manche tenu, le modèle reste à 25-26° d'incidence (décrochage
   profond) ; le 172 de la NASA plafonne à 20-21° puis le nez baisse ;
2. **critères B et D** : il manque l'efficacité en roulis (Cl δa) et le lacet (Cn δa) des ailerons sur une aile
   décrochée, et le roulis et le lacet amortis ou anti-amortis (Cl p, Cn p, Cn r, Cl β, Cn β) au-delà du décrochage,
   pour démêler B et D sans casser la vrille d'un tour du POH (1 250 ft au plus).

## Réponse courte

- **Il existe une maquette du 172 en soufflerie au-delà du décrochage** : NASA CR-3097 (modèle B à aile haute, 1/6,5),
  dont NASA TP-1927 (p. 2) dit qu'elle représente « the same airplane » que le 172 des essais en vol. Elle chiffre, sans
  hélice et à Re 1,2·10⁵ (20 fois moins qu'en vol) : Cm(α) de 8 à 90° (cassure piqueuse d'environ -0,3 entre 14 et 18°,
  puis palier de 18 à 30°), Cl β et Cn β au-delà du décrochage (effet de dièdre du même ordre qu'aile attachée, **pas
  ×3,5** comme ClbStall), et le roulis et le lacet en rotation autour du vecteur vitesse (autorotation de l'avion complet
  **au plus +0,01 à +0,02 en Cl** entre 16 et 25° pour |Ωb/2V| < 0,3, contre ~0,78 pour Clr·r̂·ClrStall dans le
  modèle). Elle n'a **aucun braquage d'ailerons** et **aucune profondeur à cabrer**.
- **Ailerons aile décrochée** : aucun chiffre pour le 172 lui-même. Deux maquettes d'avion complet (CR-3201 aile haute,
  CR-2971 aile basse à Re de vol) donnent la même chose : **l'aileron garde 10 à 50 % de son roulis de 18 à 45°, sans
  inversion avant 50°, et son lacet est nul à la précision de la balance** (|Cn δa| ≲ 0,01 à 0,02 /rad). Une aile seule
  (NACA TR-419, 1932) donne au contraire un lacet inverse plus fort que le roulis au-delà du décrochage, mais sans
  fuselage ni empennage et en axes vent. En vol, le F172N de l'EASA (2009) et le 172 de la NASA (TP-1927) roulent dans
  le sens de la commande, aile décrochée, sans inversion (sens seul).
- **Tangage à pleine puissance** : **aucun Cm du 172 au-delà du décrochage avec l'hélice**. Ce qui est chiffré : l'effet
  de la puissance sur la profondeur du 172 en vol aile attachée (NASA TM-80163 : Cm δe ×1,45 plein gaz contre ralenti),
  et, sur une autre aile haute en grandeur nature (TN D-7149), le souffle sur l'empennage qui diminue quand α monte
  (q_t/q de 1,73 à 1,38 de 0 à 16°) et le gain de la profondeur dû à la puissance qui tombe de +50 à +60 % (0-12°) à
  ~+20 % à 20°. Trois
  essais en vol donnent la cible (incidence 20-21° au plus, nez qui baisse manche tenu, moteur en puissance) sans
  coefficient.
- **Cl p, Cn p, Cn r séparés au-delà du décrochage** : aucune source pour le 172 ; seulement une aile seule (TR-419) et un
  petit drone (FASER).

Conclusion pour US-156 : il y a des chiffres applicables (même avion pour Cl β, Cn β, Cm et la rotation ; avions
comparables pour les ailerons), assez pour une démarche en étapes mesurées (fin de note), pas assez pour fixer chaque
table sans réglage : le Reynolds de la maquette du 172 est très bas et rien n'est chiffré avec l'hélice au-delà de 20°.

## Sources

| N° | Document | Lien | Lecture |
|---|---|---|---|
| S1 | NASA TP-1927, Stewart, Suit, Moul, Brown, *Spin Tests of a Single-Engine, High-Wing Light Airplane*, janvier 1982 (Cessna 172 de 150 ch de Langley) | https://ntrs.nasa.gov/api/citations/19820008195/downloads/19820008195.pdf | texte et figures lus (trois recherches) |
| S2 | NASA CR-3097, Bihrle et Hultberg, *Rotary Balance Data for a Typical Single-Engine General Aviation Design for an Angle-of-Attack Range of 8° to 90°. I – High-Wing Model B*, septembre 1979 | https://ntrs.nasa.gov/api/citations/19790021974/downloads/19790021974.pdf | figures lues (trois recherches) |
| S3 | NASA CR-3201, Hultberg, Chu, Dickens, *Rotary Balance Data … II – High-Wing Model C*, octobre 1980 | https://ntrs.nasa.gov/api/citations/19800023828/downloads/19800023828.pdf | figures lues (deux recherches) |
| S4 | NASA TN D-7149, Greer, Shivers, Fink, Carter, *Wind-Tunnel Investigation of Static Longitudinal and Lateral Characteristics of a Full-Scale Mockup of a Light Single-Engine High-Wing Airplane*, mai 1973 | https://ntrs.nasa.gov/api/citations/19730016341/downloads/19730016341.pdf | figures et texte lus (deux recherches) |
| S5 | NASA CR-2971, Bihrle, Barnhart, Pantason, *Static Aerodynamic Characteristics of a Typical Single-Engine Low-Wing General Aviation Design for an Angle-of-Attack Range of -8° to 90°*, juillet 1978 | https://ntrs.nasa.gov/citations/19780022105 | figures lues (une recherche) |
| S6 | NASA TM-80163, Suit et Cannaday, *Comparison of Stability and Control Parameters for a Light, Single-Engine, High-Winged Aircraft Using Different Flight Test and Parameter Estimation Techniques*, 1979 | https://ntrs.nasa.gov/api/citations/19800001985/downloads/19800001985.pdf | tableaux IV et X lus (une recherche), p. 10 lue (une autre) |
| S7 | NASA TP-1636, *Measurement of the Handling Characteristics of Two Light Airplanes*, 1980 (aile haute de 150 ch, non nommée, louée à un exploitant puis gardée en essais, p. 3-4 ; TP-1927 p. 7 renvoie à TP-1636, sa réf. 7, pour la commande de profondeur de son avion d'essai : vraisemblablement le 172 de Langley) | https://ntrs.nasa.gov/api/citations/19800016850/downloads/19800016850.pdf | fig. 23 (c) et texte p. 19 lus |
| S8 | EASA.2008/03, *Safety Aspects of Light Aircraft Spin Resistance Concept*, rapport final, décembre 2009 (TU Braunschweig, essais en vol d'un Cessna F172N, avril 2009) | https://www.easa.europa.eu/sites/default/files/dfu/EASA_REP_RESEA_2008_3.pdf | annexes 13.8 et 13.9 lues |
| S9 | NACA TR-419, Weick et Wenzinger, *Wind-Tunnel Research Comparing Lateral Control Devices, Particularly at High Angles of Attack. I – Ordinary Ailerons on Rectangular Wings*, 1932 | https://ntrs.nasa.gov/api/citations/19930091493/downloads/19930091493.pdf | tableaux II, IV, V, XIV et fig. 4, 12-14 lus (trois recherches) |
| S10 | NACA TR-379, Knight et Wenzinger, *Rolling Moments Due to Rolling and Yaw for Four Wing Models in Rotation*, 1931 | https://ntrs.nasa.gov/api/citations/19930091451/downloads/19930091451.pdf | fig. 28 et 30 lues (une recherche) |
| S11 | Hoe, Owens, Denham, *Forced Oscillation Wind Tunnel Testing for FASER Flight Research Aircraft*, NASA Langley et AIAA, 2012 | https://ntrs.nasa.gov/api/citations/20120014506/downloads/20120014506.pdf | fig. 16 à 22 lues |
| S12 | JSBSim c172p (dépôt c172p-team, `Systems/c172p.xml`, aérodynamique v1.41 de janvier 2018 ; tables de décrochage et de vrille de D. Dubreuil, mars 2014) | https://github.com/c172p-team/c172p | lu ; source du modèle du jeu (`js/data/C172pAero.js`) |
| S13 | JSBSim-Team, `aircraft/c172x/c172x.xml` (T. Peden) | https://github.com/JSBSim-Team/jsbsim/tree/master/aircraft/c172x | lu |
| S14 | NASA CR-3246 (balance rotative, influence des éléments de l'avion, modèle D au 1/6, 1983) | NTRS, recherche « CR-3246 » | texte p. 12-13 lu ; figures non relevées |
| S15 | NASA CR-3248 (balance rotative, modèle D à aile basse, α 20 à 90°) | NTRS, recherche « CR-3248 » | texte lu ; figures non relevées |
| S16 | NASA TP-1242, Phillips, simulation du décrochage d'avions légers, 1978 | https://ntrs.nasa.gov/citations/19780022198 | texte p. 2 et p. 15 lu |
| S17 | NACA TN-2948, Weick, Sevelson, McClure, Flanagan, *Investigation of Lateral Control Near the Stall – Flight Investigation with a Light High-Wing Monoplane …*, mai 1953 | https://ntrs.nasa.gov/api/citations/19930083935/downloads/19930083935.pdf | lu |
| S18 | NACA TR-605, Weick et Jones, *Résumé and Analysis of N.A.C.A. Lateral Control Research*, 1937 | https://ntrs.nasa.gov/api/citations/19930091680/downloads/19930091680.pdf | texte p. 3 et p. 8 lu |
| S19 | NACA Report 941, Weil et Sleeman, *Prediction of the Effects of Propeller Operation on the Static Longitudinal Stability of Single-Engine Tractor Monoplanes with Flaps Retracted*, 1949 | https://ntrs.nasa.gov/api/citations/19930092006/downloads/19930092006.pdf | résumé et symboles lus (méthode seule) |
| S20 | Autres lus sans chiffre utile : NASA TM-4009 (Pamadi et Taylor, bandes en vrille, aile basse, moteur ignoré p. 3) ; NASA TM X-73671 (Ranaudo, aile basse) ; Ananda et Selig, AIAA 2016-3541 (modèle longitudinal validé sur CR-2971) ; FAA DOT/FAA/TC-21/12 (2019, six monomoteurs dont un C172N, résultats anonymisés A à F) ; CR-3099, CR-3101, CR-3102, CR-3170, TN D-5700, CR-3636, CR-132521 | NTRS ; https://rosap.ntl.bts.gov/view/dot/62680 | lus en partie |

Applicabilité au 172P : S1, S7 (le 172 de 150 ch de Langley) et S8 (F172N, 160 ch comme le P) sont des 172 en vol ; S2
est la maquette du même 172 que S1 (TP-1927 p. 2 ; envergure, surface, profil et débattements des gouvernes concordent,
même si CR-3097 ne nomme pas l'avion) ; S6 est probablement le même 172 de Langley (identification en vol). S3, S4, S5
sont d'autres monomoteurs ; S9, S10 des ailes seules ; S11 un drone.

## Grandeurs trouvées

### 1. Cibles en vol : décrochage à pleine puissance, manche tenu

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Incidence la plus forte au décrochage | Gaz réduit : 16° au plus (il en faut ~18° ; profondeur à 4° de sa butée par l'élasticité des câbles). Pleine puissance : 20 à 21°, puis rupture douce, « gentle pitch down », roulis à droite, Ω ~35°/s, cap ~70°, aile droite basse de 40° au plus (texte) | S1, texte p. 7-8, fig. 6 (p. 32-33) et 7 (p. 34-35) | 894 kg, centrage 22,7 % c̄ (tableau I p. 19-20), lisse, ailes à plat, manche en butée (δe ~-27°) | Oui : c'est la cible du critère A |
| Effet de la puissance sur le tangage | Texte : la puissance « add[s] an upward pitching moment which, along with the increased dynamic pressure at the tail, produced a larger angle of attack » (p. 7-8) ; en vrille, α 3 à 4° plus forte plein gaz qu'à la puissance du palier, et celle-ci 1 à 2° plus forte qu'au ralenti (p. 10-11) ; le cabrage dû à la puissance « was more important than the downward pitching moment produced by the gyroscopic effects » (p. 10-11). Lu sur la figure (±2°) : vrille au palier, α 22 à 25° (30° en pointe à l'entrée), fig. 14 p. 51 ; plein gaz, α 25 à 28° (33 à 35° en pointe), fig. 15 p. 53 | S1 | vrilles à gauche de 3 tours ; pleine puissance = 68 % de la puissance nominale à l'altitude d'essai | Oui, en sens et en incidence ; **aucun coefficient** |
| Décrochage plein gaz, sortie retardée | Lu sur la figure (±2°) : α monte de 8 à 18-20° (25 à 32 s), profondeur ~-18 à -20°, puis α retombe et oscille entre 13 et 17° ; assiette de 25 à 8° ; balancement des ailes ±10 à 30°, p ±15 à 20°/s ; pas de vrille. Texte : « very little if any bucking but a moderate wing rock » | S7, fig. 23 (c) p. 75, texte p. 19 | lisse, pleine puissance, centrage 0,325 c̄ (arrière), bille au milieu | Oui (même avion), second essai indépendant ; profondeur pas forcément en butée |
| Décrochage ailes à plat, manette à 47 %, manche tiré (man. 5) | Lu sur la figure (±2°, ±0,3 s) : incidence de la girouette 20 à 24° de 6 à 14 s ; profondeur -23° au décrochage (9,5 s), puis -20 à -15° ; aile gauche basse jusqu'à -62° à 10,8 s (~45°/s) ; assiette de +15° à -20° à 12,3 s : **le nez tombe d'environ 35° manche tiré** | S8, annexe 13.8, man. 5, p. 127 (PDF p. 129) | F172N ~905 kg, centrage ~1,03 m (limite arrière utilitaire), volets 0, 1 kt/s, palonnier +2 à +7° ; incidence locale d'une girouette sur perche (non corrigée de l'induction : sans doute plus forte que la vraie) | Oui (même cellule, 160 ch), avec la réserve de la girouette |
| Décrochages type A (8 manœuvres, réduit et 75 %, volets 0 à 40°) | Texte (tableau) : pas de piqué incontrôlable, retour immédiat au vol non décroché, aucune tendance à la vrille ; 150 à 300 ft perdus ; Vs1 à 75 % : 42, 40, 38, 35 kt (volets 0, 10, 20, 40°) | S8, annexe 13.9, p. 137 (PDF p. 139) | 1 kt/s | Oui |
| Virages à 45° décrochés à 50, 75 et 100 %, manche tenu 7 s (man. 25 à 30) | Aucune tendance à la vrille ; 0 à 100 ft ; inclinaison 40 à 50° dans le sens du virage, 0 à 70° de l'autre côté | S8, annexe 13.9, p. 139 (PDF p. 141) | volets 0, 1 et 3 à 5 kt/s | Oui : ordre de grandeur que vise A |

### 2. Cm(α) au-delà du décrochage

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Cm(α) statique, maquette du 172 | Lu sur la figure, deux lectures (±0,02) : α 8° -0,06 à -0,07 ; 10° -0,11 ; 12° -0,16 ; 14° -0,20 ; 16° -0,35 ; 18° -0,47 à -0,52 ; 20° -0,49 à -0,52 ; 25° -0,49 à -0,51 ; 30° -0,49 à -0,50 ; 35° -0,54 à -0,56 ; 40° -0,64 à -0,65 ; 45° -0,70 à -0,71 ; 50° -0,80 ; 55° -0,88 ; 60° -0,93 ; 70° -1,07 ; 80° -1,20 ; 90° -1,25. **Cassure piqueuse de -0,27 à -0,32 entre 14 et 18°**, puis palier (pente presque nulle) de 18 à 30° | S2, fig. A3 (a) à (d), p. A10 à A13, à Ωb/2V = 0 | δe = δa = δr = 0, β = 0, centrage 0,25 c̄, **sans hélice**, Re 1,19·10⁵ (7,62 m/s) ; CL max 0,98 seulement | Même avion, forme seulement : au Re de la maquette, le décrochage arrive à 14-16° au lieu de ~18° en vol ; niveau dépendant du centrage |
| Effet de la rotation sur Cm | Lu sur la figure (±0,03) : la rotation rend Cm plus piqueur ; à α 25°, -0,77 à Ωb/2V = -0,85 et -0,90 à +0,85 (contre -0,49 à 0) | S2, fig. A3 | idem | Même avion |
| Cm(α) d'une aile haute en grandeur nature, avec et sans puissance | Lu sur la figure (±0,03), T'c = 0 / 0,14 / 0,30 : α 14° -0,45 / — / -0,50 ; 16° -0,55 / — / -0,62 ; 18° -0,68 / — / -0,73 ; 20° -0,78 / -0,80 / -0,83 ; 22° -0,80 à -0,81 / -0,85 / -0,87 ; 24° -0,80 / -0,87 / -0,89 à -0,90. Texte p. 7 : ces avions « do not generally exhibit the nose-down pitching moment at the stall » ; la puissance n'a qu'un petit effet déstabilisant ; CL max 1,53 (T'c 0) à 1,72 (T'c 0,30) vers 16-18° | S4, fig. 44 (a) p. 135, texte p. 7-8 | maquette grandeur nature, 3 800 lbf, 300 ch, 175 ft², allongement 7,7, NACA 64₂A215 / 64₁A412, vrillage 3°, dièdre 1,5°, δe = 0, lisse, centrage 0,137 c̄, Re 2,3 à 2,8·10⁶ ; α jusqu'à 24° | Comparable seulement (classe Cessna 210, profil laminaire, centrage très avant). **À profondeur nulle, la puissance ne cabre pas au-delà du décrochage** (plutôt -0,03 à -0,09) |
| Cm(α) d'une aile basse au Re de vol, jusqu'à 90° | Lu sur la figure (±0,02) : α 10° -0,01 ; 14° -0,07 ; 15° -0,10 ; 17° -0,17 ; 18° -0,20 ; 20° -0,23 ; 22° -0,26 ; 27° -0,34 ; 32° -0,42 ; 37° -0,49 ; 42-47° -0,50 à -0,60 ; 52° -0,63 ; 62° -0,79 ; 72° -1,0 ; 90° ~-1,16 ; cassure modérée (~-0,03 /° de 14 à 19°) | S5, fig. 15 (a) p. 56 | maquette 1/7 aile basse, Re 3,45·10⁶, sans hélice, δe = 0 | Aile basse : forme seulement |
| Aile haute contre aile basse (texte) | Le Cm de l'aile haute « varies more linearly with angle of attack in the stall region », l'aile basse ayant « a large nose-down pitching moment break at stall » | S14, p. 12-13 | balance rotative, maquette 1/6 | Qualitatif ; va contre la cassure de S2 (doute sur l'effet du Re) |
| ΔCm post-décrochage supposé | -0,15 (aile et perte de déflexion), hypothèse de simulation | S16, p. 15 | aile basse | Hypothèse, pas une mesure |

### 3. Profondeur et souffle de l'hélice

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Effet de la puissance sur la profondeur du 172, aile attachée | Imprimé, à 31,6 m/s : Cm δe ralenti -1,04 ; équilibre -1,25 / -1,37 ; plein gaz -1,50 / -1,45 (/rad). Cm α ralenti -1,22 ; équilibre -1,13 / -1,06 ; plein gaz -0,862 / -0,947. Cm q ralenti -11,82 ; plein gaz -19,67 / -18,41. Texte p. 12 : la puissance augmente q_t/q, donc l'efficacité de la profondeur, et rend Cm α moins négatif | S6, tableau IV p. 26, texte p. 12 | 172 en vol, identification, sans décrochage | Oui (172) : **plein gaz, Cm δe ×1,4 environ (1,45/1,04 à 1,50/1,04) et Cm α 22 à 29 % moins stable qu'au ralenti** (calcul fait ici), à faible incidence seulement |
| Pression dynamique et déflexion à l'empennage selon la puissance | Lu sur la figure, deux lectures (±0,05 ; ±1°) : T'c 0 : q_t/q ≈ 1,0 (0,97 à 16°) ; T'c 0,14 : 1,42 (0°), 1,3 (12°), 1,1 (16°) ; T'c 0,30 : 1,73 (0°), 1,6 (5-10°), 1,55 (13°), 1,38 (16°). Déflexion ε : jusqu'à 5,8° vers 13° (T'c 0), ~7,2° de 13 à 16° (T'c 0,30) | S4, fig. 52 (a) p. 146 | sondage le long de l'axe de charnière, empennage horizontal démonté ; **α ≤ 16° seulement** | Comparable : le souffle quitte peu à peu l'empennage quand α monte ; rien au-delà de 16° |
| Cm δe selon la puissance et l'incidence | Lu sur la figure, deux lectures (±0,005 /°) : T'c 0 : -0,031 à -0,035 /°, presque constant de 0 à 20° ; T'c 0,14 : -0,039 puis -0,033 à 20° ; T'c 0,30 : -0,045 à -0,049 /° de 0 à 12°, -0,037 à 20°. Texte p. 8 : « power increased the elevator effectiveness », « effectiveness is only slightly reduced at the higher angles of attack ». Fig. 51 p. 145 (lu sur la figure, ±0,002 /°, δf 0) : -0,030 /° à T'c 0 à toutes les incidences ; à T'c 0,30, -0,048 (α 0-8°), -0,043 (16°), -0,037 (20°). Calcul fait ici : gain dû à la puissance +50 à +60 % (0-12°), +19 à +23 % (20°). Cm à δe = -15° et α 20° : ~-0,33 (T'c 0), ~-0,32 (T'c 0,30) (lu sur la figure, ±0,05) | S4, fig. 50 (a) p. 144, fig. 51 p. 145, fig. 11 (a) p. 32, texte p. 8 | profondeur essayée de +10 à -15° ; α ≤ 20° | Comparable ; **le gain de la puissance diminue quand α monte** ; rien au-delà de 20° |
| Efficacité de la profondeur à piquer au-delà du décrochage, maquette du 172 | Lu sur la figure, deux lectures (±0,03) : ΔCm pour δe = +23° (bord de fuite en bas) : -0,35 à -0,37 de 8 à 16° ; -0,17 à -0,22 de 18 à 35° ; -0,14 à 50°. L'efficacité tombe d'environ 40 à 45 % au-delà du décrochage | S2, fig. A21 (a), (b) p. A82 à A85, comparée à fig. A3 | δe +23°, δr -25° (la référence A3 a δr = 0), centrage 0,25 c̄, sans hélice, Re 1,2·10⁵ ; **aucun essai profondeur à cabrer** | Même avion, braquage à piquer seulement |
| Efficacité de la profondeur à cabrer au-delà du décrochage | Lu sur la figure (±0,03), calcul de la différence fait par la recherche : ΔCm (δe = -25°) ≈ +0,34 (10°), +0,25 (20°), +0,24 (30°), +0,21 (40°), +0,18 (50°), +0,13 (60-70°) : ~70 % de l'effet gardé à 20-30° | S5, fig. 16 p. 62, comparée à fig. 15 (a) | aile basse, Re 3,45·10⁶, sans hélice | Aile basse ; ordre de grandeur seulement |
| Souffle et décrochage de l'emplanture (texte) | « With power on, the action of the slipstream prevented stalling at the root section of the wing and the airplanes generally exhibited lateral-directional divergence » | S16, p. 2 | phrase générale sur les avions des fig. 1 à 4 (aile basse et aile haute, non nommés) | Qualitatif |
| Effet de la puissance sur le décrochage (texte) | « increasing power ... downgrades aircraft stall behaviour » | S8, §8.6.2 p. 72 | F172N | Qualitatif |
| Méthode du souffle sur l'empennage | Méthode semi-empirique (28 maquettes motorisées) : déflexion et efficacité du stabilisateur moteur en puissance | S19, résumé p. 399-400 | aile attachée, volets rentrés | Méthode seulement, ne couvre pas l'au-delà du décrochage |

### 4. Cl δa(α) : roulis des ailerons au-delà du décrochage

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Sens du roulis des ailerons du 172, aile décrochée (vol) | Lu sur la figure : ailerons ~16-17° à droite (contre l'aile qui tombe) de 10,2 à 14 s, incidence de la girouette toujours 21 à 24° ; Phi de -62° (10,8 s) à 0° (~13 s) puis +22° (14,9 s) : roulis ~+30°/s dans le sens de la commande, sans inversion. Dérapage de -11° à +26° (le relevé ne sépare pas l'aileron du dièdre) | S8, annexe 13.8, man. 5, p. 127 | manette 47 %, volets 0 | Oui (F172N), sens seulement, aucun Cl δa |
| Ailerons en vrille développée (vol) | Texte p. 12-13 : « the ailerons still produced a rolling moment in the normal direction, even in the spin ». Lu sur la figure : ailerons à fond contre (δa de +3 à -18° environ) : Ω de 200°/s à presque 0 en 1,5 à 2 s, α de 23 à 10°. Texte p. 11 : Ω 75°/s au plus ailerons contre, 200°/s au neutre, plus de 250°/s avec. Les ailerons dérivent, sous le moment de charnière, dans le sens qui augmente le roulis (p. 12) | S1, fig. 22 p. 67, texte p. 11-13 | vrille de 6 tours à gauche, puissance du palier | Oui (172), sens et mouvement ; aucun coefficient |
| Ailerons et vrille à 100 % (vol) | Type C, palonnier à fond 7 s, manche en butée : réduit, jamais de vrille (150-250 ft) ; 75 %, départ en vrille ou spirale (250-700 ft) ; 100 %, départ en vrille **quels que soient les ailerons** (neutre, à fond contre, à fond avec), 500 à 900 ft (900 ft ailerons à fond contre, man. 50a). Aucune inversion de l'effet des gouvernes notée. Virage à 45° à 100 % avec à-coup de palonnier (man. 33-39) : inclinaison au plus 45-60° ailerons contre, 60-80° ailerons avec | S8, annexe 13.9, p. 140-142 (PDF p. 142-144) | volets 0 à 40°, 1 puis 3 à 10 kt/s ; Ω non chiffrée | Oui (F172N) ; ne chiffre pas Ω : ne juge pas B ni D en valeur |
| Cl δa avant le décrochage, aile haute grandeur nature | Lu sur la figure, deux lectures : Cl δa ≈ -0,0016 à -0,0019 par degré de (δaR - δaL), presque constant de 0 à 16°, même chose à T'c 0,30 (texte p. 9 : efficacité maintenue jusqu'au décrochage) | S4, fig. 56 p. 150, texte p. 9 | Re 2,3-2,8·10⁶, axes stabilité ; **ailerons essayés jusqu'à α 16° seulement** | Comparable ; rien au-delà |
| Cl δa au-delà du décrochage, aile haute (balance) | Lu sur la figure (±0,005), δa = 15° (20° haut, 10° bas) : ΔCl -0,04 à -0,05 (α 8-10°), -0,02 à -0,03 (12-16°), **-0,015 à -0,02 de 18 à 35°** (~0,08 /rad, 30 à 50 % de l'aile attachée), ~-0,015 de 30 à 50° ; en rotation (\|Ωb/2V\| ≤ 0,3), décalage gardé de -0,02 à -0,03, jusqu'à -0,03 à -0,05 à Ωb/2V = -0,7 : **pas d'inversion ni de disparition** | S3, fig. A14 (a), (b) p. A72-A74, comparée à fig. A20 (a), (b) p. A96-A98 ; configurations au tableau II p. 10 | maquette 1/6, aile rectangulaire NACA 63₂A415, allongement 7,4, dièdre 1,5°, calage +3,257° à l'emplanture et +1,0° au saumon (vrillage 2,26°, tableau I p. 9), empennage monobloc ; δe -15°, δr -25° (pro-vrille), centrage 0,216 c̄, sans hélice, Re 1,19·10⁵ | Comparable : autre aile (profil laminaire, rectangulaire, vrillage 2,26° contre 3°) ; un seul braquage, configuration pro-vrille |
| Cl δa de 0 à 90°, aile basse au Re de vol | Lu sur la figure (±0,005), δa ±22° (fig. 32 : +22°, fig. 33 : -22°, fig. 34 : 0), demi-différence calculée ici : ±0,052 (0-10°, ~0,13 /rad) ; ~0,04 (15°) ; 0,013 à 0,03 (20°, peu fiable : décrochage dissymétrique de +0,03 à δa 0) ; **0,007 à 0,026 de 25 à 45° (12 à 50 %), avec un creux vers 30°** (0,026 à 25°, ~0,007 à 30°, ~0,012 à 35°, ~0,018 à 40°, 0,006 à 0,017 à 45°) ; ~0,003 à 50° ; légère inversion 0,001 à 0,008 à 60-70° ; ~0 à 80-90° ; effet dissymétrique (δa +22° : -0,04 à 25° ; δa -22° : +0,01) | S5, fig. 32 (c) p. 160, 33 (c) p. 166, 34 (c) p. 172 | δe -25°, δr -25°, Re 3,45·10⁶, sans hélice | Aile basse ; ordre de grandeur de la perte d'efficacité |
| Ailerons au-delà du décrochage, aile basse (texte) | Ailerons efficaces en roulis jusqu'à 80° ; lacet inverse seulement au-dessus de 50-60° ; profondeur à cabrer inefficace au-delà de 40° | S15, résumé et discussion | aile basse, Re 1,28·10⁵ | Qualitatif |
| C'l des ailerons ordinaires, aile seule | Imprimé (axes vent), braquage égal : ±10° : 0,038 (0°), 0,034 (10°), 0,033 (12°), 0,032 (14°), 0,029 (16°), 0,012 (20°), -0,003 (30°), -0,003 (40°). ±20° : 0,065 ; 0,069 ; 0,066 ; 0,064 ; 0,058 ; 0,026 ; 0,005 ; 0,009. ±30° : 0,084 ; 0,085 ; 0,088 ; 0,088 ; 0,081 ; 0,042 ; 0,011 ; 0,015. ±40° : 0,100 ; 0,099 ; 0,098 ; 0,095 ; 0,087 ; 0,034 ; 0,009 ; 0,023. CL max 1,27 à 17°, 1,02 à 20°, 0,79 à 25° | S9, tableau II p. 371 (PDF p. 15) ; mesures peu fiables entre 20 et 25° (p. 360) | aile rectangulaire Clark Y, allongement 6, ailerons 25 % c × 40 % b/2, Re 609 000, sans fuselage ni empennage | Comparable seulement : ~40 % à 20° (3° après le CL max), 8 à 15 % à 30-40° |
| Marge de contrôle latéral près du décrochage (vol) | Contrôle latéral satisfaisant jusqu'à ~2° sous l'incidence du CL max, avec ou sans puissance ; avec 8° de vrillage, ailerons satisfaisants même au-delà du CL max ; avec du vrillage, la puissance augmente le CL max et son incidence (p. 1, 11) ; au roulis décroché, nez qui baisse et perte d'efficacité des ailerons (p. 15-16) | S17 | aile haute haubanée rectangulaire, allongement 7,2, ailerons Frise ±22° | Qualitatif |

### 5. Cn δa(α) : lacet des ailerons au-delà du décrochage

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Cn δa du 172 en vol, aile attachée | Imprimé (/rad), CL 0,3 / 0,6 / 1,0 : Cn δa -0,003 / -0,004 / -0,005 ; Cl δa -0,11 / -0,102 / -0,094 (δa = gauche - droite) ; Cn δa corrélé à 0,95 avec Cn p (p. 15-16) | S6, tableau X p. 37 | 172, 61 à 104 kt, maximum de vraisemblance, sans décrochage | Oui (172) : **lacet des ailerons de 3 à 5 % de leur roulis** avant le décrochage (mal identifié : corrélé à Cn p) |
| Cn δa avant le décrochage, aile haute grandeur nature | Lu sur la figure, deux lectures (±0,002) : à α 12-16°, Cn de -0,015 (δa -35°) à +0,010 (δa +35°), ~0,00036 /° (inverse, ~20 % du roulis : Cl δa ≈ -0,0017 /° sur la même figure, calcul fait ici) ; ~0 à α 0 | S4, fig. 18 (b) p. 50 | α ≤ 16° | Comparable |
| Cn δa au-delà du décrochage, aile haute (balance) | Lu sur la figure : **ΔCn ≈ 0 ± 0,005** pour δa = 15°, de 8 à 35° et pour \|Ωb/2V\| ≤ 0,3 (\|Cn δa\| ≲ 0,02 /rad, signe non résolu) : aucun lacet inverse mesurable | S3, fig. A13 (a), (b) p. A68-A69, comparée à fig. A19 (a), (b) p. A92-A93 | comme Cl δa ci-dessus | Comparable |
| Cn δa de 0 à 90°, aile basse au Re de vol | Lu sur la figure : **ΔCn ≈ 0 ± 0,003 à 0,005** de 0 à 90° (\|Cn δa\| ≲ 0,01 /rad) | S5, fig. 32 (c), 33 (c), 34 (c) | Re 3,45·10⁶ | Aile basse ; ordre de grandeur |
| C'n des ailerons ordinaires, aile seule | Imprimé (axes vent ; négatif = lacet inverse) : ±10° : -0,003 (0°), -0,008 (10°), -0,011 (16°), -0,012 (20°), -0,003 (30°). ±20° : -0,006 (0°), -0,016 (10°), -0,017 (12°), -0,019 (14°), -0,020 (16°), -0,020 (20°), -0,011 (30°), -0,015 (40°). ±30° : -0,007 ; -0,020 ; -0,023 ; -0,025 ; -0,028 ; -0,026 ; -0,018 ; -0,023. Rapport C'n/C'l (±20°) : ~-0,23 (10°), ~-0,8 (20°), ~-2 (30°) (calcul fait par les recherches) : **au-delà du décrochage, le lacet inverse dépasse le roulis**. Texte p. 367-368 : « just above the stall », le lacet inverse des ailerons égaux dépasse ce que peut la direction | S9, tableau II p. 371 ; tableau XIV p. 380 ; texte p. 367-368 | aile seule, axes vent (en axes corps, une part de C'n passe en roulis aux grandes incidences) | Comparable seulement ; **contredit S3 et S5** (avion complet : lacet nul) |

### 6. Roulis et lacet en rotation : Cl p, Cn p, Cn r et autorotation

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Cl de l'avion complet en rotation, maquette du 172 | Lu sur la figure, trois lectures (±0,005 à ±0,01) : α 8° : amorti, ~-0,05 à Ωb/2V 0,1-0,18 (pente ~-0,45 près de 0). α 16° : légèrement moteur, +0,01 à +0,02 de 0,1 à 0,2. **α 18-25° : 0 à +0,013 pour \|Ωb/2V\| < 0,25-0,3** (ni amortissement ni autorotation nets), nul vers 0,28-0,30, puis amorti : ~-0,03 (0,4), -0,05 (0,45), -0,10 (0,55), -0,15 (0,67), -0,20 à -0,25 (0,75-0,8) ; un peu moins à 25°. α 30-50° : faiblement amorti, -0,003 (0,1), -0,02 à -0,025 (0,3-0,4), -0,06 à -0,1 (0,7-0,8). α 55-90° : presque nul près de 0, légèrement moteur (+0,015) à 80-90° aux grandes rotations. Courbes presque symétriques dans les deux sens | S2, fig. A2 (a) à (d), p. A6 à A9 | rotation autour du vecteur vitesse (p = Ω cos α, r = Ω sin α), état stationnaire, β = 0, gouvernes au neutre, centrage 0,25 c̄, sans hélice, Re 1,19·10⁵, rayon de vrille 99 cm sous 35° | Même avion, Re bas, sans hystérésis dynamique : **l'autorotation stationnaire de l'avion complet ne dépasse pas Cl ≈ +0,01 à +0,02** ; p et r mêlés, non séparables |
| Cn de l'avion complet en rotation, maquette du 172 | Lu sur la figure, trois lectures (±0,005) : α 18-25° : ~0 (jusqu'à +0,004 à 0,12) pour \|Ωb/2V\| < 0,2-0,25, puis amorti : -0,005 à -0,012 (0,3-0,38), -0,02 (0,45-0,47), -0,025 (0,56), -0,03 (0,65), -0,04 (0,8). α 8-16° : ~-0,005 (0,3), -0,02 (0,6), -0,03 (0,75). α 30-50° : ~0 pour \|Ωb/2V\| < 0,3 | S2, fig. A1 (a), (b), p. A2 à A5 | idem | Même avion : lacet amorti (contre la vrille) à toutes les incidences ; Cn p et Cn r non séparés |
| Lacet en rotation, aile haute contre aile basse (texte) | Cl : effet de la position de l'aile négligeable sous 25°, faible au-dessus. Cn : aile haute un peu plus amortie à 25°, nettement plus à 40-50° (l'interférence de l'empennage horizontal disparaît pour Ωb/2V < 0,4 à 50°), avantage réduit à 60°, nul à 80° | S14, p. 12-13, fig. 11 à 15 | maquette 1/6 | Qualitatif ; figures non relevées |
| Roulis dû au roulis, aile seule (rotation forcée) | Imprimé, Cλ à p'b/2V = 0,05 (+ = favorise la rotation), sens horaire / antihoraire : α 0° -0,0220 / -0,0210 ; 12° -0,0190 / -0,0190 ; 14° -0,0160 / -0,0160 ; 16° -0,0030 / -0,0050 ; 18° +0,0065 / +0,0065 ; 19° +0,0125 / +0,0115 ; 20° +0,0370 / +0,0400 ; 22° +0,0480 / +0,0230 ; 23° +0,0440 / +0,0150 ; 25° +0,0020 / +0,0050 ; 30° -0,0015 / -0,0010 ; 40° -0,0020 / -0,0015. Calcul (Cλ / 0,05, sécante) : Cl p ≈ -0,44 /rad à 0°, +0,7 à +1,0 /rad à 20-23° dans le sens horaire et +0,3 à +0,8 dans l'autre, ~0 de 25 à 40°. Autorotation libre : p'b/2V 0,31 (18°), 0,33 (20°), 0,34-0,35 (22°), 0,37 (25°), 0,39-0,40 (27°), ne démarre pas seule à 28°. Ailerons libres : maximum +0,024 (lu sur la figure). Au dérapage -20°, Cλ à 20-22° : +0,060 à +0,093 dans un sens, -0,067 à -0,073 dans l'autre. Texte p. 365-366 : les maximums juste au-delà du décrochage dépendent des moindres défauts de la maquette, « indications only » | S9, tableaux IV et V p. 373 (PDF p. 17) ; fig. 12 à 14 p. 364 ; tableau XIV | aile seule Clark Y, allongement 6, Re 609 000, rotation autour de l'axe du vent | Comparable seulement : **l'anti-amortissement d'une aile non vrillée est concentré dans une bande étroite (18 à ~25°)**, puis redevient faible |
| Zéro d'amortissement en roulis et CL max (texte) | Ailes rectangulaires : amortissement nul (à pb/2V 0,05) ~1° au-dessus du CL max pour certains ailerons ; aile effilée 5:1 : 3° sous le décrochage. Autorotation spontanée ~1° au-dessus du zéro d'amortissement | S18, p. 3 et p. 8 | ailes seules | Qualitatif |
| Cl p au-delà du décrochage, oscillation forcée | Lu sur la figure (±0,03) : -0,40 à -0,45 de -5 à 13° ; ~0 vers 20° ; +0,03 à +0,08 de 25 à 30° ; +0,2 à +0,45 vers 35° selon p̂ ; ~0 à 40°. Dépend de p̂ et de la fréquence réduite au-delà du décrochage seulement ; un aileron de 10° ne change pas Cl p | S11, fig. 16, 18, 19 p. 10 | drone Ultra-Stick 120, aile haute, allongement 4,42, k 0,010 à 0,133, p̂ 0,022 à 0,098 | Comparable seulement |
| Cn r au-delà du décrochage, oscillation forcée | Lu sur la figure (±0,02) : -0,12 avant le décrochage ; pic de 0 à +0,2 entre 15 et 17° (selon la fréquence, fig. 21, ou r̂, fig. 22) ; -0,13 à 20° ; -0,08 à 35° | S11, fig. 20 à 22 p. 11 | idem, r̂ ≈ 0,067, k = 0,12 | Comparable seulement |
| Dérivées latérales du 172 en vol, aile attachée | Imprimé (/rad), CL 0,3 / 0,6 / 1,0 : Cl β -0,078 / -0,070 / -0,058 ; Cl p -0,47 / -0,45 / -0,41 ; Cl r 0,07 / 0,095 / 0,13 ; Cn β 0,048 / 0,042 / 0,033 ; Cn p -0,05 / -0,078 / -0,115 ; Cn r -0,10 / -0,11 / -0,125 | S6, tableau X p. 37 | 172, domaine linéaire | Oui (172), point de départ juste avant le décrochage ; rien au-delà |

### 7. Cl β et Cn β au-delà du décrochage

| Grandeur | Valeur | Où | Conditions | Applicabilité au 172P |
|---|---|---|---|---|
| Cl β et Cn β, maquette du 172 | Lu sur la figure, à β = 10° (±0,005 sur le coefficient), pente prise par différence avec β = 0 : **Cl β ≈ -0,06 à -0,14 /rad de 18 à 50°** (deux lectures : -0,06 à -0,09 et -0,09 à -0,14 ; Cl ≈ -0,010 à -0,015 contre +0,003 à +0,005 à β 0) ; α 8-16° : Cl -0,005 à -0,015. **Cn β ≈ +0,057 à +0,06 /rad de 18 à 35°** (Cn ≈ +0,010 à +0,011) ; Cn ≈ +0,01 à +0,022 de 8 à 16° et +0,003 à +0,01 de 30 à 50° (Cn β ≈ +0,02 à +0,06 /rad, calcul fait ici) : stabilité de route gardée | S2, fig. A7 (a), (b) p. A26-A27 et A8 (a), (b) p. A30-A31 (jusqu'à p. A33), comparées à A1-A3 | gouvernes au neutre, centrage 0,25 c̄, sans hélice, Re 1,2·10⁵ | Même avion : **effet de dièdre du même ordre qu'aile attachée**, pas multiplié par 3,5 |
| Roulis dû au dérapage, aile seule | Lu sur la figure (±0,003), Cλ à pb/2V = 0 : ~0 de 0 à 8° ; au sommet vers 20-21° : ~0,023 (dérapage 5°), ~0,044 (10°), ~0,078 (20°) ; à 28° : ~0,004 à 0,005 / ~0,022 / ~0,038 ; à 60° : ~0,009 / 0,012 / 0,019. Calcul fait par la recherche : ~0,22 à 0,26 /rad au sommet. Sens (texte) : bout d'aile au vent plus chargé, effet de dièdre stable. Résumé p. 1 : au-delà du CL max, moments dus au lacet « roughly of the same magnitude as those due to rolling » | S10, fig. 28 et 30 p. 17, résumé p. 1, convention de signe p. 10 | aile seule, allongement 6, bouts ronds, sans dièdre | Comparable seulement : sur une aile plane non vrillée, l'effet de dièdre décroché est fort ; **sur l'avion complet du 172 (S2), il ne l'est pas** |

### 8. Géométrie de la maquette du 172

| Grandeur | Valeur | Où | Applicabilité |
|---|---|---|---|
| Vrillage, dièdre, aile | Imprimé : calage +1,5° à l'emplanture, -1,5° au saumon (**vrillage 3°**) ; dièdre 1,7° (relu sur le scan) ; allongement 7,37 ; NACA 2412 ; envergure 1,68 m au 1/6,5 (10,9 m) ; empennage horizontal calé à -3,5° ; ailerons 20° haut / 15° bas ; profondeur 28° / 23° | S2, tableau I p. 9 (PDF p. 11) et texte « Model » | Maquette : mêmes valeurs que l'avion d'essai (ligne suivante) |
| Vrillage, dièdre, aile de l'avion d'essai | Imprimé : calage +1,5° / -1,5° (**vrillage 3°**), dièdre 1,73°, envergure 10,91 m, surface 16,17 m², corde moyenne 1,48 m, allongement 7,36, NACA 2412 ; empennage horizontal calé à -3,5° ; ailerons 20° haut / 15° bas ; profondeur 28° / 23° ; 111,9 kW à 2 700 tr/min | S1, tableau I p. 19-20 (PDF p. 21-22) | **Source primaire du vrillage de 3° marqué « non relu » dans US-156** : l'avion d'essai en vol lui-même (la maquette S2 reprend les mêmes valeurs) |
| Densité relative | μ = 4,8 au niveau de la mer pour le C172 (critère TDPF « bas », sortie de vrille jugée acceptable) | S8, §6.1.5, fig. 6 p. 26-27 | Critère de conception, pas un coefficient |

## Le modèle du jeu face à ces chiffres

Tables de `js/data/C172pAero.js` (reprises de S12, sans source d'essai : le seul renvoi du fichier JSBSim est un fil du
forum FlightGear, t=21664, inaccessible) et constantes de `js/RigidBodyModel.js` :

| Terme du modèle | Valeur du modèle | Ce que disent les sources |
|---|---|---|
| ClbStall (dièdre aile décrochée) | Cl β × 1 → × 3,5 de αJ 0,279 à 0,297 rad | S2 (même avion) : Cl β -0,06 à -0,14 /rad de 18 à 50°, soit ×0,7 à ×1,6 du Clb du modèle (-0,089) ; pas de ×3,5. US-156 (approche 2) a vu que ce ×3,5 arrête le roulis de vrille |
| Cnb au-delà du décrochage | 0,065 /rad, inchangé | S2 : +0,057 à +0,06 /rad de 18 à 35° : concorde |
| ClDaStall (roulis des ailerons) | ×0,3 aile décrochée, ×-0,1 (inversé) à 0,611 rad (35°) | S3 : 30 à 50 % de 18 à 35° ; S5 : 12 à 50 % de 25 à 45° (creux vers 30°), ~5 % à 50°, inversion faible seulement à 60-70° ; S15 : efficaces jusqu'à 80° (aile basse). **L'inversion à 35° n'a pas d'appui** ; le niveau 0,3 est dans la plage basse |
| Cnda (lacet des ailerons) | -0,053 /rad, constant, y compris aile décrochée (rapport lacet / roulis ~0,3 aile attachée, ~1 aile décrochée) | S3, S5 (avion complet) : ≈ 0 au-delà du décrochage (≲ 0,01-0,02 /rad) ; S6 (172 en vol) : -0,003 à -0,005 /rad aile attachée ; S9 (aile seule, axes vent) : lacet inverse > roulis. US-156 (approche 1) a vu que ce lacet, plus fort que le roulis aile décrochée, inverse le sens de D |
| Clr × ClrStall (autorotation) | ×30 à ×35 à αJ 0,297, ×5 à 0,5 rad ; Clr·r̂·ClrStall ~0,78 mesuré (US-156) | S2 (même avion, rotation stationnaire) : Cl ≤ +0,01 à +0,02 entre 16 et 25° pour Ωb/2V ≤ 0,3, amorti au-delà ; S9 (aile seule) : anti-amortissement +0,04 au plus dans une bande de 18 à 25° |
| Clp aile décrochée | -0,47 /rad, inchangé (le ×0,4 de S12 est commenté) | S9, S11 (comparables) : ~0 à positif juste après le décrochage, ~0 au-delà de 25-30° ; S2 : rotation combinée ~0 de 18 à 25° près de 0 |
| CnSpin, Cnr, Cnp | Cnr -0,099 ; Cnp -0,03 ; CnSpin seulement au-delà de αJ 0,279 | S2 : lacet amorti à toutes les incidences en rotation ; S6 : Cnp -0,115 à CL 1,0 ; aucun Cn p ni Cn r séparé au-delà du décrochage |
| STALL.breakMoment (abattée) | -0,25 × part décollée, « non relu », effacé quand \|r\| va de 0,3 à 1 rad/s | S2 : cassure de -0,27 à -0,32 entre 14 et 18° (même avion, sans hélice, Re bas) : même ordre de grandeur ; mais S2 montre aussi que la rotation rend Cm **plus** piqueur (-0,49 → -0,77 à -0,90 à \|Ωb/2V\| 0,85), à l'inverse de l'effacement par r. S4 (autre aile haute, Re de vol) n'a pas de cassure |
| CmaStall (stabilité aux grandes incidences) | Cm α ×1 à 20°, ×0,6 à 25°, ×0,4 à 35° | S2 : palier presque plat de 18 à 30° (stabilité nulle) puis pente piqueuse ; S5 : pente piqueuse continue |
| Souffle sur la profondeur (qbarTail) et CmdeStall | q de la queue = ½ρ(u + v_induite)², sans réduction avec α ; Cm δe ×0,5 à 25° pour δe -0,49 rad | S6 (172) : Cm δe ×1,4 plein gaz à 31,6 m/s ; S4 : q_t/q 1,73 → 1,38 de 0 à 16° (T'c 0,30), gain de la puissance sur Cm δe +50 à +60 % → ~+20 % à 20° ; rien au-delà de 20° |

## Ce qui manque

Aucune source trouvée pour :
- **le Cm du 172 au-delà du décrochage avec l'hélice**, et l'incrément de tangage dû au souffle sur la profondeur braquée
  à cabrer au-delà de 20° (S1 : sens cabreur et incidence seulement ; S4 : autre avion, jusqu'à 20-24° ; S2 : sans
  hélice, sans profondeur à cabrer) ;
- q_t/q (souffle sur l'empennage) au-delà de 16°, sur aucun avion ;
- **Cl δa(α) et Cn δa(α) du 172 lui-même au-delà du décrochage** : S2 n'a aucun braquage d'ailerons (tableau II p. 10) ;
  seuls S3 (autre aile haute), S5 (aile basse) et S9 (aile seule) les chiffrent, et S9 contredit S3 et S5 sur le lacet ;
  les vols S1 et S8 ne donnent que le sens ;
- **Cl p, Cn p, Cn r séparés au-delà du décrochage pour le 172** : S2 ne mesure que la rotation autour du vecteur vitesse
  (p et r mêlés) ; S11 et S9 sont un drone et une aile seule ;
- toute mesure de soufflerie du 172 au Reynolds du vol au-delà du décrochage : S2 est à 1,2·10⁵ (CL max 0,98 contre
  1,5 à 1,6 en vol), ce qui avance et accentue la rupture et change le décrochage des bouts d'aile ;
- une vitesse de rotation chiffrée des départs en vrille du F172N (S8 ne donne que la perte d'altitude).

Mise en garde sur la rotation (calcul fait ici, ordre de grandeur ; corrigé à la vérification du 20/12/2026, la première
version supposait 30 m/s sans relevé) : dans S1, la vitesse de la vrille est tracée. Lu sur la figure (±5 m/s, ±10°/s) :
fig. 22 p. 67 (6 tours, puissance du palier, ailerons au neutre), V ≈ 50 à 55 m/s pour Ω ≈ 200°/s aux tours 5 et 6 ;
fig. 15 p. 53 (3 tours plein gaz), V ≈ 40 à 45 m/s pour Ω ≈ 175°/s au tour 3. D'où Ωb/2V ≈ 3,5 × 10,91 / (2 × 52) ≈ 0,37
et 3,05 × 10,91 / (2 × 43) ≈ 0,39 : **la vrille mesurée tourne à Ωb/2V ≈ 0,35 à 0,4**, à une incidence de 22 à 28° et
un dérapage de 10 à 11° (S1 p. 11). Là, S2 (α 18 à 25°, β = 0) donne un roulis faiblement amorti (Cl ≈ -0,01 à -0,03)
et un lacet amorti (Cn ≈ -0,01 à -0,02), juste au-delà du zéro de Cl de la balance (Ωb/2V 0,28 à 0,30). La balance
est donc du bon ordre de grandeur pour la vitesse de la vrille ; l'écart restant relève de ce qu'elle n'a pas (moments
d'inertie, dérapage, hélice, effet du Reynolds, incidence plus forte). Ses courbes ne se transposent pas telles quelles
en tables du modèle : elles bornent les ordres de grandeur.

## Démarche pour reprendre US-156

Les chiffres applicables suffisent pour **refaire les termes latéraux aile décrochée sur des valeurs sourcées** et pour
**borner le tangage**, pas pour fixer le tangage à pleine puissance au-delà de 20° sans réglage. Démarche proposée, une
étape à la fois, chacune mesurée par `node tools/mesure-us156.mjs` (critères A à D, vrilles du POH, robustesse, centrage)
et gardée seulement si la vrille d'un tour reste sous 1 250 ft et la vrille de 6 tours dans ses bornes :

1. **Dièdre aile décrochée** : ClbStall ramené de ×3,5 vers ×1 (S2, même avion : Cl β -0,06 à -0,14 /rad de 18 à
   50°). Cn β inchangé (S2 : concorde).
2. **Lacet des ailerons aile décrochée** : Cnda effacé avec le décollement, comme ClDaStall (S3, S5 : |Cn δa| ≲ 0,01
   à 0,02 /rad de 18 à 35-90°, deux avions complets, Re bas et Re de vol) ; c'est la cause du sens inversé de D trouvée
   par l'approche 1 d'US-156. S9 (lacet inverse fort) est une aile seule : à noter comme contre-source.
3. **Roulis des ailerons aile décrochée** : ClDaStall gardé dans la plage des sources, de l'incidence de décrochage à
   ~45°, sans inversion avant 50° (S3 30 à 50 % de 18 à 35° ; S5 12 à 50 % de 25 à 45°, creux vers 30°, ~5 % à 50°) :
   le 0,3 actuel y est ; sens confirmé en vol (S1 p. 12-13, S8 man. 5).
4. **Autorotation** : avec 1 à 3, mesurer d'abord sans toucher ClrStall ; puis réduire ClrStall vers l'ordre de grandeur
   de S2 (Cl de rotation ≤ +0,01 à +0,02 entre 16 et 25°, contre ~0,78) tant que la vrille d'un tour du POH tient. La
   vrille du POH, mesurée en vol, prime sur la balance à Re 1,2·10⁵ ; la balance la rend plausible (vrille de S1 à
   Ωb/2V ≈ 0,35 à 0,4, juste au-delà du zéro de Cl de S2 : mise en garde ci-dessus), ce qui donne aussi une cible de
   contrôle pour le modèle. Si la vrille du POH ne tient qu'avec un ClrStall fort, le noter comme écart mesuré.
5. **Tangage, critère A** :
   - souffle sur l'empennage qui diminue avec α : rapport q_t/q de S4 (1,73 à 0°, 1,55 à 13°, 1,38 à 16° à T'c 0,30) et
     gain de la puissance sur Cm δe de S4 (+50 à +60 % à 0-12°, ~+20 % à 20°), recalé sur le 172 à faible incidence
     par S6 (Cm δe ×1,4 plein gaz à 31,6 m/s). Vérifier d'abord le rapport qbarTail / qbar du modèle à pleine puissance près
     de Vs ; au-delà de 20°, aucune source : prolongement « non relu » ;
   - abattée : STALL.breakMoment (-0,25, « non relu ») a l'ordre de grandeur de la cassure de S2 (-0,27 à -0,32 entre
     14 et 18°, sans hélice) ; S2 sourcerait la valeur, avec la réserve du Reynolds et de S4 (pas de cassure à Re de
     vol, autre avion) ; l'effacement par r (breakFade) va contre S2 (rotation plus piqueuse) ;
   - cible : incidence au plus 20-21° puis nez qui baisse (S1 fig. 7), α retombée vers 13-17° manche tenu (S7 fig. 23
     (c)), nez qui tombe d'environ 35° (S8 man. 5) ;
   - direction de 3° à droite non compensée (effets de l'hélice retirés le 22/11/2026) : S4 chiffre sur un autre avion
     de 300 ch un lacet dû au moteur de Cn -0,007 à -0,016 (0 à 24°, T'c 0,30, gouvernes au neutre, fig. 60 p. 157 ;
     ~0 sans puissance, fig. 59 (b) p. 156) et Cn δr -0,0008 à -0,0010 /° sans puissance, -0,0011 à -0,0015 /° à T'c
     0,30 (fig. 57 p. 152-153, α ≤ 16°). Remettre un effet de l'hélice revient sur la décision du 22/11/2026 : **décision
     de Milan**.
6. **Vrillage** : la valeur de 3° de l'approche 2 d'US-156 a maintenant une source (S1, tableau I p. 19, l'avion
   d'essai : calage +1,5° / -1,5°, dièdre 1,73° ; même chose sur la maquette S2, tableau I p. 9), si l'on reprend
   la théorie des bandes ; elle ne règle pas à elle seule le blocage de l'approche 2 (vrille plate insortable).

Ce qui resterait « non relu » après cette démarche : la forme exacte de ClDaStall entre les points de S3 et S5 (aucun
n'est le 172), le souffle sur l'empennage au-delà de 20°, et tout terme dynamique (Cl p, Cn p, Cn r séparés).

## Pistes non abouties

- SAE 871021 (Stough, DiCarlo, Patton, 1987) et SAE 891039 (172 modifié, NTRS 19900027290) : notices sans PDF, textes
  payants (déjà notés dans US-148).
- AIAA 86-9812 (critères de résistance à la vrille, essais du 172 de la NASA), SAE 810599 (analyse des vols décrochés et
  en vrille, peut-être un modèle identifié du 172), AIAA 83-2135 (influence des éléments de l'avion sur les données de
  rotation), AIAA 80-1580 (Chambers) : notices NTRS sans PDF, non lus.
- Mémoire de S. M. Sliwa (George Washington University, 1978, réf. 9 de TP-1927, données de vrille du même programme) :
  non trouvé.
- Fil du forum FlightGear (f=25, t=21664, D. Dubreuil, 2014), seule source citée par les tables de décrochage et de
  vrille de JSBSim c172p : HTTP 403, non consultable.
- NASA CR-3098 (modèle B à aile basse), CR-3101 (modèle A à aile haute, géométrie seule vérifiée), CR-3246 et CR-3248
  (figures non relevées), CR-3099, CR-3170 : pas des 172.
- FASER : balance rotative (NTRS 20160010112) et dérivées de roulis par oscillation (NTRS 20140007351) téléchargées, non
  lues ; Ragheb, Dantsker, Selig, AIAA 2013-2806 (Extra 260, aile basse) : résumé seul.
- NACA TR-519 (Bamber et Zimmerman, balance de vrille d'ailes Clark Y) : non consulté ; TR-379 : fig. 9 à 26 non relevées.
- KU-FRL-407-6 (Renz, Roskam, Université du Kansas, 1981) : traces de vrilles d'un 172, sans coefficient.
- FAA DOT/FAA/TC-16/52 (2017) et TC-18/48 (2019) : titres seuls ; portent sur l'incidence mesurée ou déduite sur un C172
  (CN(α) étalonné), pas sur Cm ni sur les ailerons au-delà du décrochage. DOT/FAA/TC-17/56 : non téléchargé.
- NASA TM-86309 (Riley, aile basse), TP-1043 : non lus.
- Roskam, *Airplane Flight Dynamics* (annexe B, Cessna 182, aile attachée) : copie protégée, non lue. Kimberlin, *Flight
  Testing of Fixed-Wing Aircraft*, ch. 33-34 : table des matières seule. Stinton, Raymer : non accessibles.
- Rapports d'écoles de pilotes d'essai sur le 172 : aucun en accès libre (DTIC ADA622363 refusé, HTTP 403).
- Données Cessna (soufflerie, certification du 172) ; modèle de 172 de Bihrle Applied Research pour l'entraînement au
  décrochage (partie 60) ; GA-USTAR (Cessna 182 au 1/5) ; Harper (Auburn) : rien de public trouvé.
- Aucune maquette en vrille libre du 172 trouvée (la série au 1/11 du NTRS 19770026167 porte sur le modèle A à aile
  basse).
- Fichiers téléchargés pour la lecture, hors du dépôt (dossier temporaire de la session, peut être vidé) :
  `C:/Users/melia/AppData/Local/Temp/claude/s/160059057158/scratchpad/dl/u162/`.
- M. Fouda, *Experimental Investigations of Airplane Stability and Control Characteristics in Stall*, thèse, UC Irvine,
  2022 (https://escholarship.org/uc/item/1k88f97s) : roulis et tangage selon les ailerons et la profondeur de -9 à +62°
  sur cinq formes d'aile en soufflerie ; ailes génériques, pas le 172 ; non lue (trouvée à la vérification).

## Vérification indépendante des citations (20/12/2026)

Chaque valeur chiffrée relue sur le document cité (scans NTRS, rapport EASA, dépôt) : figure ou tableau, page,
conditions. Corrigé dans cette note :
- S1 : masse et centrage de l'avion d'essai 894 kg et 22,7 % c̄ (tableau I p. 19-20), pas « ~905 kg » (masse du F172N
  de S8) ; S1 tableau I donne lui-même le vrillage de 3° et le dièdre de 1,73° (le doute sur « k.7 » est levé : 1,7 sur
  le scan de S2).
- Mise en garde sur la rotation : la vitesse de la vrille est tracée dans S1 (fig. 15 et 22) ; Ωb/2V ≈ 0,35 à 0,4 et
  non 0,6 ; la balance S2 est du bon ordre de grandeur pour la vrille mesurée.
- S3 : l'aile du modèle C a 2,26° de vrillage (tableau I p. 9), pas « sans vrillage » ; roulis des ailerons 30 à 50 %
  de l'aile attachée.
- S5 : ailerons ±22° (pas ±22,5°) ; roulis de 25 à 45° : 0,007 à 0,026 (12 à 50 %, creux vers 30°), pas 0,012 à 0,017.
- S4 : lacet inverse des ailerons ~20 % du roulis (fig. 18 (b)), pas ~10 % ; Cn δr lu sur la fig. 57 p. 152-153 (la
  fig. 59 (b) ne le donne pas) ; lacet dû au moteur -0,007 à -0,016 ; gain de la profondeur dû à la puissance +50 à
  +60 % puis ~+20 % à 20° (fig. 51 p. 145).
- S6 : Cm α plein gaz 22 à 29 % moins stable (calcul), Cm δe ×1,4.
- S9 : Cl p de +0,3 à +1,0 /rad à 20-23° selon le sens de rotation (pas seulement +0,7 à +1,0).
- S2 : Cn β de 30 à 50° (unités précisées) ; S7 : lien avec l'avion de S1 justifié (TP-1927 réf. 7) ; S16 : phrase
  générale, pas une aile haute seule.
Vérifié sans changement : S1 (texte p. 7-8, 10-13, fig. 7, 14, 15, 22), S2 (fig. A1, A2, A3, A7, A8, A21, tableaux I et
II, Re, CL max 0,98), S3 (fig. A13, A14, A19, A20, tableau II), S4 (fig. 44 (a), 50 (a), 52 (a), 56, 60, texte p. 7-9),
S5 (fig. 15 (a), 16, Cn δa), S6 (tableaux IV et X, texte p. 12 et 16), S7 (fig. 23 (c), texte p. 19, centrage), S8
(man. 5 p. 127, annexe 13.9 p. 137 à 142, §8.6.2 p. 72, §6.1.5 p. 26), S9 (tableaux II, IV, V, texte p. 360 et
365-368), S10 (fig. 28, 30, résumé), S11 (fig. 16 à 22), S14 (p. 12-13), S16 (p. 2, p. 15), S18 (autorotation ~1°
au-dessus du zéro d'amortissement ; 3° sous le décrochage pour l'aile effilée 5:1 ; le « ~1° au-dessus du CL max » n'a
pas été retrouvé dans le texte et reste à relire), tables du modèle (`js/data/C172pAero.js`, `js/RigidBodyModel.js`).
Non relu à la vérification : S12, S13, S15, S17, S19, S20 (qualitatifs ou sans valeur citée). Le maximum « +0,024 »
ailerons libres de S9 (lu sur la figure) n'a pas été relu : le tableau IV imprime au plus +0,0166.
