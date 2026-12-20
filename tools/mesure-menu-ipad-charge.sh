#!/bin/sh
# US-166 : charge du poste pour le banc tools/mesure-menu-ipad.spec.js (variantes charge-*) : N boucles de `npm test`
# (tests Node du dépôt, priorité normale, comme les tests lancés par d'autres agents pendant un check:full), qui tournent
# tant que mesures/us166/charge.flag existe (posé par le banc pendant chaque lancement chargé) ; fin : fichier
# mesures/us166/charge.stop, ou DUREE secondes.
# Usage : sh tools/mesure-menu-ipad-charge.sh [boucles=1] [duree=7200]
cd "$(dirname "$0")/.." || exit 1
BOUCLES=${1:-1}
DUREE=${2:-7200}
FLAG=mesures/us166/charge.flag
STOP=mesures/us166/charge.stop
mkdir -p mesures/us166
rm -f "$STOP"
fin=$(( $(date +%s) + DUREE ))
boucle() {
    while [ ! -f "$STOP" ] && [ "$(date +%s)" -lt "$fin" ]; do
        if [ -f "$FLAG" ]; then node --test tests/*.test.js > /dev/null 2>&1; else sleep 0.2; fi
    done
}
i=0
while [ "$i" -lt "$BOUCLES" ]; do boucle & i=$((i + 1)); done
wait
