// Contexte WebGL perdu (simulator.js, webglcontextlost) : délai avant le rechargement automatique (FreezeWatch,
// recoverFromFreeze), compté seulement page visible (11/12/2026). Sur téléphone, Chrome Android et iOS libèrent souvent le
// contexte d'une page passée en arrière-plan (appel, autre appli, écran verrouillé) et ne le rendent qu'à son retour au
// premier plan. Avant, le minuteur de 4 s partait à la perte : arrivé à échéance pendant le gel de la page, il partait au
// retour, avant que le contexte revienne (webglcontextrestored), et le vol était perdu ; sur ordinateur, il partait même
// page cachée (minuteurs ralentis, pas gelés). Un contexte qui ne revient jamais recharge toujours, 4 s après le retour au
// premier plan. Pur : document, horloge et actions passés en paramètres (tests/contexte-perdu-cache.test.js)
export const CONTEXT_LOST_DELAY = 4000;

// doc : document (hidden, visibilitychange) ; isLost() : contexte toujours perdu ; expire() : rechargement
export function armContextLossTimer({ doc, isLost, expire, delay = CONTEXT_LOST_DELAY, setTimer = setTimeout }) {
    const arm = () => {
        // (page cachée : délai compté à partir de son retour au premier plan)
        if (doc.hidden) {
            doc.addEventListener('visibilitychange', arm, { once: true });
            return;
        }
        setTimer(() => {
            if (!isLost()) return;
            if (doc.hidden) arm();   // (cachée entretemps : de nouveau 4 s au retour)
            else expire();
        }, delay);
    };
    arm();
}
