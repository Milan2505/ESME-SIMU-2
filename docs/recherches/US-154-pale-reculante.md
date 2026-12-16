# US-154 : décrochage de pale reculante du R44 sous 2 000 ft, recherche de sources

Recherche du 16/12/2026 (décision de Milan du même jour : recherche de sources la plus poussée possible avant tout code ;
code corrigé seulement si une source chiffrée applicable existe). Aucun fichier du jeu modifié.

## 1. La question

Feuille de route (lot 14, « Écarts restants ») et `docs/lot-14-r44.md` D37 : sur le R44 du jeu, sous 2 000 ft, le
décrochage de pale reculante ne commence que loin au-delà de la Vne de la plaque (+18 à +29 KIAS), alors qu'en altitude
(4 000 à 10 000 ft) il commence ~10 KIAS au-delà (critère du jeu, D10). D37 l'explique ainsi : près du niveau de la mer,
la plaque Vne du POH est plate (130 KIAS, 120 au-delà de 2 200 lb) et serait bornée par autre chose que le décrochage de
pale (structure, commandes, stabilité : non dit, non relu). Une seule borne en (CT/σ, μ) ne peut pas donner « Vne + 10 »
aux deux endroits.

Question posée : existe-t-il une valeur chiffrée (vitesse ou μ d'apparition du décrochage de pale reculante du R44 selon
la masse, l'altitude-densité et le régime, ou un critère CT/σ applicable au R44) qui dise que le modèle est faux sous
2 000 ft ? Et la raison de la Vne basse est-elle écrite quelque part ?

## 2. Ce que le modèle donne (mesuré le 16/12/2026)

Modèle : `js/HeliModel.js`, indicateur `CT/σ + retreatingMu × μ` (0,344), seuil `retreatingLimit` 0,198, profondeur
`retreatingSpan` 0,015 (décrochage plein au seuil + 0,015). Banc existant `diveAt()` de `tests/helpers/r44-perf.js`
(piqué stabilisé, 2 500 ft/min, vitesse tenue au cyclique, décrochage coupé : banc de comparaison `NO_RETREATING_STALL`),
appelé par un script de mesure hors dépôt, vitesses de 5 en 5 KIAS, interpolation de l'indicateur. Mêmes appels que
`node tools/mesure-r44.mjs pale` (relancé : mêmes débuts). Vne du jour : `r44Vne()` de `js/R44Limits.js` (plaque p. 2-9).
« Moitié » : indicateur au seuil + 0,0075 (part décrochée 0,5, vibrations de la cabine 0,25) ; « plein » : seuil + 0,015.

Atmosphère type :

| Masse | Alt.-pression | Vne | Vne / 0,9 | Début | Moitié | Plein |
|---|---|---|---|---|---|---|
| 2 200 lb | 0 ft | 130,0 | 144,4 | 159,0 (+29,0) | 164,4 (+34,4) | 165,3 |
| 2 200 lb | 2 000 ft | 130,0 | 144,4 | 148,4 (+18,4) | 159,0 (+29,0) | 159,8 |
| 2 200 lb | 4 000 ft | 127,2 | 141,3 | 138,9 (+11,8) | 147,5 (+20,4) | 149,4 |
| 2 200 lb | 6 000 ft | 120,4 | 133,8 | 130,4 (+10,0) | 137,8 (+17,3) | 145,1 |
| 2 200 lb | 8 000 ft | 112,4 | 124,9 | 121,6 (+9,2) | 129,0 (+16,6) | 136,2 |
| 2 200 lb | 10 000 ft | 103,4 | 114,9 | 112,4 (+9,0) | 120,0 (+16,6) | 127,2 |
| 2 500 lb | 0 ft | 120,0 | 133,3 | 146,8 (+26,8) | 156,0 (+36,0) | 165,4 |
| 2 500 lb | 2 000 ft | 120,0 | 133,3 | 137,7 (+17,7) | 145,7 (+25,7) | 154,7 |
| 2 500 lb | 4 000 ft | 117,2 | 130,2 | 128,6 (+11,4) | 136,5 (+19,3) | 144,2 |
| 2 500 lb | 6 000 ft | 110,4 | 122,7 | 119,1 (+8,7) | 127,1 (+16,7) | 134,8 |
| 2 500 lb | 8 000 ft | 102,4 | 113,8 | 109,5 (+7,1) | 117,4 (+15,0) | 125,2 |
| 2 500 lb | 10 000 ft | 93,4 | 103,8 | 103,7 (+10,3) | 107,5 (+14,1) | 115,0 |

Jours chaud et froid près du sol :

| Masse | Condition (alt.-densité) | Vne | Vne / 0,9 | Début | Moitié |
|---|---|---|---|---|---|
| 2 200 lb | 0 ft, +40 °C (2 816 ft) | 130,0 | 144,4 | 144,3 (+14,3) | 154,1 (+24,1) |
| 2 200 lb | 2 000 ft, +30 °C (4 161 ft) | 127,0 | 141,1 | 138,3 (+11,3) | 146,7 (+19,7) |
| 2 500 lb | 0 ft, +40 °C (2 816 ft) | 120,0 | 133,3 | 134,0 (+14,0) | 141,9 (+21,9) |
| 2 500 lb | 2 000 ft, +30 °C (4 161 ft) | 117,0 | 130,0 | 127,8 (+10,8) | 135,7 (+18,7) |
| 2 200 lb | 0 ft, -30 °C | 130,0 | 144,4 | 176,9 (+46,9) | au-delà de 180 |
| 2 500 lb | 0 ft, -30 °C | 120,0 | 133,3 | au-delà de 170 | |

Les tests `perf-r44` du décrochage de pale reculante sont verts (début entre Vne + 5 et Vne + 15 de 4 000 à 10 000 ft ;
plus de 15 au niveau de la mer ; rien à la Vne de la plaque à 0, 4 000 et 8 000 ft).

## 3. Sources consultées

Marques de lecture : celles de `docs/lot-14-sources.md` (§ 0). « Relu » : texte du document lui-même extrait et lu le
16/12/2026 ; « cité » : seulement vu dans un résumé de moteur de recherche ou chez un tiers.

### Robinson, approuvé FAA

1. **POH R44 II (RTR 462), section 2, p. 2-1** (FAA 21 fév. 2014,
   `robinsonstrapistorprod.blob.core.windows.net/uploads/assets/r44ii_poh_2_4c17ab4577.pdf`), **relu** : « NEVER-EXCEED
   AIRSPEED (Vne) : 2200 lb (998 kg) TOGW and below 130 KIAS ; Over 2200 lb TOGW 120 KIAS ; Autorotation 100 KIAS ; For
   Vne reductions with altitude and temperature, see placard on page 2-9 » ; « 100 KIAS maximum at power above MCP » ;
   « 100 KIAS maximum with any combination of cabin doors removed ». **Aucune raison donnée, aucun mot sur le
   décrochage de pale.**
2. **POH R44 II, p. 2-9** (FAA 3 oct. 2002) : plaque Vne **relue au lot 14 sur la page rendue** (`docs/lot-14-sources.md`
   § 2 ; reprise dans `VNE_PLATE`) ; le texte extrait ce jour ne contient pas la plaque (image). Analyse au § 4.
3. **POH R44 II, section 4**, **relu** : p. 4-1 (FAA 7 mai 2018) « Maximum Cruise 110 KIAS* (Do not exceed except in
   smooth air, and then only with caution) », « * Certain conditions may require lower airspeed. See Vne placard in
   Section 2 » ; p. 4-10 et p. 4-13 (FAA 7 mai 2019) : « Maximum recommended cruise speed is 110 KIAS », « … 110 KIAS
   except in smooth air ». Aucun chiffre de décrochage.
4. **POH R44 II, section 10** (révisée 21 oct. 2016, notices de sécurité ;
   `…/r44ii_poh_10_96d86283bf.pdf`), **relu** :
   - **SN-24** « Low RPM rotor stall can be fatal » (sept. 1986, rév. juin 1994) : « retreating tip stall which occurs
     only at high forward speeds when stall occurs over a small portion of the retreating blade tip. Retreating tip stall
     causes vibration and control problems, but the rotor is still very capable of providing sufficient lift » ; **aucune
     vitesse** ;
   - **SN-37** « Exceeding approved limitations can be fatal » (déc. 2001) : fatigue des pièces ; « Always operate the
     aircraft well below its approved Vne […], especially in turbulent wind conditions » ; « The most damaging conditions
     occur when flying or maneuvering at high airspeeds combined with high power settings » : Robinson présente la limite
     de vitesse comme une limite de **fatigue des pièces** (structure), sans chiffre ;
   - **SN-32** « High winds or turbulence » : 60-70 kt en turbulence (mast bumping) ;
   - p. 10-1, conseil 6 : « Avoid abrupt control inputs or accelerated maneuvers, particularly at high speed. These produce
     high fatigue loads ».
   Aucune autre mention du décrochage de pale reculante dans la section 10 (recherche « retreating », « tip stall »,
   « Vne », « airspeed »).
5. **POH R44 Cadet, section 1 p. 1-4 et section 2 p. 2-1, 2-9** (FAA 29 avr. 2016,
   `…/r44_cadet_poh_1_3f397d7569.pdf`, `…/r44_cadet_poh_2_06815f4dbd.pdf`), **relu** (plaque en texte dans ce PDF) :
   **même rotor** que le R44 II (33 ft, corde 10,0 / 10,6 in, vrillage -6°, 705 ft/s à 102 %) ; masse maxi **2 200 lb** ;
   moteur 185 BHP continus / 210 BHP 5 min ; Vne « Power On 120 KIAS » ; **la plaque du Cadet est celle du R44 II moins
   10 KIAS, case par case** (8 000 ft : 116 112 107 102 97 91 86 81 ; 10 000 ft : 107 102 96 91 85 80 75 ; 12 000 ft :
   97 91 85 79 ; 14 000 ft : 85 79 ; lignes 2 000 à 6 000 ft lisibles en partie, mêmes écarts) ; autorotation : -20 KIAS.
   À 2 200 lb, même rotor, même charge des pales, le Cadet a 10 KIAS de moins que le R44 II : **l'échelon de 10 KIAS
   n'est pas dicté par la seule charge des pales**. Raison non dite.
6. **POH R44 (Raven I), section 2** (FAA 21 oct. 2016, `…/r44_poh_2_0ef0d9066e.pdf`), **relu** pour p. 2-1 (130 / 120 /
   100 KIAS, mêmes renvois) ; plaque p. 2-9 en image vectorielle, **non lue** (pas de rendu de page sur ce poste).
7. **POH R22 et R66, p. 2-1** (`…/r22_poh_2_a730a7b2f8.pdf`, `…/r66_poh_2_73d3038e17.pdf`), **relus** pour comparaison :
   R22 « Up to 3000 feet density altitude: 102 KIAS ; above, see placards » (plaque explicitement plate en
   altitude-densité jusqu'à 3 000 ft) ; R66 « 2200 lb TOGW or above 130 KIAS ; below 2200 lb 140 KIAS ». Rien sur la
   cause.

### Certification

8. **EASA TCDS IM.R.121, R44**, issue 07 du 8 janv. 2025 (`easa.europa.eu/en/downloads/7929/en`), **relu** : base de
   certification du R44 II (TC FAA H11NM du 3 oct. 2002) : « 14 CFR Part 27, dated 1 February 1965, including Amdts. 27-1
   through 27-24 » (+ points particuliers) ; « Air Speed Limitations » : 130 KIAS sous 998 kg, 120 de 998 à 1 134 kg,
   100 moteur coupé ; « MSL VNE values shown above. For reduction of VNE with altitude and temperature, see R44 II
   Rotorcraft Flight Manual » ; 100 KIAS au-dessus de la MCP et portes enlevées. Aucune raison.
9. **14 CFR 27.1505 « Never-exceed speed »** (eCFR, texte en vigueur, historique « Amdt. 27-2, 1968 ; 27-14, 1978 ;
   27-21, 1984 » : dans la base 27-1 à 27-24 du R44), **relu** : « (a) The never-exceed speed, VNE, must be established so
   that it is […] (2) Not more than the lesser of— (i) 0.9 times the maximum forward speeds established under § 27.309;
   (ii) 0.9 times the maximum speed shown under §§ 27.251 and 27.629; or (iii) 0.9 times the maximum speed substantiated
   for advancing blade tip mach number effects. (b) VNE may vary with altitude, r.p.m., temperature, and weight, if— (1)
   No more than two of these variables […] are used at one time ». **§ 27.251 « Vibration »** : « Each part of the
   rotorcraft must be free from excessive vibration under each appropriate speed and power condition ». **§ 27.309
   « Design limitations »** (c) : « The maximum forward speeds for each main rotor r.p.m. ». **Seule relation chiffrée
   trouvée qui s'applique au R44** : la Vne est au plus 0,9 fois la vitesse montrée sans vibration excessive (le
   décrochage de pale reculante se signale par la vibration, HFH p. 11-10), 0,9 fois la vitesse maxi de calcul de la
   structure, 0,9 fois la vitesse de la limite de Mach en bout de pale avançante. Donc à 2 200 lb, au niveau de la mer,
   Robinson a montré **au moins 144 KCAS environ** (130 / 0,9) sans vibration excessive. C'est une borne basse, pas une
   vitesse de décrochage : la règle ne dit pas laquelle des trois limites fixe chaque case de la plaque.
10. **POH R44 II p. 5-2**, étalonnage de l'anémomètre, **abaque relu au lot 14** : KCAS ≈ KIAS à ±2 kt de 20 à 140 KIAS
    (140 KIAS -> ~136 KCAS). La règle est en CAS ; l'écart (~2-4 kt vers 130-145) ne change aucune conclusion.

### FAA, références générales

11. **FAA Helicopter Flying Handbook** FAA-H-8083-21B (2019 ; `faa.gov/…/helicopter_flying_handbook/hfh_ch11.pdf`,
    `hfh_ch02.pdf`), **relu** : p. 11-10 « Retreating blade stall is **a factor** in limiting a helicopter's never-exceed
    speed » ; vibration basse fréquence, nez qui monte, roulis du côté de la pale reculante ; « High weight, low rotor rpm,
    high density altitude, turbulence and/or steep, abrupt turns » ; « Most manufacturers publish charts and graphs
    showing a VNE decrease with altitude » ; p. 2-20 « Pilots can avoid retreating blade stall by not exceeding the
    never-exceed speed ». **Aucun chiffre** ; « a factor » : pas le seul.
12. **FAA Rotorcraft Flying Handbook** FAA-H-8083-21 (2000) : extrait déposé au dossier NTSB (p. 11-7), **cité** ;
    remplacé par le HFH (source 11).
13. **FAA P-8740** : aucune brochure de la série sur le décrochage de pale reculante ou le R44 trouvée (recherche
    « P-8740 helicopter retreating blade stall »).

### Robinson, formation (non approuvé)

14. **R44 Flight Training Guide**, chapitre 4 (manœuvres R44), juin 2016, **relu** sur la copie d'une école
    (`docs.wixstatic.com/ugd/358d22_f09b9be70cf74554a9daf9b245ad7cdc.pdf` ; les adresses de Robinson
    `shop.robinsonheli.com/wp-content/uploads/2020/10/ftg_*.pdf` rendent une page HTML ce jour) : ni « retreating », ni
    « Vne », ni « tip stall ». Chapitre 6 (Flight Review Guide) **non obtenu** (mêmes adresses mortes).

### Enquêtes d'accidents et essais

15. **AAIB Bulletin 5/2005, G-OUEL** (R44 Raven I, 30 juil. 2003 ;
    `assets.publishing.service.gov.uk/media/54230420ed915d1371000c93/G-OUEL_5-05.pdf`), **relu** : angle de décrochage
    des pales « around 15° for the R44 » ; essais en vol Robinson / FAA (SFAR 73) : inversion d'inclinaison 45° à 45° « at
    117 kt with maximum continuous power », battement maxi 7,2° ; « the rotor system would not stall, exceed teeter limits
    or contact the airframe when the helicopter was flown within its approved limitations » ; ancienne recommandation du
    POH « less than 0.9 VNE [117 kt] ». **Aucune vitesse de décrochage de pale reculante.**
16. **Flight International, « Flight test: Robinson R-44 : Raven reborn »**, Peter Gray, 20 sept. 2005, **relu** : 946 kg,
    29 °C, altitude-densité 2 000 ft ; « A slight dive brought us to the never exceed speed (VNE) of 130kt » ; « remarkably
    smooth, even at speed », maniement « crisp and benign, even during turns ». Rien à la Vne à DA 2 000 ft (modèle : début
    à ~148 KIAS) ; **aucun essai au-delà de la Vne**.
17. **NTSB SIR-96/03** « Robinson Helicopter Company R22 loss of main rotor control accidents » (1996, étendu au R44),
    **cité** : décrochage des pales et chute de régime après grands gestes ; aucun chiffre de vitesse vu.
18. **TAIC (Nouvelle-Zélande) AO-2014-006 (ZK-HBQ) et AO-2015-002** : mast bumping en vol, **cités** ; pas de décrochage
    de pale reculante chiffré dans les extraits.
19. **ATSB** (recherche « R44 retreating blade stall ») : aucun rapport de R44 trouvé ; le cas de décrochage de pale
    reculante de l'ATSB rapporté par la Flight Safety Foundation (« Out of the Loop », **relu**) est un **MBB-BK117**
    (15 fév. 2013), sans chiffre de vitesse.
20. **PPRuNe, Rotorheads** (« VNE of light helicopter, altitude reduction », « Maximum speed », « Certification of Robinson
    Helicopters (incl post by Frank Robinson) ») : pages bloquées (Cloudflare), **citées** par le moteur de recherche
    seulement (« stall is often not significant until 150-160 knots », appareil et conditions non dits). Non retenu.

### Aérodynamique du rotor

21. **McHugh, « What are the lift and propulsive force limits at high speed for the conventional rotor? »** (34e forum AHS,
    1978), vu par **van der Wall, Aerospace 2024, 11(5), 357** (figure 1, **relu** : courbe tracée, valeurs non lisibles
    en texte) et **Yeo, « Calculation of rotor performance and loads under stalled conditions »** (NASA Ames, 2003 ;
    `ntrs.nasa.gov/api/citations/20030068988`, **relu** en partie) : limite de portance d'un rotor de CH-47B/C au 1/10,
    profil V23010-1.58, qui baisse avec μ. **Rotor et profil différents du R44.**
22. **Leishman (Principles of Helicopter Aerodynamics), Prouty, Johnson (Rotorcraft Aeromechanics)** : ouvrages non
    libres, **non consultés** ; leurs limites CT/σ(μ) sont génériques et demandent le profil des pales, que Robinson ne
    publie pas (manuel d'entretien non public, `docs/lot-14-sources.md` § « non relus » ; aucun profil trouvé en recherche).

### Cherché sans résultat

- Vitesse ou μ d'apparition du décrochage de pale reculante du R44 (Robinson, FAA, EASA, enquêtes, études) : aucune.
- Raison écrite de la Vne de 130 / 120 KIAS au niveau de la mer (structure, bruit, commandes, mast bumping) : aucune ; seule
  la SN-37 relie la vitesse à la fatigue des pièces, sans chiffre. Le bruit n'est pas en cause : la VH de la norme
  bruit (p. 5-7) est de 108 KTAS, sous la Vne.
- Étude de simulation ou d'essais du R44 au-delà de la Vne : aucune.

## 4. Analyse (déduite des sources relues, pas une source)

**La plaque p. 2-9 est une seule droite en altitude-densité, plafonnée à 130 KIAS.** Chaque case convertie en
altitude-densité (atmosphère type du jeu, `js/Atmosphere.js`) :

- les 33 cases sous 130 KIAS suivent **Vne = 146,1 - 4,33 × DA / 1 000 ft** à 1,5 KIAS près au plus ;
- les cases à 130 KIAS vont jusqu'à DA 3 148 ft (4 000 ft, 0 °C) ; la plus basse sous 130 est à DA 4 161 ft (2 000 ft,
  30 °C : 127) ; la droite rejoint 130 KIAS à DA ~3 700 ft ;
- au-delà de 2 200 lb, la même droite moins 10 KIAS (136,1 à DA 0), plafonnée à 120.

Lecture : au-dessus de DA ~3 700 ft, la Vne suit une seule loi en altitude-densité (ce que fait la charge des pales) ; en
dessous, un **plafond constant** la remplace. Ce plafond n'est pas la limite de Mach en bout de pale : 705 ft/s à 102 %
(p. 1-4) plus 130 KIAS (~127 KTAS, p. 5-2) donnent Mach 0,82 à 15 °C, 0,88 à -30 °C et 0,80 à +40 °C, alors que la plaque
reste à 130 de -30 à +40 °C au niveau de la mer. Il reste les deux autres bornes de 27.1505 (structure, § 27.309 ;
vibration montrée, § 27.251), et la SN-37 penche pour la structure (fatigue). La source ne tranche pas.

**Le modèle prolonge cette droite.** Écart « début du décrochage du modèle - droite de la plaque » (même calcul, plafond
ôté) : +8,0 à +10,8 KIAS de 4 000 à 10 000 ft (zone où la plaque est la droite) ; **+10,7 à +12,9 à DA 0**, **+10,2 à
+11,0 à DA 2 000**, +10,1 à +10,3 à 0 ft / +40 °C. Le modèle place donc le décrochage, près du sol, à ~10-13 KIAS au-delà
de la droite prolongée, la même marge qu'en altitude : les +18 à +29 KIAS au-delà de la Vne viennent du plafond de 130 /
120 KIAS, pas d'un défaut du modèle. C'est ce que dit D37, ici chiffré.

**Borne de 27.1505.** En atmosphère type, à 0 et 2 000 ft, le début du modèle (137,7 à 159,0) est au-delà de Vne / 0,9
(133,3 et 144,4). Par jour chaud au niveau de la mer (+40 °C), il est au ras (144,3 contre 144,4 à 2 200 lb ; 134,0
contre 133,3 à 2 500 lb). Là où la plaque suit la droite (2 000 ft / +30 °C, 4 000 à 10 000 ft), il vient avant
Vne / 0,9 (critère du jeu : Vne + 5 à + 15), ce que la règle permet : elle parle de vibration *excessive*. Partout, le
décrochage à moitié installé est au-delà de Vne / 0,9 (de +3,6 à +22,7 KIAS). Le modèle ne contredit pas la règle.

## 5. Conclusion

**Aucune valeur chiffrée applicable n'existe pour corriger le jeu.** Aucune source (Robinson approuvé ou non, FAA, EASA,
enquêtes, essais publiés, études) ne donne la vitesse, le μ ou un critère CT/σ d'apparition du décrochage de pale
reculante du R44, ni la raison de la Vne plate près du sol. Les seuls éléments chiffrés trouvés sont :

