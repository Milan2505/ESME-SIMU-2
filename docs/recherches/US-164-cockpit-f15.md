# US-164 — Cockpit du F-15 : inventaire élément par élément (phase 1)

20/12/2026. Épique US-164 (`docs/backlog.md`, priorité haute). Demande de Milan : « plein de bugs de modélisation,
des choses qui ne marchent pas, le radar n'est pas intuitif, sur la manette des gaz il y a une entité immobile en
trop ; tout le cockpit retravaillé le plus finement possible ». **Phase 1 = analyse seulement : aucun fichier du jeu
n'est modifié.** Les critères d'acceptation (Gherkin, § 8) sont à relire par Milan avant tout code.

## 0. Où j'en suis (notes de reprise)

- Fait : carte US-164 du backlog ; outil `tools/captures-cockpit-f15.mjs` (commit 9d8d530) ; sources FlightGear du
  cockpit téléchargées et comparées (`sorties/mesures/US-164/sources-fg/`, voir § 1) ; recherche des sources publiques
  (§ 6) ; série d'essai de captures (`sorties/mesures/US-164/essai/pc-jour/`).
- Série complète `sorties/mesures/US-164/serie-1/` (117 captures par profil et moment, relevés JSON) : PC jour,
  PC nuit, téléphone jour et début du téléphone nuit relus ; constats reportés au § 2 (n° 6, 7, 8, 12, 15, 17, 20
  à 24), § 3 et § 7.1. Phase 1 terminée : reste la relecture des critères (§ 9) par Milan avant tout code.
- Pour reprendre : `ESME_VERROU_GPU_ATTENTE=240 node tools/captures-cockpit-f15.mjs --sortie="<…>/sorties/mesures/US-164/serie-1"`
  depuis la copie `ESME-SIMU-2-chantiers/US-164-cockpit-f15` ; comparaison FlightGear :
  `sources-fg/comparaison-animations.txt` (script refait au besoin : voir § 1).

## 1. Méthode

Dossier des mesures (hors du dépôt) : `C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/sorties/mesures/US-164/`
(ci-dessous : `mesures/US-164/`).

1. **Hiérarchie du modèle.** Le cockpit (`asset/f15/f15-cockpit.glb`, 650 nœuds, tous à la racine) vient du fichier
   FlightGear `all-interior.ac` (dépôt https://github.com/Zaretto/fg-aircraft, dossier `aircraft/F-15/Models/Cockpit`,
   GPL-2.0), converti par `asset/blender/build_f15.py` avec `asset/blender/ac_import.py`. Ce lecteur AC **aplatit
   l'arbre** : les groupes (sans géométrie) disparaissent et leurs enfants arrivent à la racine du GLB ; deux enfants de
   même nom reçoivent de Blender un suffixe `.001`, `.002` (que three.js retire : `throttle-target-designator-switch001`).
   Fichiers relus : `mesures/US-164/sources-fg/all-interior.ac` (13,5 Mo) et `all-interior.xml` (865 animations),
   téléchargés le 20/12/2026 depuis `raw.githubusercontent.com/Zaretto/fg-aircraft/master/aircraft/F-15/Models/Cockpit/`.
   Arbre complet : `sources-fg/ac-tree.txt`.
2. **Animations FlightGear contre ESME.** Pour chaque animation de `all-interior.xml` (poste avant), les pièces du GLB
   qu'elle bouge (groupes dépliés) sont comparées aux noms que cite `js/F15Cockpit.js`. Résultat :
   `sources-fg/comparaison-animations.txt` : **372 pièces animées par FlightGear, 161 reprises par ESME, 211 figées**
   (dont des boutons et molettes sans fonction dans le jeu, mais aussi des aiguilles, des drapeaux et des pièces de la
   manette des gaz, § 2 et § 3).
