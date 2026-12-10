// Pannes programmables : fenêtre « Commandes > Pannes », procédure lisible en vol, fonctions des périphériques (lot 11,
// étape 3a). Installé dans simulator.js à côté de installPeripherals.
// S : variables de simulator.js lues à la demande (getters) ; rend ce que le reste du jeu utilise (dans simulator.js et
// les autres modules : failuresUi.<nom>, S.failuresUi.<nom>).
// Le module des pannes (S.failures, Failures.js) est celui du vol en cours : remis à zéro à chaque départ (startFailures),
// avancé au pas de la physique (systemsTick). La fenêtre n'agit que sur l'appareil piloté de ce poste : en multijoueur,
// rien n'est envoyé (les autres joueurs voient seulement les conséquences, par les champs existants). Pendant une leçon,
// elle est grisée (la leçon pilote ses pannes) ; hors vol (menu, hangar, choix du départ), grisée aussi.
import { FailuresWindow, ProcedurePanel } from '../FailuresWindow.js';

export function installFailuresUi(S) {
    const dialog = document.getElementById('pannes-dialog');
    const lessonActive = () => Boolean(S.initiation?.active);
    const inFlight = () => !S.game.inMenu && !S.game.inHangar && !S.game.choosingSpawn;
    // Commandes du jeu proposées sous une procédure : disjoncteur CLUTCH du R44 (aucune commande en cabine pour lui ;
    // aussi sur la tablette, catégorie R44)
    const procedure = new ProcedurePanel(document.getElementById('pannes-procedure'), {
        shownWhen: inFlight,
        controls: {
            clutchBreaker: {
                label: (lang) => (S.heliSystems.clutchBreaker
                    ? (lang === 'en' ? 'Pull the CLUTCH circuit breaker' : 'Tirer le disjoncteur CLUTCH')
                    : (lang === 'en' ? 'CLUTCH breaker pulled: push it back in' : 'Disjoncteur CLUTCH tiré : le renfoncer')),
                run: () => S.heliCommand('clutchBreaker'),
            },
        },
    });
    const failuresWindow = new FailuresWindow({
        dialog, failures: S.failures, aircraft: () => S.aircraftType, lessonActive, inFlight, procedure,
    });
    function openFailures() {
        S.closeMenus();
        failuresWindow.open();
    }
    function toggleFailures() {
        if (failuresWindow.isOpen) failuresWindow.close();
        else openFailures();
    }
    // Tout remettre en état (fonction des périphériques) : refusé pendant une leçon et hors vol
    function repairAll() {
        const lang = failuresWindow.lang;
        if (!failuresWindow.repairAll()) {
            if (lessonActive()) S.showViewLabel(lang === 'en' ? 'Lesson in progress: failures driven by the lesson' : 'Leçon en cours : pannes pilotées par la leçon');
            return false;
        }
        S.showViewLabel(lang === 'en' ? 'Failures: everything repaired' : 'Pannes : tout remis en état');
        return true;
    }
    document.getElementById('pannes').addEventListener('click', (event) => { event.currentTarget.blur(); openFailures(); });
    // État montré à jour à chaque événement du module (déclenchement, remise en état) ; procédure refermée quand
    // l'appareil change (celle d'un autre appareil ne sert plus)
    S.failures.onEvent(() => failuresWindow.refresh());
    document.addEventListener('aircraft-change', () => {
        procedure.hide();
        failuresWindow.refresh();
    });
    return {
        failuresWindow,
        procedure,
        openFailures,
        toggleFailures,
        repairAll,
    };
}
