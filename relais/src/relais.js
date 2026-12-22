// Relais des rapports du simulateur vers les issues GitHub (Worker Cloudflare « esme-rapports », relais/LISEZMOI.md).
// POST /rapport (et OPTIONS) depuis https://milan2505.github.io seulement. Dans l'ordre :
//   1. chemin (404), préparation CORS (204 ou 403), méthode (405), origine (403), configuration (503) ;
//   2. limite par adresse IP (429) : clé = HMAC-SHA-256 (sel : secret Turnstile, jour UTC) de l'adresse, jamais en clair ;
//   3. taille annoncée (413), jeton Turnstile (en-tête X-Turnstile-Jeton) vérifié par siteverify avant tout le reste (403 ;
//      succès, nom d'hôte d'une origine admise et action « rapport » exigés) ;
//   4. corps lu jusqu'à 64 Ko (413), JSON (400), schéma (400 ; champs inconnus retirés : rapport.js) ;
//   5. plafond quotidien global (429) : issues et commentaires du relais (marqueur dans le corps, pas les libellés) créés
//      depuis 0 h UTC ;
//   6. issue de même signature : celle que cet isolat a trouvée ou créée il y a moins de REGROUPEMENT_MS (ou est en train
//      de créer), sinon celle que GitHub rend pour le libellé sig:… ; commentaire (fermée : rouverte si ROUVRIR_FERMEES =
//      « oui ») ; sinon nouvelle issue (libellés rapport-auto, gravité, signature) ;
//   7. 202 { issue, url, regroupe }.
// Erreurs : { erreur: <code court> }, sans détail interne, toujours avec les en-têtes CORS d'une origine admise (le jeu
// lit le code) : GitHub refuse le rapport (400, 422 : 400 « rapport-refuse », inutile de le renvoyer), GitHub en panne ou
// inaccessible (502), erreur imprévue (500 « erreur-interne »). Réseau par outils.fetch (simulé par les tests).
// Limites connues (relais/LISEZMOI.md « Limites ») : plafond non atomique entre envois simultanés ; regroupement sûr
// seulement dans un même isolat (US-172, sans Durable Object : décision de Milan du 21/12/2026).
import { TAILLE_MAX, LIBELLE_RAPPORT, MARQUEUR_RAPPORT, nettoyerRapport, signature, titreIssue, corpsIssue, corpsCommentaire } from './rapport.js';

const CHEMIN = '/rapport';
const ORIGINE_PAR_DEFAUT = 'https://milan2505.github.io';
const DEPOT_PAR_DEFAUT = 'Milan2505/ESME-SIMU-2-rapports';
const PLAFOND_PAR_DEFAUT = 50;              // rapports (issues + commentaires) par jour UTC, tous joueurs confondus
const LIMITE_IP = { nombre: 3, periode: 60 };   // par adresse IP (même règle que le binding LIMITE_IP de wrangler.jsonc)
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GITHUB = 'https://api.github.com';
const ENTETE_JETON = 'X-Turnstile-Jeton';
const ACTION_TURNSTILE = 'rapport';         // (js/Turnstile.js : action du widget)

// Limite en mémoire de l'isolat : seulement sans binding LIMITE_IP (wrangler dev, tests)
const memoireParDefaut = new Map();

// Regroupement des rapports de même signature reçus à moins de REGROUPEMENT_MS d'écart (US-172 : issues #5 et #6, envoyées
// à 4 s d'écart, deux issues ; GitHub ne rendait pas encore l'issue créée 3 s plus tôt dans la liste par libellé ; à 12 s,
// #4, le regroupement avait marché). Mémoire de l'isolat : libellé de signature -> { numero (promesse : issue trouvée ou
// en cours de création), at } ; rien d'autre (ni adresse IP, ni contenu du rapport). Un deuxième rapport arrivé pendant la
// création de l'issue attend son numéro. Limite : deux isolats (autre point de présence, isolat recyclé) ne partagent
// pas cette mémoire (pas de Durable Object : décision de Milan du 21/12/2026). outils.signatures : mémoire des tests.
export const REGROUPEMENT_MS = 15_000;      // non relu (décision de Milan du 21/12/2026)
const signaturesParDefaut = new Map();

function purgerSignatures(signatures, maintenant) {
    for (const [ cle, entree ] of signatures) if (maintenant - entree.at >= REGROUPEMENT_MS) signatures.delete(cle);
    if (signatures.size > 500) for (const k of [ ...signatures.keys() ].slice(0, 100)) signatures.delete(k);
}

