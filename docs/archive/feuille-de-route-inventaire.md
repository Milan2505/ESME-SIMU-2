# Feuille de route archivée : inventaire des points encore ouverts (US-001)

Inventaire du 16/12/2026, fait au déplacement de `docs/feuille-de-route.md` dans `docs/archive/feuille-de-route.md`
(contenu inchangé, `git mv`). Les numéros de ligne renvoient à `docs/archive/feuille-de-route.md`. Chaque point encore
ouvert (« reste à faire », « Ouvert », « Non fait », « non relu », « Suite possible », lot pas commencé) est rapproché
du récit du backlog (`docs/backlog.md`) qui le couvre.

Propositions :
- « couvert par US-xxx » : le récit existe déjà (statut Idée compris : il attend sa condition) ;
- « nouveau récit » : carte écrite dans le backlog (US-144 à US-147, priorité basse, à planifier).

Les 7 points d'abord proposés « à abandonner ? » sont devenus les récits P1 US-148 à US-154 (décision de Milan du
16/12/2026 : rien n'est abandonné ; recherche de sources d'abord, correction du jeu si une source chiffre, sinon compte
rendu à Milan ; US-153 est une vraie fonction à ajouter).

Bilan : 90 points ouverts ; 78 couverts par un récit existant ; 5 couverts par 4 nouveaux récits (US-144 à US-147) ;
7 couverts par les récits US-148 à US-154 (décision de Milan du 16/12/2026). Aucun point « à abandonner ? ».

## Tableau

