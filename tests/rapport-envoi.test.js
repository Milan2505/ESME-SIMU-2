// Envoi du rapport au relais (épique « Rapports vers les issues GitHub », premier récit, côté jeu) : le bouton « Envoyer le
// rapport » du panneau P enregistre le fichier comme avant et envoie le rapport (sans les images) au relais Cloudflare
// esme-rapports, avec un jeton Turnstile neuf à chaque envoi. Hors ligne ou relais indisponible : rapport gardé dans une
// file bornée (localStorage), renvoyé au retour du réseau ou au lancement suivant. Réseau et Turnstile simulés : aucun
// appel réel (js/ReportRelay.js, js/Turnstile.js). Le relais lui-même : tests/relais-rapports.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { RELAY_URL, TURNSTILE_SCRIPT, TURNSTILE_SITE_KEY, TURNSTILE_TEST_KEY, MAX_BODY_BYTES, QUEUE_KEY, QUEUE_MAX,
    siteKeyFor, relayReport, relayBody, ReportQueue, RelaySender, relayMessage, relayQueueSentMessage, relayPendingText, relayAllowed, displayedError,
    relayButtonText, preloadAllowed, flushAllowed, verificationJournal, withEnvoi, withFailure, envoiFailures, ENVOI_RESERVE, ENVOI_ECHECS_MAX }
    from '../js/ReportRelay.js';
import { createTurnstile, MAX_WIDGET_ERRORS, LOAD_TIMEOUT, LOAD_RETRY_DELAYS, LATE_TOKEN_MS } from '../js/Turnstile.js';
import { nettoyerRapport, TAILLE_MAX } from '../relais/src/rapport.js';
import { traiter } from '../relais/src/relais.js';

// Racine du dépôt, d'après l'emplacement de ce fichier (jamais un chemin en dur : CI et autres copies)
const RACINE = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const JOUR = 24 * 3600 * 1000;
const octets = (texte) => new TextEncoder().encode(texte).length;

// Rapport du panneau P (forme de anomalyReportData, js/sim/Diagnostic.js), images comprises
function rapportComplet(extra = {}) {
    return {
        version: 870, versionDate: '2026-12-13', date: '2026-12-13T21:40:00.000Z', carte: 'campagne',
        poste: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36', platform: 'Win32', memoireGo: 8, coeurs: 8,
            ecran: { largeur: 1920, hauteur: 1080, densite: 1 }, fenetre: { largeur: 1920, hauteur: 960 }, pleinEcran: false, zoomNavigateur: 1,
            carteGraphique: 'NVIDIA GeForce RTX 3060', vendeur: 'Google Inc. (NVIDIA)', webgl2: true, maxTexture: 16384, maxSamples: 8, demiFlottants: true },
        reglages: { preset: 'haut', auto: true, valeurs: { fps: 60, resolution: 'auto', taa: true, anomalyReports: false } },
        anomalies: [ { type: 'erreur-js', famille: 'erreur', gravite: 'grave', valeurs: { message: 'x is undefined' }, fois: 2, t: 12, le: '2026-12-13T21:39:00.000Z',
            contexte: { version: 870, appareil: 'ordinateur', carte: 'campagne', avion: 'c172', phase: 'vol', position: [ 1, 2, 3 ] } } ],
        resume: { total: 1, graves: 1, parType: { 'erreur-js': 1 } },
        envoyes: [ { type: 'erreur-js', ok: true, relais: 2 } ],
        journal: 'Journal ESME (1 session(s))\n  21:39:10 coup-refuse : Maverick42 : trop loin (1)\n  21:39:12 instantane : erreur-js',
        erreurs: [ { partie: 'boucle', message: 'x is undefined', pile: 'at drawFrame (simulator.js:4400)', fois: 2, premiere: 10, derniere: 12 } ],
        aCoups: [ { at: 30, image: 250, horsImage: 10, parts: [ 'physique 200' ], joueurs: 0, missiles: 0, avion: 'c172', vue: 'cabine' } ],
        reseau: { requests: 120, retries: 1, failures: [] },
        instantanes: [ { anomalie: { type: 'erreur-js' }, capture: { image: 'data:image/png;base64,' + 'A'.repeat(300_000) }, images: [] } ],
        ...extra,
    };
}

// Stockage factice (localStorage) ; plein : setItem refuse
function stockage({ plein = false } = {}) {
    const donnees = new Map();
    return {
        donnees,
        getItem: (k) => (donnees.has(k) ? donnees.get(k) : null),
        setItem: (k, v) => { if (plein) throw new DOMException('Quota dépassé', 'QuotaExceededError'); donnees.set(k, String(v)); },
        removeItem: (k) => { donnees.delete(k); },
    };
}

// Relais simulé : réponses données dans l'ordre (nombre = statut ; 'reseau' = échec réseau) ; appels relevés
function relaisSimule(reponses) {
    const appels = [];
    let n = 0;
    const fetch = async (url, init) => {
        appels.push({ url, init, corps: JSON.parse(init.body) });
        const r = reponses[Math.min(n++, reponses.length - 1)];
        if (r === 'reseau') throw new TypeError('Failed to fetch');
        const corps = r === 202 ? { issue: 41 + n, url: `https://github.com/x/y/issues/${41 + n}`, regroupe: false }
            : { erreur: { 400: 'schema', 403: 'jeton-refuse', 413: 'rapport-trop-gros', 429: 'trop-de-rapports', 502: 'github-indisponible', 503: 'relais-non-configure' }[r] ?? 'x' };
        return new Response(JSON.stringify(corps), { status: r, headers: { 'Content-Type': 'application/json' } });
    };
    return { fetch, appels };
}

function envoyeur({ reponses = [ 202 ], enLigne = true, jeton, store = stockage(), maintenant = () => Date.UTC(2026, 11, 13, 21, 40) } = {}) {
    const relais = relaisSimule(reponses);
    let jetons = 0;
    const queue = new ReportQueue(store, { now: maintenant });
    const sender = new RelaySender({ fetch: relais.fetch, queue, online: () => enLigne,
        token: jeton ?? (async () => `jeton-${++jetons}`) });
    return { sender, queue, relais, store };
}

test('Rapports vers issues (jeu) : clé de site Turnstile publique sur milan2505.github.io seulement, clé de test ailleurs', () => {
    assert.equal(TURNSTILE_SITE_KEY, '0x4AAAAAAGt-23DlEfd0wpyY');
    assert.equal(TURNSTILE_TEST_KEY, '1x00000000000000000000AA');
    assert.equal(siteKeyFor('milan2505.github.io', false), TURNSTILE_SITE_KEY);
    assert.equal(siteKeyFor('milan2505.github.io', true), TURNSTILE_TEST_KEY, 'mode test');
    for (const hote of [ 'localhost', '127.0.0.1', 'milan2505.github.io.example.com', 'exemple.github.io' ]) assert.equal(siteKeyFor(hote, false), TURNSTILE_TEST_KEY, hote);
    assert.equal(RELAY_URL, 'https://esme-rapports.milan-eliayan.workers.dev/rapport');
    assert.equal(TURNSTILE_SCRIPT, 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
});

test('Rapports vers issues (jeu) : corps envoyé sans images ni journal des envois, pseudos du journal masqués, accepté par le schéma du relais', () => {
    const corps = relayBody(rapportComplet(), { origine: 'panneau-p', message: 'Le fichier asset/x.glb ne se charge pas', appareil: 'ordinateur' });
    assert.ok(octets(corps) <= MAX_BODY_BYTES && MAX_BODY_BYTES < TAILLE_MAX, `${octets(corps)} octets`);
    const envoye = JSON.parse(corps);
    assert.equal(envoye.instantanes, undefined, 'images retirées');
    assert.equal(envoye.envoyes, undefined);
    assert.equal(envoye.origine, 'panneau-p');
    assert.equal(envoye.appareil, 'ordinateur');
    assert.equal(envoye.message, 'Le fichier asset/x.glb ne se charge pas');
    assert.doesNotMatch(envoye.journal, /Maverick42/, 'pseudo d\'un autre joueur retiré');
    assert.match(envoye.journal, /coup-refuse : … : trop loin/);
    assert.deepEqual(envoye.anomalies.map((a) => a.type), [ 'erreur-js' ]);
    // Rien d'ajouté au rapport : mêmes clés que le fichier, moins les images et le journal des envois, plus origine/appareil/message
    const cles = Object.keys(rapportComplet()).filter((k) => k !== 'instantanes' && k !== 'envoyes');
    assert.deepEqual(Object.keys(envoye).sort(), [ ...cles, 'origine', 'appareil', 'message' ].sort());
    const { ok, rapport } = nettoyerRapport(envoye);
    assert.ok(ok);
    assert.equal(rapport.version, 870);
    // Sans message affiché : pas de champ message
    assert.equal(JSON.parse(relayBody(rapportComplet(), { origine: 'panneau-p' })).message, undefined);
    // L'objet d'origine n'est pas modifié (le fichier téléchargé garde tout)
    const original = rapportComplet();
    relayReport(original, {});
    assert.ok(original.instantanes.length === 1 && original.journal.includes('Maverick42'));
});

test('Rapports vers issues (jeu) : rapport énorme réduit sous la limite du relais (64 Ko), version et anomalies gardées', () => {
    const gros = rapportComplet({
        journal: 'ligne du journal\n'.repeat(20_000),
        anomalies: Array.from({ length: 300 }, (_, i) => ({ type: `type-${i % 40}`, gravite: 'alerte', fois: 1, t: i, valeurs: { texte: 'v'.repeat(400) }, contexte: { appareil: 'ordinateur' } })),
        erreurs: Array.from({ length: 40 }, (_, i) => ({ partie: 'boucle', message: `erreur ${i}`, pile: 'p'.repeat(600) })),
        aCoups: Array.from({ length: 200 }, (_, i) => ({ at: i, image: 300, parts: [ 'x'.repeat(120) ] })),
        reglages: { preset: 'haut', auto: true, valeurs: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [ `cle${i}`, 'w'.repeat(40) ])) },
    });
    const corps = relayBody(gros, { origine: 'panneau-p' });
    assert.ok(octets(corps) <= MAX_BODY_BYTES, `${octets(corps)} octets`);
    const envoye = JSON.parse(corps);
    assert.equal(envoye.version, 870);
    assert.ok(envoye.anomalies.length > 0 && envoye.anomalies.length <= 50);
    assert.ok(nettoyerRapport(envoye).ok);
    // Texte non ASCII : compté en octets, pas en caractères
    const accents = relayBody(rapportComplet({ journal: 'é'.repeat(40_000) }), {});
    assert.ok(octets(accents) <= MAX_BODY_BYTES);
});