function origines(env) {
    return String(env.ORIGINE ?? ORIGINE_PAR_DEFAUT).split(',').map((o) => o.trim()).filter(Boolean);
}

// Noms d'hôte des origines admises (contrôle du nom d'hôte rendu par siteverify)
function hotes(env) {
    return origines(env).map((o) => { try { return new URL(o).hostname; } catch { return null; } }).filter(Boolean);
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

// Turnstile : true (accepté), false (refusé), null (service injoignable). Accepté : succès, jeton émis sur une page d'une
// origine admise (hostname) pour l'action du jeu (recommandations de Cloudflare). remoteip : adresse du joueur, donnée
// à siteverify seulement (Cloudflare la voit déjà par le widget), jamais écrite.
async function verifierJeton(jeton, ip, env, fetcher, trace = {}) {
    try {
        const formulaire = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: jeton });
        if (ip) formulaire.set('remoteip', ip);
        const reponse = await fetcher(SITEVERIFY, { method: 'POST', body: formulaire });
        if (!reponse.ok) { trace.siteverify = reponse.status; return null; }
        const resultat = await reponse.json();
        // (journal : codes d'erreur de siteverify, ex. timeout-or-duplicate pour un jeton expiré ou déjà servi)
        const codes = Array.isArray(resultat?.['error-codes']) ? resultat['error-codes'].slice(0, 4).map((c) => (/^[a-z0-9-]{1,40}$/.test(String(c)) ? String(c) : 'autre')) : [];
        if (codes.length) trace.turnstile = codes;
        if (resultat?.success === true && !hotes(env).includes(resultat.hostname)) trace.turnstile = [ ...codes, 'hote-refuse' ];
        if (resultat?.success === true && resultat.action !== ACTION_TURNSTILE) trace.turnstile = [ ...(trace.turnstile ?? codes), 'action-refusee' ];
        return resultat?.success === true && hotes(env).includes(resultat.hostname) && resultat.action === ACTION_TURNSTILE;
    } catch {
        trace.siteverify = 'injoignable';
        return null;
    }
}

class ErreurGithub extends Error {
    constructor(message, status = null) {
        super(message);
        this.status = status;
    }
}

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
        if (!reponse || !reponse.ok) throw new ErreurGithub(`${methode} ${chemin} : ${reponse?.status ?? 'injoignable'}`, reponse?.status ?? null);
        try {
            return await reponse.json();
        } catch {
            throw new ErreurGithub(`${methode} ${chemin} : réponse illisible`);
        }
    };
}
// Liste rendue par GitHub (sinon : réponse inattendue, traitée comme une panne)
function listeGithub(valeur, chemin) {
    if (!Array.isArray(valeur)) throw new ErreurGithub(`GET ${chemin} : liste attendue`);
    return valeur;
}

// Rapports créés depuis 0 h UTC : issues et commentaires portant le marqueur du relais dans leur corps (une page de 100
// chacun, triée du plus récent au plus ancien, suffit tant que le plafond reste sous 100). Sans filtre de libellé : le
// plafond tient même si GitHub laisse tomber les libellés (relecture du 13/12/2026 : sinon, plus aucun plafond).
async function rapportsDuJour(api, debut) {
    const depuis = encodeURIComponent(debut);
    const issues = listeGithub(await api('GET', `/issues?state=all&since=${depuis}&sort=created&direction=desc&per_page=100`), '/issues');
    const commentaires = listeGithub(await api('GET', `/issues/comments?since=${depuis}&sort=created&direction=desc&per_page=100`), '/issues/comments');
    const duRelais = (x) => typeof x?.created_at === 'string' && x.created_at >= debut && String(x.body ?? '').includes(MARQUEUR_RAPPORT);
    return issues.filter((i) => duRelais(i) && !i.pull_request).length + commentaires.filter(duRelais).length;
}

// Issue de même signature : la plus ancienne ouverte, sinon la plus ancienne fermée, sinon null
async function issueDeSignature(api, libelle) {
    const liste = listeGithub(await api('GET', `/issues?labels=${encodeURIComponent(libelle)}&state=all&sort=created&direction=asc&per_page=20`), '/issues');
    const issues = liste.filter((i) => i && !i.pull_request);
    return issues.find((i) => i.state === 'open') ?? issues[0] ?? null;
}