| # | Point ouvert (lignes de la feuille de route) | Récit qui le couvre | Proposition |
|---|---|---|---|
| 1 | Carte Mer : le Cessna garde le modèle simplifié, catapulte et brins pilotent ses champs internes (154-156) | US-030 | couvert par US-030 |
| 2 | Initiation : étape « 900 pieds » (volets rentrés, phare éteint) sans source (163-164) | US-034.14 | couvert par US-034.14 |
| 3 | Jeu au clavier : dépassement de l'inclinaison de 15° (joueur à 0,35 s) ; leçons et KAP 140 testés sans palonnier automatique (168-171) | US-031 | couvert par US-031 |
| 4 | Vrille : vitesse qui monte dès le 2e tour, ~1,5 s par tour, « surtout à droite » non reproduit, centrage arrière décroché 6 tours (179-182) | US-057 (Idée) | couvert par US-057 |
| 5 | Décrochage réaliste : 238 ft perdus lisse moteur réduit (POH : 230 ft) ; avertisseur, buffet, tremblements sans test propre (186-188, 190-191) | US-037 | couvert par US-037 |
| 6 | Décrochage réaliste : vrille prolongée moins décrochée aux 6e et 7e tours (189-190) | US-057 (Idée) | couvert par US-057 |
| 7 | Décrochage réaliste : ailerons braqués aile décrochée, inclinaison de 65 à 180°, amplitude non sourcée (188-189) | US-148 | couvert par US-148 (décision de Milan du 16/12/2026) |
| 8 | Suite du lot 1 : même travail pour le F-15 (CL et CD selon Mach, commandes électriques) ; lot 13 (193, 668) | US-033 | couvert par US-033 |
| 9 | Périphériques : disposition des préréglages non essayée sur le vrai matériel (228-231) | US-032 | couvert par US-032 |
| 10 | Lot 3, non relu : givrage et fonte, perte de puissance, réchauffe, tirette (fig. 7-2), thermiques (278-281) | US-034.6 | couvert par US-034.6 |
| 11 | Turbulence de Dryden à σ constant au-dessus de 2 000 ft (281) | US-038 | couvert par US-038 |
| 12 | Scan du POH D1251-13 à relire pour les pages citées (285) | US-034.2 | couvert par US-034.2 |
| 13 | KAP 140, non relu : inclinaison, VS, servos, présélection, tonalités, PFT, disposition des touches (325-326) | US-034.5 | couvert par US-034.5 |
| 14 | Indicateur de dépression : aucune panne de pompe à vide simulée (327) | US-039 | couvert par US-039 (à confirmer : la leçon « Pannes » du lot 11 simule la dépression) |
| 15 | Effets de nuit et d'orage sur l'ADF non simulés (328) | US-059 (Idée) | couvert par US-059 |
| 16 | Débriefing : seuils « non relu » (toucher ferme, axe, inclinaison sous 500 ft, gaz au toucher, +3,0 g, finale) (364-365) | US-034.7 | couvert par US-034.7 |
| 17 | Vol d'une autre carte : débriefing seulement, pas de rejeu 3D (368) | US-041 | couvert par US-041 |
| 18 | Panne en campagne : le jeu ne juge pas un champ quelconque (399) | US-042 | couvert par US-042 |
| 19 | Perte d'altitude aux décrochages non notée ; vrille notée sur le POH seulement (399-401) | US-058 (Idée) | couvert par US-058 |
| 20 | Gains des démonstrations réglés au banc, non relus (401) | US-034.8 | couvert par US-034.8 |
| 21 | Étape avec `wait` déjà accomplie pendant l'attente sautée (401-402) | US-026 | couvert par US-026 |
| 22 | Provence : CTR AIX ramenée à un cercle de 4 NM (452) | US-047 | couvert par US-047 |
| 23 | Provence : pas de déclinaison magnétique (caps vrais) (452-453) | US-060 (Idée) | couvert par US-060 |
| 24 | Provence : plan au sol du jeu, seuils aux bouts de la piste revêtue (454-455) | US-048 | couvert par US-048 |
| 25 | Provence : Wardog indisponible (un seul aérodrome) (455) | US-061 (Idée) | couvert par US-061 |
| 26 | Provence, non relu : licence SIA, secteur SIV, TMA, centre commercial du vent arrière (456-457) | US-034.9 | couvert par US-034.9 |
| 27 | `MemoryInventory` ne compte pas le tas JavaScript (grille du relief : 25,6 Mo) (458-459) | US-013 | couvert par US-013 |
| 28 | Publication par GitHub Actions à mettre en service dans les réglages du dépôt (486-487) | US-004.2 | couvert par US-004.2 |
| 29 | Textures KTX2 / Basis (mémoire de la carte graphique, `*-mobile.glb`) (491-492, 512-513) | US-004.5 | couvert par US-004.5 |
| 30 | Historique git : réécriture ciblée validée, rien d'exécuté (492) | US-004.6 | couvert par US-004.6 |
| 31 | Précache pour un démarrage hors ligne (point 4 du lot 8) pas fait (492-493) | US-004.4 | couvert par US-004.4 |
| 32 | Allègements écartés à remesurer : `mergeStatic`, textures par tranches, afficheurs par zone (499-500) | US-062 (Idée) | couvert par US-062 |
| 33 | Aucun test ne verrouille les gains du 26/11 (appels de dessin, identité au pixel) (501) | US-029 | couvert par US-029 |
| 34 | F-15 et R44 libérés au changement d'appareil (~45 Mo sur iPhone) (514) | US-005.17 | couvert par US-005.17 |
| 35 | `r44-cockpit-mobile.glb` (514) | US-023 | couvert par US-023 |
| 36 | Cache des livrées du R44 (514-515) | US-049 | couvert par US-049 |
| 37 | Ciel étoilé en 2048 sur iPhone (515) | US-005.16 | couvert par US-005.16 |
| 38 | Vraie livrée des avions garés (515-516) | US-050 | couvert par US-050 |
| 39 | Menu fluide : fermeture de la page vide au premier lancement (535) | US-051 | couvert par US-051 |
| 40 | Lot 9 : trois moteurs de son mis à jour à chaque image ; `tabletApi.jet()` / `heli()` (562-564) | US-052 | couvert par US-052 |
| 41 | Lot 9, pas déplacé : `AIRCRAFT_LOOP`, `setAircraftType`, `buildWorld`, `updateView`, `updateCabinOverlay`, météo, fenêtre multijoueur ; objet `S` à réduire (590-591, 595-596) | US-063 (Idée) | couvert par US-063 |
| 42 | Lot 10 : munitions non vérifiées (illimitées) (620) | US-064 (Idée) | couvert par US-064 |
| 43 | Lot 10 : seuils de `LinkQuality.js` non relus (622) | US-034.10 | couvert par US-034.10 |
| 44 | Lot 12 : `checklist.openFor(id)` à appeler par les pannes du lot 11 (651-652) | US-025 | couvert par US-025 |
| 45 | Lot 12 : libellés et pages des check-lists non relus (653) | US-034.3 | couvert par US-034.3 |
| 46 | Lot 17 : interface en anglais (673, 950) | US-055 | couvert par US-055 |
| 47 | Lot 18 : chasse aux valeurs « non relu » (674) | US-034 | couvert par US-034 |
| 48 | Lot 19 : réalité virtuelle WebXR (675, 951) | US-056 | couvert par US-056 |
| 49 | Lot 11 : volets dissymétriques non montrés sur le modèle 3D (689) | US-044 | couvert par US-044 |
| 50 | Lot 11 : F-15 sans hydraulique, pilotage aux moteurs et lacet de poussée dissymétrique (689-690) | US-033.8 | couvert par US-033.8 |
| 51 | Lot 11 : pilote de test de la leçon qui ne lirait que les instruments (690-691) | US-043 | couvert par US-043 |
| 52 | Lot 11, non relu : batterie, gyros, huile, F-15, autorité, PITOT HT (692-693) | US-034.4 | couvert par US-034.4 |
| 53 | Diagnostic : erreur WebGL 1281 en Ultra après changements de hauteur du soleil ; piste `program.isReady()` (711-714, 746-748) | US-018 | couvert par US-018 |
| 54 | Diagnostic : historique des nuages remis à zéro après un déplacement de l'avion par le test (Bas) (714-715) | US-053 | couvert par US-053 |
| 55 | Fausse alerte « fuite-memoire-gpu » au changement de préréglage (730-743) | US-020 | couvert par US-020 |
| 56 | Erreur WebGL 1280 au chargement (GTX 1660 Ti, Ville, C172) (744-746) | US-019 | couvert par US-019 |
| 57 | Images de rendu de 54 à 93 ms en vol sur batterie (756-758) | US-022 | couvert par US-022 |
| 58 | Relief : versions grossières des dalles faites dans l'image après un changement de préréglage ; gain à mesurer (765-769) | US-005.10 | couvert par US-005.10 (critère « après un changement de préréglage ») |
| 59 | `pas-manques` dans les deux premières minutes du vol (délai de stabilisation) (770-772) | US-010 (Fait, v0.908) | couvert par US-010 (délai écarté : il masquerait un vrai gel) |
| 60 | Lot 13a : à vérifier sur appareil réel (Intel 2560 × 1440, CPU ralenti) (786-787) | US-005.19 | couvert par US-005.19 |
| 61 | `Settings._load` remet le préréglage de l'appareil à chaque visite (788-789) | US-005.15 | couvert par US-005.15 |
| 62 | `resolution-rafale` de la v653 inexpliquée (790-792) | US-036 | couvert par US-036 |
| 63 | `tools/diagnostic.mjs lire` ne lit pas le fichier « Envoyer le rapport » (793-794) | US-027 | couvert par US-027 |
| 64 | `tools/mesure-premier-vol.mjs` : écrasements non signalés, une mesure par condition (795-796) | US-028 | couvert par US-028 |
| 65 | `test:images` rouge : programmes dessinés pour la première fois en vol (797-801) | US-014 | couvert par US-014 |
| 66 | `compileScene` : écran de chargement figé de 0,1 à 2,6 s (814-816) | US-021 | couvert par US-021 |
| 67 | Programme `depth` compilé pendant un rendu du préchauffage sous WebKit (55 ms, 1 lancement sur 8) (817-818) | aucun | nouveau récit : US-146 |
| 68 | Liste des à-coups limitée aux 40 derniers : un appareil lent chasse les plus anciens à l'entrée dans la carte (819-820) | aucun | nouveau récit : US-147 |
| 69 | À-coups de 220 et 189 ms et rendu de 144 ms au chargement de la page (avant le menu, iPad v725) non enquêtés (820-821) | US-149 | couvert par US-149 (décision de Milan du 16/12/2026) |
| 70 | Lot 15, non relu : durée du PCL, fenêtre de 5 s, terrains inventés, projecteur rouge, fenêtres et lampadaires, Lune agrandie (848-850) | US-034.11 | couvert par US-034.11 |
| 71 | Lot 15 : feux du prolongement d'arrêt SWY 14 (851) | US-045.1 | couvert par US-045.1 |
| 72 | Lot 15 : la Tour répond encore la nuit (851) | US-045.2 | couvert par US-045.2 |
| 73 | Lot 15 : Voie lactée du panorama non orientée (852) | US-045.3 | couvert par US-045.3 |
| 74 | Lot 15 : clair de lune sans effet de la phase (852) | US-045.4 | couvert par US-045.4 |
| 75 | Lot 16, non relu : œil de la tour de LFMA, vigies, passerelle, spectateur et LSO (869-870) | US-034.12 | couvert par US-034.12 |
| 76 | Lot 16 : modèle 3D de la tour de LFMA à sa place du plan type (871-872) | US-046 | couvert par US-046 |
| 77 | R44 : arrondi près de la limite avant du centrage, 33 échecs sur 54 (914-916, 939-941) | US-129 | couvert par US-129 |
| 78 | R44 : loi d'arrondi du banc et de la démonstration (ballon, nez ~30°, rotor 111-116 %) (917-919, 942) | US-129 | couvert par US-129 |
| 79 | R44 : descente de l'autorotation à 930 kg ~1 500-1 780 ft/min, au-dessus du « usually less than 1 500 ft/min » de SN-38 (920-921) | US-150 | couvert par US-150 (décision de Milan du 16/12/2026) |
| 80 | R44 : badin de la cabine (arc jaune, hachures) et aiguille (922-923, 934-938) | US-040, US-133 | couvert par US-040 et US-133 |
| 81 | R44 : VH 106 KTAS contre 108 ; HOGE 4 805 ft contre ~4 400 (924-925, 943) | US-151 | couvert par US-151 (décision de Milan du 16/12/2026) |
| 82 | R44 : régulateur lent en altitude non modélisé (POH p. 7-6, sans chiffre) (926, 943) | US-152 | couvert par US-152 (décision de Milan du 16/12/2026) |
| 83 | R44 : rotor décroché, « nez qui pique » de SN-24 non reproduit (926-927, 943) | aucun | nouveau récit : US-144 |
| 84 | R44 : pales dans la poutre non modélisées (927) | US-153 | couvert par US-153 (décision de Milan du 16/12/2026) |
| 85 | R44 : décrochage de pale reculante loin au-delà de la Vne sous 2 000 ft (927-928) | US-154 | couvert par US-154 (décision de Milan du 16/12/2026) |
| 86 | R44 : à 1 134 kg, collectif levé dans l'anneau, régime effondré (~59 %) et descente jusqu'à ~3 500 ft/min (929) | aucun | nouveau récit : US-144 |
| 87 | Lot 14, non relu : `docs/lot-14-r44.md` § 5 (930-932) | US-034 (US-034.1 : inventaire, lot 14 compris) | couvert par US-034 |
| 88 | R44 : leçons de plus (stationnaire, anneau, faible G) (943) | aucun | nouveau récit : US-145 |
| 89 | Mesures du constat faites sur `FlightModel.js` seul (sans relief, vent ni turbulence) (957) | US-065 (Idée) | couvert par US-065 |
| 90 | Audit détaillé d'ATC.js, Weapons.js, City.js et des cabines 3D (958) | US-054 | couvert par US-054 |

