// Marque « chargement lourd » (pur, stockage donné) : sur téléphone et tablette, Safari ferme la page sans prévenir quand
// elle dépasse sa mémoire. Chaque chargement lourd (partie, départ, F-15) pose sa raison pendant qu'il dure ; la marque
// est dans le stockage tant qu'il en reste une. Marque encore là à l'ouverture suivante = page morte en chargeant.
// Audit du 01/12/2026 :
// - une raison par chargement : avant, un seul drapeau partagé, et le premier chargement fini l'effaçait pour les autres
//   (F-15 prêt pendant le préchauffage de la partie : protection iPhone perdue, page tuée en boucle) ;
// - page quittée normalement (rechargement voulu par le jeu : partie sur une autre carte, mise à jour, changement de
//   carte ; fermeture, navigation) : marque effacée (left, sur pagehide ; une page tuée ne reçoit pas cet événement).
//   Avant, la qualité baissait à tort à l'ouverture suivante, avec un faux message « mémoire dépassée », même sur PC.
export const LOAD_MARK = 'esme-chargement-en-cours';
export const LOAD_MARK_MAX_AGE = 20 * 60 * 1000;   // ms : marque plus vieille ignorée

export class LoadMark {
    // storage : () => stockage (localStorage), appelé à chaque écriture (accès qui peut lever : stockage refusé)
    constructor(storage, now = () => Date.now()) {
        this.storage = storage;
        this.now = now;
        this.reasons = new Set();
    }

    set(reason, on) {
        if (on) this.reasons.add(reason);
        else this.reasons.delete(reason);
        this._write();
    }

    // Page quittée normalement : pas une page tuée
    left() {
        try { this.storage().removeItem(LOAD_MARK); } catch { /* stockage indisponible */ }
    }

    // Page revenue du cache de navigation (pageshow persisted) : marque reposée si un chargement dure encore
    resumed() {
        this._write();
    }

    _write() {
        try {
            if (this.reasons.size) this.storage().setItem(LOAD_MARK, JSON.stringify({ at: this.now(), reasons: [...this.reasons] }));
            else this.storage().removeItem(LOAD_MARK);
        } catch { /* stockage indisponible */ }
    }

    // À l'ouverture : raisons de la marque laissée par la page précédente morte en chargeant (récente), sinon null ; la
    // marque est effacée. (Ancien format : l'heure seule, raison inconnue)
    static takeCrash(storage, now = Date.now()) {
        try {
            const text = storage().getItem(LOAD_MARK);
            storage().removeItem(LOAD_MARK);
            if (!text) return null;
            let mark;
            try { mark = JSON.parse(text); } catch { mark = null; }
            if (typeof mark === 'number') mark = { at: mark, reasons: ['?'] };
            if (!mark || !(mark.at > 0) || now - mark.at >= LOAD_MARK_MAX_AGE) return null;
            return Array.isArray(mark.reasons) && mark.reasons.length ? mark.reasons.map(String) : ['?'];
        } catch {
            return null;
        }
    }
}
