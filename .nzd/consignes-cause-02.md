# Consignes de l'utilisateur (05/12/2026, 22 h 40) : relecture et correctif de la cause 2

1. Carte des points où l'historique des nuages est rejeté (RESOLVE : rejet par profondeur, vitesse, boîte ; mélange
   forcé), lot cause-2 à caméra fixe et dans le piqué (cause02-004), plus la montée F-15 (cause01-001, images 72-75).
   Hypothèse à vérifier : la profondeur des nuages issue de la marche est bruitée, le rejet s'allume en plein nuage et
   pas seulement au bord de l'avion -> lignes claires, scintillement P99 et saute F-15. Si c'est le cas : rejeter
   seulement sur la profondeur de la scène opaque (l'avion, le décor), pas sur celle des nuages.
2. Pas de causes 3, 5, 6 tant que la cause 2 n'est pas revenue au moins à l'état d'avant sur le scintillement P99,
   la saute F-15 et les lignes claires (0 % de points > 2 niveaux).
3. Toute affirmation « déjà là avant » cite la mesure sur la référence d40d305 (chiffre et dossier).

## Correction des critères (05/12/2026, 22 h 50) : REMPLACE le point 2
Cible du correctif de la cause 2 : l'état après la cause 13 (b882a1d), le meilleur mesuré, et non « référence ou
juste-avant ». Sur : scintillement P99 fixe et en mouvement, saute F-15 (e2e-001), coucher (e2e-005), nombre de
dépassements, lignes claires à 0 % (> 2 niveaux).
Si le correctif n'y arrive pas : mesurer aussi la variante « b882a1d + rejet de l'historique au bord de l'avion
seulement (halo), sans la cause 1 », et rendre les deux tableaux côte à côte à l'utilisateur AVANT de décider quoi
garder (pas de commit de choix entre les deux sans sa décision).
Causes 3, 5 et 6 bloquées.