test('Rapports vers issues (jeu) : envoi accepté (202) -> POST au relais, jeton Turnstile neuf en en-tête, « Rapport envoyé, merci ! (n° N) »', async () => {
    const { sender, relais, queue } = envoyeur({ reponses: [ 202, 202 ] });
    const corps = relayBody(rapportComplet(), { origine: 'panneau-p' });
    const r = await sender.send(corps);
    assert.equal(r.etat, 'envoye');
    assert.equal(r.issue, 42);
    assert.equal(relayMessage(r), 'Rapport envoyé, merci ! (n° 42)');
    assert.equal(relais.appels.length, 1);
    const { url, init } = relais.appels[0];
    assert.equal(url, RELAY_URL);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.equal(init.headers['X-Turnstile-Jeton'], 'jeton-1');
    // (US-172 : le corps envoyé est celui du rapport, plus le champ « envoi » : durée jusqu'au jeton, essai 1)
    const { envoi, ...reste } = JSON.parse(init.body);
    assert.deepEqual(reste, JSON.parse(corps));
    assert.equal(envoi.essai, 1);
    assert.ok(Number.isInteger(envoi.jetonMs) && envoi.jetonMs >= 0, JSON.stringify(envoi));
    assert.ok(nettoyerRapport(JSON.parse(init.body)).rapport.envoi.jetonMs >= 0, 'champ envoi gardé par le schéma du relais');
    assert.equal(init.credentials, 'omit', 'aucun cookie');
    assert.equal(init.cache, 'no-store');
    assert.equal(queue.size, 0);
    await sender.send(corps);
    assert.equal(relais.appels[1].init.headers['X-Turnstile-Jeton'], 'jeton-2', 'un jeton par envoi');
});

test('Rapports vers issues (jeu) : hors ligne, réseau coupé ou relais indisponible -> rapport gardé dans la file, message clair', async () => {
    // Hors ligne : ni Turnstile ni relais appelés
    let jetons = 0;
    const horsLigne = envoyeur({ enLigne: false, jeton: async () => { jetons++; return 'j'; } });
    const r1 = await horsLigne.sender.send('{"version":870}');
    assert.equal(r1.etat, 'hors-ligne');
    assert.equal(r1.garde, true);
    assert.equal(jetons, 0);
    assert.equal(horsLigne.relais.appels.length, 0);
    assert.equal(horsLigne.queue.size, 1);
    assert.equal(relayMessage(r1), 'Votre rapport n\'est pas encore parti : pas de connexion internet. Il est gardé sur cet appareil et partira tout '
        + 'seul au prochain passage au menu principal ou au prochain lancement du jeu. Rien à faire.');
    // Réseau coupé pendant l'envoi
    const coupe = envoyeur({ reponses: [ 'reseau' ] });
    const r2 = await coupe.sender.send('{"version":870}');
    assert.equal(r2.etat, 'hors-ligne');
    assert.equal(coupe.queue.size, 1);
    // Script Turnstile injoignable (réseau, bloqueur) : vérification impossible, gardé
    const sansTurnstile = envoyeur({ jeton: async () => { throw Object.assign(new Error('turnstile'), { code: 'chargement' }); } });
    const r3 = await sansTurnstile.sender.send('{"version":870}');
    assert.equal(r3.etat, 'verification');
    assert.equal(sansTurnstile.relais.appels.length, 0);
    assert.equal(sansTurnstile.queue.size, 1);
    assert.match(relayMessage(r3), /anti-robot.*gardé.*prochain lancement du jeu\. Rien à faire\.$/);
    // Relais ou GitHub indisponibles (5xx) : gardé
    for (const statut of [ 502, 503 ]) {
        const panne = envoyeur({ reponses: [ statut ] });
        const r = await panne.sender.send('{"version":870}');
        assert.equal(r.etat, 'indisponible', String(statut));
        assert.equal(panne.queue.size, 1);
        assert.match(relayMessage(r), /ne répond pas.*gardé.*Rien à faire\.$/);
    }
});

