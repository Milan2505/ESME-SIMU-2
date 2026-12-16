# US-150 : taux de descente du R44 en autorotation, recherche de sources

Recherche du 16/12/2026 (décision de Milan du même jour : recherche de sources la plus poussée possible avant tout code ;
code corrigé seulement si une source chiffrée applicable existe). Aucun fichier du jeu modifié.

## 1. La question

Feuille de route (lot 14, « Écarts restants ») et `docs/lot-14-r44.md` D51 : à 930 kg (chargement par défaut), le R44 du
jeu descend en autorotation à ~1 500-1 780 ft/min, au-dessus du « usually less than 1 500 ft/min » de SN-38. Milan a
écarté SN-38 comme critère de la leçon (« usually » n'est pas une limite) ; la leçon juge une descente stabilisée.

Question posée : existe-t-il une valeur chiffrée du taux de descente du R44 en autorotation, selon la masse, la vitesse
et le régime rotor, qui permette de dire si le modèle est faux à 60-70 KIAS, rotor ~100 %, 930 kg (condition de la leçon,
du contrôle des 100 ft et de la panne moteur du POH p. 3-2) ?

## 2. Ce que le modèle donne (mesuré le 16/12/2026)

Banc existant `autorotation()` de `tests/helpers/r44-perf.js` (moteur coupé, vitesse tenue au cyclique, régime tenu au
collectif, relevé de 30 à 60 s après la coupure), appelé par un script de mesure hors dépôt (mêmes appels que
`node tools/mesure-r44.mjs autorotation`, grille élargie). « Niveau de la mer » : `{ heightFt: 4500, groundFt: -3000 }`
(comme `perf-r44`) ; « ~2 000 ft » : `{ heightFt: 4500, groundFt: -1000 }` (relevé vers 2 000-2 500 ft, atmosphère type).

| Masse | KIAS | Rotor | Niveau de la mer | ~2 000 ft |
|---|---|---|---|---|
| 930 kg | 55 | 90 % | 1 363 ft/min (finesse 4,09) | 1 356 |
| 930 kg | 60 | 90 % | | 1 395 |
| 930 kg | 65 | 90 % | | 1 454 |
| 930 kg | 70 | 90 % | | 1 534 |
| 930 kg | 80 | 90 % | | 1 753 |
| 930 kg | 90 | 90 % | 2 047 (finesse 4,45) | 2 055 |
| 930 kg | 60 | 97 % | 1 542 | 1 528 |
| 930 kg | 60 | 100 % | 1 609 | 1 591 |
| 930 kg | 65 | 100 % | 1 669 | 1 652 |
| 930 kg | 70 | 97 % | 1 680 | 1 669 |
| 930 kg | 70 | 100 % | **1 748** | **1 733** |
| 930 kg | 70 | 102 % | 1 795 | 1 778 |
| 946 kg | 55 | 90 % | 1 358 | 1 351 |
| 946 kg | 90 | 90 % | 2 023 (finesse 4,51) | 2 032 |
| 946 kg | 70 | 100 % | 1 732 | 1 717 |
| 1 134 kg | 55 | 90 % | 1 324 (finesse 4,21) | 1 324 |
| 1 134 kg | 90 | 90 % | 1 803 (finesse 5,05) | 1 814 |
| 1 134 kg | 60 | 97 % | 1 452 | 1 446 |
| 1 134 kg | 70 | 100 % | 1 593 | 1 586 |
| 1 134 kg | 70 | 102 % | 1 632 | 1 622 |

Dans la plage du contrôle des 100 ft (60-70 KIAS, 97-102 %), à 930 kg : 1 528 à 1 795 ft/min. Les deux points du POH
p. 3-3 sont tenus (tests `perf-r44` « taux mini … 1 350 ft/min ±200 ; plané maxi … finesse 4,7 ±0,5 », verts).

## 3. Sources consultées

Marques de lecture : celles de `docs/lot-14-sources.md` (§ 0). « Relu » : texte du document lui-même extrait et lu le
16/12/2026 ; « cité » : seulement vu dans un résumé de moteur de recherche ou chez un tiers.

### Robinson, approuvé FAA

1. **POH R44 II (RTR 462), section 3, p. 3-3** (FAA 3 oct. 2002 ; livre complet révisé 26 janv. 2024,
   `robinsonstrapistorprod.blob.core.windows.net/uploads/assets/r44ii_poh_full_book_0586eefd22.pdf`), **relu** :
   « Maximum glide distance configuration : airspeed approximately 90 KIAS, rotor RPM approximately 90 %, best glide ratio
   is about 4.7:1 or one nautical mile per 1300 feet AGL » ; « Minimum rate of descent configuration : airspeed
   approximately 55 KIAS, rotor RPM approximately 90 %, minimum rate of descent is about 1350 feet per minute, glide ratio
   is about 4:1 » ; « Increase rotor RPM to 97 % minimum when autorotating below 500 feet AGL ». **Ni masse, ni altitude,
   ni taux à 60-70 KIAS / 100 %.** Seuls chiffres approuvés de taux en autorotation.
2. **POH R44 II, p. 3-2** (21 fév. 2014), **relu** : plané ~70 KIAS, rotor 97-108 % ; aucun taux.
3. **POH R44 II, sections 2, 4, 5, 7, 9** (même livre), **relus par recherche dans le texte** (« rate of descent »,
   « feet per minute », « ft/min », « FPM », « glide ») : section 4, taux < 300 ft/min sous 30 KIAS (p. 4-13) et approche
   forte pente > 1 000 ft/min contre le claquement des pales (p. 4-15) ; section 5 : plafonds, VH, bruit, aucun chiffre d'autorotation ; section 9
   (flotteurs, etc.) : « same as basic manual ». Aucun autre taux en autorotation.
4. **POH R44 Cadet, p. 3-3** (FAA 29 avr. 2016,
   `robinsonstrapistorprod.blob.core.windows.net/uploads/assets/r44_cadet_poh_full_book_86d74ecdd8.pdf`), **relu** :
   mêmes chiffres mot pour mot (90 KIAS / 90 % / 4,7:1 ; 55 KIAS / 90 % / ~1 350 ft/min) avec une **masse maxi de 2 200 lb**
   (p. 2, « Weight limits », relu) contre 2 500 lb pour le R44 II : le chiffre est le même pour deux masses maxi
   différentes, donc générique ; aucune loi en masse à en tirer.
5. **POH R44 (Raven I, 2 400 lb)**, livre de janv. 2024 téléchargé (`r44_poh_jan2024_94574ff036.pdf`) : extrait partiel
   (texte de la section 3 non extrait : pages en image) ; p. 3-3 **citée** par le moteur de recherche (copie d'une école, `heliczech.cz`) avec les mêmes
   chiffres ; non relue.

### Robinson, notices et formation (non approuvés comme performances)

6. **SN-38** « Practice autorotations cause many training accidents » (juil. 2003, rév. juil. 2019 ; POH R44 II section
   10), **relu** : contrôle des 100 ft : « 1) Rotor RPM approximately 100 % ; 2) Stabilized airspeed between 60 and 70
   KIAS ; 3) Stabilized rate of descent, usually less than 1500 ft/min ; 4) Turns (if any) completed ». Masse non dite ;
   « usually » : ni limite ni performance (D51).
