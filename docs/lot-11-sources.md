# Lot 11 : sources des pannes

Relevé du 06/12/2026 (chantier `chantier/lot-11-pannes`). Pour chaque panne du lot 11 : ce que font les instruments et
l'appareil, les valeurs chiffrées, la procédure d'urgence, et d'où vient chaque chose. Compte rendu, décisions et liste
« Non relu » : `docs/lot-11-pannes.md`. Carte du code : `docs/lot-11-carte.md`.

## 0. Sources et degré de lecture

Chaque valeur porte l'une de ces marques :

- **relu** : lu dans le texte du document officiel (PDF de l'éditeur, texte extrait page par page), page vérifiée.
- **OCR** : lu dans l'OCR de la copie ManualsLib du POH 172P, à travers un outil de lecture de page (texte souvent
  abîmé : chiffres vérifiés par recoupement quand c'est possible). Même niveau que `CarbIcing.js` (« lu par l'OCR de
  ManualsLib, scan non relu ») : utilisable dans le code avec cette mention, à relire sur scan.
- **non relu** : aucune source primaire relue ; choix de jeu ou source secondaire. À écrire « non relu » dans le code et à
  garder dans la liste de `docs/lot-11-pannes.md`.

| Clé | Document | Où |
|---|---|---|
| POH | Cessna, *Pilot's Operating Handbook and FAA Approved Airplane Flight Manual, 1981 Model 172P*, pages datées du 30 mai 1980 | copie ManualsLib n° 2382555 (358 pages) : page *n* du lecteur = page imprimée indiquée ci-dessous. Section 3 : pages du lecteur 31-48 ; section 4 : ~49-74 ; section 5 : 80-81 ; section 7 : 125-160 |
| AFH | FAA, *Airplane Flying Handbook*, FAA-H-8083-3C (2021), chapitre 18 « Emergency Procedures » | faa.gov, `19_afh_ch18.pdf` |
| IFH | FAA, *Instrument Flying Handbook*, FAA-H-8083-15B (2012, errata 2014, addenda 2015 et 2019) | faa.gov, `FAA-H-8083-15B.pdf` : chapitre 5 « Flight Instruments », chapitre 11 « Emergency Operations » |
| PHAK | FAA, *Pilot's Handbook of Aeronautical Knowledge*, FAA-H-8083-25 (fichier `10_phak_ch8.pdf` de faa.gov, édition C de 2023 d'après le site ; page de garde non lue), chapitre 8 « Flight Instruments » | faa.gov |
| R44 | Robinson, *R44 II Pilot's Operating Handbook* (RTR 462), section 2 « Limitations », section 3 « Emergency Procedures », section 7 « Systems Description » | robinsonheli.com, fichiers `r44ii_poh_2`, `r44ii_poh_3`, `r44ii_poh_7` (PDF de l'éditeur ; dates d'approbation FAA par page, données ci-dessous) |
| TM4590 | NASA TM-4590, Burcham, Burken, Maine, *Flight Testing a Propulsion-Controlled Aircraft Emergency Flight Control System on an F-15 Airplane*, 1994 | ntrs.nasa.gov 19940030752 |
| TM4320 | NASA TM-4320, Burcham, Fullerton, Gilyard, Wolf, Stewart, *A Preliminary Investigation of the Use of Throttles for Emergency Flight Control*, 1991 | ntrs.nasa.gov 19910020816 |
| CAA14 | CAA Safety Sense Leaflet 14 « Piston Engine Icing » (déjà cité par `CarbIcing.js`) | — |
| TO | T.O. 1F-15A-1, *Flight Manual USAF Series F-15A/B/C/D* | **non public en entier** : aucune copie officielle trouvée (cité seulement comme référence par les rapports d'accident de l'USAF, par ex. AIB F-15C 86-0176, 2020) |

Valeurs déjà sourcées dans le code, relevées pour ne pas les contredire (grep « POH », « AFH », « IFH », « 8083 ») :

- `Cessna172.js` : 160 ch à 2 700 tr/min (TCDS 3A12 p. 13) ; ralenti 600-700 tr/min (POH sect. 4, non relu) ; finesse
  9,1 (POH fig. 3-1 p. 3-11) ; étalonnage de l'anémomètre, prise statique normale (cité « fig. 5-1 p. 5-9 » ; l'OCR
  place la feuille 1 de la fig. 5-1 en p. 5-8 et la feuille 2, prise de secours, en p. 5-9 : à corriger lors du lot).
