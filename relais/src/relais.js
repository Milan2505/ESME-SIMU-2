// Relais des rapports du simulateur vers les issues GitHub (Worker Cloudflare « esme-rapports », relais/LISEZMOI.md).
// POST /rapport (et OPTIONS) depuis https://milan2505.github.io seulement. Dans l'ordre :
//   1. chemin (404), préparation CORS (204 ou 403), méthode (405), origine (403), configuration (503) ;
//   2. limite par adresse IP (429) : clé = HMAC-SHA-256 (sel : secret Turnstile, jour UTC) de l'adresse, jamais en clair ;
//   3. taille annoncée (413), jeton Turnstile (en-tête X-Turnstile-Jeton) vérifié par siteverify avant tout le reste (403) ;
//   4. corps lu jusqu'à 64 Ko (413), JSON (400), schéma (400 ; champs inconnus retirés : rapport.js) ;
//   5. plafond quotidien global (429) : issues « rapport-auto » et commentaires du relais créés depuis 0 h UTC ;
//   6. issue de même signature (libellé sig:…) : commentaire (fermée : rouverte si ROUVRIR_FERMEES = « oui ») ; sinon
//      nouvelle issue (libellés rapport-auto, gravité, signature) ;
//   7. 202 { issue, url, regroupe }.
// Erreurs : { erreur: <code court> }, sans détail interne. Réseau par outils.fetch (simulé par les tests).
import { TAILLE_MAX, LIBELLE_RAPPORT, MARQUEUR_RAPPORT, nettoyerRapport, signature, titreIssue, corpsIssue, corpsCommentaire } from './rapport.js';

const CHEMIN = '/rapport';
const ORIGINE_PAR_DEFAUT = 'https://milan2505.github.io';
const DEPOT_PAR_DEFAUT = 'Milan2505/ESME-SIMU-2-rapports';
const PLAFOND_PAR_DEFAUT = 50;              // rapports (issues + commentaires) par jour UTC, tous joueurs confondus
const LIMITE_IP = { nombre: 3, periode: 60 };   // par adresse IP (même règle que le binding LIMITE_IP de wrangler.jsonc)
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GITHUB = 'https://api.github.com';
const ENTETE_JETON = 'X-Turnstile-Jeton';

// Limite en mémoire de l'isolat : seulement sans binding LIMITE_IP (wrangler dev, tests)
const memoireParDefaut = new Map();

function origines(env) {
    return String(env.ORIGINE ?? ORIGINE_PAR_DEFAUT).split(',').map((o) => o.trim()).filter(Boolean);
}

function entetesCors(origine) {
    return { 'Access-Control-Allow-Origin': origine, 'Vary': 'Origin' };
}

function json(corps, status, origine = null, extra = {}) {
    return new Response(JSON.stringify(corps), { status, headers: {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(origine ? entetesCors(origine) : { 'Vary': 'Origin' }), ...extra } });
}

const erreur = (code, status, origine, extra) => json({ erreur: code }, status, origine, extra);