7. **Robinson R44 Flight Training Guide**, chapitre 4 (manœuvres R44), édition **JUN 2016**, **relu** sur une copie
   hébergée par une école (`docs.wixstatic.com/ugd/358d22_f09b9be70cf74554a9daf9b245ad7cdc.pdf` ; les adresses de
   Robinson `shop.robinsonheli.com/wp-content/uploads/2020/10/ftg_*.pdf` et `robinsonheli.com/flight-training-guide/`
   rendent 404 ce jour) :
   - p. 4.iii : « Autorotative descents 60-70 KTS » ;
   - p. 4.14 (autorotation en ligne droite avec remise de puissance) et p. 4.16 (autorotation à 180°) : remise de
     puissance avant 100 ft si l'on n'a pas « Rotor RPM stabilized between 97 % - 102 % », « Airspeed stabilized 60 to
     70 KTS », « A normal rate of descent, usually less than 1500 FPM » ; p. 4.16 : virage trop serré = descente plus forte ;
   - p. 4.27 : « The minimum rate of descent configuration is 55 kts/90 % rotor RPM in the R44 » (aucun taux).
   Même chiffre que SN-38, même « usually », masse non dite. Une édition de mars 2019 existe (copie Scribd, citée, non
   ouverte).

### Enquêtes d'accidents

8. **AAIB Bulletin 7/2007, G-TATY** (R44 Astro, O-540, masse maxi 1 089 kg ; accident du 16 sept. 2005),
   `assets.publishing.service.gov.uk/media/542304b2ed915d1374000c39/Robinson_R44_Astro__G-TATY_07-07.pdf`, **relu**,
   p. 126 : « The rate of descent of an R44 Astro during a stable autorotation is between 1,600 fpm and 1,800 fpm », puis
   la configuration de taux mini du POH (55 KIAS, 90 %, ~1 350 ft/min). Vitesse, régime, masse et origine du chiffre **non
   dits** ; le même bulletin (analyse) juge 800 ft/min « about half the rate of descent expected during a stable
   autorotation ». Source officielle, mais affirmation sans conditions ni référence.
