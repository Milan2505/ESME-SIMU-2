// Point d'entrée du Worker Cloudflare « esme-rapports » (relais/LISEZMOI.md) : tout est dans relais.js.
import { traiter } from './relais.js';

export default {
    fetch(request, env, ctx) {
        return traiter(request, env, ctx);
    },
};
