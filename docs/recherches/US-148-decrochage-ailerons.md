# US-148 : décrochage du 172P, ailerons braqués aile décrochée : recherche de sources

Recherche du 16/12/2026 (décision de Milan : sources d'abord, code ensuite ; critères relus par Milan avant tout code).
Mesures : `node tools/mesure-decrochage-ailerons.mjs` (modèle réaliste, sans navigateur, ~2 s).

## La question

Point ouvert de la feuille de route (`docs/feuille-de-route.md`, décrochage du modèle réaliste, 29/11/2026) : aile
décrochée, ailerons braqués, le 172P part en inclinaison de 65 à 180°. Le sens est celui de l'AFH (« Stall
Characteristics », cité p. 5-14), l'amplitude n'est pas sourcée. Existe-t-il une valeur chiffrée applicable au 172P (inclinaison, vitesse de roulis, perte d'altitude,
efficacité des ailerons à l'incidence de décrochage) pour juger cette amplitude ?

## Réponse courte

**Non.** Aucune source consultée ne chiffre l'inclinaison d'un 172 (ou d'un avion comparable) qui décroche ailerons
braqués et tenus. Les seuls chiffres trouvés portent sur d'autres manœuvres (virage décroché, critère facultatif
d'avion « résistant à la vrille », décrochage d'un 172 de la NASA à pleine puissance, sans précision sur les ailerons).
Rien n'est donc corrigé dans le jeu (consigne : sans source chiffrée applicable, Milan décide).

En chemin, deux constats chiffrés ou vérifiables qui touchent le même sujet (détail plus bas) :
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
| NASA TP-1927, Stewart, Suit, Moul, Brown, *Spin Tests of a Single-Engine, High-Wing Light Airplane*, janvier 1982 (NTRS 19820008195) | avion d'essai : envergure 10,91 m, 16,17 m², NACA 2412, ailerons 20° haut / 15° bas, volets 40° : un 172 d'avant le P, certifié CAR 3, Ix +23,5 % (perches). p. 7-8, fig. 6-7 : moteur réduit, pas de décrochage (16° d'incidence au plus, il en faut ~18°, profondeur insuffisante) ; **pleine puissance : rupture douce, nez qui baisse, roulis à droite, ~35°/s de vitesse angulaire totale, cap -70°, aile droite tombée de 40° au plus**, sans vrille ; vrilles : ailerons contre la vrille 75°/s au plus, ailerons avec la vrille plus de 250°/s (palonnier à fond) | ce que le pilote a fait des ailerons pendant le décrochage de la fig. 7 (courbes non relues : pas d'outil pour afficher les pages) ; aucune inclinaison ailerons tenus sans palonnier | texte lu (OCR NTRS) ; figures non relues |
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

## Conclusion

- **Amplitude ailerons tenus après le décrochage (65 à 180°, mesuré ici 72 à 164° à 2 s ailerons à fond) : aucune valeur
  chiffrée applicable au 172P.** Le seul chiffre d'inclinaison sur un 172 au décrochage (NASA TP-1927 : 40° à pleine
  puissance) ne dit pas ce que faisaient les ailerons. Le critère 23.221(a)(2)(i) (15°, roulis 30°/30° manche en butée)
  est une option de certification que le 172 d'origine ne remplit pas selon la NASA (SAE 871021 et 891039) : l'imposer
  rendrait le jeu plus docile que l'avion. **Rien n'est corrigé ; à Milan de décider.**
- Exigence de sens applicable (base de certification du 172P) : CAR 3.120(c), ailerons sans inversion jusqu'au tangage à
  piquer ; 23.201(a) dit la même chose jusqu'au décrochage (manche en butée ou nez qui tombe). Le modèle s'inverse avant
  ces deux instants (mesure D). Pas de chiffre, mais une fenêtre de temps vérifiable. Proposé ci-dessous comme critère,
  si Milan l'accepte comme source sans chiffre.
- Méthode du 23.203 : respectée ; à garder par un test de non-régression si Milan le veut.

Pistes pour obtenir un chiffre : acheter SAE 871021 et 891039 (critères 23.221(a)(2) essayés sur le 172 de la NASA : on
saurait si les ailes tiennent à 15° manche en butée) ; relire les courbes de la fig. 7 de TP-1927 (ailerons pendant la
chute d'aile de 40°) avec un outil d'affichage de PDF.

## Critères proposés (à relire par Milan avant tout code)

Aucun n'est codé. Le 1 est le seul qui changerait le modèle ; les 2 et 3 décrivent ce que le modèle fait déjà.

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

  # Critère 3 : sens seul (AFH FAA-H-8083-3C, « Stall Characteristics », p. 5-15 de l'extrait FAASTeam, cité p. 5-14 au dépôt). Déjà vrai (mesure B). Aucune borne d'amplitude : pas de source.
  Scénario: Relever l'aile aux ailerons aile décrochée aggrave le roulis
    Étant donné l'avion décroché qui roule à gauche à 10°/s, manche tenu en butée
    Quand le pilote met les ailerons à droite à fond
    Alors l'inclinaison à gauche augmente pendant la seconde qui suit
```

Si Milan retient le critère 1, la correction porterait sur la façon dont le modèle passe d'une aile attachée à une aile
décrochée sous l'effet des ailerons (efficacité ClDaStall et lacet inverse Cnda devant le roulis d'autorotation ClrStall
entre le décrochage et le tangage à piquer), sans toucher aux vrilles du banc (`tests/vrille*.js`), aux performances
(`tests/perf-c172.test.js`) ni à `tests/flight-regression.test.js`.
