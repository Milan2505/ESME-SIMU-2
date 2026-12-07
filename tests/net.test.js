// Téléchargements du jeu (js/Net.js) et relance des lots de l'écran de chargement (js/Loading.js), chargement robuste du
// 02/12/2026 : essais à délai croissant, reprise à l'octet près (Range / If-Range), essai abandonné seulement sans octet
// reçu (pas de délai total), file d'attente plafonnée, empreinte du contenu dans l'adresse, journal de chaque échec
// (adresse, code HTTP, durée, essais, version) ; lot relancé seul LOT_ATTEMPTS fois avant « Réessayer ».
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

let Net, Loading;
before(async () => {
    globalThis.location ??= { href: 'https://exemple.github.io/ESME-SIMU-2/index.html', origin: 'https://exemple.github.io' };
    globalThis.document ??= { baseURI: 'https://exemple.github.io/ESME-SIMU-2/index.html' };
    Net = await import('../js/Net.js');
    Net.RULES.delays = [5, 10];
    Loading = await import('../js/Loading.js');
});
const BASE = 'https://exemple.github.io/ESME-SIMU-2/';

// Corps de réponse : morceaux, puis fin ou erreur (coupure), ou arrêt sans plus rien envoyer (blocage)
function body(chunks, { cut = false, hang = false } = {}) {
    return new ReadableStream({
        async pull(controller) {
            if (chunks.length) return controller.enqueue(chunks.shift());
            if (cut) return controller.error(new TypeError('network error'));
            if (hang) return new Promise(() => {});
            controller.close();
        },
    });
}
const bytes = (text) => new TextEncoder().encode(text);
const ok = (text, extra = {}) => new Response(body([bytes(text)]), { status: 200, headers: { 'content-length': String(text.length), etag: '"e1"', ...extra } });

test('adresses : fichiers de asset/ et data/ gérés, empreinte du contenu ajoutée (?h=)', async () => {
    const { ASSET_HASHES } = await import('../js/AssetHashes.js');
    const [path, hash] = Object.entries(ASSET_HASHES)[0];
    assert.equal(Net.managedPath(BASE + path), path);
    assert.equal(Net.managedPath(`${BASE}js/Version.js`), null);
    assert.equal(Net.managedPath('https://cdn.jsdelivr.net/npm/x/asset/a.glb'), null);
    assert.equal(new URL(Net.versionedUrl(BASE + path)).searchParams.get('h'), hash);
    assert.equal(Net.versionedUrl(`${BASE}asset/inconnu.png`), `${BASE}asset/inconnu.png`);
});

test('erreur 503 puis coupure réseau : réussi au 3e essai, sans erreur pour l\'appelant', async () => {
    const calls = [];
    const original = async (url) => {
        calls.push(url);
        if (calls.length === 1) return new Response('occupé', { status: 503 });
        if (calls.length === 2) throw new TypeError('Failed to fetch');
        return ok('contenu');
    };
    const response = await Net._fetchManaged(original, `${BASE}asset/a.glb`, 'asset/a.glb');
    assert.equal(await response.text(), 'contenu');
    assert.equal(calls.length, 3);
});

test('coupure en cours de transfert : reprise à l\'octet près (Range, If-Range), fichier entier rendu', async () => {
    const seen = [];
    const original = async (url, init) => {
        const range = init.headers.get('range');
        seen.push({ range, ifRange: init.headers.get('if-range') });
        if (!range) return new Response(body([bytes('ABCDEF')], { cut: true }), { status: 200, headers: { 'content-length': '10', etag: '"v1"' } });
        assert.equal(range, 'bytes=6-');
        return new Response(body([bytes('GHIJ')]), { status: 206, headers: { 'content-range': 'bytes 6-9/10', 'content-length': '4', etag: '"v1"' } });
    };
    const response = await Net._fetchManaged(original, `${BASE}asset/b.glb`, 'asset/b.glb');
    assert.equal(await response.text(), 'ABCDEFGHIJ');
    assert.deepEqual(seen, [{ range: null, ifRange: null }, { range: 'bytes=6-', ifRange: '"v1"' }]);
    // Fichier changé entre-temps (le serveur renvoie tout le fichier, 200) : pas de mélange
    let n = 0;
    const changed = async () => (++n === 1
        ? new Response(body([bytes('vieux')], { cut: true }), { status: 200, headers: { 'content-length': '9', etag: '"a"' } })
        : ok('nouveau!!'));
    assert.equal(await (await Net._fetchManaged(changed, `${BASE}asset/c.glb`, 'asset/c.glb')).text(), 'nouveau!!');
});