test('Rapports vers issues (jeu) : trop de rapports (429) -> gardé, message ; refusé (403, 400, 413) -> pas gardé, fichier à transmettre', async () => {
    const trop = envoyeur({ reponses: [ 429 ] });
    const r = await trop.sender.send('{"version":870}');
    assert.equal(r.etat, 'trop');
    assert.equal(r.motif, 'trop-de-rapports');
    assert.equal(trop.queue.size, 1);
    assert.match(relayMessage(r), /^Votre rapport n'est pas encore parti : trop de rapports.*gardé.*Rien à faire\.$/);
    for (const statut of [ 403, 400, 413 ]) {
        const refus = envoyeur({ reponses: [ statut ] });
        const rr = await refus.sender.send('{"version":870}');
        assert.equal(rr.etat, 'refuse', String(statut));
        assert.equal(refus.queue.size, 0);
        assert.match(relayMessage(rr, { fichier: true }), /refusé.*ne sera pas renvoyé.*Téléchargements/);
        assert.match(relayMessage(rr), /refusé.*ne sera pas renvoyé.*réessayer/);
    }
});

test('Rapports vers issues (jeu) : file d\'attente bornée (3 au plus, la plus ancienne retirée), périmée après 7 jours, stockage plein ou illisible sans erreur', () => {
    let maintenant = Date.UTC(2026, 11, 13);
    const store = stockage();
    const file = new ReportQueue(store, { now: () => maintenant });
    assert.equal(QUEUE_MAX, 3);
    for (let i = 1; i <= 5; i++) { maintenant += 1000; assert.equal(file.add(`{"version":${i}}`), true); }
    assert.equal(file.size, 3);
    assert.deepEqual(file.items().map((x) => JSON.parse(x.body).version), [ 3, 4, 5 ]);
    assert.ok(store.donnees.has(QUEUE_KEY));
    // Corps trop gros : refusé (jamais rangé)
    assert.equal(file.add('x'.repeat(MAX_BODY_BYTES + 1)), false);
    // 7 jours plus tard : périmés
    maintenant += 7 * JOUR + 1;
    assert.equal(file.size, 0);
    // Stockage illisible ou plein, ou absent
    store.donnees.set(QUEUE_KEY, '{pas du json');
    assert.equal(file.size, 0);
    assert.equal(new ReportQueue(stockage({ plein: true })).add('{"version":1}'), false);
    assert.equal(new ReportQueue(null).add('{"version":1}'), false);
    assert.equal(new ReportQueue(null).size, 0);
});

test('Rapports vers issues (jeu) : file renvoyée au retour du réseau (dans l\'ordre, un jeton chacun), arrêtée au premier échec, refusés retirés', async () => {
    const store = stockage();
    let enLigne = false;
    const relais = relaisSimule([ 202, 403, 'reseau' ]);
    const queue = new ReportQueue(store, { now: () => Date.UTC(2026, 11, 13) });
    let jetons = 0;
    const envoyes = [];
    const sender = new RelaySender({ fetch: relais.fetch, queue, online: () => enLigne, token: async () => `j${++jetons}`, onSent: (r) => envoyes.push(r.issue) });
    for (let i = 1; i <= 3; i++) await sender.send(`{"version":${i}}`);
    assert.equal(queue.size, 3);
    assert.equal(await sender.flush(), 0, 'toujours hors ligne : rien');
    assert.equal(relais.appels.length, 0);
    enLigne = true;
    // 1 : accepté (retiré) ; 2 : refusé (retiré, inutile de réessayer) ; 3 : réseau coupé (gardé, arrêt)
    assert.equal(await sender.flush(), 1);
    assert.deepEqual(relais.appels.map((a) => a.corps.version), [ 1, 2, 3 ]);
    assert.deepEqual(relais.appels.map((a) => a.init.headers['X-Turnstile-Jeton']), [ 'j1', 'j2', 'j3' ]);
    assert.deepEqual(envoyes, [ 42 ]);
    assert.deepEqual(queue.items().map((x) => JSON.parse(x.body).version), [ 3 ]);
    // Deux renvois en même temps : un seul tourne
    const [ a, b ] = await Promise.all([ sender.flush(), sender.flush() ]);
    assert.equal(a + b, 0);
    assert.equal(relais.appels.length, 4);
});

test('Rapports vers issues (jeu) : file vide -> ni Turnstile ni relais au lancement', async () => {
    let jetons = 0;
    const { sender, relais } = envoyeur({ jeton: async () => { jetons++; return 'j'; } });
    assert.equal(await sender.flush(), 0);
    assert.equal(jetons, 0);
    assert.equal(relais.appels.length, 0);
});

// --- Turnstile (js/Turnstile.js) : script chargé au premier jeton seulement, une fois ; widget invisible rendu pour
// chaque jeton puis retiré ; échec du chargement : nouvel essai au jeton suivant ---
function navigateurFactice({ scriptCharge = true, widget = (opts) => setTimeout(() => opts.callback('jeton-ok')) } = {}) {
    const scripts = [];
    const rendus = [];
    const retires = [];
    const win = {};
    const element = (tag) => ({ tag, style: {}, children: [], remove() { this.retire = true; }, setAttribute() {} });
    const doc = {
        createElement: element,
        head: { append: (el) => {
            scripts.push(el);
            setTimeout(() => {
                if (!scriptCharge) return el.onerror?.(new Event('error'));
                win.turnstile = { render: (conteneur, opts) => { rendus.push({ conteneur, opts }); widget(opts); return `w${rendus.length}`; },
                    remove: (id) => retires.push(id) };
                el.onload?.();
            });
        } },
        body: { append: () => {} },
    };
    return { win, doc, scripts, rendus, retires };
}

test('Rapports vers issues (jeu) : Turnstile chargé seulement au premier envoi (render=explicit), widget invisible par jeton, retiré ensuite', async () => {
    const nav = navigateurFactice();
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: TURNSTILE_TEST_KEY });
    assert.equal(nav.scripts.length, 0, 'rien au chargement du jeu');
    assert.equal(await turnstile.token(), 'jeton-ok');
    assert.equal(await turnstile.token(), 'jeton-ok');
    assert.equal(nav.scripts.length, 1, 'script chargé une fois');
    assert.equal(nav.scripts[0].src, TURNSTILE_SCRIPT);
    assert.equal(nav.rendus.length, 2, 'un widget par jeton');
    assert.equal(nav.rendus[0].opts.sitekey, TURNSTILE_TEST_KEY);
    assert.equal(nav.rendus[0].opts.appearance, 'interaction-only');
    assert.deepEqual(nav.retires, [ 'w1', 'w2' ]);
});

test('Rapports vers issues (jeu) : Turnstile injoignable -> erreur « chargement », nouvel essai au jeton suivant ; widget en erreur ou muet -> erreur « verification »', async () => {
    const nav = navigateurFactice({ scriptCharge: false });
    // (US-172 : 3 essais du script par jeton, attentes entre deux simulées : wait)
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: TURNSTILE_TEST_KEY, wait: async () => {} });
    await assert.rejects(turnstile.token(), (e) => e.code === 'chargement' && e.cause === 'onerror' && e.essaisScript === 3);
    await assert.rejects(turnstile.token(), (e) => e.code === 'chargement');
    assert.equal(nav.scripts.length, 6, 'nouvel essai de chargement au jeton suivant (3 essais chacun)');
    assert.ok(nav.scripts.every((s) => s.retire), 'balises ratées retirées');
    const enErreur = navigateurFactice({ widget: (opts) => setTimeout(() => { opts['error-callback']('300030'); opts['error-callback']('300030'); }) });
    await assert.rejects(createTurnstile({ win: enErreur.win, doc: enErreur.doc, siteKey: 'k' }).token(), (e) => e.code === 'verification');
    assert.deepEqual(enErreur.retires, [ 'w1' ]);
    const muet = navigateurFactice({ widget: () => {} });
    await assert.rejects(createTurnstile({ win: muet.win, doc: muet.doc, siteKey: 'k', timeoutMs: 30 }).token(), (e) => e.code === 'verification');
    assert.deepEqual(muet.retires, [ 'w1' ]);
});


test('Rapports vers issues (jeu), P0 du 15/12/2026 : code Turnstile gardé et montré, essai automatique avant l\'échec', async () => {
    // 1re erreur : Turnstile réessaie seul (error-callback ne rend pas true) ; jeton au 2e essai : envoyé
    let retours = [];
    const reessai = navigateurFactice({ widget: (opts) => setTimeout(() => { retours.push(opts['error-callback']('600010')); setTimeout(() => opts.callback('jeton-apres-essai')); }) });
    assert.equal(await createTurnstile({ win: reessai.win, doc: reessai.doc, siteKey: 'k' }).token(), 'jeton-apres-essai');
    assert.notEqual(retours[0], true, 'erreur non déclarée traitée : Turnstile réessaie');
    assert.equal(reessai.rendus[0].opts.retry, 'auto');
    assert.equal(reessai.rendus[0].opts.appearance, 'interaction-only');
    // 2 erreurs : échec avec les codes dans le détail
    assert.equal(MAX_WIDGET_ERRORS, 2);
    const deux = navigateurFactice({ widget: (opts) => setTimeout(() => { opts['error-callback']('600010'); opts['error-callback']('110200'); }) });
    await assert.rejects(createTurnstile({ win: deux.win, doc: deux.doc, siteKey: 'k' }).token(),
        (e) => e.code === 'verification' && /600010, 110200/.test(e.detail));
    // Délai après une erreur : le code reçu reste dans le détail
    const muet = navigateurFactice({ widget: (opts) => setTimeout(() => opts['error-callback']('600010')) });
    await assert.rejects(createTurnstile({ win: muet.win, doc: muet.doc, siteKey: 'k', timeoutMs: 40 }).token(),
        (e) => e.code === 'verification' && /600010/.test(e.detail) && /0 s|délai|pas de jeton/.test(e.detail));
    // Script injoignable : cause écrite
    const sansScript = navigateurFactice({ scriptCharge: false });
    await assert.rejects(createTurnstile({ win: sansScript.win, doc: sansScript.doc, siteKey: 'k', wait: async () => {} }).token(), (e) => /injoignable/.test(e.detail));
    // Envoi : détail dans le résultat et le journal (onVerification) ; message au joueur sans détail technique (US-172)
    const journal = [];
    const { sender } = envoyeur({ jeton: async () => { throw Object.assign(new Error('x'), { code: 'verification', cause: 'codes', codes: [ '600010', '600010' ], detail: 'Turnstile en erreur ; codes 600010, 600010' }); } });
    sender.onVerification = (r) => journal.push(r);
    const r = await sender.send('{"version":891}');
    assert.equal(r.etat, 'verification');
    assert.match(r.detail, /600010/);
    assert.deepEqual(r.verification.codes, [ '600010', '600010' ]);
    assert.equal(relayMessage(r), 'Votre rapport n\'est pas encore parti : la vérification anti-robot n\'a pas abouti. Il est gardé sur cet appareil '
        + 'et partira tout seul au prochain passage au menu principal ou au prochain lancement du jeu. Rien à faire.');
    assert.equal(journal.length, 1);
    assert.match(journal[0].detail, /600010/);
});