## Points d'abord proposés « à abandonner ? », devenus récits (décision de Milan du 16/12/2026)

Raison notée à l'inventaire, gardée comme état actuel dans chaque récit (pas comme motif d'abandon).

| # | Point | État actuel |
|---|---|---|
| 7 | US-148 : Amplitude de l'inclinaison au décrochage ailerons braqués (65 à 180°) | Sens conforme à l'AFH p. 5-14 ; aucune source chiffrée de l'amplitude trouvée à l'inventaire. |
| 69 | US-149 : À-coups de 220 / 189 ms et rendu de 144 ms au chargement de la page (iPad v725) | Rapport ancien (v725), jamais reproduits ; les images hors vol de l'iPad sont remesurées par US-139 (v767) et le menu par US-051. |
| 79 | US-150 : Descente d'autorotation à 930 kg au-dessus de 1 500 ft/min (SN-38) | SN-38 ne chiffre pas (« usually ») ; critère écarté de la leçon par Milan (D51, 12/12/2026) ; taux mini et finesse du POH p. 3-3 tenus. |
| 81 | US-151 : VH 106 KTAS contre 108 ; HOGE 4 805 ft contre ~4 400 | HOGE dans la tolérance du test sourcé ; VH bornée par la finesse du plané maxi (D34). |
| 82 | US-152 : Régulateur lent en altitude | POH p. 7-6 sans chiffre ; le lot 14 a décidé « pas d'effet ajouté sans chiffre ». |
| 84 | US-153 : Pales dans la poutre (rotor décroché) | Non modélisé, aucune source chiffrée trouvée à l'inventaire ; le crash couvre l'issue. Vraie fonction à ajouter (Milan). |
| 85 | US-154 : Décrochage de pale reculante loin au-delà de la Vne sous 2 000 ft | Écart expliqué par D37 : la plaque basse de Vne est bornée par autre chose que le décrochage de pale. |

## Points relus, déjà clos par une décision (pas d'action)

- Manche lâché dans la turbulence des nuages : dérive à ~12° d'inclinaison, spirale lente conforme UIUC, laissée telle
  quelle (169-171).
- Joueur naïf au clavier : test réglé sur les valeurs obtenues, décision du 20/11/2026 (172-175).
- Météo réelle en multijoueur : faite le 03/12/2026 ; ciel choisi par chaque joueur, comme les météos préréglées
  (282-284).
- Réchauffe carburateur en remise de gaz : vérifié en vol le 21/11/2026 (329).
- Rejeu du F-15 et du R44 : fait (01/12 et 03/12/2026) (366-368).
- Scénarios des leçons du lot 6 non soumis : à la demande de Milan (387).
- Piste 14/32 au lieu de 15/33 (décision du 29/11/2026) ; ni VOR ni ILS à LFMA (AIP) (450-453).
- Lot 9 : boucle d'images et scripts en ligne d'`index.html` laissés en place, raisons écrites (587-594).
- Écarts du R44 relevés au lot 11 : corrigés au lot 14 (691).
- Section 5 : jeu non lancé dans un navigateur à l'époque du constat : fait depuis le lot 0 (956).
