# US-156 : autorotation du 172P au décrochage par la portance des demi-ailes : essais du 20/12/2026

Compte rendu d'arrêt (plafond d'essais du CLAUDE.md : deux approches distinctes sans progrès mesurable). **Le modèle
n'est pas changé** par ces essais : les tests US-148 restent en `todo` « US-156 » dans `tests/decrochage-realiste.test.js`.
Reprise du 20/12/2026 sur les sources d'US-162 (étapes 2 et 1 gardées, C sorti du todo) : section « Reprise sur
sources » ; US-163 (balance rotative de CR-3097, essai non retenu) : dernière section.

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

## US-163 : vrille à la bonne incidence par la balance rotative de CR-3097 (20/12/2026)

Compte rendu d'arrêt (plafond d'essais : deux approches distinctes sans tenir la vrille d'un tour du POH). **Le modèle
n'est pas changé** : code de l'essai dans le commit c418ee2 (branche `chantier/US-163-vrille-incidence`), annulé par le
commit suivant ; les tests en todo « US-163 » de `tests/decrochage-realiste.test.js` sont devenus des tests de constat
à la clôture (voir « Clôture » en fin de section). Outil :
`node tools/mesure-us156.mjs [parties] ['{"STALL": {…}, "AERO": {…}}']` ; nouvelles parties `trace-vrille` (vrille d'un
tour du POH pas à pas, perte d'altitude, Ω̂) et `trace-vrille6`. Les clés d'essai ci-dessous n'existent que dans c418ee2.

### Ce qui a été essayé

Approche 1, **balance rotative seule** (c418ee2, réglage par défaut) :
- rotation autour du vecteur vitesse Ω = (p cos α + r sin α) cos β + q sin β, Ω̂ = Ω b / 2V ; aile décollée, la part de
  p̂ et r̂ due à cette rotation suit les tables de CR-3097 (Cl : fig. A2 ; Cn : fig. A1 ; valeurs de
  `US-162-sources-vrille.md` §6, lignes αJ 8, 16, 18, 25, 30, 50, 55, 90°, colonnes Ω̂ 0 à 1, prolongements non relus
  marqués) au lieu des dérivées linéaires ; le reste de la rotation (axe de lacet aérodynamique) garde Clp, Clr, Cnp, Cnr ;
  aile attachée : exactement le modèle d'avant ; ClrStall (×35) et CnSpin retirés ;
- tangage : breakFade retiré (contraire à CR-3097), rotation plus piqueuse ΔCm = -0,48 Ω̂² (fig. A3 : -0,28 et -0,41 à
  Ω̂ ±0,85, α 25° ; forme en carré non relue) ;
- mélange : d'abord selon la part décollée moyenne des demi-ailes (`rotaryBlend: 'moyenne'`) : l'aile extérieure recolle
  pendant la rotation (incidence locale -7° par le roulis) et la vrille s'éteint (vrille de 6 tours : 7 077 ft, ×5,2) ;
  puis selon une part décollée à l'incidence de l'avion (même hystérésis), retenue pour la suite (les tables de la balance
  comprennent déjà le décrochage dissymétrique dû à la rotation) ;
- variantes : étape 5 d'US-156 (`slipstream`, souffle de l'hélice sur l'empennage × 1 ; 0,82 ; 0,75 ; 0,52 ; 0,38 à
  0, 8, 13, 16, 20° de αJ, TN D-7149, appliqué à la profondeur et à la direction) ; amortissement du roulis du reste de la
  rotation retiré aile décollée (`residualRollDamping: 0`) ; Clr aile décrochée 0,096 au lieu de 0,187 ; ligne 18-25° de
  ClRot sans autorotation sous Ω̂ 0,1 ; CmRot nul ; breakMoment 0,15 ; efficacité de la profondeur plate au-delà du
  décrochage (CR-3097 fig. A21, à piquer, étendue à cabrer) ; profondeur sans limite d'effort (`forceElevator`, pour
  mesure seulement).

Approche 2, **balance recalée sur le vol et décrochage dissymétrique transitoire** :
- axe Ω̂ de la balance ×1,3 et ×1,5 (zéro de Cl de 0,29 à 0,38 ou 0,44 : vrille de TP-1927 à 0,35-0,4, écart de Reynolds
  de la maquette ; recalage non relu) ;
- roulis de la différence de part décollée des deux demi-ailes, à l'incidence de l'avion (`asymmetricRoll` ×0,5, 1, 2 ;
  bras 0,106 b de la charge elliptique ; non relu) : la part dynamique que la balance, en rotation établie, n'a pas.

### Mesures (critère A direction au neutre ; vrilles à gauche, la droite donne les mêmes valeurs)