test('plus aucun octet : essai abandonné après le délai de blocage, puis réussi ; pas de délai total', async () => {
    const saved = Net.RULES.stallMs;
    Net.RULES.stallMs = 60;
    try {
        let n = 0;
        const original = async (url, init) => {
            n++;
            if (n === 1) return new Response(body([bytes('début')], { hang: true }), { status: 200, headers: { 'content-length': '20' } });
            // (fichier lent mais qui avance : un morceau toutes les 40 ms, bien plus long au total que le délai de blocage)
            const parts = Array.from({ length: 8 }, () => bytes('x'));
            return new Response(new ReadableStream({
                async pull(controller) {
                    if (init.signal.aborted) return;
                    await new Promise((r) => setTimeout(r, 40));
                    if (parts.length) controller.enqueue(parts.shift());
                    else controller.close();
                },
            }), { status: 200, headers: { 'content-length': '8' } });
        };
        const response = await Net._fetchManaged(original, `${BASE}asset/d.glb`, 'asset/d.glb');
        assert.equal(await response.text(), 'xxxxxxxx');
        assert.equal(n, 2);
    } finally {
        Net.RULES.stallMs = saved;
    }
});

test('3 essais ratés : échec avec adresse, code et essais ; journal (adresse, code, durée, essais, version)', async () => {
    const events = [];
    Net._state.onEvent = (type, detail) => events.push({ type, detail });
    const { VERSION } = await import('../js/Version.js');
    let n = 0;
    const original = async () => { n++; return new Response('x', { status: 502 }); };
    await assert.rejects(Net._fetchManaged(original, `${BASE}asset/e.glb`, 'asset/e.glb'), (error) => {
        assert.equal(error.url, 'asset/e.glb');
        assert.equal(error.status, 502);
        assert.equal(error.attempts, 3);
        return true;
    });
    assert.equal(n, 3);
    const final = events.find((e) => e.type === 'reseau-echec').detail;
    assert.deepEqual(Object.keys(final).sort(), ['attempts', 'background', 'message', 'ms', 'status', 'url', 'version']);
    assert.equal(final.version, VERSION);
    assert.equal(events.filter((e) => e.type === 'reseau-essai').length, 2);
    // Erreur définitive (403) : pas de nouvel essai
    n = 0;
    await assert.rejects(Net._fetchManaged(async () => { n++; return new Response('x', { status: 403 }); }, `${BASE}asset/f.glb`, 'asset/f.glb'));
    assert.equal(n, 1);
    Net._state.onEvent = null;
});

test('file d\'attente : jamais plus de RULES.concurrency téléchargements à la fois', async () => {
    let active = 0, peak = 0;
    const original = async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        return ok('z');
    };
    await Promise.all(Array.from({ length: 12 }, (_, i) => Net._fetchManaged(original, `${BASE}asset/q${i}.png`, `asset/q${i}.png`).then((r) => r.text())));
    assert.equal(peak, Net.RULES.concurrency);
});

