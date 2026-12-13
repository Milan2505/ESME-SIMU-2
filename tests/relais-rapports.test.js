// Relais des rapports vers les issues GitHub (épique « Rapports vers les issues GitHub », premier récit : prototype de
// bout en bout). Le Worker Cloudflare de relais/ reçoit le rapport du jeu (POST /rapport), vérifie l'origine, le jeton
// Turnstile, la limite par adresse IP, la taille et le schéma, puis ouvre une issue (ou commente celle de même
// signature) dans le dépôt privé des rapports. GitHub et Turnstile sont simulés (fetch simulé) : aucun appel réel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { traiter } from '../relais/src/relais.js';
import { nettoyerRapport, anomaliePrincipale, signature, blocDeCode, TAILLE_MAX } from '../relais/src/rapport.js';
import { isPublished } from '../tools/publication.mjs';

const RELAIS = 'C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/rapports-issues/relais';
const RACINE = resolve(RELAIS, '..');
const ORIGINE = 'https://milan2505.github.io';
const ADRESSE = 'https://esme-rapports.milan-eliayan.workers.dev/rapport';
const JETON_TEST = 'XXXX.DUMMY.TOKEN.XXXX';           // jeton factice des clés de test officielles de Turnstile
const SECRET_TEST = '1x0000000000000000000000000000000AA';   // secret de test « toujours accepté »
const DEPOT = 'Milan2505/ESME-SIMU-2-rapports';
const MAINTENANT = Date.UTC(2026, 11, 13, 18, 45, 0);
const JOUR = 24 * 3600 * 1000;

// --- Rapport type (forme du fichier « Envoyer le rapport », js/sim/Diagnostic.js anomalyReportData, sans les images) ---
function contexte(extra = {}) {
    return { version: 767, appareil: 'tablette iOS', gpu: 'Apple GPU', navigateur: 'Safari 27 / macOS', carte: 'provence', avion: 'f15',
        phase: 'vol', vue: 'exterieure', meteo: 'jour', multijoueur: false, position: [ 447, 109, 629 ], kt: 18, ft: 358,
        reglages: { preset: 'moyen', auto: true, resolution: 'auto', antialias: 2, taa: true, fps: 60, flightModel: 'realiste' }, ...extra };
}
function rapportExemple(extra = {}) {
    return {
        version: 767, versionDate: '2026-12-13', date: '2026-12-13T18:44:18.940Z', carte: 'provence',
        poste: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/27.2 Safari/605.1.15', platform: 'MacIntel',
            memoireGo: null, coeurs: 4, ecran: { largeur: 820, hauteur: 1180, densite: 2 }, fenetre: { largeur: 1180, hauteur: 788 },
            pleinEcran: false, zoomNavigateur: 1, carteGraphique: 'Apple GPU', vendeur: 'Apple Inc.', webgl2: true, maxTexture: 16384,
            maxSamples: 2, demiFlottants: true },
        reglages: { preset: 'moyen', auto: true, valeurs: { fps: 60, resolution: 'auto', antialias: 2, taa: true, flightModel: 'realiste', anomalyReports: false } },
        anomalies: [
            { type: 'fichier-lent', famille: 'chargement', gravite: 'info', valeurs: { url: 'asset/textures/snow_02_diff_1k.jpg', ms: 21188 },
                fois: 1, t: 24.5, derniere: 24.5, le: '2026-12-13T18:43:13.713Z', contexte: contexte({ phase: 'chargement' }) },
            { type: 'image-longue', famille: 'performance', gravite: 'info', valeurs: { ms: 59, seuil: 50 },
                fois: 157, t: 64.2, derniere: 87.9, le: '2026-12-13T18:43:53.455Z', contexte: contexte() },
            { type: 'resolution-rafale', famille: 'performance', gravite: 'alerte', valeurs: { changements: 5, secondes: 30, dernier: 'preset' },
                fois: 1, t: 72.9, derniere: 72.9, le: '2026-12-13T18:44:02.099Z', contexte: contexte({ vue: 'cabine' }) },
        ],
        resume: { total: 3, graves: 0, parType: { 'fichier-lent': 1, 'image-longue': 157, 'resolution-rafale': 1 } },
        envoyes: [ { type: 'fichier-lent', ok: true, relais: 2 } ],
        journal: 'Journal ESME (1 session(s))\n\nSession en cours du 2026-12-13 18:42:50 : v767, tablette, carte provence\n',
        erreurs: [],
        aCoups: [ { at: 4, image: 226, horsImage: 0, parts: [ 'ombres, alarmes, tactile 213 ms', 'rendu 5 ms' ], joueurs: 0, missiles: 0, avion: 'c172', vue: 'extérieure' } ],
        reseau: { requests: 608, retries: 3, resumed: 0, hashed: 33, newer: 0, offlineWaits: 0, active: 0, queued: 0, idle: 2860, failures: [],
            attemptsFailed: [ { url: 'asset/textures/snow_02_diff_1k.jpg', status: -1, ms: 20003, attempt: 1, received: 0, version: 767, message: 'aucun octet reçu depuis 20 s' } ] },
        instantanes: [ { image: 'data:image/png;base64,AAAA' } ],
        ...extra,
    };
}