- `CarbIcing.js` : POH p. 3-16 (perte lente de régime, ratés ; plein gaz et pleine réchauffe), p. 4-16, p. 7-15
  (75 à 150 tr/min de chute à pleine réchauffe plein gaz), p. 4-23 ; CAA14 p. 5 et p. 8 (75-100 tr/min, 15 s de fonte
  au moins). Le « givrage carburateur forcé » du lot reprend ce module tel quel (section 1.11).
- `Systems.js` : réservoirs 2 × 21,5 gal dont 1,5 inutilisable (TCDS 3A12 p. 14) ; une seule magnéto « ~7 % de moins,
  ~60 tr/min ; le manuel admet 125 au plus » ; `BATTERY_LIFE = 1800` s (non sourcé) ; tension 14,1 V / 11,6-12,5 V
  (**contredit le POH : réseau 28 V**, section 1.1).
- `lessons/panne-campagne.js`, `lessons/panne-decollage.js` : 65 KIAS volets rentrés, 60 volets sortis (POH sect. 3,
  « non relu sur scan ») ; procédures « Engine Failure Immediately After Takeoff », « Engine Failure During Flight »,
  « Emergency Landing Without Engine Power » : confirmées ici par l'OCR de la p. 3-4 (section 1.5).
- `data/C172pSpeeds.js` : VNE 158, VNO 127, VA 99, VFE 110 / 85 (POH fig. 2-1, 2-2).
- `R44Systems.js` : 100 % = 2 665 tr/min moteur, régulateur actif au-dessus de 80 %, tient 102 %, klaxon et voyant LOW
  RPM sous 97 %, embrayage 20 s : confirmés par R44 sauf les 20 s (section 3).

## 1. Cessna 172P

### 1.1 Alternateur et batterie

Système (POH sect. 7) :
- Réseau **28 V continu** (POH p. 7-24, OCR « p8-volt, direct-current electrical system » ; le 172P a un alternateur et
  une batterie de 24 V : intensité de l'alternateur et capacité de la batterie **non relues**, absentes du texte lu).
  **Le code affiche aujourd'hui 14,1 V alternateur en charge et ~12 V sur batterie** (`Systems.volts`) : décision
  dans `docs/lot-11-pannes.md`.
- Ampèremètre : courant entre alternateur, batterie et réseau ; moteur en marche et MASTER sur ON, il montre la charge
  de la batterie ; alternateur en panne ou charge plus forte que sa sortie : il montre la décharge (POH p. 7-26, OCR).
- Bloc de régulation et voyant LOW VOLTAGE : le voyant s'allume « when system voltage drops below normal » (**aucun
  seuil chiffré** dans le POH 172P, p. 7-27, OCR) ; en surtension, le bloc coupe le champ de l'alternateur et la
  batterie alimente seule le réseau (p. 7-27, OCR).
- Disjoncteurs : à poussoir sur le panneau gauche ; sortie de l'alternateur et ventilation avionique / strobe : à tirer
  (p. 7-27, OCR). Volets : disjoncteur FLAP de 10 A (p. 7-10, OCR). Réchauffe Pitot : 6 A (p. 7-32, OCR).
- Essai de l'alternateur au point fixe à 1 700 tr/min : charger le réseau 3 à 5 s (phare ou volets) ; l'ampèremètre doit
  rester « within a needle width of its initial reading » (POH p. 4-13, OCR).
- Charge excessive : après démarrage ou long roulage à bas régime, la batterie accepte une charge au-dessus de la
  normale ; si l'ampèremètre montre encore plus de « two needle widths » de charge après 30 min de croisière, la batterie
  surchauffe et perd son électrolyte (POH p. 3-17, OCR).

Comportement en panne :
- Alternateur en panne (courroie, câblage, bloc de régulation : POH p. 3-17, OCR) : ampèremètre en décharge, puis
  voyant LOW VOLTAGE (POH p. 3-18, OCR ; même ordre dans IFH p. 11-6/11-7 et AFH p. 18-13, relu). La batterie alimente
  tout ; ce qu'elle tient dépend de la charge : « a 25-amp hour battery could produce 5 amps per hour for 5 hours, but
  if the load were increased to 10 amps, it might last only 2 hours. A 40-amp load might discharge the battery fully in
  about 10 or 15 minutes » (AFH p. 18-13, relu). « There may be sufficient power available for 45 minutes of flight--or
  for only a matter of minutes » (IFH p. 11-6, relu). Les moteurs des volets consomment beaucoup : sur une batterie à
  moitié vide, les sortir peut tout éteindre d'un coup (AFH p. 18-13, relu) ; « Battery power must be conserved for later
  operation of the wing flaps » (POH p. 3-18, OCR).
- Voyant bas régime : il peut s'allumer au ralenti avec une charge électrique (roulage lent) et s'éteindre plus haut en
  régime, sans qu'il faille couper le MASTER (POH p. 3-9, note, OCR). Le code allume `warnings.volts` dès que
  l'alternateur ne débite pas (`rpm > 1 000`) : cohérent.