3. **Captures.** `tools/captures-cockpit-f15.mjs` : Chromium sur la vraie carte graphique (verrou GPU), mode test,
   préréglage Haut, carte Campagne, F-15 choisi au hangar par les vrais boutons. La caméra est posée par l'outil sur la
   boîte de chaque élément (lue dans le GLB), vue depuis la place du pilote. Scénarios : **parking** (avion éteint,
   verrière ouverte), **vol** (12 000 ft, 350 kt, cap 060, cabré de 5°, incliné de 20° à droite, train rentré,
   gaz 0,6 : valeurs connues), **gaz** (ralenti, MIL, postcombustion), **radar** (4 avions factices). Profils PC
   (1600 × 900) et téléphone (iPhone 16 Pro en paysage, agent d'iPhone : cabine `f15-cockpit-mobile.glb`), jour et nuit.
   Relevés à côté des images : `releve-<scénario>.json` (état vrai du vol et angle de chaque pivot de la cabine,
   voyants, drapeaux, tambours), `hierarchie.json` (pivots et pièces portées).

## 2. Tableau court

Gravité : **G1** faux ou cassé, se voit en vol ; **G2** faux ou figé, se voit en regardant ; **G3** finition, réalisme.

| # | Élément | Défaut | Correction proposée | Gravité |
| --- | --- | --- | --- | --- |
| 1 | Manette des gaz droite | 5 pièces du groupe `throttle-right` restent sur place quand la manette bouge (`poly`, `poly001`, `cylinder`, `cylinder001`, `throttle-target-designator-switch001`) : la « pièce immobile en trop » (§ 3) | les ranger dans le pivot de la manette droite ; mieux : garder les groupes du fichier AC à la conversion | G1 |
| 2 | Manettes des gaz | course 36° (-20° ralenti, +6° MIL, +16° plein PC) au lieu de -35° / 0° / +48° dans FlightGear ; pivots des deux manettes décalés de 7 mm ; commandes de la manette (aérofrein, sélecteur d'arme, micro, TDC) jamais animées | course et pivot communs relus (non relu : aucune source ne donne l'angle, T.O. 1F-15A-1 p. 1-5 donne les crans IDLE, MIL, MAX) ; aérofrein et sélecteur d'arme suivent l'état | G2 |
| 3 | Radar (VSD) | échelle 10 à 160 NM alors que le radar des armes voit 6,5 NM (12 km) ; échos qui ne sont pas ceux que voient les armes (ni hauteur mini, ni relief) ; aucun verrouillage ni nom ; échelle changée par un clic sur une moitié d'écran, sans molette, sans touche, rien au tactile | refonte § 7 | G1 |
| 4 | HSI | aiguille de relèvement tournée avec la rose (lit toujours 000) ; flèche de route, fenêtres COURSE et MILES figées (MILES barré en permanence) ; barres d'écart ON et OFF, TO et FROM toutes visibles l'une sur l'autre (pièces superposées) | relèvement et distance de l'aérodrome le plus proche (TACAN simulé) ou aiguille rangée ; cacher les variantes inactives | G2 |
| 5 | Horizon de secours | `AttitudeBall` et `SkyPointer` jamais animés : horizon à plat quelle que soit l'attitude | animer roulis et tangage (table FlightGear) | G1 |
| 6 | Instruments moteurs | aiguille d'huile droite figée à 0 ; deux manomètres hydrauliques sur trois figés à 0 (PC2, UTL) ; tambour des milliers de la FTIT (`l-egt-1`, `r-egt-1`, absents de `DRUMS`) figé sur « 1 » : **la FTIT lit « 1000 » réacteurs arrêtés et « 1647 » pour ~650 °C en vol** (`pc-jour/parking-console-droite.png`, `pc-jour/vol-moteurs.png`) ; FTIT, huile, tuyères calculées par des formules sans source | animer les pièces ; valeurs « non relu » à sourcer ou à marquer | G1 |
| 7 | Altimètre | **compteur illisible en vol** : le drapeau rouge « OFF » (`negativ-flag`) et les deux drapeaux hachurés (`below-10000-flag`, `below-1000-flag`), jamais animés, couvrent les tambours à 12 000 ft (`pc-jour/vol-altimetre.png`) ; lit l'altitude vraie (11 990 ft), pas l'altitude indiquée au calage (11 800 ft : le jeu a `altimeterIndicated`) ; fenêtre du calage figée sur « 1111 » ; altimètre de secours aussi sur l'altitude vraie | drapeaux selon l'altitude et le courant ; brancher les deux altimètres sur l'altimètre du jeu et son calage | G1 |
| 8 | Éclairage de nuit | aucun : `setNight` ne fait que retenir la valeur, `panelLights` (0,8) n'est lu par rien ; de nuit la cabine reste baignée d'une lumière bleutée uniforme (lumière ambiante de la scène), sans cadran éclairé (`pc-nuit/vol-vue-tableau.png`) ; le T.O. décrit instruments éclairés, consoles et 4 projecteurs | éclairage intégré des cadrans et des consoles (émission de la texture) réglé par la nuit, projecteurs, cabine sombre autour | G1 (de nuit) |
| 9 | Panneau d'alarmes | PITCH RATIO allumé par l'alarme CAS PITCH ; L/R BLEED AIR allumés par un feu réacteur ; JFS LOW allumé pendant la montée en régime du JFS | relier chaque voyant à sa propre condition (T.O. fig. 3-8) ou le laisser éteint | G2 |
| 10 | MASTER ARM | l'interrupteur ne bouge pas quand les armes sont armées (le MPCD affiche bien ARM / SAFE) | l'animer sur `weaponsArmed` | G2 |
| 11 | Moteurs : gardes des MASTER | les gardes (`l-/r-eng-master-guard001-004`) ne bougent jamais : l'interrupteur traverse sa garde fermée | ouvrir la garde avec l'interrupteur | G2 |
| 12 | MPCD | libellés et stations inventés (LW, RW, CL, LF, RF ; A/A, PROG, PACS…) ; canon toujours 940 ; image plus grande que la fenêtre du cadre : « MEN… », « ARM » coupés au bord droit, « A/A » sous le cadre (`pc-jour/vol-mpcd.png`) | stations L, LC, C, RC, R et menus ARMT, BIT, WPN, DTM du T.O. fig. 1-11C ; marges du dessin | G3 |
| 13 | Incidence | aiguille sur `alpha × 1,1` (« unités ») ; FlightGear prend les degrés ; repère de l'incidence maxi figé | facteur sourcé ou marqué « non relu » | G3 |
| 14 | Pendule | heure réelle de l'ordinateur (`Date.now`), pas l'heure du jeu (nuit) ; trotteuse du chronomètre figée | heure du jeu | G3 |
| 15 | HUD | texte « α », « % » des gaz, « GEAR… », « PRET » : pas des symboles du vrai HUD (T.O. -34 non public : non relu) ; altitude vraie (11 990) au lieu de l'altitude barométrique (11 800 au calage) ; la ligne « 60 % » du pied du verre passe derrière l'auvent (`pc-jour/vol-hud.png`) ; lisible au PC de jour et de nuit | altitude au calage ; ligne du bas remontée ; symboles à revoir avec Milan (lisibilité contre réalisme) | G3 |
| 16 | Siège | poignée d'éjection jaune : texture étirée (bandes jaunes et noires en traînées) | UV de la poignée à refaire ou matière unie | G2 |
| 17 | Modèle : pièce perdue | `hhh` : un plan de 69 cm à 2,7 m derrière le pilote, à hauteur d'épaule (2 triangles, coordonnées de texture ramenées à un point) ; non vu sur les captures arrière (`vue-arriere-*` : l'appui-tête du siège masque l'arrière) | supprimer au ménage du modèle | G3 |
| 18 | Mémoire | photo du cockpit 4096² (≈ 85 Mo avec mipmaps sur PC, 2048² ≈ 21 Mo sur téléphone) ; image `f15-drums` présente deux fois dans le GLB | budget à garder sous 400 Mo (iPhone) ; doublon à retirer | G3 |
| 19 | Manche | bouton « castle » ajouté sur la poignée : absent du manche du T.O. 1F-15A-1 (1986, fig. 1-6), présent sur des F-15C plus récents | garder (choix de version) ou retirer, décision de Milan | G3 |
| 20 | Compteurs à tambours, de nuit | **de nuit, tous les tambours affichent « 1 »** (N2 « 111 », FTIT « 1111 », débit « 11110 », carburant, altimètre) alors que le relevé donne exactement les mêmes décalages de texture que de jour (`releve-vol.json`, `releve-parking.json` des deux séries) : le décalage (`map.offset.y`) n'est plus appliqué au dessin (`pc-nuit/vol-moteurs.png` contre `pc-jour/vol-moteurs.png`) ; reproduit sur la cabine allégée du téléphone (`telephone-nuit/parking-moteurs.png` contre `telephone-jour/vol-moteurs.png`) : 2 nuits sur 2, 0 jour sur 2 | cause à trouver au lot (piste : variantes de nuit précompilées par `prepareAircraft(…, { night })` / `keepCurrentPrograms`, `js/sim/WorldLoading.js`) ; test e2e de nuit qui lit un tambour à l'image | G1 (de nuit) |
| 21 | Plancher, sous le tableau | **taches blanches en forme de nuage** au plancher, devant les palonniers : une tache claire de la texture `all-interior-0` (u 0,32 → 0,34, v 0,855 → 0,87), dans la zone que reprennent `InsideStructure` et le plancher ; elles se voient de jour comme de nuit, au sol comme en vol, au même endroit (`pc-jour/vol-manche.png`, `vol-vue-tableau.png`, `parking-palonniers.png`) | retoucher la tache dans la texture (PC 4096² et téléphone 2048²) | G2 |
| 22 | Rétroviseurs de l'arceau | miroirs refaits (`F15Model.js`, `buildMirrors`) avec une image fixe de ciel de jour en `MeshBasicMaterial` (sans éclairage) : trois tubes blancs lumineux, **de nuit comme de jour** (`pc-nuit/vol-vue-pilote.png`) | assombrir l'image avec la lumière du jour (ou ciel de nuit), ou vrai reflet si le budget le permet | G2 |
| 23 | Radio et IFF (haut du tableau) | fenêtres MAN FREQ « 0 0 0 0 0 », CHAN « 0 0 », MODE 3/A « 0 0 0 0 » figées, alors que le jeu affiche « Sol · 121.875 » (`pc-jour/vol-hud.png`) | afficher la fréquence du jeu (VHF en cabine d'un F-15 : non relu, le F-15C a une radio UHF) ou décor assumé | G3 |
| 24 | Siège et rebords de verrière | siège presque blanc, sans relief, surexposé ; « nervures » des rebords de verrière à la texture floue et étirée (`pc-jour/vol-vue-gauche.png`, `vol-vue-droite.png`, `vol-vue-arriere-*.png`) | matières à reprendre (ACES II : coussins et harnais) | G3 |

## 3. Manette des gaz : la pièce immobile en trop

**Nœuds en cause** (groupe FlightGear `throttle-right`, 13 enfants dans `all-interior.ac`, lignes 330-343 de
`sources-fg/ac-tree.txt`) : FlightGear fait tourner **tout le groupe** (`<object-name>throttle-right</object-name>`,
`all-interior.xml` l. 3584, `controls/engines/engine[1]/throttle`, -35° → 0° à 0,91 → +48°). Le GLB n'a plus le groupe :
ses 13 enfants sont à la racine, et `js/F15Cockpit.js` (tableau `ROTATIONS`, l. 118-120) n'en nomme que 8. Restent
**fixes, fusionnés avec le décor** (`mergeStatic`) :

| Nœud du GLB (nom three.js) | Triangles | Boîte (m, repère avion) | Ce que c'est (lecture du modèle) |
| --- | --- | --- | --- |
| `poly` | 116 | x -0,361 → -0,321, y 0,659 → 0,812, z -5,488 → -5,460 | flanc de la poignée droite, sur toute sa hauteur (15 cm) : **la pièce la plus visible** |
| `poly001` | 60 | x -0,365 → -0,328, y 0,643 → 0,756, z -5,495 → -5,489 | bas de la poignée droite (face avant) |
| `cylinder` | 110 | x -0,312 → -0,307, y 0,783 → 0,795 | fût de l'interrupteur d'aérofrein |
| `cylinder001` | 110 | x -0,312 → -0,307, y 0,771 → 0,783 | fût du sélecteur d'arme |
| `throttle-target-designator-switch001` | 110 | x -0,335 → -0,319, y 0,801 → 0,817 | second morceau du TDC (homonyme du premier dans le fichier AC) |

La manette gauche (groupe `throttle-left`, 4 enfants) est complète. Preuves :
- hiérarchie : `sources-fg/ac-tree.txt` l. 324-344 (groupe et enfants), `serie-1/pc-jour/hierarchie.json` (pivot de
  la manette droite : 8 pièces) ; relevé `releve-gaz-*.json` (pièces portées par chaque pivot et angle) ;
- images : `serie-1/pc-jour/gaz-ralenti-gaz-profil.png` contre `gaz-pc-gaz-profil.png` (vue de profil, depuis la
  droite) : les poignées noires avancent, **la plaque grise verticale (`poly`) et les deux petits boutons, doré et
  sombre (`cylinder`, `cylinder001`), restent exactement au même endroit** ; même constat sur `gaz-*-gaz-dessus.png`
  et `gaz-*-gaz-cote.png`, et dans les trois autres séries (PC nuit, téléphone jour et nuit) ;
- relevés : `releve-gaz-ralenti.json`, `releve-gaz-mil.json`, `releve-gaz-pc.json` : les deux pivots des manettes
  passent de -20° à +6° puis +16°, et la liste des pièces portées par le pivot droit ne contient pas ces 5 nœuds.

Correction proposée (lot US-164.1) : garder la hiérarchie AC à la conversion (`ac_import.py` : groupes en objets
vides, ou nom du groupe gardé dans les extras), puis animer par groupe comme FlightGear ; à défaut, compléter la liste
des 13 pièces. Le même aplatissement explique les gardes des interrupteurs MASTER (§ 2, n° 11) et les quatre morceaux
du sélecteur IFF `iff-m3a-switch001-004`.

## 4. Inventaire détaillé

(Rôle d'après le T.O. 1F-15A-1, FO-2 / FO-6A ; « animé » : suit l'état du jeu ; « juste » : valeur affichée contre
l'état vrai du relevé de vol, 12 000 ft, 352 kt, Mach 0,655, cap 060, cabré 5°, incliné 20° à droite.)

### 4.1 Tableau avant, instruments de vol

| Élément | Rôle | Animé | Juste (relevé de vol) | Défauts |
| --- | --- | --- | --- | --- |
| Badin / Mach (`face`, `mach-scale`) | vitesse indiquée, Mach | oui (table FlightGear) | 352 kt → cadran 204,7° (table : 350 kt = 204°) ; Mach 0,655 → 73,7° | drapeau Mach seulement sans courant (T.O. : Mach affiché au-dessus de 200 kt) ; repère de vitesse limite `safe-speed-bug` figé |
| Incidence (`needle`) | incidence en unités | oui | α 4,77° → 5,2 « unités » (× 1,1 sans source) | aiguille maxi `max-aoa-needle` figée ; repère 20-22 unités du T.O. imprimé |
| Accéléromètre (`a_needle`, mini, maxi) | facteur de charge et mémoires | oui | 2,0 g → 22,9° (table : 22,5°) | mémoires remises à 1 au sol seulement ; bouton de remise à zéro non cliquable |
| ADI (`sphere`, `bank-index`, `slip-ball`) | horizon | oui | sphère -20° en roulis, +5° en tangage | barres de guidage, index de pente, aiguille de virage figés (sans objet ILS dans le jeu ? à décider) |
| HSI | cap, route, relèvement, distance | rose seulement | cap 060 lu sous l'index (capture `essai/pc-jour/vol-hsi.png`) | voir n° 4 du tableau court |
| Altimètre (`a_needle_1`, tambours) | altitude | oui | 12 000 ft vrais ; le jeu indique 11 870 ft au calage 1030 hPa | n° 7 du tableau court |
| Variomètre (`vsi-needle`) | vitesse verticale | oui (lissée 0,5 s) | 15 ft/min → -88,7° (zéro à -90°) | — |
| Pendule (`HourHand`…) | heure, chronomètre | heure réelle | — | n° 14 |
| Secours : badin, altimètre, horizon | instruments de secours | badin et altimètre oui, horizon non | — | n° 5 |

### 4.2 Écrans

| Élément | Rôle | Animé | Défauts |
| --- | --- | --- | --- |
| HUD (`F15Hud`, verre `HUDImage1/2`) | symbologie de vol et des armes | oui, 30 i/s (chaque image avec les armes) | n° 15 ; lisible au PC de jour et de nuit (`pc-*/vol-hud.png`) ; au téléphone, vue normale, chiffres de 2 à 3 pt, illisibles (`telephone-jour/vol-vue-pilote.png`) |
| VSD (`F15Displays._drawVsd`) | radar air-air | oui, 15 i/s | § 7 |
| TEWS (`_drawTews`) | alerte radar | oui | radars des aérodromes « S » toujours affichés jusqu'à 110 NM ; présentation officielle non publique (T.O. -34 non trouvé) |
| MPCD (`_drawMpcd`) | armement | oui (clé de contenu) | n° 12 ; le T.O. place le MPCD sur les F-15C 84-0001 et suivants (MSIP) ; les textures FlightGear viennent du 80-0007 (pré-MSIP, panneau ACP) d'après zaretto.com : choix de version à acter |

### 4.3 Moteurs, carburant, hydraulique

| Élément | Animé | Défauts |
| --- | --- | --- |
| N2 gauche / droit (aiguilles, tambours) | oui (N2 × 2,25°) | — |
| FTIT (aiguilles, 2 tambours sur 3) | oui | tambour des milliers figé ; formule 380 + 9 × (N2 - 60) + 250 × PC sans source |
| Débit (aiguilles, tambours) | oui | échelle 0 → 100 000 lb/h sur 235° (FlightGear) non relue |
| Tuyères | oui | formule recopiée de l'extérieur, sans source |
| Huile gauche / droite | gauche seulement | droite figée à 0 (FlightGear l'anime : `needle-oil-r`) |
| Hydraulique PC1, PC2, UTL | PC1 seulement (3 000 psi dès qu'un N2 > 40 %) | PC2 et UTL figés |
| Carburant (aiguille, TOTAL, L, R) | oui | gauche et droite = moitié du total (le T.O. : compteurs TOTAL et FEED) ; sélecteur et repère BINGO figés |

### 4.4 Consoles, commandes, voyants

| Élément | Animé | Cliquable | Défauts |
| --- | --- | --- | --- |
| Interrupteurs MASTER, GEN, EMER GEN, JFS | oui | oui | gardes figées (n° 11) |
| Poignée JFS | non (pas de mouvement) | oui | la poignée ne sort pas quand on la tire |
| Poignée du train et 3 voyants verts | voyants oui, poignée non | oui | la poignée ne monte ni ne descend avec le train |
| Volets (voyants) | oui | non | — |
| Phares (interrupteur 3 positions) | oui | oui | — |
| Anticollision, feux de position | non | oui | l'interrupteur et le bouton ne bougent pas |
| Aérofrein (interrupteur de la manette) | non | oui | ne bouge pas |
| MASTER CAUTION | oui | oui | — |
| FIRE, AMAD, BURN THRU | oui | non | boutons non cliquables (DISCH/TEST figé) |
| Panneau d'alarmes (37 voyants) | 23 branchés, 14 toujours éteints | non | n° 9 ; essai des voyants (LT TEST) absent |
| Verrière (voyant CANOPY) | oui | oui | — |
| Radar, IFF, TACAN, ILS, radios, ECM, éclairage, oxygène, ECS (≈ 120 boutons et molettes) | non | non | décor : décision à prendre (rendre cliquables ceux qui ont une fonction dans le jeu : radar, éclairage, TACAN/ILS) |
| Palonniers | oui (± 7 cm) | — | — |
| Manche (poignée refaite, bague, boutons) | oui (cercle de 10°) | — | n° 19 ; boutons sans fonction |

## 5. Ce qui marche (à garder)

Badin à cadran tournant, Mach, accéléromètre et ses mémoires, ADI, variomètre, N2, débit, tuyères, carburant,
tambours, voyants du train, des volets, de la verrière, des génératrices, du JFS, feux, MASTER CAUTION et son
acquittement, drapeaux OFF sans courant, écrans éteints sans courant, HUD dessiné après le lissage temporel et sur les
nuages (tests `f15-hud.test.js`, `f15-ecrans.test.js`).

## 6. Références

Sources publiques relues (recherche du 20/12/2026) :
- **T.O. 1F-15A-1**, manuel de vol USAF F-15A/B/C/D (édition H du 15/01/1984, change 5 du 01/03/1986), scan public :
  https://archive.org/details/f-15-a-b-c-d-block7-flight-manual (pages citées « p. x-y », feuillet « n### » de la
  visionneuse). Pages utilisées : FO-2 et FO-6A (tableau MSIP, n396), fig. 1-2 (manettes des gaz, p. 1-5 et 1-6,
  n20-21 ; texte p. 1-6A), fig. 1-6 (manche, p. 1-27, n46), instruments p. 1-59 à 1-61 (n87-89), MPCD fig. 1-11C
  (p. 1-60), alarmes fig. 3-8 (p. 3-42/3-43, n186-187) et p. 1-56 (n79), train p. 1-22/1-23, éclairage p. 1-54/1-55
  (n77-78), siège ACES II p. 1-36 à 1-38.
- Le radar, le VSD, le TEWS et le HUD d'armement renvoient au **T.O. 1F-15C-34-1-1**, **non trouvé en public** :
  leur présentation reste « non relu » ; documentations de jeux en complément seulement, marquées comme telles :
  DCS F-15C (Eagle Dynamics), https://www.digitalcombatsimulator.com/upload/iblock/1ad/F-15C%20DCS%20Flaming%20Cliffs%20Flight%20Manual%20EN.pdf
  p. 66-69 (VSD : échelles 10/20/40/80/160 NM, changement d'échelle en poussant le TDC au bord, ligne d'horizon) ;
  Falcon BMS 4.37, https://cdn.falcon-bms.com/docs/4.37/TO%201F-15C-34-1-1%20BMS.pdf § 8-9.
- Modèle d'origine : https://zaretto.com/f-15 (textures du F-15C 80-0007 de GeneB) ; https://www.f15sim.com/misc.html.
- Photos : https://commons.wikimedia.org/wiki/File:F-15C_Eagle_cockpit.jpg (domaine public, USAF).

Écarts au vrai F-15C (T.O. 1F-15A-1) :
- **Manettes** (fig. 1-2, p. 1-5/1-6) : crans OFF / IDLE / MIL / MAX, OFF derrière IDLE par les « finger lifts »,
  postcombustion au-delà d'un cran. Dans le jeu : pas de cran visible, pas d'OFF (les réacteurs se coupent par les
  MASTER). Commandes de la manette MSIP : micro, aérofrein (manette intérieure), TDC, sélecteur d'arme (AFT canon,
  CTR SRM, FWD MRM), élévation d'antenne, lance-leurres, commutateur multifonction. Course angulaire : **non trouvée**.
- **Manche** (fig. 1-6) : détente à deux crans, bouton de largage, trim 4 directions, auto-acquisition, direction de la
  roulette, palette. Pas de « castle switch » en 1986 (il apparaît dans la documentation BMS d'un F-15C récent).
- **Tableau** (FO-6A) : disposition du jeu conforme (VSD haut gauche, TEWS haut droite, MPCD bas gauche, instruments
  moteurs à droite, alarmes sur le sous-panneau droit, train à gauche).
- **Alarmes** (fig. 3-8, p. 1-56) : la MASTER CAUTION s'allume avec toute alarme sauf AV BIT, JFS LOW, SPD BK OUT,
  SPARE : conforme dans le jeu. PITCH RATIO et L/R BLEED AIR sont des alarmes à part (écart n° 9).
- **Éclairage** (p. 1-54/1-55) : instruments à éclairage intégré (FLT INST, ENG INST, AUX INST), consoles, 4 projecteurs
  STORM FLOOD, essai des voyants : rien de tout cela dans le jeu (n° 8).
- **Train** (p. 1-22/1-23) : voyant rouge dans la poignée, trois verts NOSE / LEFT / RIGHT : conforme.

## 7. Radar : ergonomie et proposition

### 7.1 Ce que voit le joueur aujourd'hui

- Écran en vert sur noir de 10 × 11 cm dans la cabine, dessiné en 320 px. Au téléphone (iPhone en paysage), dans la vue
  normale, le VSD occupe environ 55 × 50 pt et les touches tactiles couvrent la droite de la vue
  (`telephone-jour/vol-vue-pilote.png`) ; même caméra posée contre l'écran, l'altitude des échos fait 3 pt
  (`telephone-jour/radar-10nm-vsd.png`) : rien n'est lisible sans zoomer.
- En haut de l'écran, l'échelle (« 10 ») voisine avec « 4B » décoratif qui, en 320 px, se lit « 40 » ou « 48 » :
  deux nombres, on ne sait pas lequel est la portée (`pc-jour/radar-10nm-vsd.png`).
- Échelle par défaut 40 NM ; échos = petits rectangles avec l'altitude en milliers de pieds, posés quand la barre de
  balayage passe (aller-retour de 4 s), effacés 4,5 s après.
- Le radar des armes (`js/WeaponHud.js` : 12 km = 6,5 NM, au-dessus de 100 ft du sol, relief) n'est pas celui du VSD
  (±60°, jusqu'à 160 NM, ni hauteur ni relief) : un écho du VSD peut être invisible aux armes et inversement on ne sait
  pas lequel le HUD encadre.
- Aucun lien avec le verrouillage de l'AIM-9 (losange, LOCK sur le HUD seulement), aucun nom, aucune distance chiffrée.
- Changer d'échelle : cliquer la moitié gauche (plus court) ou droite (plus long) de l'écran ; rien ne l'indique, la
  molette zoome la caméra, aucune touche, aucun bouton tactile ; « RWS », « MED », « 4B » sont décoratifs.
- Curseur d'acquisition fixe au milieu, avec une tranche d'altitude qui ne sert à rien dans le jeu.

### 7.2 Proposition (maquette textuelle)

```
 ┌ VSD ─────────────────────────────────────────────┐
 │ 20▲  RWS            ALICE  LOCK  4.8 NM  +2000 ft│  ← échelle (▲▼ cliquables), cible verrouillée
 │ ▼                                                │
 │ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄ │  ← 3/4 de l'échelle (chiffre « 15 »)
 │             ◇ BOB 9                              │  ← écho hors portée des armes : creux
 │                                                  │
 │ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄ │  ← 1/2 (« 10 »)
 │                                                  │
 │ ═══ AIM-9 8 km ════════════════════════════════  │  ← bande de tir de l'arme choisie (Rmax, Rmin)
 │                   ▣ ALICE 14                     │  ← écho vu par les armes : plein ; verrouillé : encadré
 │                     ↑ cap de la cible (trait)    │
 │ ─┴────┴────┴────┼────┴────┴────┴─  azimut ±60°   │
 │ AUTO  ← plus proche                     ARME AIM-9│
 └──────────────────────────────────────────────────┘
```

- **Un seul radar** : le VSD montre exactement ce que voient les armes (même distance maxi, même hauteur mini, même
  relief) ; au-delà, échos creux « hors portée ».
- **Échelle automatique** par défaut (la plus petite qui contient l'écho le plus proche, plus une marge), réglable :
  flèches ▲▼ sur l'écran (clic ou toucher), molette sur l'écran, touches (à choisir avec Milan, ex. Page préc./suiv.) ;
  échelles 10/20/40/80/160 NM (DCS et BMS, non relu dans une source officielle) et, en dessous, 5 NM pour le canon.
- **Nom et altitude** de chaque écho, cap de la cible (petit trait), distance et écart d'altitude de la cible choisie
  en clair en haut.
- **Lien avec le HUD** : l'écho que le HUD encadre (cible du losange AIM-9) est encadré sur le VSD ; verrouillé : cadre
  plein et « LOCK » ; même couleur et même nom sur les deux.
- **Bande de tir** de l'arme choisie sur l'échelle de distance (AIM-9 : 300 m à 8 km ; canon : portée du réticule).
- **Au tactile** : toucher un écho le choisit comme cible du losange (s'il est dans le champ des armes) ; flèches ▲▼
  assez grandes (au moins 44 pt) ; tuile « Radar » de la tablette (écran agrandi en 2D, même dessin) pour les petits
  écrans où le VSD de la cabine fait quelques millimètres.
- Gardés : balayage visible (barre), horizon en tirets (présent sur le VSD d'après DCS, non relu), TEWS inchangé.

## 8. Découpage proposé en lots

Chaque lot : branche `chantier/US-164-N-…`, `npm run check`, `npm run check:full` (rendu et interface), `npm run
test:images` (cabine = rendu, préchauffage des programmes : aucune image de plus de 100 ms dans la première minute),
budget mémoire iPhone 400 Mo (`tests/e2e/iphone.spec.js`, `__sim.memory()`), cadence téléphone mesurée comme US-155
(`node tools/mesure-vol.mjs --telephone --avion=f15`, comparaison avant / après), captures avant / après par
`tools/captures-cockpit-f15.mjs`.

| Lot | Contenu | Tests propres au lot |
| --- | --- | --- |
| US-164.1 | Hiérarchie gardée à la conversion (ou liste complète par groupe), manette droite entière, gardes des MASTER, sélecteur IFF | test Node : chaque pièce d'un groupe animé par FlightGear est portée par un pivot (GLB lu en Node, comme `c172-train.test.js`) ; e2e : angle des 13 pièces de la manette droite = angle de la poignée, ralenti → PC |
| US-164.2 | Manettes : course, crans IDLE / MIL / PC, pivot commun ; aérofrein et sélecteur d'arme animés | test Node de la table gaz → angle ; e2e : interrupteur d'aérofrein suit `speedbrakeOut` |
| US-164.3 | Instruments faux ou figés, d'abord ceux qui se voient en vol : tambours de nuit (n° 20), tambour des milliers de la FTIT, horizon de secours, huile droite, PC2 / UTL, repères AOA maxi, chronomètre ; MASTER ARM ; poignées JFS et train | test Node par instrument : angle attendu pour un état donné (tables FlightGear) ; e2e : relevé de `releve-vol` comparé à l'état vrai ; e2e de nuit : un tambour lu à l'image (pixels de la fenêtre du compteur) donne le même chiffre que de jour |
| US-164.4 | HSI : relèvement / distance (TACAN simulé ou aiguille rangée), flèche de route, variantes cachées ; altimètre au calage, drapeaux | tests Node ; captures |
| US-164.5 | Panneau d'alarmes conforme à la fig. 3-8 ; essai des voyants | test Node : chaque voyant ↔ sa condition |
| US-164.6 | Éclairage de nuit (instruments, consoles, projecteurs) | `test:images` (variantes de nuit précompilées), e2e de nuit (capture, luminance des cadrans), mémoire iPhone |
| US-164.7 | Radar refait (§ 7) et commandes (souris, molette, touches, tactile) | tests Node du dessin (échos = ceux des armes, échelle automatique) ; e2e : cible choisie au toucher, LOCK sur le VSD |
| US-164.8 | MPCD et HUD relus (stations, menus ; symboles) ; marges du MPCD ; altitude du HUD au calage, ligne du bas visible | test Node du dessin (rien hors du cadre) ; captures relues par Milan |
| US-164.9 | Finitions 3D : tache du plancher (n° 21), rétroviseurs de nuit (n° 22), siège et rebords de verrière (n° 24), poignée d'éjection, pièce `hhh`, doublon de texture ; radio et IFF (n° 23) selon la décision de Milan | captures avant / après ; mémoire ; `test:images` (matières changées) |

## 9. Critères proposés (Gherkin, à relire par Milan)

```gherkin
Fonctionnalité: Cabine du F-15 juste, élément par élément

  Scénario: La manette des gaz droite bouge d'un seul bloc
    Étant donné le F-15 en vol, vue cabine
    Quand je passe les gaz du ralenti à la pleine postcombustion
    Alors chaque pièce du groupe « throttle-right » du modèle d'origine tourne du même angle que la poignée
    Et aucune pièce de la manette ne reste à sa place de départ

  Scénario: Les crans des manettes
    Étant donné le F-15 au sol, réacteurs en marche
    Quand je mets les gaz au plein sec (MIL)
    Alors la manette est au cran MIL gravé sur le boîtier
    Et au-delà, la postcombustion s'allume et la manette avance jusqu'au cran MAX

  Scénario: Chaque instrument suit l'état vrai du vol
    Étant donné le F-15 tenu à 12 000 ft, 350 kt, cap 060, cabré de 5°, incliné de 20° à droite
    Alors le badin, l'altimètre, l'ADI, l'horizon de secours, le HSI, le variomètre et l'accéléromètre indiquent ces valeurs à la précision de leur graduation
    Et les deux aiguilles d'huile et les trois manomètres hydrauliques ont une valeur non nulle

  Scénario: Les compteurs se lisent en vol, de jour comme de nuit
    Étant donné le F-15 tenu à 12 000 ft au calage 1030 hPa, réacteurs à 0,6
    Quand je regarde l'altimètre, les compteurs N2, FTIT, débit et carburant, de jour puis de nuit
    Alors aucun drapeau ne couvre le compteur de l'altimètre, qui indique l'altitude au calage
    Et chaque compteur indique la valeur de l'état du vol, la même de jour et de nuit
    Et la FTIT indique moins de 1 000 °C, et 0 réacteurs arrêtés

  Scénario: Plancher et rétroviseurs sans défaut
    Étant donné la vue cabine, de jour puis de nuit
    Alors aucune tache claire n'apparaît au plancher devant les palonniers
    Et les rétroviseurs ne sont pas plus clairs que le ciel de nuit

  Scénario: Aucune pièce figée par erreur
    Étant donné la liste des animations du cockpit FlightGear
    Alors toute pièce qui y bouge et qui a une fonction dans le jeu est animée dans ESME
    Et toute pièce sans fonction dans le jeu est listée dans la note de l'épique comme « décor »

  Scénario: Pas de variantes superposées
    Étant donné le HSI sous courant
    Alors un seul des drapeaux TO et FROM est visible
    Et une seule des barres d'écart (en service ou hors service) est visible

  Scénario: Cabine éclairée de nuit
    Étant donné le F-15 en vol de nuit, réacteurs en marche
    Alors les cadrans, les consoles et le panneau d'alarmes sont lisibles sur la capture de nuit
    Et aucune image de plus de 100 ms n'apparaît dans la première minute de vol de nuit
    Et la mémoire de l'iPhone reste sous 400 Mo

  Scénario: Le radar montre ce que voient les armes
    Étant donné un autre joueur à 5 NM devant, 2 000 ft plus haut
    Quand je regarde le VSD
    Alors son écho porte son nom et son altitude
    Et l'échelle passe d'elle-même à la plus petite qui le contient
    Et un joueur que les armes ne voient pas (sous 100 ft du sol, caché par le relief) est absent ou creux

  Scénario: Le radar se règle au PC et au tactile
    Étant donné le VSD à l'écran
    Quand je clique ou touche la flèche ▲ (ou la molette sur l'écran, ou la touche choisie)
    Alors l'échelle passe à la suivante et la valeur est écrite en clair

  Scénario: Verrouillage visible sur le radar
    Étant donné une cible encadrée par le losange de l'AIM-9
    Quand elle est verrouillée
    Alors son écho est encadré sur le VSD avec « LOCK », sa distance et son écart d'altitude

  Scénario: Mêmes défauts corrigés sur téléphone
    Étant donné le profil téléphone (cabine en textures réduites)
    Alors les captures de chaque élément montrent les mêmes corrections qu'au PC
    Et la cadence du F-15 en cabine ne baisse pas par rapport à la version d'avant (mesure US-155)
```

## 10. Non vérifié, à demander

- Le T.O. 1F-15C-34-1-1 (radar, VSD, TEWS, HUD) n'est pas public : leur présentation reste « non relu ».
- Course angulaire des manettes, valeurs FTIT / huile / tuyères : aucune source trouvée.
- Choix de version (pré-MSIP avec panneau ACP ou MSIP avec MPCD ; manche avec ou sans castle switch) : décision de Milan.
- Capture de Milan utile : la « pièce immobile » qu'il voit, si ce n'est pas le flanc de la manette droite (§ 3) :
  vue console gauche (touche 5), gaz au ralenti puis en postcombustion.