test('Rapports vers issues (jeu) : case Turnstile rendue dans le conteneur donné (panneau P, boîte d\'erreur), sinon en bas à droite', async () => {
    const nav = navigateurFactice();
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: 'k' });
    const dedans = [];
    const conteneur = { append: (el) => dedans.push(el) };
    assert.equal(await turnstile.token({ conteneur }), 'jeton-ok');
    assert.equal(nav.rendus[0].conteneur, dedans[0], 'widget rendu dans le conteneur donné');
    assert.equal(dedans[0].style.position, undefined, 'dans le flux, pas en position fixe');
    assert.equal(dedans[0].style.pointerEvents, 'auto', 'cliquable (le panneau P ignore la souris)');
    assert.ok(dedans[0].retire, 'retiré après le jeton');
    assert.equal(await turnstile.token(), 'jeton-ok');
    assert.equal(nav.rendus[1].conteneur.style.position, 'fixed', 'sans conteneur : en bas à droite');
    // RelaySender transmet le conteneur à token()
    const vus = [];
    const { sender } = envoyeur({ jeton: async (o) => { vus.push(o?.conteneur); return 'j'; } });
    await sender.send('{"version":891}', { conteneur });
    assert.equal(vus[0], conteneur);
});

// --- Service worker et chargeur : ni le script Turnstile ni l'appel au relais ne sont interceptés ni mis en cache ---
test('Rapports vers issues (jeu) : sw.js laisse passer le script Turnstile et le POST au relais (pas de cache)', () => {
    const source = readFileSync(`${RACINE}/sw.js`, 'utf8');
    const listeners = {};
    const self = { location: { href: 'https://milan2505.github.io/ESME-SIMU-2/sw.js?v=870', origin: 'https://milan2505.github.io' },
        addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting() {}, clients: { claim: async () => {} } };
    const appels = [];
    const fetch = async (r) => { appels.push(typeof r === 'string' ? r : r.url); return new Response('ok'); };
    vm.runInNewContext(source, { self, caches: {}, fetch, Headers, Response, Request, URL, DOMException });
    const intercepte = (request) => {
        let pris = false;
        listeners.fetch({ request, respondWith: () => { pris = true; }, waitUntil: () => {} });
        return pris;
    };
    assert.equal(intercepte(new Request(TURNSTILE_SCRIPT)), false, 'script Turnstile');
    assert.equal(intercepte(new Request(RELAY_URL, { method: 'POST', body: '{}' })), false, 'POST au relais');
    assert.equal(intercepte(new Request(RELAY_URL, { method: 'OPTIONS' })), false, 'préparation CORS');
    assert.deepEqual(appels, [], 'rien demandé par le service worker');
    // (témoin : une page du site est bien prise par le service worker)
    assert.equal(intercepte(new Request('https://milan2505.github.io/ESME-SIMU-2/manuel.html')), true);
});

test('Rapports vers issues (jeu) : branchement du bouton du panneau P (Diagnostic.js) : fichier gardé, envoi coupé pour les bancs pilotés, file renvoyée', () => {
    const source = readFileSync(`${RACINE}/js/sim/Diagnostic.js`, 'utf8');
    assert.match(source, /const reportFileName = \(\) => `esme-rapport-\$\{VERSION\}/);
    // (US-155, relecture du 19/12/2026 : le clic attend d'abord les instantanés en cours, afterSnapshots, puis reportFromPanel)
    assert.match(source, /getElementById\('perf-rapport'\)\.addEventListener\('click', \(event\) => \{[^]*?afterSnapshots\(\(\) => reportFromPanel\(button\)/, 'clic du panneau P : rapport après les instantanés en cours');
    // (US-172 : envoi coupé -> fichier tout de suite ; sinon envoi d'abord, fichier après la réponse du relais, ou bouton
    // séparé sur iOS ; ordre vérifié dans la vraie page par tests/e2e/rapport-relais.spec.js)
    assert.match(source, /function reportFromPanel\(button\) \{\n {8}const data = anomalyReportData\(\);\n {8}if \(!relayEnabled\) \{\n {12}const name = saveReportFile\(data\);/, 'envoi coupé : fichier tout de suite');
    assert.match(source, /sendToRelay\(data, \{ origine: 'panneau-p'[^]*?\}\)\.finally\(\(\) => \{[^]*?if \(!fileByButton\) saveReportFile\(data\);/, 'fichier après la réponse du relais');
    assert.match(source, /const fileByButton = relayEnabled && isIOS\(\);/, 'iOS : bouton « Enregistrer le fichier »');
    assert.match(source, /relayBody\(/);
    assert.match(source, /addEventListener\('online', \(\) => flushAtMenu\(\)\)/, 'renvoi au retour du réseau, au menu seulement');
    assert.match(source, /if \(phase === 'menu' && lastPhase !== 'menu'\) flushAtMenu\(\);/, 'renvoi au passage au menu');
    assert.doesNotMatch(source, /setTimeout\(flushRelay, 20_000\)/, 'plus de renvoi 20 s après le lancement (même en vol)');
    assert.match(source, /const relayEnabled = relayAllowed\(\{ hostname: location\.hostname, testMode: S\.TEST_MODE, automated,/, 'site publié seulement, navigateur piloté hors mode test : aucun envoi');
});

// --- Relecture indépendante du 13/12/2026 ---
// Document factice : écran de chargement (#chargement) et boîte d'erreur (#chargement-erreur, index.html)
function documentFactice({ ecran = true, boite = true, texte = '' } = {}) {
    const elements = {
        'chargement': { hidden: !ecran },
        'chargement-erreur': { hidden: !boite },
        'chargement-erreur-texte': { textContent: texte },
    };
    return { getElementById: (id) => elements[id] ?? null };
}

// GitHub simulé pour le relais (dépôt vide, issues créées en mémoire) et fetch du jeu branché sur le vrai relais
function relaisReel() {
    const issues = [];
    const reponse = (corps, status = 200) => new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });
    const exterieur = async (entree, init = {}) => {
        const requete = new Request(entree, init);
        const url = new URL(requete.url);
        if (url.hostname === 'challenges.cloudflare.com') return reponse({ success: true, hostname: 'milan2505.github.io', action: 'rapport' });
        if (requete.method === 'GET') return reponse([]);
        if (requete.method === 'POST' && url.pathname.endsWith('/issues')) {
            const donnees = JSON.parse(await requete.text());
            issues.push({ number: issues.length + 1, ...donnees });
            return reponse({ number: issues.length, html_url: `https://github.com/x/y/issues/${issues.length}`, labels: donnees.labels.map((name) => ({ name })) }, 201);
        }
        throw new Error(`appel non simulé : ${requete.method} ${requete.url}`);
    };
    const env = { GITHUB_TOKEN: 'jeton-simule', TURNSTILE_SECRET: 'secret-simule', ORIGINE: 'https://milan2505.github.io', PLAFOND_JOUR: '50' };
    const fetch = async (url, init) => {
        const requete = new Request(url, { ...init, headers: { ...init.headers, Origin: 'https://milan2505.github.io', 'CF-Connecting-IP': '203.0.113.5' } });
        return traiter(requete, env, {}, { fetch: exterieur, memoire: new Map(), signatures: new Map() });
    };
    return { issues, fetch };
}

test('Rapports vers issues (jeu) : envoi permis sur le site publié seulement ; mode test avec ?envoiRapport=1 ; jamais pour un navigateur piloté', () => {
    assert.equal(relayAllowed({ hostname: 'milan2505.github.io', testMode: false, automated: false }), true);
    for (const hostname of [ 'localhost', '127.0.0.1', 'milan2505.github.io.example.com' ])
        assert.equal(relayAllowed({ hostname, testMode: false, automated: false }), false, hostname);
    assert.equal(relayAllowed({ hostname: 'localhost', testMode: true, automated: false, envoiRapport: '1' }), true);
    assert.equal(relayAllowed({ hostname: 'localhost', testMode: true, automated: false, envoiRapport: null }), false);
    assert.equal(relayAllowed({ hostname: 'milan2505.github.io', testMode: true, automated: false, envoiRapport: null }), false);
    assert.equal(relayAllowed({ hostname: 'milan2505.github.io', testMode: false, automated: true, envoiRapport: '1' }), false);
});