test('lot : relancé seul jusqu\'à LOT_ATTEMPTS essais avant d\'être en échec (« Réessayer »)', async () => {
    Loading.LOT_DELAYS.splice(0, Loading.LOT_DELAYS.length, 5, 10);
    // Réussi au 3e essai : jamais en échec à l'écran
    let n = 0;
    const work = () => (++n < 3 ? Promise.reject(Object.assign(new Error('x'), { url: 'asset/g.glb', status: 503, attempts: 3 })) : Promise.resolve('ok'));
    const promise = Loading.track('avion', 'g.glb', work);
    promise.catch(() => {});
    const item = promise.item;
    const states = [];
    for (let i = 0; i < 40 && item.state !== 'done'; i++) {
        states.push(item.state);
        await new Promise((r) => setTimeout(r, 5));
    }
    assert.equal(item.state, 'done');
    assert.equal(n, 3);
    assert.ok(!states.includes('failed'), 'jamais en échec avant le dernier essai');
    // Toujours en échec : en échec après LOT_ATTEMPTS essais, message qui nomme le fichier
    let m = 0;
    const always = () => { m++; return Promise.reject(Object.assign(new Error('x'), { url: 'asset/h.glb', status: 404, attempts: 3 })); };
    const failing = Loading.track('avion', 'h.glb', always);
    failing.catch(() => {});
    for (let i = 0; i < 40 && failing.item.state !== 'failed'; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(failing.item.state, 'failed');
    assert.equal(m, Loading.LOT_ATTEMPTS);
    assert.equal(Loading.describeError(failing.item.error), 'asset/h.glb (HTTP 404, 3 essais)');
});

// Corps encodé (rapport iPhone v587, 03/12/2026) : GitHub Pages sert batiments.bin (déjà en zlib, incompressible) en
// gzip ; le navigateur rend le corps décodé (1 815 969 octets) mais Content-Length est la taille compressée (plus grande)
const BATIMENTS = 'data/provence/sol/batiments.bin';
async function realFile(path) {
    const { readFileSync } = await import('node:fs');
    return new Uint8Array(readFileSync(new URL(`../${path}`, import.meta.url)));
}
async function gzipped(content) {
    const { gzipSync } = await import('node:zlib');
    return gzipSync(content).length;
}
// Réponse telle que le navigateur la rend : corps décodé, en-têtes du serveur (taille compressée)
function decodedResponse(content, encodedLength, extra = {}) {
    const parts = [];
    for (let i = 0; i < content.length; i += 65536) parts.push(content.slice(i, i + 65536));
    return new Response(body(parts), { status: 200, headers: { 'content-length': String(encodedLength), 'content-encoding': 'gzip', etag: '"g1"', ...extra } });
}

test('corps gzip d\'un fichier incompressible : accepté (empreinte juste), pas de « réponse incomplète »', async () => {
    const content = await realFile(BATIMENTS);
    const encodedLength = await gzipped(content);
    assert.ok(encodedLength > content.length, 'fichier incompressible : gzip le grossit');
    let calls = 0;
    const original = async () => { calls++; return decodedResponse(content, encodedLength); };
    const before = Net.summary().hashed;
    const response = await Net._fetchManaged(original, BASE + BATIMENTS, BATIMENTS);
    const out = new Uint8Array(await response.arrayBuffer());
    assert.equal(calls, 1);
    assert.equal(out.length, content.length);
    assert.deepEqual(out, content);
    assert.equal(response.headers.get('content-length'), String(content.length));
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(Net.summary().hashed, before + 1);
    // Même chose quand l'en-tête Content-Encoding est invisible (service worker, cache) : l'empreinte tranche
    const hidden = async () => new Response(body([content.slice()]), { status: 200, headers: { 'content-length': String(encodedLength) } });
    assert.equal((await (await Net._fetchManaged(hidden, BASE + BATIMENTS, BATIMENTS)).arrayBuffer()).byteLength, content.length);
});

test('corps non encodé coupé avant la fin : toujours « réponse incomplète », puis réessayé', async () => {
    let n = 0;
    const original = async () => (++n === 1
        ? new Response(body([bytes('ABC')]), { status: 200, headers: { 'content-length': '10' } })
        : ok('ABCDEFGHIJ'));
    const response = await Net._fetchManaged(original, `${BASE}asset/coupe.glb`, 'asset/coupe.glb');
    assert.equal(await response.text(), 'ABCDEFGHIJ');
    assert.equal(n, 2);
    assert.match(Net.summary().attemptsFailed.at(-1).message, /réponse incomplète \(3 \/ 10 octets\)/);
});

test('corps encodé à l\'empreinte fausse : rejeté, redemandé en entier sans Range, puis accepté', async () => {
    const content = await realFile(BATIMENTS);
    const encodedLength = await gzipped(content);
    const damaged = content.slice();
    damaged[1000] ^= 0xff;
    const seen = [];
    const original = async (url, init) => {
        seen.push(init.headers.get('range'));
        return decodedResponse(seen.length === 1 ? damaged : content, encodedLength);
    };
    const response = await Net._fetchManaged(original, BASE + BATIMENTS, BATIMENTS);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), content);
    assert.deepEqual(seen, [null, null]);
    const failed = Net.summary().attemptsFailed.at(-1);
    assert.equal(failed.status, -2);
    assert.match(failed.message, /empreinte .* au lieu de 34f27d56a0/);
});

test('corps encodé coupé en cours de transfert : jamais de Range (décalages des octets décodés), fichier entier', async () => {
    const content = await realFile(BATIMENTS);
    const encodedLength = await gzipped(content);
    const seen = [];
    const original = async (url, init) => {
        seen.push(init.headers.get('range'));
        if (seen.length === 1) {
            return new Response(body([content.slice(0, 500000)], { cut: true }), { status: 200, headers: { 'content-length': String(encodedLength), 'content-encoding': 'gzip', etag: '"g1"' } });
        }
        return decodedResponse(content, encodedLength);
    };
    const response = await Net._fetchManaged(original, BASE + BATIMENTS, BATIMENTS);
    assert.equal((await response.arrayBuffer()).byteLength, content.length);
    assert.deepEqual(seen, [null, null]);
});

test('mise en ligne pendant la partie : même empreinte différente deux fois, fichier plus récent accepté et noté', async () => {
    const newer = bytes('contenu publié après le chargement de la page');
    const events = [];
    const saved = Net._state.onEvent;
    Net._state.onEvent = (type, detail) => events.push({ type, detail });
    let n = 0;
    const original = async () => { n++; return decodedResponse(newer, newer.length + 20); };
    const response = await Net._fetchManaged(original, BASE + BATIMENTS, BATIMENTS);
    assert.equal(await response.text(), 'contenu publié après le chargement de la page');
    assert.equal(n, 2);
    assert.ok(Net.summary().newer >= 1);
    assert.ok(events.some((e) => e.type === 'reseau-version' && e.detail.url === BATIMENTS && e.detail.attendue === '34f27d56a0'));
    Net._state.onEvent = saved;
});
