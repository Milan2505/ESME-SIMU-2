# US-156 : autorotation du 172P au décrochage par la portance des demi-ailes : essais du 20/12/2026

Compte rendu d'arrêt (plafond d'essais du CLAUDE.md : deux approches distinctes sans progrès mesurable). **Le modèle
n'est pas changé** par ces essais : les tests US-148 restent en `todo` « US-156 » dans `tests/decrochage-realiste.test.js`.
Reprise du 20/12/2026 sur les sources d'US-162 (étapes 2 et 1 gardées, C sorti du todo) : section « Reprise sur
sources » en fin de note.

Banc : `node tools/mesure-us156.mjs [parties] ['{"STALL": {…}, "AERO": {…}}']`, parties : `criteres`, `vrilles`,
`robustesse`, `sensibilite-A`, `centrage`, `trace-A`, `trace-B`, `trace-C`, `trace-N`.
Il reprend les bancs des tests : critères A à D (NASA TP-1927, relus par Milan le 16/12/2026) et vrilles du POH
(`tests/flying-qualities.test.js`), plus la robustesse à ±1° et des traces pas à pas. `STALL` est exporté par
`js/RigidBodyModel.js` pour que l'outil puisse le remplacer le temps d'un essai ; importé, l'outil ne lance rien et ne
modifie ni `STALL` ni `C172P_AERO` (`tests/mesure-us156-outil.test.js`). Le code des essais est dans le commit
c9fcde0 (branche `chantier/US-156-autorotation-c172`), annulé par le commit suivant.

## Mesure de départ (modèle de main 21fa41f, inchangé)

| Critère | Mesure | Résultat |
|---|---|---|
| A (fig. 7 : 60°, 45°/s, cap 90°, retour sous 15°) | 179,6°, 258,7°/s, cap 179,2° ; α jusqu'à 26,3° | manqué |
| B (fig. 16 : Ω 100°/s, 45° à 3,8 s) | Ω 426,4°/s ; 42,5° à 3,8 s | manqué |
| C (fig. 18, 17 : 120° en 3,5 s, -80°/s à 2 s) | 177,5°, -109,2°/s (0 s) ; 179,0°, -86,3°/s (1 s) | tenu |
| D (contre < neutre < avec) | 426,4 / 351,8 / 243,7°/s | manqué |
| vrille 1 tour (750 à 1 250 ft, sortie < 1/4 de tour) | 1 163 ft, 0,15 tour, 1er tour en 4,1 s | tenu |
| vrille 6 tours (2 à 3 fois, spirale après 2-3 tours) | 3 057 ft (×2,63), spirale au 6e tour, 3,6 g | tenu |

Robustesse du modèle actuel (déjà fragile ; `robustesse`, `centrage`, corrigé après la relecture du 20/12/2026) :
- A manqué partout (ailerons 1 à 3°, direction 2 à 4° : 178,5 à 179,6°) ;
- C ne tient qu'à son point d'essai (20° d'ailerons, 17,7° de palonnier), roulis à 2 s demandé -80°/s :
  - ailerons à 19° : C à 0 s manqué (176,9°, -76,2°/s), C à 1 s tenu (-92,4°/s) ;
  - palonnier à 16,7° : C à 0 s tenu (-95,9°/s), C à 1 s manqué (-71,4°/s) ;
  - les deux : C à 1 s manqué (-72,3°/s) ;
- au centrage arrière (47,3 in), C à 0 s s'effondre : 88,3°, -13,7°/s à 905 kg ; 82,3°, -13,0°/s à 952,5 kg (C à 1 s
  tenu, -157 à -167°/s) ; D y est désordonné (240 / 333 / 267°/s, contre / neutre / avec) et B reste manqué (240°/s) ;
- au centrage avant (39,5 in), la masse ne change rien : à 800 et à 952,5 kg, A, B et D manqués, C tenu (-83 à
  -111°/s).