9. **ATSB AO-2026-069** (R44, VH-HYR), **cité** seulement (le moteur de recherche en donne : « during a normal
   autorotation, descent rates were commonly less than 1,500 ft per minute », d'après le Flight Training Guide de
   Robinson) : PDF inaccessible (délai dépassé au téléchargement, 403 à la lecture) ; renvoie à la source 7, relue.
10. **TSB Canada A09Q0210** : **cité** (« minimum rate of descent is approximately 1300 feet/minute », configuration du
    POH ; descente radar ~1 200 ft/min) ; page en 403, appareil non vérifié ; non retenu.
11. **NTSB DEN04CA143** (Robinson **R22**, Provo) : 65-70 kt, rotor 98-100 %, 2 000 ft/min en virage, 1 800 ft/min en
    ligne droite ; **cité** (résumé `accidents.app`) ; R22 : non applicable au R44.
12. **NTSB ERA15FA085** (Robinson **R22 Beta**, 2014), **relu** : liste de contrôle d'école « Rate of descent
    < 1,500 fpm » ; R22 : non applicable.

### Essais en vol publiés

13. **Flight International, « Flight test: Robinson R-44: Raven reborn »** (Peter Gray, 20 sept. 2005,
    `flightglobal.com/flight-test-robinson-r-44-raven-reborn/62730.article`), **relu** (texte de l'article en ligne) :
    **R44 Raven II, 946 kg, 29 °C, altitude-densité 2 000 ft** ; « minimum-rate-of-descent autorotation at 55 kt and NR of
    90 % gave 1,250 ft/min (6.35 m/s) » ; « best-range autorotation of 90 kt and 90 % NR gave 1,700 ft/min » ;
    « zero-speed autorotation … gave 2,000 ft/min » ; autorotation à 70 kt faite, **taux non donné** ; régime moteur coupé
    90-108 %. Un seul vol, d'un journaliste pilote d'essai, kt (IAS ou non) non précisés ; non approuvé. Seule source
    trouvée qui donne une masse.

### FAA et références générales

14. **FAA Helicopter Flying Handbook** FAA-H-8083-21B, ch. 11, p. 11-1, **relu** : facteurs du taux de descente (inclinaison,
    altitude-densité, masse, régime, compensation, vitesse) ; « rate of descent is high at zero airspeed and decreases to a
    minimum at approximately 50-60 knots » ; aucun chiffre.
15. **FAA P-8740-71 « Planning Autorotations »** (FAASTeam), **relu** : aucun taux chiffré.
16. **SKYbrary « Autorotation »** : « typically 1500-2000 fpm in many helicopters » ; **cité** ; générique, sans type.

### Cherché sans résultat

- Données d'essais en vol de Robinson (certification, abaques du taux selon masse, vitesse, régime) : non publiques ;
  aucune courbe dans les POH R44, R44 II, Cadet.
- Articles AHS / Vertical Flight Society, thèses, validations de modèles de simulation du R44 en autorotation : aucun
  trouvé (les études d'autorotation trouvées portent sur l'UH-60 ou des maquettes).
- Rapports NTSB avec enregistreur (Appareo, GPS) d'une autorotation de R44 stabilisée : aucun trouvé (seulement R22).
- Essais de magazines (Vertical, Rotor & Wing, Pilot) : aucun chiffre.

### Vérification par la théorie (déduite, pas une source)

- Quantité de mouvement : à 930 kg, niveau de la mer, vh = √(W / 2ρA) = 6,8 m/s ; autorotation verticale ≈ 1,7-1,8 vh
  ≈ 2 300-2 400 ft/min (ordre de grandeur ; Flight International : 2 000 ft/min à vitesse nulle).
- Polaire du POH p. 3-3 (forme parabolique supposée, minimum à 55 KIAS) : 1 350 ft/min à 55 KIAS, 90 KIAS × 101,3 / 4,7 ≈
  1 940 ft/min à 90 KIAS, donc **~1 460 ft/min à 70 KIAS, 90 %** (modèle : 1 534). Passage de 90 à 100 % de régime dans le
  modèle à 70 KIAS : +199 ft/min (puissance de profil ∝ Ω³, même ordre que le calcul de l'élément de pale). D'où **~1 660
  ft/min à 70 KIAS, 100 %** déduit du POH (modèle : 1 733-1 748).
- Même calcul sur les deux points de Flight International (946 kg) : ~1 330 ft/min à 70 kt, 90 %, **~1 530 ft/min à 70 kt,
  100 %**.

## 4. Conclusion

**Aucune valeur chiffrée applicable n'existe pour corriger le jeu.** Pour la condition en cause (60-70 KIAS, rotor
~100 %, 930 kg), il n'y a aucun chiffre approuvé ; les seuls chiffres trouvés sont :

- SN-38 et le Flight Training Guide : « usually less than 1500 » (masse non dite, « usually ») ;
- AAIB 7/2007 : « between 1,600 fpm and 1,800 fpm » (stable autorotation, conditions et origine non dites).

Ces deux sources se contredisent : le modèle (1 528-1 795 ft/min dans la plage, 1 733-1 748 à 70 KIAS / 100 %) est dans la
fourchette de l'AAIB et au-dessus de celle de SN-38. Les déductions faites des points chiffrés (POH p. 3-3 : ~1 660 ;
Flight International : ~1 530) placent elles aussi le taux au-dessus de 1 500 ft/min à 70 KIAS / 100 %, à 3-13 % sous le
modèle.

