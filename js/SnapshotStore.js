// Instantanés des anomalies graves gardés pour le rapport (US-155, relecture du 19/12/2026 ; js/sim/Diagnostic.js) :
// chaque instantané est encodé hors de l'image et n'est fini que 0,5 s (Chromium) à 1,8 s (WebKit) plus tard. Rangés
// dans l'ordre où ils ont commencé (debut), pas dans celui où ils finissent ; les keep derniers gardés. « Envoyer le
// rapport » attend ceux en cours (settle : maxMs au plus, instantané demandé mais pas encore commencé compris).
// Pur (horloge et attente injectables) : tests/instantane-rapport.test.js.
export class SnapshotStore {
    constructor({ keep = 3, now = () => performance.now(), sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
        this.list = [];
        this.keep = keep;
        this.pending = new Set();
        this.now = now;
        this.sleep = sleep;
    }

    // promise : instantané en cours (objet avec debut) ; rend la même promesse (échec laissé à l'appelant)
    add(promise) {
        const job = promise.then((snapshot) => {
            this._insert(snapshot);
            return snapshot;
        });
        this.pending.add(job);
        job.catch(() => {}).finally(() => this.pending.delete(job));
        return job;
    }

    _insert(snapshot) {
        let i = this.list.length;
        while (i > 0 && this.list[i - 1].debut > snapshot.debut) i--;
        this.list.splice(i, 0, snapshot);
        if (this.list.length > this.keep) this.list.splice(0, this.list.length - this.keep);
    }

    // Vrai si un instantané est en cours ou demandé (requested() : demandé, pas encore commencé)
    busy(requested = () => false) {
        return this.pending.size > 0 || Boolean(requested());
    }

    // Attend la fin des instantanés en cours (et de celui demandé), maxMs au plus ; rend vrai si tout est fini
    async settle(maxMs, requested = () => false) {
        const end = this.now() + maxMs;
        while (this.busy(requested)) {
            const left = end - this.now();
            if (left <= 0) return false;
            const step = this.sleep(Math.min(left, 50));
            await (this.pending.size ? Promise.race([Promise.allSettled([...this.pending]), step]) : step);
        }
        return true;
    }
}