Trace A (pleine puissance, manche tenu) : après la rupture, incidence 25 à 26° tenue 2 s (décrochage profond), le cap
part à droite (direction 3° non compensée : effets de l'hélice retirés le 22/11/2026), le dérapage monte à 20-36°, puis
la demi-aile gauche recolle et l'avion roule à 200-250°/s autour de 13,6° d'incidence (αJ juste au saut de ClrStall) :
Clr·r̂·ClrStall vaut ~0,78 contre -0,22 pour l'amortissement Clp·p̂. Confirme le diagnostic d'US-148.

## Approche 1 : écart de portance des deux demi-ailes concentrées (clL, clR)

Incidence locale de chaque demi-aile par le roulis **et** le lacet (vitesse locale au bras yWing), pression dynamique
locale ; ClrStall retiré ; moment de roulis = écart de portance de chaque demi-aile à la droite de portance (celle que
supposent Clp et Clr), × gain k. Nul aile attachée (modes propres inchangés).

| k | A | B Ω | C (0 s / 1 s) | D | vrille 1 tour |
|---|---|---|---|---|---|
| 1 (physique) | 180°, 458°/s (butée MAX_RATE) | 458 | manqué (roulis +121 / -42°/s) | 458 / 458 / 221 | 2 043 ft |
| 0,85 | 152°, 353°/s | 458 | 89°, 97° | 458 / 229 / 171 | 2 279 ft |
| 0,7 | 72°, cap 180° | 293 | 55°, 72° | 293 / 123 / 68 | 1 966 ft |
| 0,5 | 62,5°, cap 162° | 146 | 44°, 59° | 146 / 97 / 51 | 1 350 ft |
| 0,3 | 57°, cap 146°, pas de retour | 115 | 39°, 53° | 115 / 77 / 42 | 1 391 ft (73 % décroché) |

Pourquoi : la demi-aile concentrée décolle et recolle d'un bloc (hystérésis) : quand l'aile qui monte recolle, sa
portance saute de ~0,5 en CL et le roulis s'emballe (p de -58 à -340°/s en 0,5 s, trace N). C'est le défaut déjà vu le
26/11/2026. Avec un gain plus faible, l'emballement cesse mais le sens de D s'inverse (ailerons avec la vrille = rotation
la plus lente) : le roulis des ailerons à l'aile décrochée (ClDaStall 0,3) pèse moins que leur lacet inverse (Cnδa).

## Approche 2 : théorie des bandes (6 bandes par demi-aile)

Roulis de l'aile calculé bande par bande, sur la courbe de portance sans hystérésis, au lieu de Clp·p̂ en vol (même
somme, portance linéaire, réduite pour redonner exactement Clp) ; part du lacet de l'aile attachée retirée (déjà dans
Clr), puis effacée avec le décollement ; charge elliptique ; vrillage de 3° entre emplanture et saumon (« non relu » :
valeur couramment citée pour le 172, non trouvée dans une source primaire ; le guide des profils de Lednicer ne donne pas
les calages). Variantes cumulées :

