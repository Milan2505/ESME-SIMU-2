# Lot 14 : sources du R44

Relevé du 11/12/2026. Prolonge `docs/lot-11-sources.md` (section 3 : limites, panne moteur, régulateur, embrayage, régime
rotor, voyants : déjà relus, repris ici seulement quand le lot 14 s'en sert). Carte du code : `docs/lot-14-carte.md` ;
écarts mesurés et plan : `docs/lot-14-r44.md`.

## 0. Variante, documents, degré de lecture

**Variante modélisée : Robinson R44 II (nom commercial « Raven II »), POH RTR 462.** Décision prise d'après le code
(`R44_HELI.label` « Robinson R44 Raven II », `R44Systems.js` : IO-540 à injection, 2 665 tr/min = 100 %, régulateur à
102 %, sans réchauffe carburateur) et le lot 11 (POH R44 II, PDF de l'éditeur). « Raven II » et « R44 II » désignent le
même appareil (le Clipper II est la version à flotteurs, hors jeu). Le POH R44 II couvre deux stabilisateurs
horizontaux (SN-11, POH p. 5-7) : le jeu ne les distingue pas (décision au plan, `docs/lot-14-r44.md`).

Marques de lecture (mêmes règles qu'au lot 11) :

- **relu** : lu dans le PDF de l'éditeur (texte extrait page par page, ou page rendue en image pour les tableaux et les
  abaques), page et date d'approbation FAA vérifiées.
- **abaque** : valeur lue sur une figure du PDF de l'éditeur (page rendue à 5× ; précision de lecture donnée). Utilisable
  dans le code avec cette mention et sa tolérance.
- **éditeur, non approuvé** : site ou brochure de Robinson (marketing, hors manuel approuvé) ; recoupement seulement.
- **non relu** : aucune source primaire relue ; à écrire « non relu » dans le code et à garder dans la liste « Non relu »
  du plan.

| Clé | Document | Où (téléchargé le 11/12/2026) |
|---|---|---|
| POH | Robinson, *R44 II Pilot's Operating Handbook* (RTR 462), sections 1 à 10, dates FAA par page | robinsonheli.com > Publications ; fichiers `robinsonstrapistorprod.blob.core.windows.net/uploads/assets/r44ii_poh_<n>_<clé>.pdf` : 1 `b4fce9d9be`, 2 `4c17ab4577`, 3 `d503a5c639`, 4 `13dccff3ed`, 5 `51ab31a1ff`, 6 `1082c5edde`, 7 `e5154ae439`, 9 `0289b54d2c`, 10 `96d86283bf` (l'ancienne adresse `robinsonheli.com/wp-content/uploads/…` du lot 11 rend 404) |
| SN | Safety Notices, POH section 10 (même PDF ; SN-11 aussi en fichier séparé `SN_11_July_2025_36d68b4576.pdf`, révision juillet 2025) | idem |
| HFH | FAA, *Helicopter Flying Handbook* FAA-H-8083-21 (édition B de 2019 d'après faa.gov ; page de garde non lue), chapitre 2 « Aerodynamics of Flight » et chapitre 11 « Helicopter Emergencies and Hazards » | faa.gov, `…/helicopter_flying_handbook/hfh_ch02.pdf`, `hfh_ch11.pdf` |
| ACS | FAA, *Private Pilot for Rotorcraft Category Helicopter Rating ACS*, FAA-S-ACS-15 (novembre 2023, avec Change 1) | faa.gov, `training_testing/testing/acs/private_helicopter_acs_15.pdf` |
| SITE | Robinson, page « R44 Raven II & Clipper II », tableau Specifications | robinsonheli.com/helicopters/r44-raven-ii-clipper-ii |
| BROCH | Robinson, brochure R44 2024 (citée par le moteur de recherche ; PDF non ouvert) | shop.robinsonheli.com (adresse en 404 ce jour) |

## 1. Section 1 : généralités (relu)

- p. 1-4 (révisée 26 janv. 2024) : rotor principal bipale, balancier libre (« free to teeter and cone, rigid inplane »),
  diamètre **33 ft** (10,06 m), corde **10,0 in** à l'emplanture, **10,6 in** en bout, vrillage **-6°**, vitesse en bout
  de pale **705 ft/s à 102 %** (vérifie 400 tr/min et 5,03 m : 214,9 m/s = 705 ft/s). Rotor anticouple bipale, **58 in**,
  corde 5,1 in, précône 1°, **614 ft/s à 102 %** (soit ~2 380 tr/min à 100 %, rapport 5,95 au rotor principal ; le code
  prend 6). Transmission : courroies, rapport 0,778:1, roue libre à cliquets (« sprag »), renvoi 11:57 au rotor principal
  (rapport moteur/rotor 6,66), 31:27 vers l'anticouple.
- p. 1-5 (3 oct. 2002) : Lycoming IO-540-AE1A5, six cylindres, injection, atmosphérique ; **puissance maxi continue
  205 BHP à 2 718 tr/min** (102 %) ; **décollage 5 min : 245 BHP à 2 718 tr/min**.
- p. 1-6 (21 oct. 2016) : compte-tours en % de **2 665 tr/min moteur** et **400 tr/min rotor** ; TOP limité à 5 min ;
  définitions (VH : vitesse en palier stabilisé à la puissance maxi continue ; altitude critique : altitude où les pleins
  gaz donnent la puissance maxi permise).
- p. 1-7 (5 oct. 2011) : origine des stations à **100 in devant l'axe du mât**.

## 2. Section 2 : limitations (relu)

- p. 2-1 (21 fév. 2014) : **Vne 130 KIAS jusqu'à 2 200 lb (998 kg)**, **120 KIAS au-delà**, **autorotation 100 KIAS** ;
  réductions avec l'altitude et la température : plaque p. 2-9 ; 100 KIAS maxi au-dessus de la puissance maxi continue et
  porte(s) enlevée(s).
- p. 2-2 (7 mai 2019) : rotor moteur en marche **101-102 %** (transitoire sous 101 % permis pour l'entraînement aux
  urgences) ; moteur coupé **90-108 %** ; moteur 102 % continu, 105 % transitoire ; huile 25 / 55 / 95 / 115 psi, 118 °C ;
  culasses 260 °C ; plaque de pression d'admission p. 2-9.
- p. 2-3 (21 fév. 2014) : **masse maxi 2 500 lb (1 134 kg)**, **mini 1 600 lb (726 kg)** ; 300 lb par siège bagages
  compris ; 50 lb par soute ; centrage : figure p. 2-4 ; pilote seul ≥ 150 lb (68 kg) portes montées : centrage dans les
  limites.
- p. 2-4 (21 fév. 2014), **abaque** (lecture ±0,2 in, ±20 lb) : enveloppe longitudinale (station en in, masse en lb) :
  (92,0 ; 1 600) - (92,0 ; 2 300) - (93,0 ; 2 500) - (98,0 ; 2 500) - (102,5 ; 2 100) - (102,5 ; 1 600) ; axe du mât à
  la station 100. Latéral : ±3,0 in jusqu'à la station 100, se resserre à ~±1,5 in à 102,5 (lecture ±0,3 in). Note de la
  figure : centrage avant le plus avant avec le plein pour rester dans les limites sans carburant.
- p. 2-5 (révisée 26 janv. 2024) : **« Low-G cyclic pushovers prohibited »** ; mise en garde : une poussée sur le cyclique
  depuis le palier ou après une ressource met en faible facteur de charge (quasi-apesanteur) et peut faire perdre le
  contrôle latéral ; pour en sortir, **cyclique en arrière doucement** ; si un roulis commence, **cyclique arrière doux
  pour recharger le rotor AVANT le cyclique latéral**. Vol régulateur coupé interdit (sauf panne, entraînement) ;
  altitude-densité maxi **14 000 ft** ; 9 000 ft sol maxi ; pilote seul en place avant droite.
- p. 2-6 (7 mai 2018) : réservoirs à vessie : principal 30,5 gal (29,5 utilisables), auxiliaire 17,2 gal (**17,0
  utilisables**), ensemble 47,7 (46,5).
- p. 2-7 (21 oct. 2016) : badin **arc vert 0-110, jaune 110-130, hachures rouges 100 (Vne moteur coupé), trait rouge
  130** ; compte-tours rotor trait bas 90 %, vert 90-108 %, trait haut 108 % ; moteur 101-102 %. p. 2-8 : admission arc
  vert 15,0-23,3 inHg, jaune 19,1-26,1, trait 26,1.
- p. 2-9 (3 oct. 2002), **plaques relues sur la page rendue** :

  *Limite de pression d'admission, puissance maxi continue (inHg)* ; pour la puissance de décollage (5 min), **ajouter
  2,8 inHg** :

  | Hp (ft) | -30 °C | -20 | -10 | 0 | 10 | 20 | 30 | 40 |
  |---|---|---|---|---|---|---|---|---|
  | 0 | 21,5 | 21,8 | 22,1 | 22,4 | 22,6 | 22,9 | 23,1 | 23,3 |
  | 2 000 | 20,9 | 21,2 | 21,5 | 21,8 | 22,1 | 22,3 | 22,5 | 22,8 |
  | 4 000 | 20,4 | 20,7 | 21,0 | 21,3 | 21,5 | 21,8 | 22,0 | 22,2 |
  | 6 000 | 19,9 | 20,2 | 20,5 | 20,8 | 21,0 | 21,3 | 21,5 | 21,7 |
  | 8 000 | 19,5 | 19,8 | 20,1 | 20,3 | 20,6 | 20,8 | 21,0 | 21,3 |
  | 10 000 | 19,1 | 19,4 | 19,6 | 19,9 | pleins gaz | | | |
  | 12 000 | pleins gaz | | | | | | | |

  *Vne (KIAS), 2 200 lb et moins* ; **au-delà de 2 200 lb : -10 KIAS ; en autorotation : -30 KIAS** :

  | Hp (ft) | -30 °C | -20 | -10 | 0 | 10 | 20 | 30 | 40 |
  |---|---|---|---|---|---|---|---|---|
  | 0 | 130 | 130 | 130 | 130 | 130 | 130 | 130 | 130 |
  | 2 000 | 130 | 130 | 130 | 130 | 130 | 130 | 127 | 123 |
  | 4 000 | 130 | 130 | 130 | 130 | 126 | 122 | 118 | 114 |
  | 6 000 | 130 | 130 | 126 | 122 | 117 | 113 | 108 | 103 |
  | 8 000 | 126 | 122 | 117 | 112 | 107 | 101 | 96 | 91 |
  | 10 000 | 117 | 112 | 106 | 101 | 95 | 90 | 85 | vol interdit |
  | 12 000 | 107 | 101 | 95 | 89 | vol interdit | | | |
  | 14 000 | 95 | 89 | vol interdit | | | | | |

- p. 2-11 (21 oct. 2016) : plaque « LOW-G PUSHOVERS PROHIBITED ».

## 3. Section 3 : urgences (relu ; détails déjà au lot 11, section 3.2)

- p. 3-1 (21 oct. 2016) : panne moteur : klaxon LOW RPM le plus souvent, bruit, **lacet du nez à gauche**, voyant OIL,
  régime moteur qui baisse ; panne de transmission : lacet à droite ou à gauche, régime rotor qui baisse pendant que le
  régime moteur monte. **Baisser le collectif tout de suite, ramener la vitesse à la Vne moteur coupé ou moins** ; cyclique
  en arrière nécessaire quand on baisse le collectif à grande vitesse ; pas de cyclique arrière au toucher.
- p. 3-2 (21 fév. 2014) : au-dessus de 500 ft : plané **~70 KIAS**, rotor **97-108 %** au collectif (collectif en bas si
  l'appareil trop léger ne dépasse pas 97 %) ; **arrondi au cyclique vers 40 ft** ; **cyclique en avant vers 8 ft** pour
  remettre à plat, **collectif levé juste avant le toucher** ; toucher à plat, nez dans l'axe. Entre 8 et 500 ft : garder
  la vitesse jusqu'au sol, puis arrondi.
- p. 3-3 (3 oct. 2002) : sous 8 ft : pied droit contre le lacet, laisser descendre, collectif juste avant le toucher.
  **Plané maxi : ~90 KIAS, rotor ~90 %, finesse ~4,7** (1 NM pour 1 300 ft). **Taux de descente mini : ~55 KIAS, rotor
  ~90 %, ~1 350 ft/min, finesse ~4** (1 NM pour 1 500 ft). Sous 500 ft : rotor à 97 % au moins. Rallumage en vol : pas
  sous 2 000 ft sol. (La masse de ces points n'est pas donnée.)
- p. 3-10 (11 mai 2020) : voyants **LOW RPM** (< 97 %), **GOV OFF**, **FULL THROTTLE** (si installé : moteur presque
  plein gaz, le régulateur ne peut plus tenir le régime ; baisser le collectif).
- p. 3-11 (11 mai 2020) : **klaxon LOW RPM** en même temps que le voyant, sous 97 % ; pour remonter : baisser le
  collectif, ouvrir les gaz, en vol en avant cyclique en arrière ; **« Horn and light are disabled when collective is full
  down »**. **Avertisseur de survitesse** (appareils récents) : modulation aiguë/grave dans le casque quand le rotor
  **approche les 108 %** (seuil exact non donné) ; lever le collectif.

## 4. Section 4 : procédures normales (relu)

- p. 4-1 (7 mai 2018) : vitesses recommandées : décollage et montée **60 KIAS** ; **Vy 55 KIAS** ; distance maxi
  **100 KIAS** ; croisière maxi **110 KIAS** (sauf air calme) ; turbulence forte 60-70 ; approche 60 ; **autorotation
  60-70 KIAS** ; « certaines conditions demandent moins : voir la plaque Vne ».
- p. 4-7 (11 mai 2020) : régulateur en marche, gaz ouverts : **101-102 %** ; collectif levé un peu, régime réduit :
  **klaxon / voyant à 97 %** (essai) ; pied gauche contre la rotation à droite quand le régulateur monte le régime.
- p. 4-9 (7 mai 2019) : décollage : régime 101-102 %, léger sur les patins, puis stationnaire ; profil du diagramme
  hauteur-vitesse ; si le régime tombe sous 101 %, baisser le collectif.
- p. 4-10 (7 mai 2019) : croisière : ne pas dépasser 110 KIAS sauf air calme ; mixture plein riche en vol.
- p. 4-11 (7 mai 2019) : **autorotation d'entraînement avec remise de puissance** : collectif en butée basse, gaz réduits
  doucement pour séparer les aiguilles (« ne jamais couper les gaz d'un coup ») ; **régulateur inactif sous 80 % moteur** ;
  au-dessus de 6 000 ft, réduire un peu les gaz avant le collectif (survitesse moteur) ; rotor dans les limites au
  collectif ; **60-70 KIAS** ; arrondi vers **40 ft**, cyclique en avant et collectif vers **8 ft**, gaz pour garder le
  rotor dans l'arc vert. Mise en garde : **« Catastrophic rotor stall could occur if the rotor RPM ever drops below 80 %
  plus 1 % per 1000 feet of altitude »** (relu ici : valeur dite « non relu » au lot 11, section 3.5, faute de l'avoir
  trouvée dans les pages lues alors).
- p. 4-12 (7 mai 2019) : autorotation jusqu'au sol (démonstration) : poignée en butée de surcourse avant l'arrondi (le
  corrélateur ne remet pas de puissance) ; toucher patins à plat, nez dans l'axe.
- p. 4-13 (7 mai 2019) : descente : **ne jamais commencer une descente au cyclique en avant (faible facteur de charge),
  toujours au collectif** ; finale à 60 KIAS ; **taux de descente < 300 ft/min avant de passer sous 30 KIAS**.

## 5. Section 5 : performances

- p. 5-1 (17 nov. 2021), relu : contrôlabilité en stationnaire dans l'effet de sol démontrée par vent de **17 kt** de
  toutes directions jusqu'à **9 800 ft** d'altitude-densité ; données obtenues en conditions idéales.
- p. 5-2 (3 oct. 2002), **abaque** : étalonnage de l'anémomètre : KCAS ≈ KIAS à ±2 kt de 20 à 140 KIAS (20 KIAS ->
  ~21,5 KCAS, 140 -> ~136).
- p. 5-4 (3 oct. 2002), **abaque** (lecture ±200 ft) : **HIGE à 2 ft de patins, pleins gaz, vent nul**. À **2 500 lb**,
  altitude-pression atteinte selon l'OAT : -30 °C ~10 600 ft ; -20 ~10 000 ; -10 ~9 350 ; 0 ~8 700 ; +10 ~8 100 ; +20
  ~7 550 ; +30 ~7 000 ; +40 ~6 300. **Jour standard : ~8 800 ft** (recoupé : SITE 8 950 ft à 2 500 lb). Courbe
  « standard day » et points repères de la figure : altitude-densité 9 800 ft et 11 800 ft.
- p. 5-5 (3 oct. 2002), **abaque** (lecture ±300 ft ; coudes des courbes chaudes près de 2 500 lb) : **HOGE, puissance de
  décollage ou pleins gaz, vent nul**. À **2 500 lb** : -30 °C ~7 300 ft ; -20 ~6 600 ; -10 ~6 000 ; 0 ~4 850 ; +10
  ~3 800 ; +20 ~2 800 ; +30 ~1 800 ; +40 ~950. **Jour standard : ~4 300-4 600 ft** (recoupé : BROCH 4 500 ft à
  2 500 lb ; SITE 7 500 ft à 2 300 lb, cohérent avec la courbe standard de la figure vers 2 300 lb).
- p. 5-6 (3 oct. 2002), **abaque** : diagramme hauteur-vitesse (sol dur, vent calme) : zone à éviter au niveau de la mer à
  2 500 lb de 0 KIAS / ~400 ft au coude ~50 KIAS / ~150 ft ; à 8 500 ft densité et 2 250 lb : ~600 ft à 0 KIAS ; bande
  basse sous ~10 ft au-delà de ~55 KIAS. Profil de décollage recommandé.
- p. 5-7 (26 janv. 2024), relu : bruit : **VH 109 KTAS** (stabilisateur ancien) et **108 KTAS** (récent), à **2 500 lb**.
- Non donné par le POH : taux de montée, plafond pratique, consommation, distance franchissable.

## 6. Section 6 : masse et centrage (relu)

- p. 6-1 (21 fév. 2014) : le carburant brûlé **avance le centrage** ; vérifier avec et sans carburant.
- p. 6-4 (révisée 26 janv. 2024), relu sur la page rendue : bras longitudinaux (in) et latéraux (in, + à droite) :
  pilote (avant droit) **49,5 / +12,2** ; passager avant gauche **49,5 / -10,4** ; bagages sous les sièges avant
  **44,0 / ±11,5** ; passagers et bagages arrière **79,5 / ±12,2** ; carburant principal **106,0 / -13,5** ; auxiliaire
  **102,0 / +13,0** (ensemble : 104,5) ; portes avant 7,5 lb à 49,4 / ±24,0 ; portes arrière 7,0 lb à 75,4 / ±23,0 ;
  commandes amovibles 2,0 lb à 31,0 / -13,0.
- p. 6-6 (26 janv. 2024) : exemple : masse à vide de base **1 510 lb à 106,5 in** (+0,2 latéral) ; carburant **6 lb/gal** ;
  exemple à 2 496,5 lb, 94,2 in.

## 7. Section 7 : systèmes (relu)

- p. 7-6 (21 oct. 2016) : régulateur : friction surmontable, actif **au-dessus de 80 %** moteur, interrupteur au bout du
  collectif ; ne prévient pas les survitesses et sous-vitesses des manœuvres brutales ; **en altitude-densité élevée sa
  réponse peut être trop lente** (survitesse en rafale, ressource, collectif baissé).
- p. 7-11 (21 oct. 2016) : réservoir auxiliaire relié au principal, plus haut : **il se vide le premier** ; LOW FUEL :
  capteur au fond du principal. p. 7-26 (lot 11) : retard de 2 s contre le ballottement.
- p. 7-12 / 7-25 : compte-tours alimentés par une dérivation ; capteur LOW RPM (lot 11).

## 8. Safety Notices (POH section 10, relu ; numéros lus sur l'en-tête de chaque page)

La table des matières extraite du PDF décale les numéros (texte sur deux colonnes) : les numéros ci-dessous sont ceux des
en-têtes « Safety Notice SN-n » de chaque page, vérifiés sur la page rendue pour SN-22.

- **SN-9** (juil. 1982, rév. juin 1994) « Many accidents involve dynamic rollover » : patin bloqué par un objet ou le sol
  -> pivot ; **le cyclique opposé seul ne l'arrête pas** (la traction reste du mauvais côté du pivot) ; **baisser vite le
  collectif est le plus efficace** ; décollage en deux temps (léger sur les patins, équilibre, puis stationnaire) ;
  exercices latéraux à 5 ft au moins.
- **SN-10** (oct. 1982, rév. 1994) « Fatal accidents caused by low RPM rotor stall » : réflexe : **gaz et collectif en bas
  ensemble** ; la puissance du moteur est proportionnelle au régime (10 % de régime en moins = 10 % de puissance en
  moins) ; lever le collectif pour ne pas s'enfoncer fait décrocher le rotor presque tout de suite ; arrondi en bas de
  l'autorotation ; en vol en avant, cyclique en arrière aide à remonter le régime.
- **SN-11** (oct. 1982, rév. nov. 2000 et **juil. 2025**) « Low-G pushovers - extremely dangerous » : poussée après une
  ressource ou une montée rapide, parfois depuis le palier -> faible facteur de charge ; traction et moments de commande
  réduits ; faible inertie en roulis : **roulis qui s'accélère**, plus grave à grande vitesse et à faible masse ;
  **stabilisateur asymétrique (ancien) : roulis rapide à droite ; symétrique (récent) : roulis moins violent à droite OU
  à gauche** ; grands gestes du pilote -> **mast bumping** (arbre rompu, pales dans le fuselage) ; **recharger le rotor par
  un cyclique arrière doux avant tout cyclique latéral** ; turbulence aussi (SN-32).
- **SN-15** (août 1983, rév. 1994) : panne sèche = panne moteur ; autorotation immédiate ; garder 20 min de carburant.
- **SN-22** (juil. 1986, rév. juin 1994, oct. 2016, **janv. 2024**) « Vortex ring state avoidance, recognition, and
  recovery » : descente verticale ou approche forte pente (surtout vent arrière) ; **lever le collectif peut AUGMENTER le
  taux de descente** ; sortie seulement en sortant le disque de son sillage ; règle : **pas sous 30 kt tant que la
  descente dépasse 300 ft/min** ; signes : vibrations, commandes molles, descente qui s'accélère ; sortie au premier
  soupçon, sans grands gestes ; collectif et/ou vitesse ensuite.
- **SN-24** (sept. 1986, rév. 1994) « Low RPM rotor stall can be fatal » : décrochage du rotor à toute vitesse (≠
  décrochage de pale reculante, qui ne fait que vibrer) ; au-delà de 40-50 ft, le plus souvent mortel ; pale reculante
  qui décroche la première -> disque qui bascule en arrière (« blow-back »), nez qui pique, pales dans la poutre.
- **SN-27** « Surprise throttle chops can be deadly », **SN-32** « High winds or turbulence », **SN-33** « Drive belt
  slack » : non utilisés par le plan (contexte).
- **SN-34** (mars 1999, rév. avr. 2009) « Aerial survey and photo flights » : sous 30 KIAS, perte de portance de
  translation, enfoncement ; collectif levé -> régime et puissance qui baissent ; **poussée de l'anticouple
  proportionnelle au carré du régime : sous 80 %, près de la moitié perdue, le nez part à droite** ; puis décrochage du
  rotor. (C'est la notice « settling with power » de la consigne ; l'anneau tourbillonnaire est SN-22.)
- **SN-36** (nov. 2000) « Overspeeds during liftoff » : survitesse si le collectif est levé avant le régulateur ; amortisseur
  de l'arbre d'anticouple inefficace **au-delà de 120 %**.
- **SN-38** (juil. 2003, rév. juil. 2019) « Practice autorotations cause many training accidents » : **contrôle des
  100 ft** : rotor **~100 %**, vitesse stabilisée **60-70 KIAS**, descente stabilisée **le plus souvent sous
  1 500 ft/min**, virages finis ; au-dessus de 4 000 ft densité : contrôle à 200 ft ; 3 ou 4 autorotations de suite au
  plus ; entrées douces.
- **SN-42** (mai 2013, rév. juil. 2019) « Unanticipated yaw » : vent de travers gauche ; poussée d'anticouple qui baisse
  avec le régime ; sous-régime + fort couple -> lacet à droite incontrôlable (voir SN-34).

## 9. FAA Helicopter Flying Handbook (FAA-H-8083-21), relu

- ch. 2, p. 2-21 / 2-22 (« Effective Translational Lift ») : **ETL vers 16 à 24 kt**.
- ch. 11, p. 11-9 / 11-10 « Vortex Ring State » : entrée : descente verticale ou presque **d'au moins 300 ft/min** (seuil
  réel selon masse, régime, altitude-densité), rotor qui utilise **20 à 100 % de la puissance**, vitesse horizontale
  **inférieure à l'ETL** ; anneau établi : oscillations non commandées en tangage et roulis, peu ou pas d'effet du
  collectif, **descente qui peut approcher 6 000 ft/min** ; lever le collectif aggrave (part décrochée du rotor plus
  grande) ; sortie classique : vitesse et/ou collectif baissé ; sortie Vuichard : cyclique latéral + puissance + pied.
- p. 11-10 « Retreating Blade Stall » : limite la Vne ; vibration basse fréquence, **nez qui monte, roulis du côté de la
  pale reculante** ; favorisé par masse, régime bas, altitude-densité, turbulence, virages serrés ; « la plupart des
  constructeurs publient une Vne qui baisse avec l'altitude » ; sortie : baisser le collectif (pas de cyclique arrière).
- p. 11-11 / 11-12 « Dynamic Rollover » : trois conditions : moment de roulis, pivot autre que le centre de gravité,
  **traction supérieure au poids** ; angle critique propre à chaque type, plus petit si la vitesse de roulis est grande ;
  débattement du rotor limité (**5 à 8°**) ; seul remède : **baisser le collectif** ; rotor tournant en sens inverse
  d'horloge : patin droit en bas, centrage à droite, vent de gauche les plus critiques.
- p. 11-13 / 11-14 « Low-G Conditions and Mast Bumping » : rotor bipale à balancier : contrôle entièrement par
  l'inclinaison de la traction ; en faible G, plus de contrôle du fuselage ; l'anticouple fait souvent rouler ; le
  cyclique latéral du pilote fait dépasser l'écart disque / fuselage permis par le moyeu -> **mast bumping** ; turbulence
  et grande vitesse aussi ; réduire la vitesse.
- p. 11-15 « Low Rotor RPM and Rotor Stall » : décrochage des pales vers **15°** d'incidence ; décrochage du rotor non
  récupérable ; puissance du moteur proportionnelle au régime.

## 10. ACS FAA-S-ACS-15 (novembre 2023), relu

- Area VI, Task B « Straight-In Autorotation » (p. 32-33) : **PH.VI.B.S7 plané moteur réduit, appareil compensé, vitesse
  d'autorotation ±10 kt** ; S8 rotor dans les limites normales ; S10 décélération et collectif qui gardent la poutre loin
  du sol ; S12 fin en stationnaire à moins de 200 ft d'un point choisi (remise de puissance).
- Area VIII, Task B « Powerplant Failure at Altitude » (p. 41) : S1 établir l'autorotation ; **S2 vitesse ±10 kt** ; S3
  rotor dans les limites ; R9 Vne moteur coupé.
- Appendice (p. 57) : autorotations selon le POH/RFM.

## 11. Site et brochure de l'éditeur (éditeur, non approuvé)

SITE : HIGE **8 950 ft à 2 500 lb** ; HOGE **7 500 ft à 2 300 lb** ; croisière « jusqu'à 109 kt » à la masse maxi ;
montée **« plus de 1 000 ft/min »** ; distance **~350 NM sans réserve** ; altitude maxi 14 000 ft ; masse à vide
**~1 505 lb (683 kg)** ; charge marchande avec le plein 818 lb ; carburant 29,5 gal (177 lb) + 17,0 gal (102 lb) ;
**245 ch au décollage, 205 continus** ; réseau 28 V. BROCH (d'après l'extrait du moteur de recherche) : HOGE **4 500 ft à
2 500 lb**.

## 12. Non trouvé, non accessible, non relu

- **Consommation** : ni le POH ni le site ne donnent de débit. Seule indication approuvée : LOW FUEL ~3 gal = **10 min à
  la puissance de croisière** (p. 3-9) -> **~18 gal/h** (déduit, à cette puissance non chiffrée). Site : 350 NM sans
  réserve (vitesse non dite) : non approuvé. Courbe de consommation du Lycoming IO-540-AE1A5 (BSFC) : non relue.
- **Puissance selon l'altitude** au-delà de l'altitude critique (moteur atmosphérique) : non donnée ; la plaque p. 2-9
  donne seulement les pressions d'admission limites et l'altitude des pleins gaz. Règle « puissance ∝ pression
  d'admission à régime constant » : non relue (manuel Lycoming non lu).
- **Inertie du rotor principal**, pas des pales en butées du collectif (« autorotation rigging »), butée de balancier
  (angle du mast bumping), profil des pales : manuel d'entretien (MM) non public : **non relus**.
- **Masse à vide de l'appareil du jeu** : seulement l'exemple du POH (1 510 lb à 106,5 in, p. 6-6) et le site (~1 505 lb).
- **Angle de renversement du R44**, seuil de l'avertisseur de survitesse (« approaching 108 % »), taux de montée approuvé,
  vitesse de toucher de l'autorotation : non donnés.
- **Brochure R44 2024** : PDF en 404 sur shop.robinsonheli.com ; valeur HOGE 4 500 ft prise de l'extrait du moteur de
  recherche seulement.
- **T.O. / données de vol d'essai Robinson** : non publiques.
