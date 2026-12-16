# US-151 : VH et plafond HOGE du R44, recherche de sources

Recherche du 16/12/2026 (décision de Milan du même jour : d'abord les sources ; correction seulement sur une source
chiffrée applicable). Point de la feuille de route (`docs/feuille-de-route.md`, R44 : « VH 106 KTAS contre 108 (D34) ;
HOGE 4 805 ft contre ~4 400 (dans la tolérance) ») ; décisions D4, D5, D34 de `docs/lot-14-r44.md`.

## 1. La question

1. La VH du jeu (106,2 KTAS au banc `vhAt` : 2 500 lb, niveau de la mer, **atmosphère type 15 °C**, puissance maxi
   continue) est-elle fausse face aux 108 KTAS de la p. 5-7 du POH R44 II ? D34 la laissait là parce que la traînée du
   fuselage, seule commande de la VH, est bornée par la finesse du plané maxi (p. 3-3).
2. Le plafond HOGE du jeu (4 805 ft au bilan de puissance `hoverCeiling`, 2 500 lb, jour standard) est-il faux face aux
   ~4 400 ft de l'abaque p. 5-5 ? Le test `perf-r44` le juge à 4 400 ±700 (D4 : lecture ±300 + marge de modèle).
3. Existe-t-il une source chiffrée plus précise ou d'autres conditions (masse, altitude-densité, température,
   puissance) qui permettent de trancher ?

## 2. Sources consultées

Marques : **relu** = lu dans le document lui-même ce jour ; **tiers** = vu seulement à travers un moteur de recherche
ou une copie non officielle ; **non lu** = cherché, pas obtenu.