// Toute erreur imprévue (corps interrompu, bogue) : 500 « erreur-interne » lisible par le jeu (en-têtes CORS), jamais
// une exception renvoyée à la plateforme (réponse sans CORS : le jeu croirait le réseau coupé)
// outils.journal(ligne) : une ligne de journal par requête (index.js : console.log, gardé par les journaux du Worker,
// « observability » de wrangler.jsonc) ; sans : rien (tests).
export async function traiter(request, env = {}, ctx, outils = {}) {   // (ctx : contexte du Worker, inutilisé)
    const debut = Date.now();
    const trace = {};
    let reponse;
    try {
        reponse = await traiterSansFilet(request, env, outils, trace);
    } catch (e) {
        console.error('relais : erreur imprévue', e?.name ?? typeof e);
        const origine = request.headers.get('Origin');
        reponse = erreur('erreur-interne', 500, origine && origines(env).includes(origine) ? origine : null);
    }
    if (typeof outils.journal === 'function') {
        try { outils.journal(await ligneJournal(request, reponse, trace, Date.now() - debut)); } catch { /* (journal : jamais bloquant) */ }
    }
    return reponse;
}

// Ligne de journal d'une requête (US-172 : le 20/12/2026, un défi Turnstile résolu sans aucune requête vue au relais ;
// aucun journal ne permettait de dire ce que le relais avait reçu). JSON sur une ligne, **sans adresse IP, sans jeton,
// sans en-tête, sans pays ni navigateur, sans contenu libre du rapport** : méthode, statut, code d'erreur rendu au jeu,
// durée, codes de siteverify, signature (type/appareil/version), issue, regroupement (mémoire de l'isolat ou GitHub),
// origine du rapport (panneau-p, erreur), essai et durée jusqu'au jeton, causes des vérifications ratées avant (champ
// « envoi » du rapport). tests/relais-rapports.test.js vérifie qu'aucune donnée personnelle n'y passe.
// Origine et causes : listes fermées (réserve de sécurité de la relecture du 22/12/2026 : un simple filtre de forme
// laissait passer tout texte en minuscules et tirets, « jean-dupont » par exemple) ; toute autre valeur : « autre ».
// Origines : celles envoyées par js/sim/Diagnostic.js (relayBody) ; causes : celles de js/Turnstile.js (échecs du script
// et du widget, repli « inconnue ») et les replis de js/ReportRelay.js (code de l'erreur : « chargement »,
// « verification »). Le test vérifie que ces listes suivent le jeu.
export const ORIGINES_JOURNAL = Object.freeze([ 'panneau-p', 'erreur' ]);
export const CAUSES_JOURNAL = Object.freeze([ 'onerror', 'delai', 'sans-turnstile', 'sans-jeton', 'codes', 'expire', 'case-sans-reponse',
    'widget-impossible', 'inconnue', 'chargement', 'verification' ]);
const dansListe = (liste) => (v) => (typeof v === 'string' && liste.includes(v) ? v : 'autre');
const origineJournal = dansListe(ORIGINES_JOURNAL);
const causeJournal = dansListe(CAUSES_JOURNAL);
async function ligneJournal(request, reponse, trace, ms) {
    let corps = {};
    try { corps = await reponse.clone().json(); } catch { /* 204 : pas de corps */ }
    const ligne = { evt: 'esme-rapports', methode: request.method, statut: reponse.status, ms,
        ...(typeof corps?.erreur === 'string' ? { erreur: corps.erreur } : {}),
        ...(Number.isInteger(corps?.issue) ? { issue: corps.issue, regroupe: Boolean(corps.regroupe) } : {}),
        ...trace };
    return JSON.stringify(ligne);
}