// --- GitHub et Turnstile simulés ---
function monde({ issues = [], commentaires = [], panneGithub = false } = {}) {
    const etat = { issues: issues.map((i) => ({ state: 'open', labels: [], body: '', ...i })), commentaires: [...commentaires], appels: [], verifs: [] };
    const reponse = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });
    const urlIssue = (n) => `https://github.com/${DEPOT}/issues/${n}`;
    const vue = (i) => ({ number: i.number, state: i.state, html_url: urlIssue(i.number), created_at: i.created_at, title: i.title, body: i.body,
        labels: i.labels.map((name) => ({ name })) });
    async function fetch(entree, init = {}) {
        const requete = new Request(entree, init);
        const url = new URL(requete.url);
        const corps = requete.method === 'GET' ? null : await requete.text();
        etat.appels.push({ methode: requete.method, url: requete.url, entetes: Object.fromEntries(requete.headers), corps });
        if (url.hostname === 'challenges.cloudflare.com') {
            const form = new URLSearchParams(corps);
            etat.verifs.push(Object.fromEntries(form));
            const ok = form.get('secret') === SECRET_TEST && form.get('response') === JETON_TEST;
            return reponse({ success: ok, 'error-codes': ok ? [] : [ 'invalid-input-response' ] });
        }
        assert.equal(url.hostname, 'api.github.com', `appel inattendu : ${requete.url}`);
        if (panneGithub) return reponse({ message: 'Server Error: détail interne du jeton ghp_secret' }, 500);
        const chemin = url.pathname.replace(`/repos/${DEPOT}`, '');
        const date = new Date(MAINTENANT).toISOString();
        if (requete.method === 'GET' && chemin === '/issues') {
            const libelles = (url.searchParams.get('labels') ?? '').split(',').filter(Boolean);
            const etatVoulu = url.searchParams.get('state') ?? 'open';
            const depuis = url.searchParams.get('since');
            let liste = etat.issues.filter((i) => libelles.every((l) => i.labels.includes(l)))
                .filter((i) => etatVoulu === 'all' || i.state === etatVoulu)
                .filter((i) => !depuis || i.created_at >= depuis);
            liste = liste.sort((a, b) => (url.searchParams.get('direction') === 'asc' ? 1 : -1) * a.created_at.localeCompare(b.created_at));
            return reponse(liste.slice(0, Number(url.searchParams.get('per_page') ?? 30)).map(vue));
        }
        if (requete.method === 'GET' && chemin === '/issues/comments') {
            const depuis = url.searchParams.get('since');
            const liste = etat.commentaires.filter((c) => !depuis || c.created_at >= depuis).sort((a, b) => b.created_at.localeCompare(a.created_at));
            return reponse(liste.slice(0, Number(url.searchParams.get('per_page') ?? 30)));
        }
        if (requete.method === 'POST' && chemin === '/issues') {
            const donnees = JSON.parse(corps);
            const issue = { number: etat.issues.length + etat.commentaires.length + 1, state: 'open', created_at: date, title: donnees.title, body: donnees.body, labels: donnees.labels ?? [] };
            etat.issues.push(issue);
            return reponse(vue(issue), 201);
        }
        let m = /^\/issues\/(\d+)\/comments$/.exec(chemin);
        if (requete.method === 'POST' && m) {
            const issue = etat.issues.find((i) => i.number === Number(m[1]));
            assert.ok(issue, `issue ${m[1]} inconnue`);
            const commentaire = { id: 1000 + etat.commentaires.length, issue: issue.number, body: JSON.parse(corps).body, created_at: date,
                html_url: `${urlIssue(issue.number)}#issuecomment-${1000 + etat.commentaires.length}` };
            etat.commentaires.push(commentaire);
            return reponse(commentaire, 201);
        }
        m = /^\/issues\/(\d+)$/.exec(chemin);
        if (requete.method === 'PATCH' && m) {
            const issue = etat.issues.find((i) => i.number === Number(m[1]));
            Object.assign(issue, JSON.parse(corps));
            return reponse(vue(issue));
        }
        throw new Error(`appel GitHub non simulé : ${requete.method} ${requete.url}`);
    }
    return { etat, fetch };
}