test('Rapports vers issues (jeu) : message d\'erreur affiché lu dans la boîte d\'erreur visible de l\'écran de chargement seulement', () => {
    const texte = 'Impossible de charger : asset/carrier/truman.glb (3 essais). Vérifiez la connexion Internet, puis réessayez.';
    assert.equal(displayedError(documentFactice({ texte: `  ${texte}\n` })), texte);
    assert.equal(displayedError(documentFactice({ texte, boite: false })), '', 'boîte cachée');
    assert.equal(displayedError(documentFactice({ texte, ecran: false })), '', 'écran de chargement fermé');
    assert.equal(displayedError({ getElementById: () => null }), '');
    assert.equal(displayedError(undefined), '');
});

test('Rapports vers issues (jeu) : message d\'erreur -> « Envoyer le rapport » -> issue « erreur-affichee » avec le message (vrai relais, GitHub simulé)', async () => {
    const texte = 'Impossible de charger : asset/carrier/truman.glb (3 essais). Vérifiez la connexion Internet, puis réessayez.';
    const message = displayedError(documentFactice({ texte }));
    const corps = relayBody(rapportComplet({ anomalies: [] }), { origine: 'erreur', appareil: 'tablette iOS', message });
    const relais = relaisReel();
    const sender = new RelaySender({ fetch: relais.fetch, queue: new ReportQueue(stockage()), token: async () => 'jeton' });
    const r = await sender.send(corps);
    assert.equal(r.etat, 'envoye');
    assert.equal(r.issue, 1);
    assert.equal(relayMessage(r), 'Rapport envoyé, merci ! (n° 1)');
    const [ issue ] = relais.issues;
    assert.equal(issue.title, '[rapport] erreur-affichee · tablette iOS · v870');
    assert.ok(issue.labels.includes('grave') && issue.labels.includes('sig:erreur-affichee/tablette-ios/v870'), issue.labels.join(', '));
    assert.ok(issue.body.includes(`Message d'erreur affiché :\n\n\`\`\`text\n${texte}\n\`\`\``), 'message en bloc de code');
    assert.match(issue.body, /joueur anonyme/);
});

