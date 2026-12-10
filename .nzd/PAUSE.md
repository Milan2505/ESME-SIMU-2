# Pause du chantier « nuages zéro défaut » (06/12/2026, 02 h 45) — reprise jeudi 10/12 après 6 h

Demande de l'utilisateur (relayée par une autre session) : limite hebdomadaire à 92 %. Pause dès la fin de l'étape en
cours, état commité, workflow arrêté, verrou de la carte graphique rendu, aucune nouvelle mesure avant la reprise.

## Ce qui a été fait avant la pause
- Workflow nzd-6 (run wf_31d212e0-9d0, script .nzd/orchestration/nzd-6.js) arrêté pendant l'agent « correctif:c1-c2 ».
- Étape « Mesure » FINIE et commitée : 9e01df2 feat(tooling): lignes fixes mesurées par le banc (lignesFixes, seuil 0 %),
  cible b882a1d mesurée (.nzd/cible/<lot>), attribution, carte du rejet (.nzd/mesure-c2/carte, carte2). Notes :
  .nzd/notes-mesure-c2.md. Résultat complet de l'agent : journal du run (subagents/workflows/wf_31d212e0-9d0/journal.jsonl).
- Étape « Correctif » EN COURS, arrêtée : notes .nzd/notes-correctif-c2.md (essais v1 à v10i, chiffres). Code commité tel
  quel dans le commit « wip » qui suit 9e01df2 : NON VALIDÉ, npm run check ROUGE (tests/volumetric-history.test.js
  appelle encore sceneAgreement, retiré du moteur en v10). Copies d'essai : .nzd/correctif/copie-*.
- Tous les bancs, chaînes et suivis (tail) du chantier arrêtés ; verrou mort repris puis rendu (fichier absent).
- Relevés interrompus : .nzd/correctif/cout-v10 (coût v10, incomplet), v10a/c/f/g/h/i, v9b : à relancer ou ignorer.

## Ce qu'on sait (correctif)
- Rejet par distance de scène retiré : lignes fixes parties ; plancher d'écart type (v4b/v8a) fait revenir un liseré
  clair (halo RTX 13,5 points en v10) ; sans plancher (v10e) halo 0/0,99, 0/0,95, Intel 0/0,92, iPhone 4,36/1,16.
- Saute F-15 : vient de blendPerTexel (mélange 0,1 : 0,46) ; v10a (sans rejet par vitesse) : e2e-001 saute 0,71,
  mouvement P99 1,14 (cible 0,57 / 1,05).
- Grain du coucher (2,58 contre 2,12 cible) : pas réglé ; rayon décalé dans le texel (v9) rejeté.
- Scintillement en mouvement du lot halo : vient de la résolution de la cause 2 (head 0,97-1,54, v10 0,76-1,41, cible 0,42-0,61).

## Reste à faire à la reprise (dans l'ordre)
1. Relire notes-correctif-c2.md et le commit wip ; corriger tests/volumetric-history.test.js ; reprendre v10a/v10f/v10g
   (relancer leurs mesures) ; viser la cible b882a1d (consignes : .nzd/consignes-cause-02.md).
2. Si cible non atteinte : variante « b882a1d + rejet au bord de l'avion seulement, sans la cause 1 » dans
   ../nzd-variante-sans-c1 (branche chantier/nuages-variante-sans-c1, prête, node_modules installés) ; deux tableaux
   côte à côte à l'utilisateur AVANT de choisir. Sinon relecture B indépendante.
3. Réécrire l'historique : défaire le commit wip en fixups de fcaca60 (cause 1) et 8b16d7d (cause 2), autosquash,
   messages .nzd/commit-msg-cause-0{1,2}-v2.txt, version.sh.
4. HUD flou du F-15 (.nzd/a-faire-hud-f15.md, patch dans ../sorties/hud-f15-2026-12-05/).
5. Seulement ensuite : causes 3, 5, 6, puis B/C/D, cause 14, ÉTAPE 3, check:full, fusion.
Copie de la cible (lecture seule) : ../nzd-cible-b882a1d.

## REPRISE (06/12/2026) : pause levée par l utilisateur ; workflow nzd-6 relancé (même run, étape Mesure en cache, correctif relancé avec ces notes).

## ARRÊT DU PC (06/12/2026, 14 h 35)
Depuis 14 h 23 : aucune mesure GPU (contention), en attente des 3 fusions (volets-f15 fusionnée ; f15-nan-iphone et
f15-telephone pas encore à 14 h 32). Essais coupés : v16, v16b, v17 (e2e partiel), vs2 (variante utilisateur, copie-f).
REPRISE : quand les 3 fusions sont dans origin/main, relancer Workflow(scriptPath .nzd/orchestration/nzd-6.js,
resumeFromRunId wf_31d212e0-9d0) avec une note « REPRISE 2 » dans le prompt du correctif (essais ci-dessus à relancer).

## ARRÊT JUSQU'À JEUDI (06/12/2026, ~15 h)
Workflow nzd-6 relancé à ~14 h 50 (note REPRISE 2 dans le prompt du correctif), arrêté sur demande de l'utilisateur
(« arrête tout, ça consomme, on reprend jeudi matin ») ; aucun banc en cours, verrou libre. Le correctif a pu ajouter
quelques lignes à notes-correctif-c2.md : les relire. REPRISE jeudi : Workflow(scriptPath .nzd/orchestration/nzd-6.js,
resumeFromRunId wf_31d212e0-9d0), même ordre (correctif -> variante/tableaux -> HUD F-15 -> causes 3, 5, 6).

## ARRÊT (10/12/2026) — « arrête-toi là pour le moment »
Correctif relancé (REPRISE 4, 3 essais au plus) : v20, v21, v22 rejetés (halo RTX). Décision de l'agent : état final =
v10e nettoyé (sigmaFloor, boxSigma retirés), cible b882a1d NON atteinte. Code dans le commit qui suit (non validé,
check non relancé). Chaîne finale de mesure (.nzd/correctif/chaine-final.sh) coupée : à relancer. Reste : mesures
finales, tests/volumetric-history.test.js, check, puis la variante (vs2 déjà mesurée) et les deux tableaux pour
l'utilisateur. Reprise : Workflow(nzd-6.js, resumeFromRunId wf_31d212e0-9d0).