// Empreinte de l'adresse IP : HMAC-SHA-256 (clé : secret Turnstile, message : jour UTC + adresse), en hexadécimal.
// Le jour dans le message : deux jours d'une même adresse ne se relient pas.
async function empreinteIp(ip, secret, jour) {
    const codeur = new TextEncoder();
    const cle = await crypto.subtle.importKey('raw', codeur.encode(`esme-rapports/ip/${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);
    const sig = await crypto.subtle.sign('HMAC', cle, codeur.encode(`${jour}|${ip}`));
    return [ ...new Uint8Array(sig) ].map((o) => o.toString(16).padStart(2, '0')).join('');
}

async function limiteIp(cle, env, memoire, maintenant) {
    if (env.LIMITE_IP && typeof env.LIMITE_IP.limit === 'function') {
        const { success } = await env.LIMITE_IP.limit({ key: cle });
        return success;
    }
    const recents = (memoire.get(cle) ?? []).filter((t) => maintenant - t < LIMITE_IP.periode * 1000);
    if (recents.length >= LIMITE_IP.nombre) {
        memoire.set(cle, recents);
        return false;
    }
    recents.push(maintenant);
    memoire.set(cle, recents);
    if (memoire.size > 5000) for (const k of [ ...memoire.keys() ].slice(0, 1000)) memoire.delete(k);
    return true;
}

// Corps lu en flux, arrêté au-delà de TAILLE_MAX octets : texte, ou null s'il est trop gros
async function lireCorps(request) {
    if (!request.body) return '';
    const lecteur = request.body.getReader();
    const morceaux = [];
    let taille = 0;
    for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        taille += value.byteLength;
        if (taille > TAILLE_MAX) {
            await lecteur.cancel().catch(() => {});
            return null;
        }
        morceaux.push(value);
    }
    const tout = new Uint8Array(taille);
    let i = 0;
    for (const m of morceaux) { tout.set(m, i); i += m.byteLength; }
    return new TextDecoder().decode(tout);
}

// Turnstile : true (accepté), false (refusé), null (service injoignable)
async function verifierJeton(jeton, env, fetcher) {
    try {
        const reponse = await fetcher(SITEVERIFY, { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: jeton }) });
        if (!reponse.ok) return null;
        const resultat = await reponse.json();
        return resultat?.success === true;
    } catch {
        return null;
    }
}

class ErreurGithub extends Error {}

function github(env, fetcher) {
    const depot = env.DEPOT ?? DEPOT_PAR_DEFAUT;
    return async (methode, chemin, corps) => {
        const reponse = await fetcher(`${GITHUB}/repos/${depot}${chemin}`, {
            method: methode,
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'esme-rapports (relais des rapports du simulateur ESME)',
                ...(corps ? { 'Content-Type': 'application/json' } : {}),
            },
            body: corps ? JSON.stringify(corps) : undefined,
        }).catch(() => null);
        if (!reponse || !reponse.ok) throw new ErreurGithub(`${methode} ${chemin} : ${reponse?.status ?? 'injoignable'}`);
        return reponse.json();
    };
}

// Rapports créés depuis 0 h UTC : issues « rapport-auto » + commentaires portant le marqueur du relais (une page de 100,
// triée du plus récent au plus ancien, suffit tant que le plafond reste sous 100)
async function rapportsDuJour(api, debut) {
    const depuis = encodeURIComponent(debut);
    const issues = await api('GET', `/issues?labels=${LIBELLE_RAPPORT}&state=all&since=${depuis}&sort=created&direction=desc&per_page=100`);
    const commentaires = await api('GET', `/issues/comments?since=${depuis}&sort=created&direction=desc&per_page=100`);
    const duJour = (x) => typeof x?.created_at === 'string' && x.created_at >= debut;
    return issues.filter((i) => duJour(i) && !i.pull_request).length
        + commentaires.filter((c) => duJour(c) && String(c.body ?? '').includes(MARQUEUR_RAPPORT)).length;
}

// Issue de même signature : la plus ancienne ouverte, sinon la plus ancienne fermée, sinon null
async function issueDeSignature(api, libelle) {
    const liste = await api('GET', `/issues?labels=${encodeURIComponent(libelle)}&state=all&sort=created&direction=asc&per_page=20`);
    const issues = liste.filter((i) => !i.pull_request);
    return issues.find((i) => i.state === 'open') ?? issues[0] ?? null;
}

export async function traiter(request, env = {}, ctx, outils = {}) {   // (ctx : contexte du Worker, inutilisé)
    const fetcher = outils.fetch ?? ((...a) => fetch(...a));
    const maintenant = (outils.maintenant ?? Date.now)();
    const memoire = outils.memoire ?? memoireParDefaut;
    const url = new URL(request.url);
    if (url.pathname !== CHEMIN) return erreur('introuvable', 404);
    const origine = request.headers.get('Origin');
    const autorisee = origine && origines(env).includes(origine) ? origine : null;

    if (request.method === 'OPTIONS') {
        if (!autorisee) return erreur('origine-refusee', 403);
        return new Response(null, { status: 204, headers: { ...entetesCors(autorisee),
            'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': `Content-Type, ${ENTETE_JETON}`,
            'Access-Control-Max-Age': '86400' } });
    }
    if (request.method !== 'POST') return erreur('methode-refusee', 405, autorisee, { Allow: 'POST, OPTIONS' });
    if (!autorisee) return erreur('origine-refusee', 403);
    if (!env.GITHUB_TOKEN || !env.TURNSTILE_SECRET) return erreur('relais-non-configure', 503, autorisee);

    // Limite par adresse IP (avant Turnstile : une rafale ne consomme pas de vérifications)
    const jour = new Date(maintenant).toISOString().slice(0, 10);
    const ip = request.headers.get('CF-Connecting-IP') ?? 'inconnue';
    const cle = await empreinteIp(ip, env.TURNSTILE_SECRET, jour);
    if (!(await limiteIp(cle, env, memoire, maintenant))) return erreur('trop-de-rapports', 429, autorisee, { 'Retry-After': String(LIMITE_IP.periode) });

    const annonce = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(annonce) && annonce > TAILLE_MAX) return erreur('rapport-trop-gros', 413, autorisee);

    // Jeton Turnstile, avant de lire le rapport
    const jeton = request.headers.get(ENTETE_JETON);
    if (!jeton || jeton.length > 4096) return erreur('jeton-absent', 403, autorisee);
    const verdict = await verifierJeton(jeton, env, fetcher);
    if (verdict === null) return erreur('verification-indisponible', 502, autorisee);
    if (!verdict) return erreur('jeton-refuse', 403, autorisee);

    const texte = await lireCorps(request);
    if (texte === null) return erreur('rapport-trop-gros', 413, autorisee);
    let brut;
    try { brut = JSON.parse(texte); } catch { return erreur('json-invalide', 400, autorisee); }
    const { ok, rapport, erreur: motif } = nettoyerRapport(brut);
    if (!ok) return erreur(motif, 400, autorisee);

    const sig = signature(rapport);
    const recu = new Date(maintenant).toISOString();
    const api = github(env, fetcher);
    try {
        const plafond = Number(env.PLAFOND_JOUR) > 0 ? Math.min(Number(env.PLAFOND_JOUR), 100) : PLAFOND_PAR_DEFAUT;
        if (await rapportsDuJour(api, `${jour}T00:00:00Z`) >= plafond) return erreur('plafond-du-jour', 429, autorisee, { 'Retry-After': '3600' });

        const existante = await issueDeSignature(api, sig.libelle);
        if (existante) {
            if (existante.state !== 'open' && String(env.ROUVRIR_FERMEES ?? '').toLowerCase() === 'oui')
                await api('PATCH', `/issues/${existante.number}`, { state: 'open' });
            const commentaire = await api('POST', `/issues/${existante.number}/comments`, { body: corpsCommentaire(rapport, sig, recu) });
            return json({ issue: existante.number, url: commentaire.html_url ?? existante.html_url, regroupe: true }, 202, autorisee);
        }
        const issue = await api('POST', '/issues', { title: titreIssue(sig), body: corpsIssue(rapport, sig, recu),
            labels: [ LIBELLE_RAPPORT, sig.gravite, sig.libelle ] });
        // (GitHub laisse tomber sans erreur les libellés d'un jeton sans droit d'écriture : sans libellé de signature, plus de
        // regroupement ; signalé dans les journaux du Worker, relais/LISEZMOI.md « Vérifier après le premier déploiement »)
        if (!(issue.labels ?? []).some((l) => (l?.name ?? l) === sig.libelle)) console.error('relais : libellé de signature absent de l\'issue', issue.number);
        return json({ issue: issue.number, url: issue.html_url, regroupe: false }, 202, autorisee);
    } catch (e) {
        if (e instanceof ErreurGithub) {
            console.error('relais : GitHub', e.message);
            return erreur('github-indisponible', 502, autorisee);
        }
        throw e;
    }
}