test('Rapports vers issues (jeu) : rapport refusé par GitHub (400 « rapport-refuse ») retiré de la file ; deuxième envoi pendant un envoi : message « gardé »', async () => {
    const { sender, queue } = envoyeur({ reponses: [ 400 ] });
    queue.add('{"version":870}');
    assert.equal(await sender.flush(), 0);
    assert.equal(queue.size, 0, 'refusé : retiré, jamais renvoyé');
    assert.match(relayMessage({ etat: 'en-file', garde: true }), /^Votre rapport n'est pas encore parti : un autre rapport est en train de partir\. Le vôtre est gardé sur cet appareil et partira tout seul.*Rien à faire\.$/);
    assert.match(relayMessage({ etat: 'en-file', garde: false }, { fichier: true }), /n'a pas pu être gardé.*ne partira donc pas tout seul.*Téléchargements/);
});

test('Rapports vers issues (jeu) : bouton « Envoyer le rapport » dans la boîte d\'erreur de l\'écran de chargement (index.html, Diagnostic.js)', () => {
    const html = readFileSync(`${RACINE}/index.html`, 'utf8');
    const boite = html.slice(html.indexOf('<div id="chargement-erreur"'), html.indexOf('</div>\n\t\t</div>\n\t</div>', html.indexOf('<div id="chargement-erreur"')));
    assert.match(boite, /<button id="chargement-envoyer" class="ch-bouton[^"]*">Envoyer le rapport<\/button>/);
    assert.match(boite, /<p id="chargement-envoi-etat" aria-live="polite"><\/p>/);
    const source = readFileSync(`${RACINE}/js/sim/Diagnostic.js`, 'utf8');
    assert.match(source, /getElementById\('chargement-envoyer'\)/);
    assert.match(source, /origine: 'erreur'/);
    assert.match(source, /displayedError\(document\)/);
});

test('Rapports vers issues (jeu) : messages au joueur en phrases simples (ce qui s\'est passé, rapport perdu ou non, quoi faire), demande de Milan du 15/12/2026', () => {
    const passagers = [ { etat: 'hors-ligne' }, { etat: 'verification', detail: 'code 600010' }, { etat: 'trop', motif: 'trop-de-rapports' },
        { etat: 'trop', motif: 'plafond-du-jour' }, { etat: 'indisponible', motif: 'http-503' }, { etat: 'en-file', garde: true } ];
    for (const r of passagers) {
        const gardé = relayMessage({ ...r, garde: true });
        assert.match(gardé, /^Votre rapport n'est pas encore parti : .*gardé sur cet appareil.*partira tout seul.*Rien à faire\.$/, gardé);
        assert.doesNotMatch(gardé, /relais|http-|HTTP|#\d|600010|Cloudflare|Turnstile|\(/, `pas de mot technique : ${gardé}`);
        const perdu = relayMessage({ ...r, garde: false }, { fichier: true });
        assert.match(perdu, /^Votre rapport n'est pas parti : .*n'a pas pu être gardé.*ne partira donc pas tout seul.*Téléchargements/, perdu);
        assert.doesNotMatch(perdu, /Rien à faire/, perdu);
    }
    assert.match(relayMessage({ etat: 'trop', motif: 'trop-de-rapports', garde: true }), /trop de rapports ont été envoyés d'affilée/);
    assert.match(relayMessage({ etat: 'trop', motif: 'plafond-du-jour', garde: true }), /trop de rapports aujourd'hui.*prochain lancement du jeu/);
    // Boîte d'erreur du chargement (pas de fichier) : réessayer avec le bouton, jamais « Téléchargements »
    for (const r of [ { etat: 'refuse', motif: 'jeton-refuse' }, { etat: 'echec', detail: 'x' }, { etat: 'hors-ligne', garde: false } ])
        assert.match(relayMessage(r), /réessayer avec le bouton « Envoyer le rapport »\.$/);
    assert.doesNotMatch(relayMessage({ etat: 'refuse', motif: 'jeton-refuse' }), /jeton-refuse/, 'motif technique au journal seulement');
    assert.doesNotMatch(relayMessage({ etat: 'echec', detail: 'TypeError: x is undefined' }), /TypeError/);
    assert.equal(relayMessage({ etat: 'envoye', issue: 3 }), 'Rapport envoyé, merci ! (n° 3)');
    assert.equal(relayQueueSentMessage({ etat: 'envoye', issue: 4 }),
        'Un rapport qui n\'avait pas pu partir plus tôt vient d\'être envoyé (n° 4). Rien à faire.');
    assert.equal(relayPendingText(0), '');
    assert.equal(relayPendingText(1), '1 rapport en attente d\'envoi');
    assert.equal(relayPendingText(3), '3 rapports en attente d\'envoi');
    const source = readFileSync(`${RACINE}/js/sim/Diagnostic.js`, 'utf8');
    assert.match(source, /onSent: \(result\) => \{\n {12}S\.weaponHud\.message\(relayQueueSentMessage\(result\)\);/);
    assert.match(readFileSync(`${RACINE}/index.html`, 'utf8'), /id="perf-rapport"[^>]*>Envoyer le rapport<\/button><span id="perf-attente"/);
});

// --- US-172 (décision de Milan du 21/12/2026) : envoyer d'abord, script Turnstile demandé à l'ouverture du panneau P,
// 2 nouveaux essais (2 s puis 5 s) et délai de 15 s, cause exacte au journal, message « pas encore parti », un seul
// rapport par session dans la file, file renvoyée au menu seulement ---

// Navigateur factice dont chaque balise <script> suit le scénario donné, dans l'ordre (dernier répété) : 'erreur'
// (onerror), 'muet' (aucune réponse), 'vide' (chargé sans window.turnstile), 'ok' (chargé), { apres: ms } (chargé après
// ms) ; widget : jeton aussitôt
function navigateurScripts(scenario) {
    const scripts = [];
    const win = {};
    const api = { render: (el, o) => { setTimeout(() => o.callback('jeton-ok')); return 'w'; }, remove() {} };
    const doc = {
        createElement: (tag) => ({ tag, style: {}, remove() { this.retire = true; } }),
        head: { append: (el) => {
            const cas = scenario[Math.min(scripts.length, scenario.length - 1)];
            scripts.push(el);
            const charge = () => { win.turnstile = api; el.onload?.(); };
            if (cas === 'erreur') setTimeout(() => el.onerror?.(new Event('error')));
            else if (cas === 'vide') setTimeout(() => el.onload?.());
            else if (cas === 'ok') setTimeout(charge);
            else if (cas?.apres) setTimeout(charge, cas.apres);
        } },
        body: { append: () => {} },
    };
    return { win, doc, scripts };
}

test('US-172 : script Turnstile coupé (onerror) -> 2 nouveaux essais à la même adresse, après 2 s puis 5 s (non relus), puis jeton', async () => {
    assert.deepEqual(LOAD_RETRY_DELAYS, [ 2000, 5000 ]);
    assert.equal(LOAD_TIMEOUT, 15_000);
    const attentes = [];
    const nav = navigateurScripts([ 'erreur', 'erreur', 'ok' ]);
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: 'k', wait: async (ms) => { attentes.push(ms); } });
    assert.equal(await turnstile.token(), 'jeton-ok');
    assert.deepEqual(attentes, [ 2000, 5000 ], 'attentes entre les essais');
    assert.equal(nav.scripts.length, 3);
    assert.ok(nav.scripts.every((s) => s.src === TURNSTILE_SCRIPT), 'même adresse exacte, sans paramètre anti-cache');
    assert.ok(nav.scripts[0].retire && nav.scripts[1].retire && !nav.scripts[2].retire, 'balises ratées retirées');
    // Trois échecs : erreur « chargement », cause onerror, 3 essais, durée relevée
    const coupe = navigateurScripts([ 'erreur' ]);
    const t = createTurnstile({ win: coupe.win, doc: coupe.doc, siteKey: 'k', wait: async () => {} });
    await assert.rejects(t.token(), (e) => e.code === 'chargement' && e.cause === 'onerror' && e.essaisScript === 3 && Number.isInteger(e.ms));
    assert.equal(coupe.scripts.length, 3, 'pas de 4e essai');
    // Script chargé sans turnstile : cause « sans-turnstile », pas de nouvel essai
    const vide = navigateurScripts([ 'vide' ]);
    await assert.rejects(createTurnstile({ win: vide.win, doc: vide.doc, siteKey: 'k', wait: async () => {} }).token(),
        (e) => e.code === 'chargement' && e.cause === 'sans-turnstile');
    assert.equal(vide.scripts.length, 1);
});

test('US-172 : script Turnstile sans réponse -> échec « delai » au bout du délai, sans nouvel essai ; le jeton suivant recommence ; script lent mais servi : jeton', async () => {
    const nav = navigateurScripts([ 'muet', 'ok' ]);
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: 'k', loadTimeoutMs: 40, wait: async () => {} });
    const t0 = Date.now();
    await assert.rejects(turnstile.token(), (e) => e.code === 'chargement' && e.cause === 'delai' && e.essaisScript === 1 && e.ms >= 30);
    assert.ok(Date.now() - t0 < 1000, 'délai tenu');
    assert.equal(nav.scripts.length, 1, 'délai : pas de nouvel essai dans le même envoi');
    assert.ok(nav.scripts[0].retire, 'balise sans réponse retirée');
    assert.equal(await turnstile.token(), 'jeton-ok', 'envoi suivant : nouvelle demande, servie');
    assert.equal(nav.scripts.length, 2);
    // Lent (servi avant le délai) : jeton
    const lent = navigateurScripts([ { apres: 60 } ]);
    assert.equal(await createTurnstile({ win: lent.win, doc: lent.doc, siteKey: 'k', loadTimeoutMs: 2000 }).token(), 'jeton-ok');
    assert.equal(lent.scripts.length, 1);
});

test('US-172 : script demandé une seule fois, promesse gardée (ouverture du panneau P puis envoi) ; échec oublié, redemandé ensuite', async () => {
    const nav = navigateurScripts([ { apres: 30 } ]);
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: 'k' });
    const avance = turnstile.load();          // (ouverture du panneau P)
    assert.equal(turnstile.load(), avance, 'même promesse');
    assert.equal(await turnstile.token(), 'jeton-ok', 'envoi pendant le chargement : attend la même demande');
    await avance;
    assert.equal(nav.scripts.length, 1, 'une seule demande');
    assert.equal(turnstile.requests, 1);
    const coupe = navigateurScripts([ 'erreur', 'erreur', 'erreur', 'ok' ]);
    const t = createTurnstile({ win: coupe.win, doc: coupe.doc, siteKey: 'k', wait: async () => {} });
    await assert.rejects(t.load());
    assert.equal(await t.token(), 'jeton-ok', 'promesse ratée oubliée : nouvelle demande à l\'envoi');
    assert.equal(coupe.scripts.length, 4);
});

test('US-172 : script demandé à l\'ouverture du panneau P hors chargement et hors vol, jamais quand l\'envoi n\'est pas permis ; file renvoyée au menu seulement', () => {
    const phases = [ 'chargement', 'menu', 'carte', 'aerodrome', 'hangar', 'depart', 'vol', 'rejeu', 'crash' ];
    assert.deepEqual(phases.filter((phase) => preloadAllowed({ relayEnabled: true, phase })), [ 'menu', 'carte', 'aerodrome', 'hangar' ]);
    assert.deepEqual(phases.filter((phase) => preloadAllowed({ relayEnabled: false, phase })), []);
    assert.deepEqual(phases.filter((phase) => flushAllowed({ relayEnabled: true, phase })), [ 'menu' ]);
    assert.deepEqual(phases.filter((phase) => flushAllowed({ relayEnabled: false, phase })), []);
    const source = readFileSync(`${RACINE}/js/sim/Diagnostic.js`, 'utf8');
    assert.match(source, /if \(shown && !perfShown && preloadAllowed\(\{ relayEnabled, phase: phaseNow\(\) \}\)\) \{\n {12}turnstile\.load\(\)/, 'à l\'ouverture du panneau P seulement');
    assert.equal((source.match(/turnstile\.load\(\)/g) ?? []).length, 1, 'aucune autre demande anticipée (ni au menu, ni au lancement)');
    assert.match(source, /const flushAtMenu = \(\) => \(flushAllowed\(\{ relayEnabled, phase: phaseNow\(\) \}\) \? flushRelay\(\) : Promise\.resolve\(0\)\);/);
    assert.equal((source.match(/(?<!function )flushRelay\(\)/g) ?? []).length, 2, 'flushRelay appelé seulement par flushAtMenu (et l\'API de test)');
});

test('US-172 : vérification ratée -> cause, durée, essai, contexte au journal et dans le rapport gardé ; renvoi : essai suivant ; jeton : durée dans le rapport envoyé', async () => {
    const store = stockage();
    const queue = new ReportQueue(store, { now: () => Date.UTC(2026, 11, 21, 9) });
    let horloge = 1000;
    const relais = relaisSimule([ 202 ]);
    const journal = [];
    const jetons = [ 'chargement', 'verification', 'ok' ];
    const sender = new RelaySender({ fetch: relais.fetch, queue, session: 's1', now: () => horloge,
        context: () => ({ phase: 'vol', enLigne: true, reseau: '4g', ecranAccueil: false, telechargement: true, telechargementMs: 210 }),
        onVerification: (r) => journal.push(verificationJournal(r)), onToken: (t) => journal.push(`jeton ${t.jetonMs} ms essai ${t.essai}`),
        token: async () => {
            const cas = jetons.shift();
            horloge += cas === 'ok' ? 1800 : 640;
            if (cas === 'chargement') throw Object.assign(new Error('x'), { code: 'chargement', cause: 'onerror', essaisScript: 3, ms: 640, detail: 'script Turnstile injoignable (onerror)' });
            if (cas === 'verification') throw Object.assign(new Error('x'), { code: 'verification', cause: 'sans-jeton', codes: [ '600010' ], ms: 640, detail: 'pas de jeton en 30 s ; codes 600010' });
            return 'jeton';
        } });
    const corps = relayBody(rapportComplet(), { origine: 'panneau-p', appareil: 'téléphone iOS' });
    const r = await sender.send(corps);
    assert.equal(r.etat, 'verification');
    assert.equal(r.garde, true);
    assert.deepEqual({ ...r.verification, le: 'x' }, { cause: 'onerror', ms: 640, essai: 1, essaisScript: 3, le: 'x', phase: 'vol', enLigne: true,
        reseau: '4g', ecranAccueil: false, telechargement: true, telechargementMs: 210 });
    assert.equal(journal[0], 'chargement onerror, 640 ms, essai 1, script ×3, étape vol, en ligne oui, réseau 4g, accueil non, '
        + 'téléchargement en cours (il y a 210 ms)');
    assert.ok(journal[0].length <= 160, 'tient dans un événement du journal (Journal.js : 160 caractères)');
    const garde = JSON.parse(queue.items()[0].body);
    assert.equal(garde.envoi.echecs.length, 1);
    assert.equal(garde.envoi.echecs[0].cause, 'onerror');
    // Renvoi de la file : 2e échec noté dans le même rapport (essai 2), puis 3e essai réussi : rapport envoyé avec tout
    assert.equal(await sender.flush(), 0);
    assert.equal(queue.size, 1);
    assert.deepEqual(JSON.parse(queue.items()[0].body).envoi.echecs.map((e) => [ e.cause, e.essai, e.codes?.[0] ]), [ [ 'onerror', 1, undefined ], [ 'sans-jeton', 2, '600010' ] ]);
    assert.match(journal[1], /^verification sans-jeton, 640 ms, essai 2, étape vol, .*, codes 600010$/);
    assert.equal(await sender.flush(), 1);
    assert.equal(queue.size, 0);
    const envoye = relais.appels[0].corps;
    assert.equal(envoye.envoi.jetonMs, 1800);
    assert.equal(envoye.envoi.essai, 3);
    assert.equal(envoye.envoi.echecs.length, 2);
    assert.equal(journal[2], 'jeton 1800 ms essai 3');
    // Le relais garde ces champs (schéma), rien d'autre
    const { rapport } = nettoyerRapport({ ...envoye, envoi: { ...envoye.envoi, ip: '203.0.113.7', echecs: [ { ...envoye.envoi.echecs[0], adresse: 'x' } ] } });
    assert.deepEqual(Object.keys(rapport.envoi).sort(), [ 'echecs', 'essai', 'jetonMs' ]);
    assert.equal(rapport.envoi.echecs[0].adresse, undefined);
    assert.equal(rapport.envoi.echecs[0].telechargementMs, 210);
});

test('US-172 : deux appuis ratés d\'une même session -> un seul rapport en file (le plus récent) ; file pleine : rapport retiré signalé au joueur', async () => {
    let maintenant = Date.UTC(2026, 11, 21, 9);
    const store = stockage();
    const queue = new ReportQueue(store, { now: () => maintenant });
    const rate = async () => { throw Object.assign(new Error('x'), { code: 'chargement', cause: 'onerror' }); };
    const session1 = new RelaySender({ fetch: relaisSimule([ 202 ]).fetch, queue, session: 'a', token: rate });
    const r1 = await session1.send('{"version":1089,"date":"18:51:26"}');
    maintenant += 9000;
    const r2 = await session1.send('{"version":1089,"date":"18:51:35"}');
    assert.ok(r1.garde && r2.garde);
    assert.equal(queue.size, 1, 'un seul rapport pour la session');
    assert.equal(JSON.parse(queue.items()[0].body).date, '18:51:35', 'le plus récent');
    assert.equal(r2.retire, 0, 'remplacé, pas retiré : rien à signaler');
    // Autre envoi pendant un envoi (keep) : même règle
    const kept = session1.keep('{"version":1089,"date":"18:51:40"}');
    assert.deepEqual(kept, { etat: 'en-file', garde: true, retire: 0 });
    assert.equal(queue.size, 1);
    // Sessions suivantes (lancements suivants) : un rapport chacune ; au-delà de QUEUE_MAX, le plus ancien retiré et signalé
    for (const s of [ 'b', 'c' ]) {
        maintenant += 1000;
        const r = await new RelaySender({ fetch: relaisSimule([ 202 ]).fetch, queue, session: s, token: rate }).send(`{"version":1090,"date":"${s}"}`);
        assert.equal(r.retire, 0);
    }
    assert.equal(queue.size, QUEUE_MAX);
    maintenant += 1000;
    const plein = await new RelaySender({ fetch: relaisSimule([ 202 ]).fetch, queue, session: 'd', token: rate }).send('{"version":1091,"date":"d"}');
    assert.equal(plein.retire, 1);
    assert.deepEqual(queue.items().map((x) => JSON.parse(x.body).date), [ 'b', 'c', 'd' ]);
    const texte = relayMessage(plein, { fichier: 'bouton' });
    assert.match(texte, /^Votre rapport n'est pas encore parti : la vérification anti-robot n'a pas abouti\. Il est gardé sur cet appareil/);
    assert.match(texte, /Pour lui faire de la place, le plus ancien des rapports en attente a été retiré : celui-là ne partira pas\.$/);
    assert.match(relayMessage({ ...plein, retire: 2 }), /les 2 plus anciens rapports en attente ont été retirés : ceux-là ne partiront pas\.$/);
    // Sans session (ancien comportement, tests) : chaque rapport gardé
    const libre = new ReportQueue(stockage());
    libre.add('{"version":1}');
    libre.add('{"version":2}');
    assert.equal(libre.size, 2);
});

test('US-172 : bouton du panneau P sans coche tant que le rapport n\'est pas parti ; fichier sur le bouton « Enregistrer le fichier » sur iOS', () => {
    assert.equal(relayButtonText({ etat: 'envoye', issue: 9 }), 'Rapport envoyé ✓ (n° 9)');
    for (const r of [ { etat: 'verification', garde: true }, { etat: 'hors-ligne', garde: true }, { etat: 'en-file', garde: true } ])
        assert.equal(relayButtonText(r), 'Rapport pas encore parti (gardé)');
    for (const r of [ { etat: 'refuse' }, { etat: 'verification', garde: false }, { etat: 'echec' } ]) assert.equal(relayButtonText(r), 'Rapport non envoyé');
    assert.match(relayMessage({ etat: 'refuse', motif: 'x' }, { fichier: 'bouton' }), /avec le bouton « Enregistrer le fichier » et l'envoyer vous-même aux développeurs\.$/);
    const html = readFileSync(`${RACINE}/index.html`, 'utf8');
    assert.match(html, /<button type="button" id="perf-fichier" hidden[^>]*>Enregistrer le fichier<\/button>/);
    const source = readFileSync(`${RACINE}/js/sim/Diagnostic.js`, 'utf8');
    assert.match(source, /if \(fileButton\) fileButton\.hidden = !fileByButton;/);
    assert.match(source, /button\.disabled = true;\n {8}if \(fileButton\) fileButton\.disabled = true;\n {8}sendToRelay\(/, 'pas de fichier pendant un envoi');
});

test('US-172 : corps du rapport sous MAX_BODY_BYTES - ENVOI_RESERVE, champ « envoi » toujours ajoutable (5 échecs au plus)', () => {
    const gros = rapportComplet({ journal: 'é'.repeat(40_000), aCoups: Array.from({ length: 200 }, (_, i) => ({ at: i, image: 300, parts: [ 'x'.repeat(120) ] })) });
    const corps = relayBody(gros, { origine: 'panneau-p' });
    assert.ok(octets(corps) <= MAX_BODY_BYTES - ENVOI_RESERVE, `${octets(corps)} octets`);
    let avec = corps;
    const echec = { cause: 'onerror', ms: 812, essai: 1, essaisScript: 3, codes: [ '600010' ], le: '2026-12-21T09:00:00.000Z', phase: 'aerodrome',
        enLigne: true, reseau: 'slow-2g', ecranAccueil: true, telechargement: true, telechargementMs: 123456 };
    for (let i = 0; i < 8; i++) avec = withFailure(avec, { ...echec, essai: i + 1 });
    avec = withEnvoi(avec, (e) => ({ ...e, jetonMs: 123456, essai: 9 }));
    const envoi = JSON.parse(avec).envoi;
    assert.equal(envoi.echecs.length, ENVOI_ECHECS_MAX);
    assert.deepEqual(envoi.echecs.map((e) => e.essai), [ 4, 5, 6, 7, 8 ], 'les plus récents');
    assert.equal(envoi.jetonMs, 123456);
    assert.ok(octets(avec) <= MAX_BODY_BYTES, `${octets(avec)} octets`);
    assert.equal(envoiFailures(avec).length, 5);
    assert.equal(withFailure('pas du json', echec), 'pas du json', 'corps illisible : tel quel');
});

// --- US-172, tableau Cloudflare du 20/12/2026 (heures UTC) : à 19:01, échec « pas de jeton en 30 s » puis défi résolu
// plus tard ; à 20 h, 1 défi résolu, 0 siteverify, 0 requête au relais (vol 20:04-20:10). Cause dans le code : le jeton
// arrivé après le délai de 30 s était jeté (finish déjà appelé, widget retiré) ; le rapport attendait dans la file le
// prochain lancement. Rejoué ici avec le vrai Turnstile.js (navigateur factice) et le vrai RelaySender ---
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

test('US-172 : jeton arrivé après le délai -> donné à onLate (widget gardé LATE_TOKEN_MS), sinon jeté comme avant ; fenêtre passée : widget retiré', async () => {
    assert.equal(LATE_TOKEN_MS, 120_000);
    // Défi résolu 80 ms après la demande, délai 30 ms : échec « sans-jeton », puis jeton tardif donné à onLate
    const lent = navigateurFactice({ widget: (opts) => setTimeout(() => opts.callback('jeton-tardif'), 80) });
    const tardifs = [];
    const t = createTurnstile({ win: lent.win, doc: lent.doc, siteKey: 'k', timeoutMs: 30, lateMs: 1000 });
    await assert.rejects(t.token({ onLate: (jeton) => tardifs.push(jeton) }), (e) => e.code === 'verification' && e.cause === 'sans-jeton');
    assert.deepEqual(lent.retires, [], 'widget gardé après le délai');
    await attendre(120);
    assert.deepEqual(tardifs, [ 'jeton-tardif' ], 'jeton tardif rendu');
    assert.deepEqual(lent.retires, [ 'w1' ], 'widget retiré au jeton');
    // Sans onLate (renvoi de la file) : comportement d'avant, widget retiré au délai, jeton tardif ignoré
    const sans = navigateurFactice({ widget: (opts) => setTimeout(() => opts.callback('jeton-tardif'), 80) });
    await assert.rejects(createTurnstile({ win: sans.win, doc: sans.doc, siteKey: 'k', timeoutMs: 30 }).token(), (e) => e.cause === 'sans-jeton');
    assert.deepEqual(sans.retires, [ 'w1' ]);
    // Fenêtre passée : widget retiré, jeton encore plus tardif ignoré
    const tropTard = navigateurFactice({ widget: (opts) => setTimeout(() => opts.callback('jeton-trop-tard'), 150) });
    const vus = [];
    await assert.rejects(createTurnstile({ win: tropTard.win, doc: tropTard.doc, siteKey: 'k', timeoutMs: 30, lateMs: 50 }).token({ onLate: (j) => vus.push(j) }));
    await attendre(200);
    assert.deepEqual(tropTard.retires, [ 'w1' ], 'retiré à la fin de la fenêtre');
    assert.deepEqual(vus, []);
    // Erreur du widget pendant la fenêtre : retiré, rien rendu
    const erreur = navigateurFactice({ widget: (opts) => setTimeout(() => { opts['error-callback']('600010'); opts['error-callback']('600010'); }, 60) });
    const rien = [];
    await assert.rejects(createTurnstile({ win: erreur.win, doc: erreur.doc, siteKey: 'k', timeoutMs: 30, lateMs: 1000 }).token({ onLate: (j) => rien.push(j) }));
    await attendre(100);
    assert.deepEqual(erreur.retires, [ 'w1' ]);
    assert.deepEqual(rien, []);
});

test('US-172 : rejeu du 20/12 20 h (défi résolu après 30 s, en vol) -> le rapport gardé part avec le jeton tardif, une seule fois, sans attendre le menu', async () => {
    const store = stockage();
    const queue = new ReportQueue(store, { now: () => Date.UTC(2026, 11, 20, 20, 5) });
    const relais = relaisSimule([ 202 ]);
    const nav = navigateurFactice({ widget: (opts) => setTimeout(() => opts.callback('jeton-tardif'), 80) });
    const turnstile = createTurnstile({ win: nav.win, doc: nav.doc, siteKey: 'k', timeoutMs: 30, lateMs: 1000 });
    const partis = [];
    const journal = [];
    const sender = new RelaySender({ fetch: relais.fetch, queue, session: 's1', token: (o) => turnstile.token(o), context: () => ({ phase: 'vol' }),
        onSent: (r) => partis.push(r), onToken: (t) => journal.push(t) });
    const r = await sender.send(relayBody(rapportComplet(), { origine: 'panneau-p', appareil: 'téléphone iOS' }), { conteneur: null });
    assert.equal(r.etat, 'verification');
    assert.equal(r.verification.cause, 'sans-jeton');
    assert.equal(r.garde, true, 'gardé dans la file (joueur prévenu : pas encore parti)');
    assert.equal(relais.appels.length, 0);
    await attendre(150);
    assert.equal(relais.appels.length, 1, 'un POST avec le jeton tardif (avant : aucun, défi résolu sans siteverify)');
    assert.equal(relais.appels[0].init.headers['X-Turnstile-Jeton'], 'jeton-tardif');
    const envoi = relais.appels[0].corps.envoi;
    assert.equal(envoi.essai, 1, 'même essai que l\'échec noté');
    assert.deepEqual(envoi.echecs.map((e) => [ e.cause, e.essai, e.phase ]), [ [ 'sans-jeton', 1, 'vol' ] ]);
    assert.ok(envoi.jetonMs >= 0);
    assert.equal(queue.size, 0, 'retiré de la file');
    assert.equal(partis.length, 1);
    assert.equal(partis[0].tardif, true);
    assert.equal(journal.at(-1).tardif, true);
    assert.equal(await sender.flush(), 0, 'rien à renvoyer au menu');
    assert.equal(relais.appels.length, 1, 'jamais deux fois');
});

test('US-172 : jeton tardif -> rien pendant un renvoi de la file (il partira avec son jeton) ; rendu avant la mise en file : envoyé après ; relais en panne : reste en file', async () => {
    // Jeton tardif rendu dans la même tâche que l'échec (avant que send() ait gardé le rapport) : envoyé une fois gardé
    {
        const queue = new ReportQueue(stockage(), { now: () => Date.UTC(2026, 11, 20, 20, 5) });
        const relais = relaisSimule([ 202 ]);
        const sender = new RelaySender({ fetch: relais.fetch, queue, session: 's1', token: async (o) => {
            queueMicrotask(() => o.onLate('jeton-tot'));
            throw Object.assign(new Error('x'), { code: 'verification', cause: 'sans-jeton', ms: 30_000 });
        } });
        const r = await sender.send(relayBody(rapportComplet(), { origine: 'panneau-p' }));
        assert.equal(r.garde, true);
        await attendre(20);
        assert.equal(relais.appels.length, 1);
        assert.equal(relais.appels[0].init.headers['X-Turnstile-Jeton'], 'jeton-tot');
        assert.equal(queue.size, 0);
    }
    // Renvoi de la file en cours au moment du jeton tardif : pas de second POST du même rapport
    {
        const queue = new ReportQueue(stockage(), { now: () => Date.UTC(2026, 11, 20, 20, 5) });
        const relais = relaisSimule([ 202 ]);
        let tardif;
        const sender = new RelaySender({ fetch: relais.fetch, queue, session: 's1', token: async (o) => {
            tardif = o.onLate;
            throw Object.assign(new Error('x'), { code: 'verification', cause: 'sans-jeton', ms: 30_000 });
        } });
        await sender.send(relayBody(rapportComplet(), { origine: 'panneau-p' }));
        sender.flushing = true;   // (renvoi de la file en cours)
        tardif('jeton-tardif');
        await attendre(20);
        assert.equal(relais.appels.length, 0);
        assert.equal(queue.size, 1, 'gardé pour le renvoi');
    }
    // Relais indisponible au moment du jeton tardif : rapport gardé dans la file
    {
        const queue = new ReportQueue(stockage(), { now: () => Date.UTC(2026, 11, 20, 20, 5) });
        const relais = relaisSimule([ 502 ]);
        let tardif;
        const sender = new RelaySender({ fetch: relais.fetch, queue, session: 's1', token: async (o) => {
            tardif = o.onLate;
            throw Object.assign(new Error('x'), { code: 'verification', cause: 'sans-jeton', ms: 30_000 });
        } });
        await sender.send(relayBody(rapportComplet(), { origine: 'panneau-p' }));
        tardif('jeton-tardif');
        await attendre(20);
        assert.equal(relais.appels.length, 1);
        assert.equal(queue.size, 1);
        assert.equal(sender.flushing, false);
    }
});

test('US-172 : POST sans réponse avec un jeton en main (requête annulée, délai) -> nom de l\'erreur et durée au journal, rapport gardé', async () => {
    const queue = new ReportQueue(stockage(), { now: () => Date.UTC(2026, 11, 20, 20, 5) });
    const echecs = [];
    const sender = new RelaySender({ queue, session: 's1', token: async () => 'jeton', onPostFailure: (p) => echecs.push(p),
        fetch: async () => { throw new TypeError('cancelled'); } });
    const r = await sender.send(relayBody(rapportComplet(), { origine: 'panneau-p' }));
    assert.equal(r.etat, 'hors-ligne');
    assert.equal(r.garde, true);
    assert.equal(echecs.length, 1);
    assert.equal(echecs[0].erreur, 'TypeError');
    assert.ok(Number.isInteger(echecs[0].ms));
    const source = readFileSync(`${RACINE}/js/sim/Diagnostic.js`, 'utf8');
    assert.match(source, /onPostFailure: \(\{ erreur, ms, tardif \}\) => \{/, 'branché au journal (événement rapport-post)');
    assert.match(source, /S\.journal\.event\('rapport-post'/);
});