async function traiterSansFilet(request, env, outils, trace = {}) {
    const fetcher = outils.fetch ?? ((...a) => fetch(...a));
    const maintenant = (outils.maintenant ?? Date.now)();
    const memoire = outils.memoire ?? memoireParDefaut;
    const signatures = outils.signatures ?? signaturesParDefaut;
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
    const verdict = await verifierJeton(jeton, request.headers.get('CF-Connecting-IP'), env, fetcher, trace);
    if (verdict === null) return erreur('verification-indisponible', 502, autorisee);
    if (!verdict) return erreur('jeton-refuse', 403, autorisee);

    const texte = await lireCorps(request);
    if (texte === null) return erreur('rapport-trop-gros', 413, autorisee);
    let brut;
    try { brut = JSON.parse(texte); } catch { return erreur('json-invalide', 400, autorisee); }
    const { ok, rapport, erreur: motif } = nettoyerRapport(brut);
    if (!ok) return erreur(motif, 400, autorisee);

    const sig = signature(rapport);
    // (journal : rien que des champs fermés, voir ligneJournal ; origine et causes venues du jeu gardées seulement si
    // elles sont dans leur liste fermée : sinon « autre »)
    trace.sig = sig.libelle;
    if (typeof rapport.origine === 'string') trace.origine = origineJournal(rapport.origine);
    if (rapport.envoi) {
        if (Number.isFinite(rapport.envoi.essai)) trace.essai = rapport.envoi.essai;
        if (Number.isFinite(rapport.envoi.jetonMs)) trace.jetonMs = rapport.envoi.jetonMs;
        if (Array.isArray(rapport.envoi.echecs) && rapport.envoi.echecs.length) trace.echecs = rapport.envoi.echecs.map((e) => causeJournal(e?.cause));
    }
    const recu = new Date(maintenant).toISOString();
    const api = github(env, fetcher);
    let annoncer = null;   // (numéro de l'issue à donner aux rapports de même signature qui l'attendent)
    try {
        const plafond = Number(env.PLAFOND_JOUR) > 0 ? Math.min(Number(env.PLAFOND_JOUR), 100) : PLAFOND_PAR_DEFAUT;
        if (await rapportsDuJour(api, `${jour}T00:00:00Z`) >= plafond) return erreur('plafond-du-jour', 429, autorisee, { 'Retry-After': '3600' });

        // Issue de même signature : mémoire de l'isolat (moins de REGROUPEMENT_MS), sinon GitHub (libellé)
        purgerSignatures(signatures, maintenant);
        const memorisee = signatures.get(sig.libelle);
        const numeroMemorise = memorisee ? await memorisee.numero : null;
        let existante = null;
        trace.memoire = Boolean(numeroMemorise);
        if (numeroMemorise) existante = { number: numeroMemorise, state: 'open', memorisee: true };
        else {
            let resoudre;
            const entree = { numero: new Promise((ok) => { resoudre = ok; }), at: maintenant };
            signatures.set(sig.libelle, entree);
            annoncer = (numero) => {
                resoudre(numero);
                if (!numero && signatures.get(sig.libelle) === entree) signatures.delete(sig.libelle);
            };
            existante = await issueDeSignature(api, sig.libelle);
        }
        if (existante) {
            if (!existante.memorisee && existante.state !== 'open' && String(env.ROUVRIR_FERMEES ?? '').toLowerCase() === 'oui')
                await api('PATCH', `/issues/${existante.number}`, { state: 'open' });
            const commentaire = await api('POST', `/issues/${existante.number}/comments`, { body: corpsCommentaire(rapport, sig, recu) });
            annoncer?.(existante.number);
            return json({ issue: existante.number, url: commentaire.html_url ?? existante.html_url, regroupe: true }, 202, autorisee);
        }
        const issue = await api('POST', '/issues', { title: titreIssue(sig), body: corpsIssue(rapport, sig, recu),
            labels: [ LIBELLE_RAPPORT, sig.gravite, sig.libelle ] });
        annoncer?.(Number(issue?.number) || null);
        // (GitHub laisse tomber sans erreur les libellés d'un jeton sans droit d'écriture : sans libellé de signature, plus de
        // regroupement ; signalé dans les journaux du Worker, relais/LISEZMOI.md « Vérifier après le premier déploiement »)
        if (!(Array.isArray(issue?.labels) ? issue.labels : []).some((l) => (l?.name ?? l) === sig.libelle)) console.error('relais : libellé de signature absent de l\'issue', issue.number);
        return json({ issue: issue.number, url: issue.html_url, regroupe: false }, 202, autorisee);
    } catch (e) {
        annoncer?.(null);
        if (!(e instanceof ErreurGithub)) throw e;
        console.error('relais : GitHub', e.message);
        // Rapport refusé par GitHub (corps ou libellé invalide) : définitif, le jeu ne le garde pas pour le renvoyer
        if (e.status === 400 || e.status === 422) return erreur('rapport-refuse', 400, autorisee);
        return erreur('github-indisponible', 502, autorisee);
    }
}