| Variante | A | B Ω, incl. 3,8 s | C 0 s / 1 s (incl., p à 2 s) | D | vrille 1 tour |
|---|---|---|---|---|---|
| bandes seules | 94°, cap 180° | 231, 11° | 74°, -5 / 82°, -9 | 231 / 133 / 95 | 2 013 ft |
| + ailerons dans les bandes (efficacité ClDaStall à l'incidence de la bande) | 94° | 191, -13° | 90°, +7 / 92°, -19 | 191 / 133 / 119 | 2 006 ft |
| + roulis dû au lacet des bandes seul, aile décollée | 95° | 212 | 91° / 93° | 212 / 135 / 118 | 2 012 ft |
| + dièdre dans les bandes (Clb calé aile attachée, ClbStall retiré) | 178° | 205, -75° | 179°, -42 / 136°, -60 | 205 / 164 / 147 | 1 772 ft |
| + lacet de la traînée des bandes décollées, gain 0,15 | 179° | 268 | 177°, -57 / 147°, -63 | 268 / 208 / 175 | 2 177 ft ; 6 tours : pas de spirale, sortie 1,5 tour |
| idem, gain 0,3 | 178° | 373 | 180°, -76 / 167°, -65 | 373 / 289 / 216 | 1 722 ft, sortie 0,49 tour |
| idem, gain 0,5 | 179°, α 51° | 374 | tenu / -69°/s | tenu (374 / 400 / 416) | vrille non sortie |
| idem, gain 1 | 180°, 458°/s | 458 | tenu / -78°/s | 458 / 360 / 421 | 1 050 ft, sortie 0,79 tour |

Constats :
- les bandes suppriment l'emballement de l'approche 1 (plus de butée MAX_RATE jusqu'au gain de lacet 0,3) ;
- **le dièdre ×3,5 de JSBSim (ClbStall) arrête tout roulis de vrille** : l'avion glisse vers l'aile basse (β -15 à -18°)
  et Clb·β·3,5 ≈ +0,09 le redresse (trace C). Dans les bandes, le dièdre s'inverse aile décrochée (aile au vent plus
  décrochée), ce qui rend le roulis à C mais allonge le premier tour ;
- **le sens de D reste inversé sauf avec un fort lacet de traînée** (gain ≥ 0,5), qui rend la vrille plate et
  insortable : aucun réglage ne tient à la fois D, B (Ω 100°/s au plus ailerons contre) et la vrille d'un tour du POH ;
- **A n'est jamais tenu** : décrochage profond à pleine puissance (α 26° tenu 2 s, la NASA décrit un nez qui baisse
  vers 15-17°) et direction de 3° à droite non compensée (effets de l'hélice retirés). Comme le notait US-148, A ne
  dépend pas du roulis de l'aile décrochée.

## Ce qui bloque

1. **A** : impossible sans le tangage (nez qui baisse à pleine puissance, manche tenu). Le tangage pourrait venir d'un
   souffle de l'hélice qui quitte l'empennage aux grandes incidences (aucune source trouvée, non essayé ici). **Mettre
   la direction au neutre ne suffit pas** (`sensibilite-A`) : chacune des deux entrées déclenche seule la vrille
   (ailerons 2° direction 0° : 179,3°, 236°/s, cap 177,9° ; ailerons 0° direction 3° : 178,4°, 249°/s, cap 179,0°) ;
   seul le cas sans aucune entrée (0° / 0°) reste ailes à plat. Un critère A direction au neutre (option a d'US-148)
   resterait donc manqué de près de 180° sur le modèle actuel. Décision de Milan nécessaire.
2. **B, D contre la vrille du POH** : la vrille d'un tour en 1 250 ft au plus demande une autorotation forte ; B et D
   demandent que les ailerons gouvernent la rotation. Dans les deux approches physiques, ce qui accélère la vrille (lacet
   de traînée, perte d'amortissement) accélère aussi la vrille ailerons contre. Il faudrait une donnée de l'efficacité
   des ailerons et de leur lacet aile décrochée sur le 172 (soufflerie ou identification en vol), non trouvée.
3. La théorie des bandes est une piste qui garde le roulis borné ; elle demande des données qu'on n'a pas (vrillage,
   charge en envergure, efficacité de l'aileron décollé, traînée décollée par bande) : chaque constante serait « non
   relue ».

Propositions à Milan : (a) critère A direction au neutre : **ne rend pas A atteignable** (2° d'ailerons suffisent à
déclencher la vrille, point 1) ; il ne vaudrait qu'avec un tangage à pleine puissance qui reste à trouver ; (b) chercher
une source de l'efficacité des ailerons du 172 aile décrochée (NASA CR ou essais de soufflerie à vrille du 172, rotary
balance) avant de reprendre ; (c) garder le modèle actuel (C tenu à son point d'essai seulement, vrilles du POH tenues)
et clore US-156 sur cet écart mesuré.

## Reprise sur sources (20/12/2026, après US-162)

Démarche de `docs/recherches/US-162-sources-vrille.md` (fin de note), une étape à la fois, chacune mesurée par
`node tools/mesure-us156.mjs criteres,vrilles,robustesse,centrage` et gardée seulement si elle rapproche des critères sans
casser les vrilles du POH, `tests/perf-c172.test.js` ni `tests/flight-regression.test.js`. Critère A joué **direction au
neutre** (décision de Milan du 20/12/2026 : effets de l'hélice retirés le 22/11/2026, rien à compenser ; seuils
inchangés), robustesse : ailerons 1 à 3°, direction -1 à +1°. Outil : Ωb/2V et incidence moyenne par tour de vrille,
`trace-A0`. Base : c45878c (modèle de main).

| Étape (source) | Changement essayé | Gardée | Effet mesuré |
|---|---|---|---|
| 2 (CR-3201 fig. A13/A19, CR-2971 fig. 32-34) | lacet des ailerons Cnda × (1 - part décollée) : `STALL.aileronYawStalled` 0 | oui (1re) | A 179° -> 1,5° au point d'essai (direction ±1° : 179°) ; C manqué dans 5 -> 2 des 14 cas ; B 426 -> 392°/s ; D 426 / 352 / 244 -> 392 / 352 / 303 |
| 1 (CR-3097 fig. A7-A8) | ClbStall 3,5 -> 1 | oui, après 2 | seule : C à 0 s perdu (-48°/s à 2 s) ; après 2 : C tenu dans les 14 cas de l'outil d'alors (robustesse au centrage avant seulement ; au centrage arrière, voir plus bas) ; A 1,5° -> 37,7° au point d'essai (jamais robuste) |
| 3 (CR-3201, CR-2971) | ClDaStall sans inversion avant 50° : 0,3 jusqu'à 35°, 0,15 à 45°, 0,05 à 50°, 0 à 60° ; variante 0,3 -> 0,05 linéaire jusqu'à 50° | non | C perdu au centrage arrière (C à 0 s : -55 à -78°/s) ; A au centrage arrière 0,5° -> 45° : aux grandes incidences du décrochage profond, l'inversion du c172p rend les ailerons presque nuls, ce qui tient A |
| 4 (CR-3097 fig. A2) | ClrStall réduit : ×35/30 -> ×20, ×10, ×7 uniformes ; profil tiré de CR-3097 (rotation nette Clp cos α + Clr·K sin α égale à la balance : ×10,7 à 16°, 7,7 à 20°, 6 à 25°, 3 à 35°) ; pointe ×35 gardée et ×7,7 à 15 au-delà de 20° | non | vrille d'un tour du POH perdue dans tous les cas : 1 233 (×20), 1 927 (×10), 1 929 ft (×7), 1 998 ft (profil CR-3097), 1 255 à 1 325 ft (pointe gardée) ; avec ×10 à ×10,7 seulement, D tenu de justesse (151 / 154 / 155°/s), B 151°/s |
| 5 (TN D-7149 fig. 51-52, CR-3097 fig. A3) | souffle sur l'empennage × 1 ; 0,82 ; 0,75 ; 0,52 ; 0,38 à 0, 8, 13, 16, 20° ; breakMoment 0,25 -> 0,3 | non | incidence la plus forte de A 26,5° -> 21,2° et nez qui baisse (cible TP-1927 : 20 à 21°) ; mais l'avion reste décroché vers 17 à 21°, là où ClrStall vaut ×20 à ×30, et part en roulis : A tenu dans 1 + 3 cas -> 0 ; C toujours tenu dans les 14 cas ; vrille d'un tour 1 188 ft. Sans l'effacement de breakMoment par r (contraire à CR-3097) : vrille de 6 tours perdue (5 160 ft, ×3,9) |

Vrillage 3° et dièdre 1,73° (TP-1927 tableau I p. 19) : le modèle actuel ne les utilise pas (pas de théorie des bandes).

Mesure de départ (c45878c) et mesure finale (étapes 2 et 1) :

| Critère | Départ | Final |
|---|---|---|
| A, direction au neutre (60°, 45°/s, cap 90°, retour sous 15°) | 179,3°, 236°/s, cap 178° ; α max 26,5° | 37,7°, 51,4°/s, cap 14,8°, pas de retour sous 15° ; α max 26,5° : manqué |
| A au point d'essai, étape 2 seule (compromis de l'étape 1) | 179,3° | 1,5° (tenu) ; l'étape 1, gardée pour C au centrage arrière, le porte à 37,7° (manqué) ; A n'est robuste ni avant ni après (direction ±1° : 179°) |
| A, robustesse (ailerons 1 à 3°, direction -1 à +1°) | tenu 1/9 (2°, -1°) | tenu 1/9 (1°, 0°) |
| A, centrages (avant 800 et 952,5 kg, arrière 905 et 952,5 kg) | 0/4 (178,7 ; 178,5 ; 134,4 ; 133,3°) | 3/4 (13,0 ; 63,5 ; 0,5 ; 0,5°) |
| B (Ω 100°/s, 45° à 3,8 s) | 426,4°/s, 42,5° | 392,1°/s, -5,6° : manqué |
| C 0 s (120° en 3,5 s, -80°/s à 2 s) | 177,5°, -109,2°/s | 177,0°, -107,6°/s : tenu |
| C 1 s | 179,0°, -86,3°/s | 177,2°, -212,9°/s : tenu |
| C, 14 cas de robustesse (centrage avant) et de centrage (aux entrées de l'essai) | 9/14 (centrage arrière : 88,3°, -13,7°/s) | 14/14 (centrage arrière : -130 et -143°/s) |
| C, robustesse ±1° aux centrages avant (905 kg) et arrière (905 et 952,5 kg), 18 cas (`robustesse`, depuis la relecture) | 9/18 (C 0 s manqué dans les 6 cas du centrage arrière, 52 à 118°) | 14/18 : C 1 s manqué au centrage arrière, palonnier 1° sous la butée (4 cas : 176,6 à 178,1°, mais -23 à -25°/s à 2 s ; c45878c : -98 à -109°/s, tenu) |
| D (contre < neutre < avec) | 426 / 352 / 244°/s | 392 / 353 / 304°/s : manqué (inversé) |
| vrille 1 tour (750 à 1 250 ft, sortie < 1/4 de tour) | 1 163 ft, 0,15 tour | 1 160 ft, 0,15 tour : tenu |
| vrille 6 tours (×2 à ×3, spirale après 2-3 tours) | 3 057 ft (×2,63), 3,6 g | 3 063 ft (×2,64), 3,6 g : tenu |
| vrille de 6 tours, Ωb/2V et α moyens aux tours 2 à 5 (TP-1927 : 0,35 à 0,4 ; 22 à 28°) | 0,40 à 0,49 ; 14° | 0,40 à 0,49 ; 13 à 14° |

Ce qui bloque (plafond d'essais : deux approches distinctes de l'étape 4 sans tenir la vrille du POH, arrêt) :
- **la vrille du modèle n'est pas celle du 172** : 14° d'incidence et Ωb/2V 0,40 à 0,49 (TP-1927 : 22 à 28°, 0,35 à 0,4), une
  rotation surtout en roulis (p 200 à 350°/s, q 100 à 150°/s, l'inclinaison fait le tour), tenue au bord du saut de
  ClrStall (×1 -> ×35 en 1° d'incidence). La vrille d'un tour du POH en 1 250 ft au plus n'est tenue qu'avec cette
  autorotation ; la balance rotative de CR-3097 (rotation nette ≤ +0,01 à +0,02) donne une vrille trop lente
  (1 900 à 2 000 ft) ;
- B et D demandent que les ailerons (ΔCl ~0,016 aile décrochée, CR-3201) pèsent face au roulis dû au lacet : ils ne le
  font qu'avec ClrStall de l'ordre de CR-3097 (×10 : D tenu de justesse, B 151°/s) ;
- A : avec le tangage sourcé (étape 5), le nez baisse comme sur l'avion, mais l'avion reste dans la plage où ClrStall
  est fort et part en roulis ; sans lui, A n'est tenu qu'en décrochage profond (26,5°), au point d'essai seulement ;
- étapes 3 et 5 prêtes (valeurs ci-dessus, sourcées), à reprendre avec une autorotation refaite : il faudrait une vrille
  du modèle à la bonne incidence (lacet de vrille, tangage en rotation : CR-3097 fig. A1 à A3), chantier plus large que
  les tables de l'aile décrochée.

Réserves de la relecture indépendante (20/12/2026), reprises :
- C n'est pas « tenu partout » : au centrage arrière, palonnier 1° sous la butée, C à 1 s manque dans 4 cas sur 18 de
  `robustesse` (18 sur 54 dans la grille ±2° de la relecture). L'inclinaison passe bien 175 à 178°, mais l'aile se
  recolle un instant (`trace-C-arriere` : α 25° à 1,0 s, 6,7° à 1,7 s, 12,7° à 2,0 s) et le roulis retombe de -194°/s
  (1,5 s) à -22°/s pile à 2,0 s, puis repart à -186°/s (2,1 s). Sur c45878c, ces 4 cas tenaient (-98 à -109°/s), mais C à
  0 s manquait dans les 6 cas du centrage arrière. Test : `tests/decrochage-realiste.test.js`, C au centrage arrière
  aux entrées de l'essai (tenu, manqué sur c45878c : 88,3°) et palonnier 1° sous la butée (todo US-156, même cause que
  A, B et D : vrille du modèle à 14° d'incidence) ;
- l'étape 1 coûte A au point d'essai (1,5° -> 37,7°, ligne ajoutée au tableau) : compromis gardé, A n'étant robuste ni
  avant ni après ;
- le message du commit cbfcf21 donne 178,7° pour C à 0 s : la mesure est 177,0° (tableau ci-dessus).

Proposition à Milan : (a) garder les étapes 2 et 1 (C tenu aux entrées de l'essai aux deux centrages et à ±1° au
centrage avant, manqué au centrage arrière palonnier 1° sous la butée ; rien de perdu sur les vrilles du POH, perf et
non-régression) et clore US-156 sur l'écart mesuré de A, B, D ; (b) ouvrir un récit « vrille du 172 à la bonne
incidence » (CR-3097 complet : Cl, Cn, Cm en rotation selon α et Ωb/2V, à la place de ClrStall, CnSpin et breakFade),
où les étapes 3, 4 et 5 seraient reprises.