| Essai | A (60°, 45°/s, cap 90°) | B (100°/s, 45° à 3,8 s) | C 0 s / 1 s (-80°/s à 2 s) | D | vrille 1 tour (≤ 1 250 ft, sortie < 0,25) | vrille 6 tours | Ω̂ et α, tours 2 à 5 |
|---|---|---|---|---|---|---|---|
| main (899da98) | 37,7°, 51°/s ; α max 26,5° | 392°/s, -6° | -108 / -213 tenu | 392 / 353 / 304 manqué | 1 160 ft, 0,15, 1er tour 4,1 s | 3 063 ft ×2,64 tenu | 0,40-0,49 ; 13-14° |
| 1 : balance, mélange moyen | 180°, 106°/s | 114°/s, -80° | -82 / -80 (1 s manqué) | 114 / 122 / 131 tenu | 1 356 ft | 7 077 ft ×5,2 manqué (spirale dès le 2e tour) | 0,04-0,09 ; 4-14° |
| 1 : balance (mélange à l'incidence de l'avion) | 179°, 108°/s | 115°/s, -78° | -85 / -80 manqué | 115 / 123 / 134 tenu | 2 178 ft, 0,20, 5,5 s | 5 409 ft ×2,48 tenu | 0,29 ; 14° (1er tour 17°) |
| 1 + étape 5 (souffle) | 178,5°, 124°/s ; α max 22,1° | 116°/s, -83° | -86 / -83 tenu | 116 / 125 / 134 tenu | 2 178 ft | 5 409 ft tenu | 0,29 ; 14° |
| 1 + étape 5, robustesse | A 0/9 ; C 6/18 (main 14/18) | | | | | | |
| 1 + étape 5, profondeur sans limite d'effort | | | | | 1 350 ft | 3 044 ft ×2,25, pas de spirale, 4,3 g : manqué | 0,30 ; 18-19° |
| 2 : Ω̂ ×1,3 | 179°, 178°/s | 148°/s, -56° | -105 / -100 tenu | 148 / 159 / 166 tenu | 1 653 ft, 0,29, 5,1 s | 3 958 ft ×2,39 tenu | 0,36-0,40 ; 13-18° |
| 2 : Ω̂ ×1,3, robustesse | A 0/9 ; C 6/18 | | | | | | |
| 2 : Ω̂ ×1,5 | 179°, 190°/s | 171°/s, -46° | tenu | 171 / 181 / 186 tenu | 1 503 ft, 0,34 | 3 109 ft ×2,07, pas de spirale : manqué | 0,40-0,48 ; 15-20° |
| 2 : dissymétrie ×1 | 179°, 185°/s | 119°/s, -73° | tenu | 119 / 135 / 151 tenu | 1 758 ft, 5,3 s | 4 955 ft ×2,82 tenu | 0,34 ; 15° |
| 2 : Ω̂ ×1,3 + dissymétrie ×1 | 180°, 222°/s | 159°/s, -45° | tenu | 159 / 175 / 194 tenu | 1 446 ft, 0,30 | 2 780 ft ×1,92 manqué | 0,40-0,51 ; 13-19° |
| 2 : Ω̂ ×1,3 + dissymétrie ×2 | 179°, 252°/s | 168°/s, -33° | tenu | 168 / 192 / 233 tenu (NASA : 75 / 200 / > 250) | 1 371 ft, 0,27 | 3 139 ft, pas de spirale : manqué | 0,42-0,56 ; 12-19° |

Aucune variante ne garde la vrille d'un tour du POH (1 250 ft au plus), aucune n'atteint l'incidence de la vrille de
TP-1927 (22 à 28°) ; D est tenu partout (lacet des ailerons nul et autorotation de la balance faible), mais C perd sa
robustesse (6 cas sur 18 contre 14).

### Ce que les mesures montrent

1. **Le tangage statique du modèle est déjà celui de la maquette** (incidence alignée sur le décrochage, αJ = α + 2,8°) :
   Cm à profondeur nulle, centrage de référence, -0,17 / -0,49 / -0,47 aux incidences du modèle 10, 15 et 25°, contre
   -0,18 / -0,47 à -0,52 / -0,49 à -0,51 pour CR-3097 fig. A3 (même cassure, même palier). La profondeur à cabrer du c172p
   (CmdeStall, sans source : ×0,5 à αJ 25°, ×0,2 à 35°) donne +0,26 à α 25°, l'ordre de grandeur de A21 (à piquer,
   -0,17 à -0,22 de 18 à 35°, ramené aux 28° à cabrer).
2. **L'incidence de la vrille est tenue par le tangage, pas par le roulis** : à α 25°, Cm statique manche en butée
   ≈ -0,26 et rotation ≈ -0,07 ; il faut +0,3 de couple d'inertie ((Iz - Ix) p r), soit Ω̂ ≈ 0,48, au-delà du zéro de Cl de
   la balance (0,29). La vrille du modèle s'établit donc à α 14-19° et Ω̂ 0,29-0,32 : une rotation surtout en roulis
   autour d'une trajectoire très plongeante (assiette -70 à -80°, inclinaison qui fait le tour). La limite d'effort de la
   profondeur (15 psf / q, c172p) retire 30 à 55 % du braquage à 80-100 KCAS : sans elle, α 18-19°.
