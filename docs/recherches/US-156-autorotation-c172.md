# US-156 : autorotation du 172P au décrochage par la portance des demi-ailes : essais du 20/12/2026

Compte rendu d'arrêt (plafond d'essais du CLAUDE.md : deux approches distinctes sans progrès mesurable). **Le modèle
n'est pas changé** : les tests US-148 restent en `todo` « US-156 » dans `tests/decrochage-realiste.test.js`.

Banc : `node tools/mesure-us156.mjs [criteres,vrilles,robustesse,trace-A,trace-B,trace-C,trace-N] ['{"STALL": {…}, "AERO": {…}}']`.
Il reprend les bancs des tests : critères A à D (NASA TP-1927, relus par Milan le 16/12/2026) et vrilles du POH
(`tests/flying-qualities.test.js`), plus la robustesse à ±1° et des traces pas à pas. `STALL` est exporté par
`js/RigidBodyModel.js` pour que l'outil puisse le remplacer le temps d'un essai. Le code des essais est dans le commit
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

Robustesse du modèle actuel (déjà fragile) : A manqué partout (ailerons 1 à 3°, direction 2 à 4° : 178 à 180°). C
n'est pas robuste : ailerons à 19° ou palonnier à 16,7° (au lieu de 20° et 17,7°), C à 1 s manque le roulis à 2 s
(-71 à -72°/s pour -80°/s demandés).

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

1. **A** : impossible sans le tangage (nez qui baisse à pleine puissance, manche tenu) ET sans compensation des 3° de
   direction. Le tangage pourrait venir d'un souffle de l'hélice qui quitte l'empennage aux grandes incidences (aucune
   source trouvée, non essayé ici) ; la direction, seulement des effets de l'hélice retirés le 22/11/2026, ou d'un
   critère A refait direction au neutre (option a d'US-148). Décision de Milan nécessaire.
2. **B, D contre la vrille du POH** : la vrille d'un tour en 1 250 ft au plus demande une autorotation forte ; B et D
   demandent que les ailerons gouvernent la rotation. Dans les deux approches physiques, ce qui accélère la vrille (lacet
   de traînée, perte d'amortissement) accélère aussi la vrille ailerons contre. Il faudrait une donnée de l'efficacité
   des ailerons et de leur lacet aile décrochée sur le 172 (soufflerie ou identification en vol), non trouvée.
3. La théorie des bandes est une piste qui garde le roulis borné ; elle demande des données qu'on n'a pas (vrillage,
   charge en envergure, efficacité de l'aileron décollé, traînée décollée par bande) : chaque constante serait « non
   relue ».

Propositions à Milan : (a) critère A direction au neutre ; (b) chercher une source de l'efficacité des ailerons du 172
aile décrochée (NASA CR ou essais de soufflerie à vrille du 172, rotary balance) avant de reprendre ; (c) garder le
modèle actuel (C tenu, vrilles du POH tenues) et clore US-156 sur cet écart mesuré.