- Panne de batterie (non décrite par le POH 172P) : avec l'alternateur en marche le réseau reste alimenté ; décision dans
  `docs/lot-11-pannes.md`.

Procédures (POH sect. 3, OCR) :
- « AMMETER SHOWS EXCESSIVE RATE OF CHARGE (Full Scale Deflection) » (p. 3-8) : 1. Alternator -- OFF. 2. Alternator
  Circuit Breaker -- PULL. 3. Nonessential Electrical Equipment -- OFF. 4. Flight -- TERMINATE as soon as practical.
- « LOW-VOLTAGE LIGHT ILLUMINATES DURING FLIGHT (Ammeter Indicates Discharge) » (p. 3-9) : 1. Avionics Power Switch --
  OFF. 2. Alternator Circuit Breaker -- CHECK IN. 3. Master Switch -- OFF (both sides). 4. Master Switch -- ON.
  5. Low-Voltage Light -- CHECK OFF. 6. Avionics Power Switch -- ON. Si le voyant se rallume : Alternator -- OFF ;
  Nonessential Radio and Electrical Equipment -- OFF ; Flight -- TERMINATE as soon as practical.
- Détail (p. 3-18) : un essai de remise en route de l'alternateur ; s'il se rallume, panne confirmée ; vol à terminer ou
  consommation de la batterie réduite au minimum.
- AFH p. 18-14 (relu) : délester tout sauf le nécessaire, prévenir le contrôle, prévoir un atterrissage sans volets.

**Non relu** : intensité de l'alternateur, capacité de la batterie, courant de chaque équipement, seuil du voyant LOW
VOLTAGE, tension de la batterie en fin de décharge ; durée de vie de la batterie du jeu (`BATTERY_LIFE`). Ordre de
grandeur à tenir : 30 min à 45 min avec délestage (IFH p. 11-6), une dizaine de minutes à pleine charge (AFH p. 18-13).

### 1.2 Pompe à vide (dépression)

- Système : pompe entraînée par le moteur, soupape de régulation et filtre derrière la cloison pare-feu ; elle fait
  tourner l'horizon artificiel et le conservateur de cap ; jauge de dépression (SUCTION) à gauche du tableau (POH
  p. 7-34, OCR). Aucun voyant de dépression n'est décrit dans le POH 172P lu (p. 7-34, 7-36) ; IFH p. 11-7 (relu) :
  « Many small aircraft are not equipped with a warning system for vacuum failure ». Le code allume des voyants `vacL`
  et `vacR` : décision dans `docs/lot-11-pannes.md`.
- Plage : arc vert **4,5 à 5,4 in Hg** (POH fig. 2-3 p. 2-6, OCR « 4.5 - 5.4 in. Hg » ; même plage p. 7-36, OCR) ;
  « A suction reading out of this range may indicate a system malfunction or improper adjustment, and in this case, the
  indicators should not be considered reliable » (p. 7-36, OCR). PHAK p. 8-15 (relu) : « usually between 4.5 "Hg and
  5.5 "Hg ». Au ralenti, les gyroscopes peuvent ne pas être à leur vitesse et précesser plus vite (PHAK p. 8-21, relu).
- Point fixe : « Suction Gage -- CHECK » (POH p. 4-7, OCR).
- Panne : jauge à zéro ; les gyroscopes ralentissent et dérivent peu à peu, ils ne se figent pas d'un coup : « As the
  gyroscopes slow down, they may wander » (IFH p. 11-7, fig. 11-8, relu) ; « As they slow, they become more susceptible
  to deflection from the plane of rotation » (PHAK p. 8-21, relu). Le code fige les gyros d'un coup (`Cockpit.js`) :
  à remplacer par un ralentissement et une dérive.
- Dérive normale (gyroscope en état) : conservateur de cap « 15° per hour » de dérive apparente (rotation de la Terre)
  et précession par frottement, à recaler sur le compas toutes les 15 min (IFH p. 5-19/5-20, PHAK p. 8-19, relu) ;
  conservateur : limites ~55° en tangage et en roulis sur certains modèles (PHAK p. 8-21, relu) ; horizon : remise
  à l'horizontale 2 à 3 min, jusqu'à 5 min, après la mise en route (IFH p. 5-19, relu).
