// Multijoueur sur un relais local (tests/e2e/relais-local.js, ?relais= en mode test) : un faux joueur malveillant ne
// perturbe pas les autres (audit du 01/12/2026 : sur les relais publics, n'importe qui publie sur le sujet d'une partie).
// Le simulateur rejoint la partie d'un créateur honnête (client mqtt du test), en vol ; le malveillant envoie positions
// énormes, faux créateur (fermeture, autre carte), 300 identifiants inventés, une pluie de missiles, des messages trop
// gros ou illisibles, des radios vides. Attendu : page jamais rechargée ni figée, toujours dans la partie, au plus 16
// avions, l'avion du créateur toujours suivi, aucune erreur.
import { test, expect } from '@playwright/test';
import mqtt from 'mqtt';
import { startRelay } from './relais-local.js';
import { waitPhase, waitStarted, waitSimSeconds } from './sim-time.js';

const CODE = 'ESMETS';
const HOST = 'honnete001', BAD = 'mechant001';
const topic = (id) => `esme-fs/v2/${CODE}/${id}`;

test('un joueur malveillant ne recharge, ne ferme ni ne fige la page des autres', async ({ page }) => {
    const relay = await startRelay();
    const client = mqtt.connect(relay.url);
    await new Promise((done) => client.on('connect', done));
    let seq = 1, x = 0;
    const hostState = () => ({ n: seq++, name: 'Créateur', p: [x, 600, 0], q: [0, 0, 0, 1], v: [50, 0, 0], o: 1, cr: 'campagne', t: 0.7 });
    // Créateur honnête : répond aux « bonjour » et publie son état (il avance de 50 m/s)
    client.subscribe(`esme-fs/v2/${CODE}/+`);
    client.on('message', (t, payload) => {
        if (t.endsWith(`/${HOST}`) || t.endsWith(`/${BAD}`)) return;
        try { if (JSON.parse(payload.toString()).hello) client.publish(topic(HOST), JSON.stringify(hostState())); } catch { /* */ }
    });
    const beat = setInterval(() => { x += 25; client.publish(topic(HOST), JSON.stringify(hostState())); }, 500);
    try {
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.route('**/*', (route) => (new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort()));
        await page.goto(`/?test=1&relais=${encodeURIComponent(relay.url)}`);
        await waitStarted(page);
        await page.click('#mp-vol-libre');
        await page.click('#carte-liste button[data-carte="campagne"]');
        await page.click('#carte-continuer');
        await waitPhase(page, 'aerodrome');
        await page.click('#aerodrome-liste button');
        await waitPhase(page, 'hangar');
        await page.click('#hangar-partir');
        await waitPhase(page, 'depart');
        await page.click('#depart-liste button');
        await waitPhase(page, 'vol');
        // Rejoindre la partie du créateur ; repère posé dans la page (perdu si elle se recharge)
        await page.evaluate((code) => { window.__pasRechargee = true; window.esmeDebug.multiplayer.join(code, 'Alice'); }, CODE);
        await expect.poll(() => page.evaluate(() => window.esmeDebug.multiplayer._joined), { timeout: 60_000 }).toBe(true);
        await expect.poll(() => page.evaluate((id) => window.esmeDebug.remotePlayers.planes.has(id), HOST), { timeout: 60_000 }).toBe(true);

        // Le malveillant
        const bad = (data, id = BAD) => client.publish(topic(id), typeof data === 'string' ? data : JSON.stringify(data));
        let n = 1;
        bad({ n: n++, name: 'Méchant', p: [1.7e308, 0, 0], q: [0, 0, 0, 1], v: [1.7e308, 0, 0] });
        bad({ n: n++, name: 'Méchant', p: [100, 600, 0], q: [0, 0, 0, 1], v: [0, 0, 0], o: 1, cr: 'mer' });
        bad({ n: n++, close: true });
        bad('{pas du json');
        bad(JSON.stringify({ n: n++, name: 'x'.repeat(20000), p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] }));
        for (const s of ['', '   ', '....']) bad({ n: n++, atc: { f: 'tower', w: 'atc', t: 'x', s, l: 'fr' } });
        // Coups au but inventés (lot 10, HitCheck.js) : sans géométrie, d'un tireur au parking à 20 km, de missile jamais tiré
        const me = await page.evaluate(() => window.esmeDebug.multiplayer.id);
        bad({ n: n++, sent: 1000, name: 'Méchant', a: 'f15', f: 1, p: [20000, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] });
        for (let i = 0; i < 20; i++) {
            bad({ n: n++, sent: 1000 + i, hit: { to: me, z: ['c', 'c', 'c'] } });
            bad({ n: n++, sent: 1000 + i, hit: { to: me, z: ['c'], k: 'g', t: 0, p: [0, 600, 0], v: [0, 0, 0], q: [0, 0, 0, 1] } });
            bad({ n: n++, sent: 1000 + i, hit: { to: me, z: ['c'], k: 'a' } });
        }
        for (let i = 0; i < 300; i++) bad({ n: 1, name: `Faux ${i}`, p: [i * 10, 500, 0], q: [0, 0, 0, 1], v: [0, 0, 0] }, `faux${String(i).padStart(6, '0')}`);
        for (let i = 0; i < 400; i++) {
            bad({ n: n++, missile: { p: [0, 600, 0], v: [0, 0, 300], t: [0, 0, 3000] } });
            bad({ n: n++, aam: { p: [0, 600, 0], v: [0, 0, 600], t: 'abcdefgh12', i: `m${i}` } });
        }
        await waitSimSeconds(page, 8);

        const after = await page.evaluate((host) => {
            const m = window.esmeDebug.multiplayer, r = window.esmeDebug.remotePlayers;
            const plane = r.planes.get(host);
            return {
                kept: window.__pasRechargee === true, code: m.code, phase: window.__sim.phase,
                players: m.players.size, planes: r.planes.size,
                badOwner: m.players.get('mechant001')?.owner ?? null,
                suspect: m.suspects.get('mechant001')?.count ?? 0,
                hostX: plane?.group.position.x ?? null,
                finite: [...r.planes.values()].every((p) => Number.isFinite(p.group.position.x + p.group.position.y + p.group.position.z)),
                errors: (window.__sim.errors ?? []).map((e) => `${e.partie} : ${e.message} (${e.fois} fois) < ${e.pile}`),
            };
        }, HOST);
        expect(after.kept, 'page jamais rechargée').toBe(true);
        expect(after.code, 'toujours dans la partie').toBe(CODE);
        expect(after.phase, 'toujours en vol').toBe('vol');
        expect(after.players, 'au plus 16 joueurs').toBeLessThanOrEqual(16);
        expect(after.planes, 'au plus 16 avions').toBeLessThanOrEqual(16);
        expect(after.badOwner, 'le malveillant n\'est pas le créateur').not.toBe(true);
        expect(after.finite, 'positions finies').toBe(true);
        expect(after.suspect, 'coups inventés refusés et comptés').toBe(60);
        // L'avion du créateur est toujours suivi : il avance
        const before = after.hostX;
        await waitSimSeconds(page, 4);
        const later = await page.evaluate((host) => window.esmeDebug.remotePlayers.planes.get(host)?.group.position.x ?? null, HOST);
        expect(later - before, 'avion du créateur toujours suivi').toBeGreaterThan(20);
        expect(after.errors, 'erreurs du jeu').toEqual([]);
        expect(errors).toEqual([]);
    } finally {
        clearInterval(beat);
        client.end(true);
        await relay.close();
    }
});
