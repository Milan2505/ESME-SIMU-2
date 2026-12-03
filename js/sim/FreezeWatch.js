// Filet de sécurité contre le jeu figé pour de bon (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : freezeWatch.<nom>).
import { allowReload, resetReloads, MAX_RELOADS } from '../ReloadGuard.js';
import { inventoryMB } from '../MemoryInventory.js';

export function installFreezeWatch(S) {
    // --- Filet de sécurité contre le jeu figé pour de bon -----------------------------------------------------------------
    // Page visible, code libre (le contrôle ci-dessous tourne à l'heure), mais plus aucune image depuis FREEZE_STALL ms :
    // l'affichage est bloqué (carte graphique plantée ou perdue, image figée sans fin). La page se recharge alors d'elle-
    // même, ce qui libère toute la mémoire (le « vidage » le plus complet), et propose de revenir dans la partie en cours
    // (lien d'invitation, un clic). Le rapport d'à-coups d'avant est gardé : esmeFreezes().avantRechargement
    // (Un blocage du code lui-même empêche tout contrôle : seul le navigateur peut alors arrêter la page)
    // Trop de rechargements automatiques : le jeu ne recharge plus seul, le joueur choisit (recharger, ou recharger en
    // qualité « Très bas »)
    function showReloadLimit(reason) {
        if (document.getElementById('rechargement-limite')) return;
        const box = document.createElement('section');
        box.id = 'rechargement-limite';
        box.setAttribute('role', 'alertdialog');
        box.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;'
            + 'gap:12px;padding:16px;background:rgba(8,16,28,0.92);color:#fff;font:16px/1.4 system-ui,sans-serif;text-align:center';
        const title = document.createElement('h2');
        title.textContent = 'Le jeu a dû redémarrer plusieurs fois';
        const text = document.createElement('p');
        text.style.maxWidth = '32em';
        text.textContent = `${MAX_RELOADS} redémarrages automatiques en quelques minutes (${reason}). Pour ne pas tourner en rond, `
            + 'le jeu ne redémarre plus tout seul. Une qualité graphique plus basse demande moins à l\'appareil.';
        const buttons = document.createElement('div');
        buttons.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;justify-content:center';
        const reload = (lower) => () => {
            resetReloads(() => sessionStorage);
            if (lower) S.settings.applyPreset('tresbas', { auto: false });
            location.reload();
        };
        for (const [label, lower] of [['Recharger en qualité « Très bas »', true], ['Recharger', false]]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label;
            button.style.cssText = 'font:inherit;padding:10px 16px;border-radius:8px;border:0;cursor:pointer';
            button.addEventListener('click', reload(lower));
            buttons.append(button);
        }
        box.append(title, text, buttons);
        document.body.append(box);
    }
    const FREEZE_STALL = 8000;
    let lastLoopAt = performance.now(), lastWatch = performance.now(), stalledChecks = 0, recovering = false;
    // timed : déclenché par un délai (image qui tarde, contexte pas encore rendu) ; en mode test, sous la charge des tests en
    // parallèle (WebGL logiciel), un délai dépassé ne prouve rien : rien n'est noté (ni rechargé)
    function recoverFromFreeze(reason, { timed = false } = {}) {
        if (recovering) return;
        if (S.TEST_MODE && timed) { lastLoopAt = performance.now(); return; }
        recovering = true;
        const code = S.multiplayer.code;
        try {
            sessionStorage.setItem('esme-freeze-precedent', JSON.stringify({ raison: reason, le: new Date().toISOString(), partie: code,
                score: code ? S.multiplayer.score : null, erreurs: S.freezes.loopErrors.slice(-20), aCoups: S.freezes.freezeLog.slice(-20), tachesLongues: S.freezes.longTasks.slice(-20), messagesLents: S.multiplayer.slowMessages.slice(-20) }));
        } catch { /* stockage indisponible */ }
        console.warn('Jeu figé, rechargement automatique :', reason);
        S.journal.memory(inventoryMB(S.freezes.currentMemory()), { write: false });
        S.journal.event('rechargement', reason);
        // Au plus MAX_RELOADS rechargements automatiques en quelques minutes, puis un message (ReloadGuard.js) ; recovering
        // reste vrai : plus d'autre essai
        if (!allowReload(() => sessionStorage)) {
            showReloadLimit(reason);
            return;
        }
        // Mode test : pas de rechargement (il ferait quitter le mode test : l'adresse rechargée n'a plus ?test=1)
        if (S.TEST_MODE) { recovering = false; lastLoopAt = performance.now(); return; }
        S.journalReloading = true;
        location.href = code ? `${location.pathname}?partie=${code}` : location.pathname;
    }
    setInterval(() => {
        const now = performance.now();
        const onTime = now - lastWatch < 1500;   // contrôle à l'heure : le code n'est pas bloqué
        lastWatch = now;
        if (document.hidden || !onTime || now - lastLoopAt < FREEZE_STALL) {
            stalledChecks = 0;
            return;
        }
        if (++stalledChecks >= 3) recoverFromFreeze('affichage bloqué (plus aucune image)', { timed: true });
    }, 1000);
    document.addEventListener('visibilitychange', () => { lastLoopAt = performance.now(); });

    // Ménage régulier (toutes les 2 min) : listes de dessin de three.js refaites, explosions de réserve au-delà de 4
    // libérées, suivi des joueurs partis oublié
    setInterval(() => {
        S.renderer.renderLists.dispose();
        while (S.mainMenuUi.spareCrashes.length > 4) S.mainMenuUi.spareCrashes.pop().dispose();
        for (const id of S.planeCollisions.playerTrack.keys()) if (!S.multiplayer.players.has(id)) S.planeCollisions.playerTrack.delete(id);
    }, 120000);
    return {
        get lastLoopAt() { return lastLoopAt; }, set lastLoopAt(v) { lastLoopAt = v; },
        recoverFromFreeze,
    };
}