- Le coordonnateur de virage est électrique : il reste la référence de roulis (IFH p. 11-7, PHAK p. 8-15, relu).
- Procédure : le POH 172P de 1981 n'a pas de check-list « Vacuum System Failure » (absente de la section 3 lue,
  p. 3-3 à 3-18). IFH p. 11-7 (relu) : identifier l'instrument en panne en comparant horizon, coordonnateur et vario,
  le masquer (« Covering the failed instrument(s) »), voler aux instruments restants (panneau partiel), prévenir le
  contrôle, se poser dès que possible.

**Non relu** : temps de ralentissement des gyroscopes après la panne et vitesse de leur dérive (aucune valeur chiffrée
dans IFH, PHAK, POH) ; décroissance de la jauge.

### 1.3 Magnéto gauche ou droite

- Essai au point fixe à 1 700 tr/min : « RPM drop should not exceed 125 RPM on either magneto or 50 RPM differential
  between magnetos » (POH p. 4-7, OCR ; même règle p. 4-13). « An absence of RPM drop may be an indication of faulty
  grounding of one side of the ignition system » (p. 4-13, OCR). Le code (`power` × 0,93, ~60 tr/min) reste dans la plage.
- Panne : « A sudden engine roughness or misfiring is usually evidence of magneto problems » (POH p. 3-16, OCR).
  Clé sur BOTH : le moteur tourne sur la magnéto restante (chute de régime comme à l'essai, ratés). Clé sur la magnéto en
  panne : plus d'allumage, le moteur s'arrête (conséquence directe du circuit, pas de phrase du POH : décision notée).
- Procédure (POH p. 3-16, OCR) : passer de BOTH à L puis R pour trouver la magnéto fautive ; essayer d'autres régimes et
  enrichir pour voir si BOTH reste possible ; sinon, rester sur la bonne magnéto et rejoindre l'aérodrome le plus proche.
- Encrassement des bougies (même page) : rugosité légère ; clé de BOTH à L ou R brièvement : une perte nette de
  puissance sur une position désigne bougies ou magnéto ; appauvrir au réglage de croisière ; si ça persiste, essayer
  plus riche ; sinon rejoindre l'aérodrome sur BOTH (une seule magnéto seulement si la rugosité est extrême).

**Non relu** : fréquence et amplitude des ratés d'une magnéto défaillante.

### 1.4 Panne moteur partielle (perte de puissance, ratés)

- POH p. 3-16 « Rough Engine Operation or Loss of Power » (OCR) : causes listées : givrage du carburateur (perte lente de
  régime puis rugosité), bougies encrassées (rugosité légère), magnéto (rugosité soudaine, ratés), pression d'huile
  (section 1.6). Procédures ci-dessus.
- Pas de valeur chiffrée de perte partielle dans le POH ni l'AFH : le lot choisit des paliers (décision notée).

**Non relu** : niveaux de puissance de la panne partielle, rythme des ratés.

### 1.5 Panne moteur totale

- POH p. 3-4 (OCR) :
  - « ENGINE FAILURE IMMEDIATELY AFTER TAKEOFF » : 1. Airspeed -- 65 KIAS (flaps UP), 60 KIAS (flaps DOWN).
    2. Mixture -- IDLE CUT-OFF. 3. Fuel Selector Valve -- OFF. 4. Ignition Switch -- OFF. 5. Wing Flaps -- AS REQUIRED.
    6. Master Switch -- OFF.
  - « ENGINE FAILURE DURING FLIGHT » : 1. Airspeed -- 65 KIAS. 2. Carburetor Heat -- ON. 3. Fuel Selector Valve -- BOTH.
    4. Mixture -- RICH. 5. Ignition Switch -- BOTH (or START if propeller is stopped). 6. Primer -- IN and LOCKED.
  - « EMERGENCY LANDING WITHOUT ENGINE POWER » : 65 KIAS volets rentrés, 60 volets sortis ; mixture IDLE CUT-OFF ;
    robinet OFF ; contact OFF ; volets à la demande (10° recommandés) ; MASTER OFF ; portes déverrouillées avant le
    toucher ; toucher légèrement queue basse ; freins à fond.
- POH p. 3-3 (OCR) : « ENGINE FAILURE DURING TAKEOFF RUN » : Throttle -- IDLE ; Brakes -- APPLY ; Wing Flaps --
  RETRACT ; Mixture -- IDLE CUT-OFF ; Ignition Switch -- OFF ; Master Switch -- OFF.
- Plané : finesse ~9 à 65 KIAS (POH fig. 3-1 p. 3-11, déjà relu : `tests/perf-c172.test.js`). Hélice en moulinet,
  dépression perdue si le régime tombe (le getter `vacuum` du code le fait), alternateur perdu sous ~1 000 tr/min (code).

### 1.6 Pression d'huile

- Marques (POH fig. 2-3 p. 2-6, OCR) : **25 psi** trait rouge mini (ralenti), arc vert **60 à 90 psi**, **115 psi**
  trait rouge maxi ; température d'huile : arc vert 100 à 245 °F, trait rouge 245 °F (lecture OCR « 1000 - 2450F » :
  100 °F à relire) ; compte-tours : arc vert 2 100-2 450 tr/min au niveau de la mer, 2 100-2 575 à 5 000 ft,
  2 100-2 700 à 10 000 ft, trait rouge 2 700 tr/min.