| Source | Où | Ce qu'elle chiffre | Lecture |
|---|---|---|---|
| POH R44 II (RTR 462), section 5, p. 5-7 « Noise characteristics » (FAA 26 janv. 2024) | robinsonstrapistorprod.blob.core.windows.net/uploads/assets/r44ii_poh_5_51ab31a1ff.pdf | **VH 109 KTAS** (stabilisateur ancien) et **108 KTAS** (récent), **2 500 lb**, IO-540-AE1A5 ; niveaux « comply with **14 CFR Part 36, Appendix J** » ; température, altitude et puissance **non écrites sur la page** | relu (texte extrait) |
| **14 CFR Part 36, Appendix J, § J36.3** | law.cornell.edu/cfr/text/14/appendix-J_to_part_36 | (a) conditions de référence : **pression du niveau de la mer 2 116 lb/ft², 25 °C (77 °F)**, 70 % d'humidité, vent nul ; (c)(1) **VH = vitesse en palier obtenue avec la puissance moteur minimale de spécification correspondant à la puissance maxi continue, à 1 013,25 hPa et 25 °C, à la masse maxi certifiée** ; valeur à porter au manuel de vol | relu (page de la réglementation) |
| EASA TCDSN EASA.IM.R.121, issue 7 (28 avr. 2025), fiches de bruit | easa.europa.eu/en/downloads/7977/en | R44 II, IO-540-AE1A5 : **1 134 kg**, survol SEL **80,9** (D124, D429) et **79,3** dB(A) (D520, stabilisateur symétrique F050-2) : mêmes niveaux que la p. 5-7 ; base : ICAO Annexe 16, vol. I, **chapitre 11** (11.4.1) ; **pas de VH** | relu |
| POH R44 II, section 5, p. 5-5 « OGE hover ceiling vs. gross weight » (FAA 3 oct. 2002) | même PDF | abaque : HOGE, **puissance de décollage ou pleins gaz, vent nul**, altitude-pression selon la masse (1 700-2 500 lb) et l'OAT (-30 à +40 °C), courbe « standard day » en tirets | relu sur l'image numérisée (JBIG2 décodé à la résolution native 1 654 × 2 553, agrandi ×5-6) ; lecture ci-dessous |
| POH R44 II, p. 5-4 (IGE), p. 5-1 (FAA 17 nov. 2021) | même PDF | HIGE 2 ft, pleins gaz ; données « obtained under ideal conditions » | relu (p. 5-4 revue en image) |
| POH R44 II, section 1, p. 1-5, p. 1-6 (rév. 21 oct. 2016) | …/r44ii_poh_1_b4fce9d9be.pdf | MCP **205 BHP**, TOP **245 BHP** (5 min) à 2 718 tr/min ; « Vh : stabilized level-flight speed at maximum continuous power » ; **aucun chiffre de VH** | relu |
| POH R44 II, section 2, p. 2-1 (FAA 21 fév. 2014) | …/r44ii_poh_2_4c17ab4577.pdf | Vne 130 / 120 KIAS (au-delà de 2 200 lb), 100 KIAS au-dessus de la MCP ; **pas de VH ni de plafond** | relu |
| POH R44 (Raven I, O-540-F1B5), section 5, p. 5-7 (FAA 26 janv. 2024) ; section 1 | …/r44_poh_5_3ca215b50a.pdf, …/r44_poh_1_cf172d7bf5.pdf | **VH 108 / 107 KTAS à 2 400 lb** (même cellule, autre moteur : MCP **205 BHP** aussi, TOP 225) ; « 14 CFR 36 app. J et ICAO Annexe 16 ch. 11 » | relu ; **recoupement seulement** (autre variante) |
| EASA TCDS EASA.IM.R.121, issue 07 (8 janv. 2025) | easa.europa.eu/en/downloads/7929/en | R44 II : Vne, régimes, MCP / TOP, masse ; renvoie au TC FAA **H11NM** et à la TCDSN ; **ni VH ni plafond** | relu |
| FAA TCDS H11NM | drs.faa.gov (page dynamique, non téléchargée) ; révision 10 du 6 oct. 2020 citée par le rapport d'acceptation de type néo-zélandais | une fiche de certificat de type ne donne ni VH ni plafond (l'EASA, qui la reprend, n'en donne pas) | **non lu** (tiers) |
| Brochure Robinson R44, mars 2025 (copie d'un distributeur) | sloanehelicopters.com/_/uploads/r44_brochure_march_2025.pdf | Raven II : **HOGE 4 500 ft à 2 500 lb**, **7 500 ft à 2 300 lb** ; HIGE 8 950 ft à 2 500 lb ; « cruise speed **up to 109 kts** » à la masse maxi (puissance, altitude, température non dites) | relu (éditeur, **non approuvé**) |
| Brochure Robinson R44 2024 | shop.robinsonheli.com/wp-content/uploads/2024/03/r44-brochure-2024-website-layout.pdf | même tableau d'après le moteur de recherche | **non lu** (404 ce jour) |
| Site Robinson, « R44 Raven II & Clipper II » | robinsonheli.com/helicopters/r44-raven-ii-clipper-ii | HOGE 7 500 ft à 2 300 lb ; croisière jusqu'à 109 kt (déjà au lot 14, `docs/lot-14-sources.md` § 11) | tiers (extrait du moteur de recherche) |
| *Flight International*, « Flight test: Robinson R-44 Raven – reborn », 20 sept. 2005 (Peter Gray) | flightglobal.com/flight-test-robinson-r-44-raven-reborn/62730.article | **946 kg**, **29 °C**, altitude-densité ~2 000 ft, palier à 1 000 ft, **puissance maxi continue : 117 KIAS = 120 KTAS** ; croisière 105-110 kt ; « 117 kt TAS – the brochure figure – at maximum weight » (dit par le pilote de Robinson) | relu (article ; anémomètre non étalonné, un seul vol, état de l'appareil inconnu) |
| FAA *Helicopter Flying Handbook* FAA-H-8083-21B, ch. 7 « Helicopter Performance » | faa.gov, …/helicopter_flying_handbook/hfh_ch07.pdf | fig. 7-1 : diagramme hauteur-vitesse « sample » du R44 II (celui de la p. 5-6) ; fig. 7-4 / 7-5 : abaques HIGE / HOGE d'exemple, **pas du R44** ; **aucune VH** | relu (texte extrait) ; ch. 2 et 11 relus au lot 14, sans chiffre de VH ni de plafond |
| AOPA Aircraft Guide, *Plane & Pilot* 2008 | aopa.org, planeandpilotmag.com | « 109 KTAS à 75 % » (AOPA), « 113 kt à 75 % » (P&P 2008) : croisière à 75 %, pas la VH | tiers (extraits du moteur de recherche) |
| *Pilot*, *Rotor & Wing* | recherche | aucun essai du R44 II chiffré trouvé | non trouvé |
| ICAO Annexe 16, vol. I, ch. 11 | — | conditions de référence (citées par la TCDSN et le POH du Raven I) | **non lu** (14 CFR 36 app. J relu à la place, même usage) |

### Lecture de l'abaque p. 5-5 (refaite ce jour)

Repères de l'image : 0 ft à y = 2 158 px, 14 000 ft à 533 px (116,1 px pour 1 000 ft) ; 2 300 / 2 400 / 2 500 lb à
x = 1 094 / 1 210 / 1 327 px. Les courbes plongent juste avant 2 500 lb (coudes entre ~2 420 et ~2 480 lb) : sur ce
dernier tronçon, **10 lb valent 100 à 150 ft**.

| Masse | Courbe | Lecture du lot 14 | Lecture de ce jour |
|---|---|---|---|
| 2 500 lb | jour standard (tirets) | ~4 300-4 600 ft | **~4 450 ft ±150** (tiret qui rejoint le bord 2 500 lb) |
| 2 500 lb | 0 °C | ~4 850 | ~4 900 |
| 2 400 lb | jour standard | — | ~6 200 ±200 |
| 2 300 lb | jour standard | — | **~7 450 ±150** (tirets confondus avec la courbe 0 °C : l'atmosphère type vaut 0,2 °C à 7 450 ft, cohérent) |

Recoupements de l'éditeur (non approuvés) : 4 500 ft à 2 500 lb, 7 500 ft à 2 300 lb.

## 3. Ce que dit la p. 5-7, une fois sa base lue

La p. 5-7 n'est pas une page de performances : c'est la page du bruit, dont les chiffres viennent des essais de
certification (« FAA-approved data from actual noise tests », 14 CFR 36 app. J). La VH qu'elle donne est **la VH de la
réglementation du bruit** : § J36.3(c)(1), niveau de la mer, **25 °C**, puissance maxi continue (la puissance minimale
de spécification du moteur), masse maxi certifiée (2 500 lb, écrite sur la page). La TCDSN EASA confirme la masse
(1 134 kg), la base (chapitre 11) et les niveaux de bruit de la page.

D5 (« conditions de la mesure de bruit non dites : niveau de la mer, **atmosphère type** ») avait pris 15 °C. Les
conditions sont dites par la réglementation citée sur la page : **25 °C, soit ISA + 10**.

## 4. Écarts mesurés sur le modèle (banc existant, sans navigateur)

Copie `chantier/US-151-vh-hoge` (main 782c43d), `tests/helpers/r44-perf.js` sans changement : `vhAt` / `maxPowerClimb`
(puissance maxi continue = MAP de la plaque p. 2-9 à l'altitude et à la température du banc), `bench({ deltaT })` pour la
température, `hoverCeiling` / `availablePower` / `hoverPower` (bilan de puissance, D32). Scripts jetables hors du dépôt.

### VH

| Conditions | Source | Source dit | Jeu | Écart |
|---|---|---|---|---|
| 2 500 lb, niveau de la mer, 15 °C (D5, test actuel) | p. 5-7 lue avec D5 | 108 KTAS | 106,2 KTAS (104,9 KIAS) | -1,8 kt |
| **2 500 lb, niveau de la mer, 25 °C (14 CFR 36 app. J)** | **p. 5-7 + § J36.3** | **108 KTAS** | **107,7 KTAS (104,6 KIAS)** | **-0,3 kt** |
| 2 400 lb, niveau de la mer, 25 °C | POH R44 (Raven I) p. 5-7, autre moteur, même MCP | 107-108 KTAS | 108,3 KTAS | +0,3 à +1,3 kt |
| 946 kg, 1 000 ft, 29 °C, MCP | *Flight International* 2005 | 117 KIAS / 120 KTAS | 106,0 KIAS / 112,3 KTAS | -11 KIAS / -7,7 KTAS |
| 2 500 lb, 1 000 ft, 29 °C, MCP | « 117 kt TAS à la masse maxi » (brochure de 2005, citée dans l'article) | 117 KTAS | 109,8 KTAS | -7 kt |

Au palier de 105 KIAS à 25 °C : MAP 23,00 inHg = plaque p. 2-9, rotor 101,3 %, puissance à l'arbre du rotor 190 ch
(205 ch au moteur, test « MAP du jeu à 205 ch » vert de -10 à +30 °C).

### HOGE (2 500 lb sauf mention, 400 ft de patins, bilan de puissance)

| Point | p. 5-5 (lecture) | Jeu (`inducedFactor` 1,59) | Écart |
|---|---|---|---|
| jour standard, 2 500 lb | ~4 400 (lot 14) / ~4 450 (ce jour) ; éditeur 4 500 | 4 805 (`hoverCeiling`) | +355 à +405 ft |
| jour standard, 2 400 lb | ~6 200 | 6 568 | +370 |
| jour standard, 2 300 lb | ~7 450 ; éditeur 7 500 | 7 799 | +300 à +350 |
| -30 / -20 / -10 °C | 7 300 / 6 600 / 6 000 | 7 471 / 6 855 / 6 240 | +170 / +255 / +240 |
| 0 °C | 4 850 | 5 666 | **+816** |
| +10 / +20 °C | 3 800 / 2 800 | 4 107 / 3 082 | +307 / +282 |
| +30 °C | 1 800 | 1 605 | -195 |
| +40 °C | 950 | ~450 (*) | **-500** |

(*) `hoverCeiling` rend -1 000 ft à +40 °C : la dichotomie part de -1 000 ft, où la puissance disponible du banc
(236,6 ch) est sous celle du niveau de la mer (240,6 ch) et sous la demande (237,7 ch). En partant du niveau de la mer,
la marge s'annule vers 450 ft (+0,8 ch à 0 ft, -1,0 ch à 1 000 ft). Défaut du banc sous le niveau de la mer, sans effet
sur les tests actuels (aucun test à +40 °C) ; cause non cherchée.

**Résolution** : à 2 500 lb, la puissance demandée croît de ~2,4 ch par 1 000 ft et la puissance de décollage
disponible est plate (MAP limitée par la plaque) : **les 355-405 ft d'écart valent ~1 ch sur ~243 ch (0,4 %)**, ou
~10 lb de masse sur le tronçon raide de l'abaque.

### Essai de correction (en mémoire, dépôt intact) : `inducedFactor`

`inducedFactor` (1,59, non relu, calé au lot 14 sur ce même plafond) est le seul réglage qui déplace le HOGE sans
toucher la VH. Mesures (dichotomie partie du niveau de la mer ; écart à la lecture du lot 14) :

| `inducedFactor` | Jour std | 0 °C | +10 | +20 | +30 | +40 | -30 / -20 / -10 | Moyenne quadratique des 8 courbes | 2 300 lb std | HIGE std | VH (15 °C) | Finesse p. 3-3 (930 / 1 134 kg) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1,585 | +777 | +874 | +556 | +580 | +17 | -188 | +220 / +295 / +310 | 458 | 7 833 | — | — | — |
| **1,59 (jeu)** | +425 | +795 | +283 | +306 | -218 | -501 | +142 / +256 / +231 | **394** | 7 794 | 8 783 | 106,2 | 4,45 / 5,05 |
| 1,593 | +191 | +678 | +166 | +111 | -374 | -735 | +142 / +217 / +192 | 401 | 7 755 | — | — | — |
| 1,595 | **+35** | +561 | +49 | +33 | -452 | **-891** | +103 / +178 / +192 | 418 | 7 716 | — | — | — |
| 1,60 | -376 | — | — | — | -688 | — | -20 °C : +131 | — | 7 676 | 8 701 | 106,1 | 4,45 / 5,05 |

Lecture : 1,595 met le jour standard à 2 500 lb sur l'abaque (+35 ft), mais éloigne +30 °C (-452) et +40 °C (-891 :
hors d'un ±800 ft s'il était testé), laisse 2 300 lb à +266 ft, et **dégrade l'ensemble de la page** (moyenne
quadratique 394 -> 418 ft). Le défaut est dans **la pente du plafond selon la température** (+816 ft à 0 °C, -500 ft à
+40 °C), qui dépend de la puissance disponible selon la température (loi puissance / MAP du moteur, non relue : D3,
manuel Lycoming non lu) et non du facteur induit. VH et finesse p. 3-3 ne bougent pas (±0,1 kt, ±0,01).

## 5. Conclusion

**VH : il n'y a rien à corriger dans le jeu.** La source chiffrée applicable existe (p. 5-7, relue) et ses conditions
aussi (14 CFR 36 app. J § J36.3, relu : 25 °C, niveau de la mer, MCP, masse maxi). Dans ces conditions, le modèle donne
**107,7 KTAS pour 108** (-0,3 kt, sous la résolution de 1 kt de la page) ; le Raven I (2 400 lb, même MCP) recoupe à
1 kt près. L'écart de 1,8 kt de la feuille de route vient de D5 (15 °C au lieu de 25 °C), pas du modèle. **D34 n'a plus
d'objet** : la traînée du fuselage n'a pas à baisser, la finesse du plané maxi (p. 3-3) reste intacte. Les 120 KTAS de
*Flight International* (946 kg, 29 °C, MCP) et les « 117 kt à la masse maxi » d'une brochure de 2005 ne sont pas
retenus : presse et marketing, anémomètre non étalonné, contredits par la page approuvée et par la brochure actuelle
(« jusqu'à 109 kt »).

Ce qui reste à décider pour Milan (aucun code touché) :
- mesurer la VH du test `perf-r44` aux conditions de l'app. J (banc `vhAt` à 25 °C) et remplacer D5 : changement des
  conditions du banc, pas de la source ni de la tolérance (±6 kt gardée ; 107,7 mesuré, ±2 serait tenu). Le test
  actuel est vert avant comme après : ce n'est pas une correction du jeu, d'où l'arrêt ici ;
- mettre à jour la feuille de route (ligne « VH 106 KTAS contre 108 ») et D34.

**HOGE : source chiffrée applicable (abaque p. 5-5), écart réel mais pas de correction sourcée.** Le jeu est 355 à
405 ft au-dessus de l'abaque au jour standard à 2 500 lb (et ~350 ft à 2 300 et 2 400 lb), hors de la précision de
lecture (±150 à ±300 ft) mais dans la tolérance du test (±700, D4). Cela vaut ~1 ch sur 243. La seule commande sans
effet sur la VH (`inducedFactor`, non relu) recale ce point mais dégrade les courbes chaudes de la même page (+40 °C
jusqu'à -891 ft) et l'ensemble (394 -> 418 ft en moyenne quadratique) : **conflit entre points de la même source,
rien n'est forcé.** Elle changerait aussi l'empreinte du R44 (`tests/failures-r44.test.js`, procédure du § 2 de
`docs/lot-14-r44.md`). Une vraie correction demande la puissance du moteur selon la température (manuel Lycoming de
l'IO-540-AE1A5, courbes de puissance : non trouvées en accès libre), puis un recalage commun des 8 courbes. À décider
par Milan : laisser tel quel (dans la tolérance), recaler le seul jour standard (`inducedFactor` 1,595, au prix des
courbes chaudes), ou ouvrir un récit « puissance selon la température ».

Signalé en passant : `hoverCeiling` rend -1 000 ft à +40 °C (défaut du banc sous le niveau de la mer, § 4).

## 6. Critères d'acceptation (Gherkin)

Source chiffrée applicable trouvée : critères écrits pour la décision de Milan ; tests qui les portent depuis ses
décisions : § 7.

```gherkin
Fonctionnalité: VH du R44 II aux conditions de la page de bruit du POH

  Scénario: VH aux conditions de référence du bruit
    Étant donné le R44 II à 2 500 lb (1 134 kg), stabilisateur récent
    Et l'atmosphère du niveau de la mer à 25 °C, vent nul (14 CFR 36 app. J, § J36.3(a) et (c)(1))
    Et la puissance maxi continue, MAP de la plaque p. 2-9 (205 ch, POH p. 1-5)
    Quand le banc cherche la vitesse vraie où le vario s'annule en palier
    Alors la VH vaut 108 KTAS ±6 (POH R44 II p. 5-7, FAA 26 janv. 2024, relu)

  Scénario: la finesse du plané maxi reste celle du POH
    Étant donné le R44 II à 930 kg puis à 1 134 kg, moteur coupé, près du niveau de la mer
    Quand il plane à 90 KIAS, rotor tenu à 90 %
    Alors la finesse vaut 4,7 ±0,5 (POH R44 II p. 3-3, relu)
```

```gherkin
Fonctionnalité: plafond en stationnaire hors effet de sol du R44 II

  Scénario: HOGE au jour standard à la masse maxi
    Étant donné le R44 II à 2 500 lb, 400 ft de patins, vent nul, atmosphère type
    Et la puissance de décollage (MAP de la plaque p. 2-9 + 2,8 inHg) ou les pleins gaz
    Quand le bilan de puissance cherche l'altitude où la puissance demandée rejoint la disponible
    Alors le plafond vaut 4 400 ft ±700 (POH R44 II p. 5-5, abaque ±300 ft + marge de modèle, D4)

  Scénario: HOGE aux températures extrêmes de l'abaque
    Étant donné le R44 II à 2 500 lb, 400 ft de patins, vent nul
    Quand l'OAT au plafond vaut -20 °C, puis +30 °C, puis +40 °C
    Alors le plafond vaut 6 600, puis 1 800, puis 950 ft, ±800 chacun (POH R44 II p. 5-5, abaque)
    Et le banc trouve le plafond en partant du niveau de la mer (pas de -1 000 ft rendu à +40 °C)

  Scénario: HOGE au jour standard à 2 300 lb
    Étant donné le R44 II à 2 300 lb, 400 ft de patins, vent nul, atmosphère type
    Quand le bilan de puissance cherche le plafond
    Alors le plafond vaut 7 450 ft ±700 (POH R44 II p. 5-5, abaque relu le 16/12/2026 ; éditeur : 7 500 ft)
```

Mesuré aujourd'hui : tous verts au modèle actuel (VH 107,7 ; finesse 4,45 / 5,05 ; HOGE 4 805, 6 855, 1 605, ~450
une fois le banc corrigé, 7 799). Avec `inducedFactor` 1,595, le scénario +40 °C serait rouge (-891 ft).

## 7. Décisions de Milan du 16/12/2026

Prises sur la proposition de cette note ; **modèle inchangé** (`js/HeliModel.js` non touché, empreinte du R44 intacte).

1. **VH : test à 25 °C**, aux conditions de la source (POH p. 5-7 ; 14 CFR 36 app. J, § J36.3 : niveau de la mer,
   25 °C, 2 500 lb, puissance maxi continue), tolérance ±6 inchangée. Banc : `vhAt(massKg, altFt, { oatC })` et
   `maxPowerClimb(…, { deltaT })` dans `tests/helpers/r44-perf.js`. D5 et D34 de `docs/lot-14-r44.md` mis à jour (D5
   remplacé, D34 sans objet). La feuille de route n'est pas touchée (déplacée dans `docs/archive/` par US-001).
2. **HOGE : tests de constat sourcés** (POH p. 5-5), modèle inchangé ; le test du jour standard à 2 500 lb (4 400 ±700)
   reste tel quel. Ajoutés : 2 300 lb jour standard 7 450 ±700 ; 2 500 lb +40 °C 950 ±800. Les points -20 °C (6 600 ±800)
   et +30 °C (1 800 ±800) à 2 500 lb existaient déjà dans `perf-r44` (lot 14, E2), mêmes valeurs et tolérances : gardés
   tels quels, sans doublon.
3. **Banc corrigé d'abord** : `hoverCeiling` cherche le plafond à partir du niveau de la mer (et non plus de -1 000 ft) ;
   à +40 °C il rend 450 ft au lieu de -1 000.

Valeurs mesurées après la correction du banc (avant -> après ; marge = distance à la borne la plus proche) :

| Test (`tests/perf-r44.test.js`) | Attendu | Avant | Après | Marge |
|---|---|---|---|---|
| US-151 : VH, 2 500 lb, niveau de la mer, 25 °C | 108 ±6 KTAS | (106,2 à 15 °C) | 107,7 KTAS (104,6 KIAS) | 5,7 kt |
| US-151 : HOGE 2 300 lb, jour standard | 7 450 ±700 | 7 799 | 7 794 | 356 ft |
| US-151 : HOGE 2 500 lb, +40 °C | 950 ±800 | **-1 000 (rouge)** | 450 | 300 ft |
| HOGE 2 500 lb, jour standard (inchangé) | 4 400 ±700 | 4 805 | 4 825 | 275 ft |
| HOGE 2 500 lb, -20 °C (existant) | 6 600 ±800 | 6 855 | 6 856 | 544 ft |
| HOGE 2 500 lb, +30 °C (existant) | 1 800 ±800 | 1 605 | 1 583 | 583 ft |
| HIGE 2 500 lb, jour standard / +30 / -20 °C | 8 800 ±700 / 7 000 ±800 / 10 000 ±800 | 8 783 / 7 102 / 9 809 | 8 810 / 7 091 / 9 786 | 690 / 709 / 586 ft |

Les plafonds bougent de 27 ft au plus par le seul changement du point de départ de la dichotomie (pas de 50 ft).
