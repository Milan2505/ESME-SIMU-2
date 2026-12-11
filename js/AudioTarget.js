// Cibles des AudioParam (lot 12) : les sons sont réglés à chaque image (gain et vitesse de chaque boucle, positions des
// autres joueurs), le plus souvent vers la cible de l'image d'avant (boucles muettes, moteur au régime stable). Chaque
// appel traverse les liaisons et la file d'événements du fil audio pour rien : setTargetAtTime vers la même cible, avec
// la même constante de temps, prolonge exactement la même courbe (approche exponentielle sans mémoire : repartir de la
// valeur atteinte vers la même cible donne la même suite de valeurs). Il n'est donc envoyé que si la cible ou la
// constante change, comparaison exacte (aucune tolérance : son identique). Même règle pour une valeur fixe
// (setValueAtTime : écouteur).
// Après toute autre automatisation du même paramètre (cancelScheduledValues, rampe, setValueAtTime direct, .value =),
// appeler forgetTarget(param) : la cible suivante est alors renvoyée.

const last = new WeakMap();   // AudioParam -> { kind ('target' | 'value'), value, constant }

// (fiche du paramètre réutilisée : rien d'alloué à chaque image)
function remember(param, known, kind, value, constant) {
    if (!known) {
        last.set(param, { kind, value, constant });
        return;
    }
    known.kind = kind;
    known.value = value;
    known.constant = constant;
}

function setTarget(param, value, time, constant) {
    const known = last.get(param);
    if (known && known.kind === 'target' && known.value === value && known.constant === constant) return;
    param.setTargetAtTime(value, time, constant);   // (valeur refusée, NaN : exception, rien de retenu)
    remember(param, known, 'target', value, constant);
}

function setValue(param, value, time) {
    const known = last.get(param);
    if (known && known.kind === 'value' && known.value === value) return;
    param.setValueAtTime(value, time);
    remember(param, known, 'value', value, 0);
}

function forgetTarget(param) {
    last.delete(param);
}

export { setTarget, setValue, forgetTarget };