- Procédure « Low Oil Pressure » (POH p. 3-16/3-17, OCR) : si la température d'huile reste normale, manomètre ou clapet
  de surpression défaillant ; une fuite de la ligne du manomètre n'oblige pas à se poser tout de suite (un orifice limite
  la perte d'huile), mais se poser au plus proche pour voir. Perte totale de pression **avec montée de la température
  d'huile** : « there is good reason to suspect an engine failure is imminent » ; réduire la puissance tout de suite,
  choisir un champ, « Use only the minimum power required to reach the desired touchdown spot ».
- AFH p. 18-16 fig. 18-11 (tableau des indications moteur anormales) : figure en image, non lue.
- Le 172P de 1981 lu n'a pas de voyant OIL PRESS décrit en section 7 (seulement le manomètre) ; le code en dessine un
  (`warnings.oilPress`) : décision dans `docs/lot-11-pannes.md`.

**Non relu** : délai entre perte d'huile et serrage du moteur, vitesse de montée de la température d'huile.

### 1.7 Pitot bouché

- Entrée bouchée, trou de purge ouvert : la pression du Pitot s'équilibre avec la statique, le badin **descend à zéro**,
  « not usually instantaneous but happens very quickly » (PHAK p. 8-10, fig. 8-9, relu ; IFH p. 5-2/5-3 : « indicated
  airspeed slowly drops to zero », relu).
- Entrée et purge bouchées : pression du Pitot piégée ; le badin ne suit plus la vitesse, il suit l'altitude : **monte en
  montée, baisse en descente**, figé en palier (PHAK p. 8-10/8-11, fig. 8-10 ; IFH p. 5-3 « the ASI operates like an
  altimeter as the aircraft climbs and descends », relu). Calcul : la lecture vient de `p_total_piégée − p_statique`.
- Cause : humidité, glace, insectes ; remède : réchauffe Pitot (PHAK p. 8-11, relu). Réchauffe du 172P : interrupteur
  PITOT HT, disjoncteur 6 A ; « Pitot heat should be used only as required » (POH p. 7-32, OCR).
- POH 172P : pas de check-list propre au Pitot bouché dans la section 3 lue.

### 1.8 Prise statique bouchée

- Altimètre **figé** à l'altitude du blocage, vario **à zéro** en permanence, badin faux : **trop bas au-dessus** de
  l'altitude du blocage (pression statique piégée trop forte), **trop haut en dessous** (PHAK p. 8-11, fig. 8-11 ;
  IFH p. 5-3, relu).