- 14 CFR 27.1505(a)(2) : Vne ≤ 0,9 × vitesse montrée sans vibration excessive, donc pas de vibration excessive avant
  ~Vne / 0,9 : le modèle la respecte (§ 4) ;
- la plaque p. 2-9 (déjà utilisée par D37) : sa forme (droite en altitude-densité plafonnée, échelon de 10 KIAS repris tel
  quel pour le Cadet de 2 200 lb au même rotor) confirme que, sous DA ~3 700 ft, la Vne n'est pas bornée par le
  décrochage de pale ; le modèle prolonge la droite avec la même marge (~10-13 KIAS) ;
- Flight International 2005 : rien de notable à 130 KIAS, DA 2 000 ft, 946 kg (modèle : début à ~148).

Rien n'est donc corrigé (précision de Milan du 16/12/2026 : sans source chiffrée applicable, ne toucher à rien). D37 reste
valable ; l'écart de la feuille de route n'est pas un défaut du modèle.

## 6. À décider par Milan

- **A. Clore le point** : écart de la feuille de route remplacé par « recherché (US-154), aucune source chiffrée ; le
  modèle prolonge la droite de la plaque p. 2-9 en altitude-densité (marge ~10-13 KIAS, la même qu'en altitude) et
  respecte 14 CFR 27.1505 ».
- **B. Ajouter un test de constat** (non-régression ; « vibration excessive » = décrochage à moitié installé : lecture
  du jeu, non relue), vert aujourd'hui sans toucher au modèle :

  ```gherkin
  Fonctionnalité : décrochage de pale reculante du R44 près du sol
    Scénario : pas de vibration excessive avant Vne / 0,9 (14 CFR 27.1505(a)(2)(ii), § 27.251, base de certification du R44)
      Étant donné le R44 à 2 200 lb puis à 2 500 lb, en atmosphère type, à 0 puis à 2 000 ft (banc diveAt de tests/helpers/r44-perf.js)
      Et la Vne du jour de la plaque du POH R44 II p. 2-9
      Quand le piqué stabilisé est tenu à Vne / 0,9
      Alors la part décrochée de la pale reculante reste sous 0,5

    Scénario : marge du début au-delà de la droite de la plaque prolongée
      Étant donné le R44 à 2 200 lb puis à 2 500 lb, en atmosphère type, à 0 et 2 000 ft
      Et la droite de la plaque p. 2-9 en altitude-densité, 146,1 - 4,33 × DA / 1 000 KIAS (-10 au-delà de 2 200 lb ; déduite, non publiée)
      Quand la vitesse de début du décrochage de pale reculante est cherchée
      Alors elle est entre la droite + 5 et la droite + 15 KIAS (même critère du jeu qu'entre 4 000 et 10 000 ft, D10)
  ```

  Mesures actuelles : part décrochée à Vne / 0,9 nulle à 0 et 2 000 ft (début au-delà) ; début - droite : +12,9 / +11,0
  (2 200 lb) et +10,7 / +10,2 (2 500 lb).
- **C. Faire commencer le décrochage à Vne + 10 près du sol aussi** : sans source (la plaque dit le contraire, § 4), et
  impossible avec une seule borne en (CT/σ, μ) sans casser le calage de 4 000 à 10 000 ft (D37). Non recommandé.

## 7. Décision

**Option B, relue par Milan le 16/12/2026** : tests de constat ajoutés dans `tests/perf-r44.test.js`, modèle inchangé
(verts dès l'écriture, sans toucher au jeu) :

1. « US-154 : pas de décrochage de pale reculante à moitié installé à Vne / 0,9 » (14 CFR 27.1505(a)(2), relu ; lire
   « vibration excessive » comme « décrochage à moitié installé » est un choix du jeu, non relu), à 0 et 2 000 ft, 2 200 et
   2 500 lb, piqué stabilisé `diveAt` tenu à Vne / 0,9 : part décrochée maxi sous 0,5. Mesuré : part décrochée **0** dans
   les quatre cas (indicateur 0,186 à 0,195, seuil 0,198, moitié 0,2055) ; le décrochage à moitié installé vient à 164,4 /
   159,0 KIAS (2 200 lb, 0 / 2 000 ft) et 156,0 / 145,7 (2 500 lb), soit **+12,4 KIAS au moins** au-delà de Vne / 0,9
   (2 500 lb, 2 000 ft) ; le début lui-même est au-delà de Vne / 0,9 de 4,0 KIAS au moins (2 000 ft).
2. « US-154 : début du décrochage de pale reculante entre la droite de Vne prolongée + 5 et + 15 KIAS » (POH R44 II
   p. 2-9, droite 146,1 - 4,33 KIAS par 1 000 ft d'altitude-densité, -10 au-delà de 2 200 lb ; déduite, non publiée), à
   2 200 et 2 500 lb, 0 à 10 000 ft en atmosphère type (`retreatingOnset`) :

   | Masse | 0 ft | 2 000 ft | 4 000 ft | 6 000 ft | 8 000 ft | 10 000 ft |
   |---|---|---|---|---|---|---|
   | 2 200 lb (droite / début / écart) | 146,1 / 159,0 / +12,9 | 137,4 / 148,4 / +11,0 | 128,8 / 138,9 / +10,2 | 120,1 / 130,4 / +10,3 | 111,5 / 121,6 / +10,1 | 102,8 / 112,4 / +9,6 |
   | 2 500 lb (droite / début / écart) | 136,1 / 146,8 / +10,7 | 127,4 / 137,7 / +10,2 | 118,8 / 128,6 / +9,8 | 110,1 / 119,1 / +9,0 | 101,5 / 109,5 / +8,0 | 92,8 / 103,7 / +10,9 |

   **Plus petite marge : 2,1 KIAS** sous la borne haute (2 200 lb, 0 ft : +12,9 pour +15) ; 3,0 KIAS au-dessus de la
   borne basse (2 500 lb, 8 000 ft : +8,0 pour +5).

Feuille de route et backlog non modifiés (US-001 les reprend).