// Limiteur de débit des Workers simulé (binding ratelimits) : clés reçues gardées pour vérifier qu'aucune IP n'y est en clair
function limiteur(limite = 3) {
    const comptes = new Map();
    const cles = [];
    return { cles, async limit({ key }) {
        cles.push(key);
        comptes.set(key, (comptes.get(key) ?? 0) + 1);
        return { success: comptes.get(key) <= limite };
    } };
}

function environnement(extra = {}) {
    return { GITHUB_TOKEN: 'jeton-github-simule', TURNSTILE_SECRET: SECRET_TEST, DEPOT, ORIGINE, PLAFOND_JOUR: '50', LIMITE_IP: limiteur(), ...extra };
}

function requete({ corps = rapportExemple(), origine = ORIGINE, ip = '203.0.113.7', jeton = JETON_TEST, methode = 'POST', adresse = ADRESSE, entetes = {} } = {}) {
    const h = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...entetes };
    if (origine) h.Origin = origine;
    if (jeton) h['X-Turnstile-Jeton'] = jeton;
    const texte = typeof corps === 'string' ? corps : JSON.stringify(corps);
    return new Request(adresse, methode === 'GET' || methode === 'OPTIONS' ? { method: methode, headers: h } : { method: methode, headers: h, body: texte });
}

async function envoyer(m, options = {}, env = environnement()) {
    const reponse = await traiter(requete(options), env, {}, { fetch: m.fetch, maintenant: () => MAINTENANT, memoire: new Map() });
    const texte = await reponse.text();
    let json = null;
    try { json = JSON.parse(texte); } catch { /* corps vide (OPTIONS) */ }
    return { reponse, status: reponse.status, json, texte };
}

const appelsGithub = (m) => m.etat.appels.filter((a) => a.url.startsWith('https://api.github.com/'));
const ecritures = (m) => appelsGithub(m).filter((a) => a.methode !== 'GET');