- Blocage partiel (AFH p. 18-14/18-15, relu) : rien de visible en montée et en croisière ; en descente l'altimètre traîne
  (avion plus haut qu'en vrai), le vario sous-estime, le badin sur-estime ; en remontée le badin peut chuter vers la
  vitesse de décrochage. Remède : ouvrir la prise de secours, en montée ou en descente ; si les aiguilles bougent
  nettement, la garder.
- Prise de secours (IFH p. 5-3, relu) : altimètre un peu plus haut que la réalité, badin plus fort que la vitesse vraie,
  vario qui marque une brève montée puis se stabilise. Prise de secours du 172P : bouton sous la manette des gaz, air de
  la cabine (POH p. 7-32, OCR).
- Procédure « STATIC SOURCE BLOCKAGE (Erroneous Instrument Reading Suspected) » (POH p. 3-8, OCR) : 1. Alternate Static
  Source Valve -- PULL ON. 2. Airspeed -- Consult appropriate calibration tables in Section 5. Sans prise de secours :
  casser la vitre du vario (IFH p. 11-8, relu).
- Étalonnage prise de secours (POH fig. 5-1 feuille 2, p. 5-9, OCR ; colonnes : KIAS prise normale -> KIAS prise de
  secours) :
  - chauffage et aérations fermés, fenêtres fermées : volets rentrés 50->51, 60->61, 70->71, 80->82, 90->91, 100->101,
    110->111, 120->121, 130->131, 140->141 ; volets 10° 40->40, 50->51, 60->61, 70->71, 80->81, 90->90, 100->99,
    110->108 ; volets 30° 40->38, 50->50, 60->60, 70->70, 80->79, 85->83 ;
  - chauffage et aérations ouverts, fenêtres fermées : volets rentrés 40->36, 50->48, 60->59, 70->70, 80->80, 90->89,
    100->99, 110->108, 120->118, 130->128, 140->139 ; volets 10° 40->38, 50->49, 60->59, 70->69, 80->79, 90->88,
    100->97, 110->106 ; volets 30° 40->34, 50->47, 60->57, 70->67, 80->77, 85->81 ;
  - fenêtres ouvertes : volets rentrés 40->26, 50->43, 60->57, 70->70, 80->82, 90->93, 100->103, 110->113, 120->123,
    130->133, 140->143 ; volets 10° 40->25, 50->43, 60->57, 70->69, 80->80, 90->91, 100->101 ; volets 30° 40->25,
    50->41, 60->54, 70->67, 80->78, 85->84.
  (Correspondance colonnes / conditions déduite de l'ordre des en-têtes par l'OCR : à relire sur scan.)

**Non relu** : correction de l'altimètre sur prise de secours (pas de table trouvée dans le POH 172P lu) ; vitesse de
mise en place d'un blocage partiel.

### 1.9 Volets bloqués ou dissymétriques

- Système : volets à fente unique, électriques, levier avec crans à 10° et 20° (au-delà de 10°, pousser le levier à
  droite), disjoncteur FLAP de 10 A (POH p. 7-10, OCR) ; course 0 à 30° (TCDS 3A12, déjà dans le code). Temps de
  sortie : non donné par le POH.
- Volets bloqués (AFH p. 18-10/18-11, relu) : approche et atterrissage sans volets ; distance d'atterrissage jusqu'à
  **+50 %** ; assiette plus cabrée en tour de piste, tour de piste plus large et plus long ; flottement à l'arrondi, ne pas
  forcer l'avion au sol ni trop arrondir (queue).
- Dissymétrie (« split flap », AFH p. 18-11, relu) : un volet bouge, l'autre non ; **roulis vers l'aile qui a le moins de
  volet**, contré aux ailerons (presque à fond aux faibles vitesses) ; **lacet** dû à la traînée du volet sorti, contré
  au palonnier (commandes croisées) ; ne pas se poser avec un vent de travers venant du côté du volet sorti ; approche
  plus rapide que la normale, avion posé sans arrondi excessif, au-dessus de la vitesse de décrochage volets rentrés.
- POH 172P : aucune check-list de panne des volets dans la section 3 lue.

**Non relu** : moments de roulis et de lacet d'un seul volet sorti (à tirer des coefficients de `data/C172pAero.js`
par demi-aile si possible, sinon non relu) ; position où le volet se bloque.

### 1.10 Radio et transpondeur

- Panne de radio en IFR : continuer selon la dernière clairance (route, altitude), **transpondeur sur 7600** (IFH
  p. 11-8, relu ; 14 CFR 91.185). En VFR : continuer en VFR et se poser dès que possible (IFH p. 11-8, relu).
- Le code (`Avionics.js`) alimente les radios par les barres avionique ; la panne d'une radio seule et celle du
  transpondeur n'ont pas d'autre effet chiffré dans les sources.
- Côté français (cartes du jeu) : 7600 aussi (règlement SERA.14083, non relu ici).

### 1.11 Givrage du carburateur forcé

Repris de `CarbIcing.js`, sans nouvelle valeur : perte lente de régime puis rugosité (POH p. 3-16), plein gaz et pleine
réchauffe jusqu'à ce que le moteur tourne rond (p. 3-16), chute de 75 à 150 tr/min à pleine réchauffe (p. 7-15), ratés
pendant la fonte, 15 s au moins (CAA14 p. 8). La panne « forcée » impose la zone de givrage la plus sévère du module
quelle que soit la météo (décision notée).

### 1.12 Instrument bloqué