3. **La vrille d'un tour du POH est perdue par l'entrée et la sortie** : la balance (Cl ≤ +0,012 sous Ω̂ 0,29) ne fait
   pas partir la rotation vite (1er tour 5,0 à 5,6 s contre 4,1 s) et la rotation s'arrête nez à -76°, 95 KCAS (main :
   -60°, 77 KCAS) : la ressource à 30 % de manche, sous la limite d'effort, coûte 1 800 ft. TP-1927 montre une entrée
   bien plus rapide que la balance établie (200°/s en 5 s ailerons au neutre, soit Ω̂ ≈ 0,5 à la vitesse d'entrée, où la
   balance amortit déjà, -0,1) : l'entrée relève d'effets dynamiques que la balance ne mesure pas.
4. **A part en roulis à α 20-22°** même avec le souffle de l'étape 5 (α max 22,1°, TP-1927 : 20-21°) : la balance n'a
   ni amortissement ni autorotation nets sous Ω̂ 0,29 de 18 à 25°, le dièdre (Clβ ×1) ne retient pas la spirale. Il
   faudrait que le nez retombe vers 13-17° manche tenu (S7 fig. 23 (c)) ; le modèle garde 20° pendant 3 s.

### Ce qui reste, décisions demandées à Milan

- Une source de l'efficacité de la profondeur **à cabrer** au-delà du décrochage et de l'effort au manche en vrille (le
  c172p n'en a pas, CR-3097 ne mesure que le braquage à piquer) : c'est ce qui fixe l'incidence de la vrille ;
- ou une cible d'incidence alignée sur le décrochage : le modèle décroche à α 13,2° (simplifié 13°), le 172 vers 16-18°
  (c172p 16°, TP-1927 fig. 7 : 20-21° en dynamique) ; αJ de 22 à 28° vaut α de 19,2 à 25,2° dans le modèle ;
- l'entrée en vrille (1er tour en ~4 s) ne tient qu'avec un terme dynamique sans source (ClrStall, ou un recalage de la
  balance) : décision de garder ClrStall pour l'entrée et la balance pour la vrille établie, ou de clore sur l'écart ;
- étapes 3 à 5 d'US-156 : 5 (souffle, TN D-7149) porte bien α max de A à 22,1° et tient C aux entrées de l'essai, mais
  ne sert qu'avec une vrille refaite ; 3 et 4 non reprises (la vrille du POH tombe dès l'étape de la balance).

### Clôture (décision de Milan du 20/12/2026 : « Clore sur l'écart »)

US-163 est clos sur l'écart mesuré : le modèle de main reste tel quel (ClrStall, CnSpin, breakFade du c172p), la vrille
d'un tour du POH reste juste (1 160 ft, 1 250 au plus ; 6 tours 3 063 ft ; `tests/flying-qualities.test.js`), et les
écarts ci-dessus restent écrits. Les 4 todo « US-163 » de `tests/decrochage-realiste.test.js` sont devenus des tests de
constat (titre « US-163 (constat, écart à NASA TP-1927 accepté par Milan le 20/12/2026) : … ») qui figent le modèle :

| Critère | Modèle figé (± 0,05) | NASA TP-1927 | Critère relu par Milan |
|---|---|---|---|
| A, direction au neutre (fig. 7 p. 34-35) | 37,67°, roulis 51,42°/s, cap 14,80°, sans retour sous 15° | 40°, ~30°/s, ~70°, retour vers 0° | 60°, 45°/s, 90°, retour : roulis et retour manqués |
| B (fig. 16 p. 55-56) | Ω 392,08°/s, -5,56° à 3,8 s | 75°/s, ~30° à gauche | 100°/s, 45° : Ω manqué |
| C, centrage arrière, palonnier 1° sous la butée (fig. 17 p. 57-58) | 176,58°, -23,30°/s à 2 s | ~150 à 160°, ~-100°/s | 120°, -80°/s : roulis à 2 s manqué |
| D (texte p. 11) | 392,08 / 352,46 / 303,80°/s, décroissant | 75 / 200 / > 250°/s, croissant | ordre croissant : manqué |

Marge ±0,05 (°, °/s) : dispersion numérique seulement, mesurée le 20/12/2026 en perturbant la masse et la vitesse
initiale du banc d'un écart relatif de 1e-15 à 1e-9 (bien au-delà d'un écart d'arrondi entre plateformes) : 2e-6 au
plus sur chaque valeur, sans saut ; 1e-5 : 0,012 au plus ; 1e-4 : 0,12 (A : 0,88). Un constat qui rougit signale un
changement du vol décroché : écart à TP-1927 relevé de nouveau, valeur figée mise à jour avec l'accord de Milan.
