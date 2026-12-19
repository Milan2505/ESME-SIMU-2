// Fil de calcul des instantanés d'anomalie grave (US-155 ; Diagnostic.js instantSnapshot, SnapshotWorker.js) : créé une
// seule fois, au chargement de la page (prepareSnapshotWorker), puis essayé (message « essai » : contexte 2D d'un
// OffscreenCanvas et PNG dans le fil). Relecture du 19/12/2026 : créé à chaque anomalie, son script était demandé au
// réseau à ce moment-là ; hors ligne (4G perdue en vol ; sw.js revérifie js/ auprès du serveur, sans copie de secours),
// il ne se chargeait pas et l'instantané entier était perdu. Chargé avec la page, il ne demande plus rien ensuite.
// Échec (création refusée, script illisible, onerror, réponse d'erreur, contexte 2D refusé) : état « echec », raison
// gardée ; l'encodeur de l'instantané se replie alors sur le fil principal (Diagnostic.js snapshotEncoder). Réponse
// d'erreur : le fil rend les données qu'il avait reçues (back : image ou pixels, transférés), pour que le même travail
// soit refait sur le fil principal sans rien perdre ; travaux déjà envoyés laissés finir, plus aucun nouveau.
// Pur (fil fourni par createWorker) : tests/instantane-fil.test.js.
export class SnapshotChannel {
    // createWorker() : nouveau fil (Worker ou équivalent : postMessage, terminate, onmessage, onerror)
    constructor(createWorker) {
        this.state = 'attente';   // 'attente' (essai en cours), 'pret', 'echec'
        this.reason = null;       // raison de l'échec
        this._waiting = new Map();
        this._next = 0;
        this.ready = new Promise((resolve) => { this._settle = resolve; });
        try {
            this.worker = createWorker();
        } catch (error) {
            this.worker = null;
            this._fail(`création : ${text(error)}`, true);
            return;
        }
        this.worker.onmessage = ({ data }) => this._message(data);
        this.worker.onerror = (event) => {
            event?.preventDefault?.();
            this._fail(`erreur${event?.message ? ` : ${event.message}` : ''}`, true);
        };
        this.worker.onmessageerror = () => this._fail('message illisible', true);
        this._send({ kind: 'essai' }).then(() => {
            if (this.state !== 'attente') return;
            this.state = 'pret';
            this._settle(true);
        }, (error) => this._fail(`essai : ${text(error)}`, true));
    }

    // Vrai si le fil est prêt ; essai en cours : attendu waitMs au plus (faux ensuite, sans changer l'état)
    async usable(waitMs = 0) {
        if (this.state !== 'attente') return this.state === 'pret';
        let timer;
        const late = new Promise((resolve) => { timer = setTimeout(() => resolve(false), waitMs); });
        try { return await Promise.race([this.ready, late]); } finally { clearTimeout(timer); }
    }

    // Travail envoyé au fil (prêt seulement) ; rend sa réponse. Erreur : error.back = données rendues par le fil, ou null
    run(message, transfer = []) {
        if (this.state !== 'pret') return Promise.reject(Object.assign(new Error(`fil de calcul des instantanés : ${this.reason ?? 'pas prêt'}`), { back: null }));
        return this._send(message, transfer);
    }

    _send(message, transfer = []) {
        return new Promise((resolve, reject) => {
            const id = ++this._next;
            this._waiting.set(id, { resolve, reject });
            try {
                this.worker.postMessage({ ...message, id }, transfer);
            } catch (error) {
                this._waiting.delete(id);
                reject(Object.assign(new Error(`fil de calcul des instantanés : envoi : ${text(error)}`), { back: null }));
            }
        });
    }

    _message(data) {
        const job = this._waiting.get(data?.id);
        if (!job) return;
        this._waiting.delete(data.id);
        if (data.ok) job.resolve(data.result);
        else {
            // (réponse d'erreur : plus aucun nouveau travail ; ceux déjà envoyés finissent, puis le fil est arrêté)
            this._fail(`réponse d'erreur : ${data.error}`, false);
            job.reject(Object.assign(new Error(`fil de calcul des instantanés : ${data.error}`), { back: data.back ?? null }));
        }
        if (this.state === 'echec' && !this._waiting.size) this._stop();
    }

    // Échec : état « echec » (une fois, première raison gardée) ; broken : fil hors d'usage, travaux en cours rejetés
    _fail(reason, broken) {
        if (this.state !== 'echec') {
            this.state = 'echec';
            this.reason = reason;
            this._settle(false);
        }
        if (!broken) return;
        for (const job of this._waiting.values()) job.reject(Object.assign(new Error(`fil de calcul des instantanés : ${reason}`), { back: null }));
        this._waiting.clear();
        this._stop();
    }

    _stop() {
        try { this.worker?.terminate(); } catch { /* déjà arrêté */ }
    }
}

const text = (error) => String(error?.message ?? error);