- IFH p. 11-7 « Analog Instrument Failure » (relu) : une incohérence entre l'horizon et les instruments de performance
  désigne l'instrument en panne ; comparer horizon, coordonnateur et vario ; masquer l'instrument fautif ; essayer de
  rétablir (source d'énergie, secours) ; prévenir le contrôle.
- Effet : aiguille figée à sa dernière valeur (choix du lot ; aucune source ne chiffre le blocage d'une aiguille).

## 2. F-15C Eagle

Le manuel de vol (T.O. 1F-15A-1) n'est pas public en entier : aucune procédure d'urgence ni aucun seuil n'a pu être
relu dans une source primaire. Ce qui est relu :

- Perte d'hydraulique : les entrées d'air passent en position haute de secours (« If the inlet control system fails, if
  hydraulic pressure is lost, or if the pilot selects it, the inlets go to the full up "emergency" position »,
  TM4590 p. 4 du PDF, relu). Les volets du F-15 sont électriques (« electrically powered flaps », TM4590 p. 5 du PDF, relu).
- Commande par les moteurs seuls : avec toutes les gouvernes immobiles, le F-15 se pilote au différentiel de poussée
  (roulis par le dérapage et le dièdre) et à la poussée symétrique (tangage par la stabilité en vitesse), réponse lente,
  phugoïde d'environ 1 min (TM4320 p. 3-4 du PDF, relu) ; atterrissages faits ainsi par la NASA (TM4590).
- Moteurs : deux Pratt & Whitney F100 à postcombustion, à 4,25 ft l'un de l'autre (TM4590 p. 4 du PDF, relu).

Non relu (source secondaire : article de R. S. Andrews, ingénieur hydraulique chez McDonnell, reproduit par f15sim.com,
d'après le *Product Support Digest* de McDonnell, 1975) : trois circuits indépendants PC-1, PC-2 et UTILITY ; PC-1 et
PC-2 pour les commandes de vol, UTILITY pour le reste et en secours des commandes ; un seul circuit suffit pour voler et
se poser ; train, freins et direction de secours par l'accumulateur du JFS. Pas de pression de service ni de voyant
relevés. Panne d'un réacteur, rallumage en vol, voyants (GEN, HYD, ENG FIRE...), procédures : **non relus** (garder ce
que fait `JetSystems.js` et `F15Warnings.js`, marqué non relu).

## 3. Robinson R44 II

Sources : R44 section 2 p. 2-2 (approuvée 7 mai 2019) et p. 2-7 (21 oct. 2016), section 3 (dates par page
ci-dessous), section 7 p. 7-6 (révisée 21 oct. 2016), 7-9 (21 oct. 2016), 7-2, 7-12 (17 nov. 2021), 7-25 et 7-26 (11 mai 2020). Tout **relu**
(texte du PDF de l'éditeur).

### 3.1 Limites (R44 p. 2-2, p. 2-7)

- Rotor, moteur en marche : 101 % (404 tr/min) mini, 102 % (408 tr/min) maxi ; moteur coupé : 90 % (360 tr/min) mini,
  108 % (432 tr/min) maxi ; fonctionnement passager sous 101 % permis pour l'entraînement aux urgences. Compte-tours
  rotor : trait rouge bas 90 %, arc vert 90-108 %, trait rouge haut 108 %.
- Moteur IO-540-AE1A5 : 102 % (2 718 tr/min) en continu, 105 % (2 800 tr/min) en passager. Compte-tours moteur : arc vert
  101-102 %. Le code (100 % = 2 665 tr/min, régulateur à 102 %) est cohérent.
- Pression d'huile : 25 psi mini au ralenti, 55 psi mini en vol, 95 psi maxi en vol, 115 psi maxi au démarrage et à la
  chauffe ; température d'huile maxi 245 °F (118 °C) ; culasses 500 °F (260 °C).

### 3.2 Panne moteur (R44 p. 3-1 à 3-3)

- Signes (p. 3-1, approuvée 21 oct. 2016) : klaxon LOW RPM le plus souvent ; panne moteur : changement de bruit, **lacet
  du nez à gauche**, voyant OIL, régime moteur qui baisse ; panne de transmission : bruit ou vibration, lacet à droite ou
  à gauche, **régime rotor qui baisse pendant que le régime moteur monte**.
- Au-dessus de 500 ft sol (p. 3-2, 21 fév. 2014) : baisser le collectif tout de suite ; plané stable vers **70 KIAS** ;
  régime rotor tenu entre **97 et 108 %** au collectif (collectif en bas si l'appareil est trop léger pour dépasser
  97 %) ; choisir le terrain, face au vent si possible ; rallumage possible si le temps le permet ; sinon couper
  contacts et robinet ; arrondi au cyclique vers **40 ft**, cyclique en avant vers **8 ft** pour remettre à plat, collectif
  levé juste avant le toucher.
- Entre 8 et 500 ft : mêmes gestes sans le plané ni le rallumage. Sous 8 ft (p. 3-3, 3 oct. 2002) : pied droit pour
  empêcher le lacet, laisser descendre, collectif levé juste avant le toucher.
- Distance de plané maxi (p. 3-3) : ~90 KIAS, rotor ~90 %, finesse ~4,7 (1 NM pour 1 300 ft). Taux de descente mini :
  ~55 KIAS, rotor ~90 %, ~1 350 ft/min, finesse ~4 (1 NM pour 1 500 ft). Sous 500 ft, remonter le rotor à 97 % au moins.
- Rallumage en vol (p. 3-3) : pas sous **2 000 ft sol**, pas si le moteur est suspect ; mixture OFF, gaz fermés, démarreur,
  mixture enrichie lentement pendant le lancement.
- Voyant OIL (p. 3-8, 3 oct. 2002) : perte de puissance ou de pression d'huile ; vérifier le compte-tours moteur, puis le
  manomètre ; perte de pression confirmée : se poser immédiatement (sinon dégâts graves, panne possible). Le voyant
  vient d'un manocontact indépendant du capteur du manomètre (p. 7-25).

### 3.3 Régulateur (gouverneur)

- Fonctionnement (p. 7-6) : il tient le régime moteur en tournant la poignée des gaz par un embrayage à friction que le
  pilote surmonte facilement ; actif seulement **au-dessus de 80 %** de régime moteur ; interrupteur au bout du collectif
  de droite ; il peut ne pas empêcher les survitesses et sous-vitesses de manœuvres brutales ; en altitude densité
  élevée, sa réponse peut être trop lente.
- Panne (p. 3-7, 7 mai 2019) : « If engine RPM governor malfunctions, grip throttle firmly to override the governor,
  then switch governor off. Complete flight using manual throttle control. » Voyant GOV OFF quand il est coupé (p. 3-10,
  11 mai 2020). Régulateur et alarme LOW RPM hors service si BATTERY et ALT sont tous deux coupés (p. 3-6, note).
- Voyant FULL THROTTLE (si installé, p. 3-10) : moteur presque plein gaz, le régulateur ne peut plus tenir le régime ;
  baisser le collectif.
- Forme de la panne (régulateur qui pousse ou qui tire la poignée, vitesse) : **non relu**, aucune description.

### 3.4 Embrayage

- Fonctionnement (p. 7-9) : vérin électrique qui tend les courroies en levant la poulie haute ; il s'arrête à la bonne
  tension ; voyant CLUTCH allumé tant que le circuit du vérin est sous tension (embrayage, débrayage, retension) ; les pales
  doivent commencer à tourner **dans les 5 s** après l'embrayage ; fusible grillé : moteur du vérin arrêté, voyant
  allumé ; disjoncteur ouvert : ni tension ni voyant. Ne jamais décoller voyant CLUTCH allumé.
- En vol (p. 3-9, 17 nov. 2021) : le voyant peut s'allumer un instant pour retendre les courroies (normal) ; s'il
  clignote ou reste allumé plus de **10 s** : tirer le disjoncteur CLUTCH, se poser dès que possible ; autres signes de
  panne de transmission : réduire la puissance et se poser immédiatement, prêt à l'autorotation.
- Roue libre dans la poulie haute (p. 7-2) : le moteur entraîne le rotor, jamais l'inverse (déjà dans le code).

**Non relu** : durée totale de tension des courroies (code : 20 s), patinage d'une courroie détendue.

### 3.5 Régime rotor

- Klaxon et voyant LOW RPM sous **97 %** (capteur à l'arrière de la boîte principale), coupés collectif en bas
  (p. 3-10, 3-11, 7-25/7-26) ; pour remonter : baisser le collectif, ouvrir les gaz, en vol en avant cyclique en arrière.
- Avertisseur de survitesse (appareils récents, p. 3-11) : modulation dans le casque à l'approche de **108 %** ; lever le
  collectif.
- Décrochage du rotor : la page du POH R44 II lue ne le chiffre pas ; « 80 % plus 1 % par 1 000 ft » vient d'une copie
  tierce du POH (Scribd) : **non relu**.

### 3.6 Autres voyants du R44 utiles au lot

- ALT (p. 3-10) : tension basse, alternateur peut-être en panne ; délester, couper ALT puis le remettre après 1 s ;
  s'il reste allumé, se poser dès que possible ; sans alternateur, risque de perdre l'alimentation des compte-tours.
  Réseau **28 V** (p. 7-12). Une ligne protégée par fusible garde les compte-tours sur la batterie même BATTERY coupé
  (p. 7-12, p. 3-7).
- LOW FUEL (p. 3-9) : ~3 gal utilisables, **10 min** de croisière ; retard de 2 s contre le ballottement (p. 7-26).
- Hydraulique (p. 3-7) : commandes dures, retour vibrant possible ; HYD vérifier ON, sinon OFF ; se poser dès que
  possible. Compte-tours en panne (p. 3-7) : se servir de l'autre ; si doute, laisser le régulateur et se poser.
- MR TEMP, MR CHIP, TR CHIP, ENG FIRE, AUX FUEL PUMP, FUEL FILTER, STARTER ON, BRAKE, CARBON MONOXIDE : p. 3-8 à 3-10
  (hors des pannes demandées par le lot).