// Parties d'un texte Markdown hors des blocs de code (``` ... ```)
function horsBlocs(texte) {
    const parties = texte.split(/^```.*$/m);
    return parties.filter((_, i) => i % 2 === 0).join('\n');
}

// --- Schéma ---
test('Rapports vers issues : schéma, rapport invalide refusé (400) sans rien écrire sur GitHub', async () => {
    const m = monde();
    for (const corps of [ 'pas du json', '[]', JSON.stringify({ carte: 'provence' }), JSON.stringify(rapportExemple({ version: 'abc' })),
        JSON.stringify(rapportExemple({ version: -3 })), JSON.stringify(rapportExemple({ anomalies: 'aucune' })) ]) {
        const r = await envoyer(m, { corps }, environnement());
        assert.equal(r.status, 400, corps.slice(0, 60));
        assert.ok(r.json?.erreur, 'erreur nommée');
    }
    assert.equal(ecritures(m).length, 0);
    assert.equal(nettoyerRapport(rapportExemple()).ok, true);
    assert.equal(nettoyerRapport(null).ok, false);
});

test('Rapports vers issues : champs inconnus retirés, chaînes trop longues tronquées, anomalies invalides écartées', () => {
    const brut = rapportExemple({ pseudo: 'Maverick', codePartie: 'ABCD', journal: 'x'.repeat(100000), message: 'm'.repeat(5000) });
    brut.poste.empreinte = 'inconnu';
    brut.anomalies[0].contexte.pseudo = 'Maverick';
    brut.anomalies[0].secret = 'non';
    brut.anomalies.push({ type: 'Type Invalide <b>', gravite: 'grave' }, { type: 'sous-le-sol', gravite: 'inventée' });
    brut.reglages.valeurs.objet = { profond: true };
    const { ok, rapport } = nettoyerRapport(brut);
    assert.equal(ok, true);
    for (const cle of [ 'pseudo', 'codePartie', 'instantanes', 'envoyes' ]) assert.equal(cle in rapport, false, cle);
    assert.equal('empreinte' in rapport.poste, false);
    assert.equal('pseudo' in rapport.anomalies[0].contexte, false);
    assert.equal('secret' in rapport.anomalies[0], false);
    assert.equal('objet' in rapport.reglages.valeurs, false);
    assert.deepEqual(rapport.anomalies.map((a) => a.type), [ 'fichier-lent', 'image-longue', 'resolution-rafale', 'sous-le-sol' ]);
    assert.equal(rapport.anomalies[3].gravite, 'info', 'gravité inconnue ramenée à info');
    assert.ok(rapport.journal.length <= 12000 + 40, `journal tronqué (${rapport.journal.length})`);
    assert.ok(rapport.message.length <= 500 + 40, `message tronqué (${rapport.message.length})`);
    // gardé : ce qui sert au diagnostic
    for (const cle of [ 'version', 'versionDate', 'date', 'carte', 'poste', 'reglages', 'anomalies', 'resume', 'journal', 'erreurs', 'aCoups', 'reseau' ])
        assert.ok(cle in rapport, cle);
    assert.equal(rapport.poste.carteGraphique, 'Apple GPU');
    assert.equal(rapport.anomalies[2].contexte.avion, 'f15');
    assert.equal(rapport.reseau.attemptsFailed[0].url, 'asset/textures/snow_02_diff_1k.jpg');
});

test('Rapports vers issues : champs inconnus absents de l\'issue créée', async () => {
    const m = monde();
    const r = await envoyer(m, { corps: rapportExemple({ pseudo: 'Maverick-Inconnu', codePartie: 'K7Q2' }) });
    assert.equal(r.status, 202);
    const corps = m.etat.issues[0].body;
    assert.ok(!corps.includes('Maverick-Inconnu') && !corps.includes('K7Q2') && !corps.includes('base64'), 'pseudo, code de partie, images retirés');
    assert.ok(corps.includes('resolution-rafale') && corps.includes('Apple GPU'));
});

// --- Taille ---
test('Rapports vers issues : corps de plus de 64 Ko refusé (413), annoncé ou non par Content-Length', async () => {
    assert.equal(TAILLE_MAX, 64 * 1024);
    const m = monde();
    const gros = JSON.stringify(rapportExemple({ journal: 'j'.repeat(TAILLE_MAX) }));
    const annonce = await envoyer(m, { corps: gros, entetes: { 'Content-Length': String(new TextEncoder().encode(gros).length) } });
    assert.equal(annonce.status, 413);
    assert.equal(m.etat.verifs.length, 0, 'longueur annoncée trop grande : refusée avant Turnstile');
    // flux sans longueur annoncée
    const flux = new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new TextEncoder().encode(gros.slice(i * gros.length / 10, (i + 1) * gros.length / 10))); c.close(); } });
    const sansLongueur = new Request(ADRESSE, { method: 'POST', body: flux, duplex: 'half',
        headers: { Origin: ORIGINE, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.9', 'X-Turnstile-Jeton': JETON_TEST } });
    const r = await traiter(sansLongueur, environnement(), {}, { fetch: m.fetch, maintenant: () => MAINTENANT, memoire: new Map() });
    assert.equal(r.status, 413);
    assert.equal(ecritures(m).length, 0);
    // juste sous la limite : accepté
    const juste = await envoyer(monde(), { corps: rapportExemple({ journal: 'j'.repeat(40 * 1024) }) });
    assert.equal(juste.status, 202);
});

// --- CORS ---
test('Rapports vers issues : CORS limité à https://milan2505.github.io', async () => {
    const m = monde();
    const pre = await envoyer(m, { methode: 'OPTIONS', jeton: null, entetes: { 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.reponse.headers.get('Access-Control-Allow-Origin'), ORIGINE);
    assert.match(pre.reponse.headers.get('Access-Control-Allow-Methods'), /POST/);
    assert.match(pre.reponse.headers.get('Access-Control-Allow-Headers'), /X-Turnstile-Jeton/i);
    assert.match(pre.reponse.headers.get('Access-Control-Allow-Headers'), /Content-Type/i);
    assert.match(pre.reponse.headers.get('Vary') ?? '', /Origin/);
    for (const origine of [ 'https://evil.example', 'https://milan2505.github.io.evil.example', 'http://milan2505.github.io', null ]) {
        const p = await envoyer(m, { methode: 'OPTIONS', origine, jeton: null });
        assert.equal(p.status, 403, `préparation depuis ${origine}`);
        assert.equal(p.reponse.headers.get('Access-Control-Allow-Origin'), null);
        const r = await envoyer(m, { origine });
        assert.equal(r.status, 403, `envoi depuis ${origine}`);
        assert.equal(r.reponse.headers.get('Access-Control-Allow-Origin'), null);
    }
    assert.equal(m.etat.appels.length, 0, 'ni Turnstile ni GitHub appelés pour une origine refusée');
    const ok = await envoyer(m);
    assert.equal(ok.status, 202);
    assert.equal(ok.reponse.headers.get('Access-Control-Allow-Origin'), ORIGINE);
});

test('Rapports vers issues : autre chemin (404), autre méthode (405)', async () => {
    const m = monde();
    assert.equal((await envoyer(m, { adresse: 'https://esme-rapports.milan-eliayan.workers.dev/autre' })).status, 404);
    assert.equal((await envoyer(m, { methode: 'GET' })).status, 405);
    assert.equal(m.etat.appels.length, 0);
});

// --- Turnstile ---
test('Rapports vers issues : jeton Turnstile absent ou refusé (403), vérifié côté serveur avant GitHub', async () => {
    const m = monde();
    const sans = await envoyer(m, { jeton: null });
    assert.equal(sans.status, 403);
    assert.equal(m.etat.verifs.length, 0, 'pas de vérification sans jeton');
    const faux = await envoyer(m, { jeton: 'jeton-falsifie' });
    assert.equal(faux.status, 403);
    assert.equal(m.etat.verifs.length, 1);
    assert.equal(m.etat.verifs[0].secret, SECRET_TEST, 'secret pris dans env.TURNSTILE_SECRET');
    // secret de test « toujours refusé »
    const refuse = await envoyer(m, {}, environnement({ TURNSTILE_SECRET: '2x0000000000000000000000000000000AA' }));
    assert.equal(refuse.status, 403);
    assert.equal(appelsGithub(m).length, 0, 'GitHub jamais appelé sans jeton valide');
    // vérification avant tout le reste : rapport invalide avec jeton faux = 403, pas 400
    assert.equal((await envoyer(m, { jeton: 'jeton-falsifie', corps: 'pas du json' })).status, 403);
    const bon = await envoyer(m);
    assert.equal(bon.status, 202);
    assert.equal(m.etat.verifs.at(-1).response, JETON_TEST);
});

// --- Bloc de code neutralisé ---
test('Rapports vers issues : texte en bloc de code, triples accents graves neutralisés, ni mention ni lien ni HTML hors bloc', async () => {
    const piege = 'fin```\n# Titre\n@Milan2505 regarde <img src=x onerror=alert(1)> https://evil.example/[lien](https://evil.example) ````` @org/equipe';
    const brut = rapportExemple({ journal: piege, message: piege });
    brut.anomalies[2].valeurs.dernier = piege;
    brut.poste.carteGraphique = '@Milan2505 ```';
    const m = monde();
    assert.equal((await envoyer(m, { corps: brut })).status, 202);
    const { title, body } = m.etat.issues[0];
    assert.ok(!title.includes('@') && !title.includes('<') && !title.includes('`'), title);
    const dehors = horsBlocs(body.replace(/<!-- esme-[^>]*-->/g, ''));
    assert.ok(!dehors.includes('@'), `mention hors bloc : ${dehors}`);
    assert.ok(!/https?:\/\//.test(dehors), 'lien hors bloc');
    assert.ok(!/<[a-z]/i.test(dehors), 'HTML hors bloc');
    // dans les blocs : jamais trois accents graves de suite (le bloc ne peut pas être fermé par le texte)
    const blocs = body.split(/^```.*$/m).filter((_, i) => i % 2 === 1);
    assert.ok(blocs.length >= 1);
    for (const b of blocs) assert.ok(!b.includes('```'), 'bloc refermé par le texte');
    // le texte reste lisible (mention et lien gardés, inertes, dans le bloc)
    assert.ok(blocs.join('').includes('@Milan2505'));
    // fonction seule
    const bloc = blocDeCode('a ``` b ```` c', 'text');
    assert.match(bloc, /^```text\n/);
    assert.ok(bloc.endsWith('\n```'));
    assert.ok(!bloc.slice(3, -3).replace(/^text/, '').includes('```'));
});

// --- Signature et regroupement ---
test('Rapports vers issues : signature = anomalie principale (gravité, puis répétitions) + appareil + version', () => {
    const { rapport } = nettoyerRapport(rapportExemple());
    assert.equal(anomaliePrincipale(rapport).type, 'resolution-rafale', 'alerte avant info, même répétée 157 fois');
    const s = signature(rapport);
    assert.equal(s.type, 'resolution-rafale');
    assert.equal(s.appareil, 'tablette iOS');
    assert.equal(s.version, 767);
    assert.equal(s.gravite, 'alerte');
    assert.equal(s.texte, 'resolution-rafale | tablette iOS | v767');
    assert.equal(s.libelle, 'sig:resolution-rafale/tablette-ios/v767');
    assert.ok(s.libelle.length <= 50);
    // même gravité : la plus répétée
    const egalite = nettoyerRapport(rapportExemple({ anomalies: rapportExemple().anomalies.slice(0, 2) })).rapport;
    assert.equal(anomaliePrincipale(egalite).type, 'image-longue');
    // grave l'emporte
    const grave = rapportExemple();
    grave.anomalies.push({ type: 'physique-nan', famille: 'physique', gravite: 'grave', valeurs: {}, fois: 1, t: 80, contexte: contexte({ appareil: 'ordinateur' }) });
    const sg = signature(nettoyerRapport(grave).rapport);
    assert.equal(sg.texte, 'physique-nan | ordinateur | v767');
    assert.equal(sg.gravite, 'grave');
    // aucune anomalie, message d'erreur affiché au joueur : « erreur-affichee », grave ; appareil inconnu
    const erreur = signature(nettoyerRapport(rapportExemple({ anomalies: [], message: 'Échec du chargement de asset/f15.glb' })).rapport);
    assert.equal(erreur.texte, 'erreur-affichee | inconnu | v767');
    assert.equal(erreur.gravite, 'grave');
    const rien = signature(nettoyerRapport(rapportExemple({ anomalies: [] })).rapport);
    assert.equal(rien.type, 'sans-anomalie');
    assert.equal(rien.gravite, 'info');
    // libellé GitHub : sans virgule ni accent, 50 caractères au plus
    const long = rapportExemple();
    long.anomalies = [ { type: 'acceleration-impossible-' + 'x'.repeat(40), gravite: 'grave', contexte: contexte({ appareil: 'téléphone Android, très ancien' }) } ];
    const sl = signature(nettoyerRapport(long).rapport);
    assert.ok(sl.libelle.length <= 50, sl.libelle);
    assert.match(sl.libelle, /^sig:[a-z0-9-]+\/[a-z0-9-]+\/v767$/);
});

test('Rapports vers issues : premier envoi = nouvelle issue (libellés), deuxième envoi identique = commentaire sur la même issue', async () => {
    const m = monde();
    const premier = await envoyer(m);
    assert.equal(premier.status, 202);
    assert.equal(m.etat.issues.length, 1);
    const issue = m.etat.issues[0];
    assert.deepEqual(premier.json, { issue: issue.number, url: `https://github.com/${DEPOT}/issues/${issue.number}`, regroupe: false });
    assert.deepEqual([ ...issue.labels ].sort(), [ 'alerte', 'rapport-auto', 'sig:resolution-rafale/tablette-ios/v767' ]);
    assert.match(issue.title, /resolution-rafale/);
    assert.match(issue.title, /tablette iOS/);
    assert.match(issue.title, /v767/);
    assert.match(issue.body, /<!-- esme-signature: resolution-rafale \| tablette iOS \| v767 -->/);

    const second = await envoyer(m, { ip: '203.0.113.8' });
    assert.equal(second.status, 202);
    assert.equal(m.etat.issues.length, 1, 'pas de deuxième issue');
    assert.equal(m.etat.commentaires.length, 1);
    assert.equal(m.etat.commentaires[0].issue, issue.number);
    assert.match(m.etat.commentaires[0].body, /<!-- esme-rapport -->/);
    assert.equal(second.json.issue, issue.number);
    assert.equal(second.json.regroupe, true);

    // autre version : autre signature, autre issue
    const autre = await envoyer(m, { ip: '203.0.113.9', corps: rapportExemple({ version: 768 }) });
    assert.equal(autre.status, 202);
    assert.equal(m.etat.issues.length, 2);
    assert.notEqual(autre.json.issue, issue.number);
});

test('Rapports vers issues : issue fermée de même signature commentée sans être rouverte (ROUVRIR_FERMEES=oui : rouverte)', async () => {
    const fermee = { number: 7, state: 'closed', created_at: '2026-12-12T10:00:00.000Z', title: 'ancien', labels: [ 'rapport-auto', 'alerte', 'sig:resolution-rafale/tablette-ios/v767' ] };
    const m = monde({ issues: [ fermee ] });
    const r = await envoyer(m);
    assert.equal(r.status, 202);
    assert.equal(r.json.issue, 7);
    assert.equal(m.etat.issues.length, 1);
    assert.equal(m.etat.issues[0].state, 'closed');
    assert.equal(m.etat.commentaires.length, 1);

    const m2 = monde({ issues: [ fermee ] });
    const r2 = await envoyer(m2, {}, environnement({ ROUVRIR_FERMEES: 'oui' }));
    assert.equal(r2.status, 202);
    assert.equal(m2.etat.issues[0].state, 'open', 'rouverte');
    assert.equal(m2.etat.commentaires.length, 1);

    // une ouverte et une fermée : l'ouverte est commentée
    const ouverte = { ...fermee, number: 9, state: 'open', created_at: '2026-12-13T10:00:00.000Z' };
    const m3 = monde({ issues: [ fermee, ouverte ] });
    assert.equal((await envoyer(m3)).json.issue, 9);
});

// --- Plafond quotidien ---
test('Rapports vers issues : plafond quotidien global (issues et commentaires « rapport-auto » du jour) : 429', async () => {
    const aujourdhui = new Date(MAINTENANT - 3600 * 1000).toISOString();
    const hier = new Date(MAINTENANT - JOUR).toISOString();
    const env = environnement({ PLAFOND_JOUR: '3' });
    // hier ne compte pas
    const m1 = monde({ issues: [ { number: 1, created_at: hier, labels: [ 'rapport-auto', 'info', 'sig:a/b/v1' ] } ],
        commentaires: [ { id: 1, issue: 1, created_at: hier, body: '<!-- esme-rapport -->' }, { id: 2, issue: 1, created_at: hier, body: '<!-- esme-rapport -->' } ] });
    assert.equal((await envoyer(m1, {}, env)).status, 202);
    // 2 issues + 1 commentaire du jour (+ 1 commentaire de Milan, sans marqueur, non compté) : plafond atteint
    const m2 = monde({ issues: [ { number: 1, created_at: aujourdhui, labels: [ 'rapport-auto', 'info', 'sig:a/b/v1' ] }, { number: 2, created_at: aujourdhui, labels: [ 'rapport-auto', 'info', 'sig:c/d/v1' ] } ],
        commentaires: [ { id: 1, issue: 1, created_at: aujourdhui, body: 'x <!-- esme-rapport -->' }, { id: 2, issue: 1, created_at: aujourdhui, body: 'vu, je regarde' } ] });
    const r = await envoyer(m2, {}, env);
    assert.equal(r.status, 429);
    assert.equal(r.json.erreur, 'plafond-du-jour');
    assert.equal(ecritures(m2).length, 0);
    // sans le commentaire du jour : passe
    const m3 = monde({ issues: m2.etat.issues.map((i) => ({ ...i, labels: [ ...i.labels ] })), commentaires: [ { id: 2, issue: 1, created_at: aujourdhui, body: 'vu, je regarde' } ] });
    assert.equal((await envoyer(m3, {}, env)).status, 202);
});

// --- Limite par IP ---
test('Rapports vers issues : limite par adresse IP (429), IP jamais transmise en clair au limiteur', async () => {
    const m = monde();
    const lim = limiteur(3);
    const env = environnement({ LIMITE_IP: lim });
    for (let i = 0; i < 3; i++) assert.equal((await envoyer(m, { ip: '192.0.2.44' }, env)).status, 202, `envoi ${i + 1}`);
    const quatrieme = await envoyer(m, { ip: '192.0.2.44' }, env);
    assert.equal(quatrieme.status, 429);
    assert.equal(quatrieme.json.erreur, 'trop-de-rapports');
    assert.ok(quatrieme.reponse.headers.get('Retry-After'));
    assert.equal(m.etat.verifs.length, 3, 'Turnstile non sollicité au-delà de la limite');
    assert.equal((await envoyer(m, { ip: '192.0.2.45' }, env)).status, 202, 'autre adresse : acceptée');
    for (const cle of lim.cles) {
        assert.ok(!cle.includes('192.0.2'), `IP en clair : ${cle}`);
        assert.match(cle, /^[0-9a-f]{32,}$/);
    }
    assert.notEqual(lim.cles[0], lim.cles.at(-1), 'deux adresses, deux clés');
    // sans le binding (wrangler dev sans limiteur) : limite en mémoire de l'isolat, même règle
    const memoire = new Map();
    const envSans = environnement({ LIMITE_IP: undefined });
    const statuts = [];
    for (let i = 0; i < 4; i++) {
        const r = await traiter(requete({ ip: '192.0.2.60' }), envSans, {}, { fetch: monde().fetch, maintenant: () => MAINTENANT, memoire });
        statuts.push(r.status);
    }
    assert.deepEqual(statuts, [ 202, 202, 202, 429 ]);
    for (const cle of memoire.keys()) assert.ok(!String(cle).includes('192.0.2'));
});

// --- Réponse et appels à GitHub ---
test('Rapports vers issues : réponse 202 { issue, url } et en-têtes de l\'API GitHub', async () => {
    const m = monde();
    const r = await envoyer(m);
    assert.equal(r.status, 202);
    assert.equal(typeof r.json.issue, 'number');
    assert.equal(r.json.url, `https://github.com/${DEPOT}/issues/${r.json.issue}`);
    assert.match(r.reponse.headers.get('Content-Type'), /application\/json/);
    const appels = appelsGithub(m);
    assert.ok(appels.length >= 2);
    for (const a of appels) {
        assert.ok(a.url.startsWith(`https://api.github.com/repos/${DEPOT}/`), a.url);
        assert.equal(a.entetes.authorization, 'Bearer jeton-github-simule');
        assert.equal(a.entetes['x-github-api-version'], '2022-11-28');
        assert.equal(a.entetes.accept, 'application/vnd.github+json');
        assert.match(a.entetes['user-agent'], /esme-rapports/);
    }
    assert.ok(!r.texte.includes('jeton-github-simule'));
});

test('Rapports vers issues : GitHub en panne (502) sans fuite d\'information', async () => {
    const m = monde({ panneGithub: true });
    const r = await envoyer(m);
    assert.equal(r.status, 502);
    assert.equal(r.json.erreur, 'github-indisponible');
    assert.ok(!r.texte.includes('ghp_') && !r.texte.includes('Server Error') && !r.texte.includes('jeton-github-simule'), r.texte);
    assert.equal(r.reponse.headers.get('Access-Control-Allow-Origin'), ORIGINE, 'erreur lisible par le jeu');
});

test('Rapports vers issues : relais non configuré (secret absent) refusé sans appel extérieur', async () => {
    const m = monde();
    const r = await envoyer(m, {}, environnement({ GITHUB_TOKEN: undefined }));
    assert.equal(r.status, 503);
    assert.equal(m.etat.appels.length, 0);
});

// --- Configuration du Worker ---
test('Rapports vers issues : configuration wrangler (nom esme-rapports, limiteur, aucun secret) ; relais/ jamais publié', () => {
    const texte = readFileSync(resolve(RELAIS, 'wrangler.jsonc'), 'utf8');
    const config = JSON.parse(texte.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'));
    assert.equal(config.name, 'esme-rapports');
    assert.ok(existsSync(resolve(RELAIS, config.main)), config.main);
    assert.match(config.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(config.vars.DEPOT, DEPOT);
    assert.equal(config.vars.ORIGINE, ORIGINE);
    const limite = config.ratelimits?.find((r) => r.name === 'LIMITE_IP');
    assert.ok(limite, 'binding LIMITE_IP');
    assert.equal(limite.simple.period, 60);
    assert.ok(!('GITHUB_TOKEN' in config.vars) && !('TURNSTILE_SECRET' in config.vars));
    assert.ok(!/gh[pousr]_|github_pat_|0x4AAAA[A-Za-z0-9_-]*AA\b/.test(texte), 'aucun secret dans la configuration');
    for (const f of [ 'relais/wrangler.jsonc', 'relais/src/index.js', 'relais/src/relais.js', 'relais/src/rapport.js', 'relais/LISEZMOI.md' ])
        assert.equal(isPublished(f, new Set()), false, `${f} publié avec le site`);
    assert.ok(existsSync(resolve(RACINE, 'relais/LISEZMOI.md')));
});
