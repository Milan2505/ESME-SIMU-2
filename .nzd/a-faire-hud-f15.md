# À faire après la cause 2, avant les causes 3, 5, 6 (relayé le 05/12/2026 ~22 h 55 par une autre session, de la part de l'utilisateur)

Ordre : seulement après la cause 2 (cible b882a1d atteinte, ou tableaux comparés rendus à l'utilisateur).

HUD du F-15 flou. Cause supposée : dessiné dans OverlayPass, avant TemporalAAPass, sans écrire sa profondeur ; le TAA
le décale de ±0,25 px, le mêle à l'historique et le reprojette à la profondeur du décor derrière lui.
Correction : HUD et symbologie des armes (hudSymbols) dessinés dans une passe après le TAA et l'exposition, sans
décalage ni historique, en gardant l'occlusion par les montants de la cabine ; verre du collimateur et autres
transparents inchangés.
Preuve : captures du HUD en cabine à l'arrêt et en virage serré, avant et après ; test : la passe du HUD vient après le TAA.
Une autre session avait commencé à lire le sujet dans cette copie : arrêtée, rien modifié.

## Complément (05/12/2026, relayé par une autre session)
- Captures « avant » déjà faites (avant la cause 2) : avion à l'arrêt, virage à 15°/s ; en virage, traînée nette du HUD
  sur la ligne d'horizon, en plus du flou.
- Options du banc tools/hud-f15.mjs (avion immobile, virage à taux donné, sous-dossier de sortie, gros plan du HUD) :
  patch dans ../ESME-SIMU-2-chantiers/sorties/hud-f15-2026-12-05/hud-f15-captures.patch ; captures avant-arret/, avant-virage/.
- À faire : relire puis appliquer le patch, refaire les captures « avant » sur l'état après la cause 2, puis corriger.