Les seuls points mesurés à une masse connue (Flight International, 946 kg) ne sont pas utilisables comme correction :

- 55 kt / 90 % : 1 250 ft/min contre 1 351 au modèle (+8 %), dans la tolérance du POH (1 350 ±200) que le modèle tient ;
- 90 kt / 90 % : 1 700 ft/min, soit une finesse ~5,4, contre 4,7 au POH (approuvé) : la viser ferait sortir le modèle de
  la tolérance du POH. Mesure de sensibilité (Cd0 du rotor changé dans le processus de mesure seulement, aucun fichier
  modifié) : Cd0 0,009 → 0,0075 donne 1 268 ft/min à 55/90 et 1 612 à 70/100 (930 kg), mais une finesse de 5,32 à
  1 134 kg (test du POH : ≤ 5,2) ; Cd0 0,006 donne 1 478 ft/min à 70/100 et 5,61 de finesse à 1 134 kg. **Descendre sous
  1 500 ft/min à 70 KIAS / 100 % fait échouer le test du POH p. 3-3** (tolérance qu'on ne desserre pas). Le Cd0 joue aussi
  sur le plafond et la VH, non mesurés ici.

Rien n'est donc corrigé (précision de Milan du 16/12/2026 : sans source chiffrée applicable, ne toucher à rien). D51
reste valable : la descente du modèle est cohérente avec le POH p. 3-3, l'AAIB et les déductions ; seul le « usually » de
SN-38 la place trop haut.

## 5. À décider par Milan

- **A. Clore le point** : écart de la feuille de route remplacé par « recherché (US-150), aucune source chiffrée
  applicable ; modèle cohérent avec le POH p. 3-3 et l'AAIB 7/2007 ».
- **B. Ajouter un test de constat** (non-régression, source tierce marquée comme telle), si Milan juge l'AAIB recevable :

  ```gherkin
  Fonctionnalité : taux de descente du R44 en autorotation stabilisée
    Scénario : autorotation de la leçon, chargement par défaut
      Étant donné le R44 à 930 kg, moteur coupé, près du niveau de la mer (banc autorotation de tests/helpers/r44-perf.js)
      Et la vitesse tenue à 70 KIAS au cyclique, le rotor tenu à 100 % au collectif
      Quand la descente est relevée de 30 à 60 s après la coupure
      Alors le taux de descente est entre 1 600 et 1 800 ft/min
        (AAIB Bulletin 7/2007, G-TATY, p. 126 : « between 1,600 fpm and 1,800 fpm » ; conditions non dites, non approuvé)
  ```

  Mesure actuelle : 1 748 ft/min (vert sans toucher au modèle).
- **C. Retenir les 1 500 ft/min de SN-38** : impossible sans faire échouer le test du POH p. 3-3 (§ 4) ; il faudrait une
  source approuvée plus forte que la p. 3-3, et il n'y en a pas.

## 6. Décision

**Option B, relue par Milan le 16/12/2026** : test de constat AAIB ajouté dans `tests/perf-r44.test.js` (« US-150 :
autorotation 70 KIAS, rotor 100 %, 930 kg, niveau de la mer : descente stabilisée de 1 600 à 1 800 ft/min (AAIB Bulletin
7/2007, G-TATY, p. 126 (conditions non dites, non approuvé)) »), critères du § 5 B tels quels, avec en plus le rotor
tenu (99-101 %) et la vitesse tenue (65-75 KIAS), comme les tests voisins. Modèle inchangé. Mesure à l'ajout : 1 748
ft/min, marge 52 ft/min sous la borne haute, 148 ft/min au-dessus de la borne basse.
