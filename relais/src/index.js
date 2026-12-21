// Point d'entrée du Worker Cloudflare « esme-rapports » (relais/LISEZMOI.md) : tout est dans relais.js.
// Une ligne de journal par requête (console.log, gardée par les journaux du Worker : « observability » de
// wrangler.jsonc, journaux d'invocation coupés) : sans adresse IP ni donnée personnelle (relais.js ligneJournal, US-172).
import { traiter } from './relais.js';

export default {
    fetch(request, env, ctx) {
        return traiter(request, env, ctx, { journal: (ligne) => console.log(ligne) });
    },
};
