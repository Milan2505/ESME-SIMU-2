# Notes de reprise : mesure cause 2 (cible b882a1d, métrique lignesFixes, carte du rejet)

## Fait
- (démarrage) arbre propre à HEAD 8b16d7d.

## Reste
1. métrique lignesFixes (metriques.mjs, seuils.mjs, tests, §3)
2. cible b882a1d : lots cause-1, cause-2, cause-13, halo, e2e
3. HEAD et fcaca60 : lots (remesurer si relevés gardés)
4. carte du rejet
5. jugement hypothèse
6. commit
- chaîne GPU lancée (.nzd/mesure-c2/chaine1.sh, progrès .nzd/mesure-c2/progres.txt ; marqueurs fait-<nom> : relancer le
  script reprend où il en est) : cible b882a1d (5 lots), head (5 lots), fca (copie-fcaca60, 4 lots), bis (scénarios clés)
  ; sorties .nzd/mesure-c2/<nom>, relevés .nzd/releves/<serie>/... (series cible, head, fca, cible-bis, head-bis)
- décision métrique : lignesFixes (part en %) + lignesFixesP999 (niveaux), moyenne de la phase fixe ; domaines : detail
  (intérieur du masque) et, si silhouettes, recadrage autour de l'avion (dist > 8, opacité nuage >= 0,2) ; valeur = pire.
- (23:40) MÉTRIQUE FAITE (non commitée) : tools/nuages/metriques.mjs lignesFixes (LIGNES_FIXES, lignesFixes(),
  lignesFixesSilhouette(), mesurer : valeur = palier des silhouettes (halo) ; details.lignesFixes { palier, fixe, cadrage }),
  seuils.mjs lignesFixes max 0.01 plancher null PROVISOIRE (à mesurer : chaine2 = halo ×3 sur référence, sortie
  .nzd/mesure-c2/plancher-ref, relevés .nzd/releves/plancher-lignes/halo), tests/nuages-metriques.test.js (23 noms, 3 tests
  lignes fixes) ; reste : nuages-seuils.test.js exige plancher nombre.
  Décisions mesurées : phase fixe (silhouettes, 15 relevés) ne distingue pas (ref halo-001 0,02 / HEAD 0,03 ; iPhone ref
  0,42) ; cadrage detail = texture du sol à travers nuage (brute 10-28 % dans les lots cause-N, ref comprise) -> diagnostic
  seulement ; palier silhouettes : ref 0,00 ×4 ; HEAD (verif-garde) 0,16/0,14/0,23/0,00 ; sans-empreinte 0,00/0,01.
  Filtre : groupes de |e|>2 étendue ≥ 6, points ≤ 2,5 × étendue, λ1 ≥ 9 λ2. Brute (relecture) = details.palier.brute.
- (23:55) carte du rejet : copie .nzd/verif/copie-carte-rejet (HEAD + patch-carte-rejet.cjs : RESOLVE dessinée 2× de plus,
  uDebug 1 = [1-agree (2 absent), vitesse, boîte 1-k/gap, mélange], 2 = [here.r, near, dist, T]) ; outil
  .nzd/verif/carte-rejet.mjs (collecteur dans la page, fenêtres, PNG fausses couleurs, json par image) ; lancé en fond
  -> .nzd/mesure-c2/carte (log .nzd/mesure-c2/carte.log). chaine2 (planchers) tient le verrou depuis 23:31.
- (00:05) planchers mesurés : lignesFixes 0 sur 12 passages référence -> seuil max 0, plancher 0 (seuils.mjs) ; série
  avant du lot halo remesurée (docs/captures/.../causes/halo/avant/metriques.json) ; dossier §3.5 et §3.6 écrits
  (edit-doc.cjs) ; tests nuages 67/67. Reste : attendre chaine1 et carte (verrou tenu par mesure-f15-cabine d'un autre
  chantier), puis remesurer rien (relevés gardés directs), tableau.mjs, carte, commit.
- (00:15) npm run check vert (674 tests), .nzd/check-mesure-c2.log ; monitor sur progres.txt/carte.log
- carte 1 faite (.nzd/mesure-c2/carte, lire-carte.mjs) ; carte2 (bilinéaire marqué, patch-carte-rejet2.cjs) lancée -> .nzd/mesure-c2/carte2
- variante mélange jamais accéléré : copie .nzd/verif/copie-melange-fixe (HEAD + blend = uBlend), chaine3.sh lancée -> .nzd/mesure-c2/melfixe-<lot>, progres3.txt
- (00:06) cible 5 lots faits ; head-cause-1 fait ; verrou pris par un test Playwright d'un autre chantier
- (00:30) carte2 lue (lire-carte.mjs carte2/*.json) ; lignes-carte.mjs : points de ligne du palier sur rejet scène 18,9 %
  (halo-001, base 0,8) et 52,4 % (halo-003, base 4,4). scint-carte.mjs : points ≥ P99 du scintillement fixe sur texels
  « bilinéaire » (readHistory hors Catmull-Rom) : cause01-001 96,5 % (base 20,7), cause02-004 85,2 % (base 18,3) + scène
  14,8 (base 0,4) ; halo : boîte 87-89 % (base 41) ; cause02-001 scène 21 % (base 0,3) ; cause02-002 boîte 99 % (base 57).
- melfixe-cause-1 : saute cause01-001 1,07 -> 0,37 (cible 0,57), 01-002 1,46 -> 1,14 (cible 0,62) ; scMvP99 inchangé.
- tableau.mjs : ligne « lignes cadrage (diag.) » ajoutée ; cible-cause-1 remesurée (lignes cadrage).
- (00:35) série apres du lot halo remesurée (docs/captures/.../halo/apres) : 0,157/0,128/0,226/0 ; dossier ligne 333 complété. melfixe-e2e, melfixe-cause-2 faits (cause02-004 inchangé : scMv 1,96).
- (01:10) CHAINE1 FINIE ; tableau.mjs cible,fca,head ; lignes-brute.mjs (palier : cible 0/0, fca 0 (brute ≤ 0,016), head 0,14-0,21, melfixe 0,16/0,26) ;
  P99 fixe sur les mêmes texels de bord de scène dès la cible (scint-carte sur relevés cible/fca avec la carte HEAD : 61 / 80 / 96 %) ;
  sans-empreinte (groupe-A) : P99 fixe 0,29 -> 0,20 seulement. cause-13 fca : groupe-A/cause-13-fcaca60 (1,04 / 0,79).
  Reste : check, version, commit, StructuredOutput.
- (01:20) COMMIT 9e01df2 (version 608). Reste : StructuredOutput.
