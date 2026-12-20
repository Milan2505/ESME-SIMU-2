// Avions des autres joueurs fluides à travers un réseau dégradé (lot 10, js/SnapshotBuffer.js, 03/12/2026). Relais local
// (tests/e2e/relais-local.js) avec latence 80 ms, gigue de 0 à 120 ms (messages désordonnés) et 5 % de pertes. Un pilote
// simulé vole un cercle à 300 m/s (F-15) (rayon 1 500 m, 600 m de haut) et envoie son état toutes les 0,15 s, comme le jeu
// (instant d'envoi `sent` compris, horloge à lui, décalée de celle de l'observateur). Il tourne DANS LA PAGE, dans un
// worker (son propre client mqtt, sa minuterie sur un fil à lui), comme un autre joueur sur un autre poste : avant, client mqtt du processus de test, dont la minuterie
// prenait du retard quand trois simulateurs tournaient à côté (7 à 16 % d'images prédites, limite relevée à 30 %).
// Dans la page, chaque mise à jour des avions distants est relevée (position montrée). Attendu, sur 12 s : l'avion montré
// reste sur le cercle (écart au rayon), avance d'image en image sans recul ni bond (pas angulaire d'une image comparé à la
// vitesse du cercle), peu de prédiction après le dernier état (un message perdu, 0,3 s sans état, dépasse le retard de
// 0,2 s ; retard adaptatif : ~0,28 s avec cette gigue). Un pilote simulé plutôt qu'une seconde page de simulateur : sa trajectoire est connue exactement, et le poste n'a
// qu'un simulateur à faire tourner.
import { test, expect } from '@playwright/test';
import { startRelay } from './relais-local.js';
import { waitPhase, waitStarted } from './sim-time.js';

const CODE = 'ESMEFL';
const PILOT = 'pilote0001';
const R = 1500, SPEED = 300, W = SPEED / R, CENTER = [0, 600, -3000];

// Pilote simulé dans la page, dans un worker (fil à lui : ni le dessin ni la physique de la page ne retardent sa minuterie ;
// sur le fil principal, 6 à 15 % d'images prédites et un écart au cercle de 6,5 m une fois sur trois, relevés le
// 03/12/2026) : client mqtt à lui, état publié toutes les 0,15 s et en réponse à chaque « hello »
async function startPagePilot(page, url) {
    await page.evaluate(async ({ url, code, pilot, R, SPEED, CENTER }) => {
        // (mqtt du site, adresse de l'import map : les workers ne lisent pas l'import map)
        const map = JSON.parse(document.querySelector('script[type="importmap"]').textContent);
        const mqttUrl = new URL(map.imports.mqtt, location.href).href;
        const source = `
            import mqtt from '${mqttUrl}';
            const [url, code, pilot, R, SPEED, CENTER] = ${JSON.stringify([url, code, pilot, R, SPEED, CENTER])};
            const client = mqtt.connect(url);
            const topic = (id) => 'esme-fs/v2/' + code + '/' + id;
            const W = SPEED / R, clock0 = performance.now() - 777000;   // (horloge du pilote : sa page tourne depuis 777 s)
            let seq = 1;
            const state = () => {
                const sent = performance.now() - clock0, a = W * sent / 1000;
                return { n: seq++, sent: Math.round(sent), name: 'Cercle', o: 1, cr: 'campagne', t: 0.7, a: 'c172',
                    p: [CENTER[0] + R * Math.cos(a), CENTER[1], CENTER[2] + R * Math.sin(a)],
                    v: [-SPEED * Math.sin(a), 0, SPEED * Math.cos(a)], q: [0, 0, 0, 1] };
            };
            const publish = () => client.publish(topic(pilot), JSON.stringify(state()));
            client.on('connect', () => {
                client.subscribe('esme-fs/v2/' + code + '/+');
                setInterval(publish, 150);
                postMessage('connecte');
            });
            client.on('message', (t, payload) => {
                if (t.endsWith('/' + pilot)) return;
                try { if (JSON.parse(payload.toString()).hello) publish(); } catch { /* message illisible */ }
            });`;
        const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), { type: 'module' });
        await new Promise((done, fail) => { worker.onmessage = done; worker.onerror = (e) => fail(new Error(e.message)); });
        window.__pagePilot = { stop: () => worker.terminate() };
    }, { url, code: CODE, pilot: PILOT, R, SPEED, CENTER });
}

test('avion distant fluide : relais avec latence, gigue et pertes', async ({ page }) => {
    const relay = await startRelay({ latency: 80, jitter: 120, drop: 0.05, seed: 7 });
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
        await startPagePilot(page, relay.url);
        await page.evaluate((code) => window.esmeDebug.multiplayer.join(code, 'Observateur'), CODE);
        await expect.poll(() => page.evaluate((id) => window.esmeDebug.remotePlayers.planes.has(id), PILOT), { timeout: 60_000 }).toBe(true);
        // Relevé : position montrée après chaque mise à jour des avions distants (temps réel : le réseau l'est aussi) ;
        // instants d'envoi (horloge du pilote) de tous les états passés par le tampon, pour le silence le plus long du
        // pilote (US-011)
        const { track, sent } = await page.evaluate(async ({ id, seconds }) => {
            const r = window.esmeDebug.remotePlayers, update = r.update.bind(r), out = [], sent = new Set();
            await new Promise((done) => setTimeout(done, 2000));   // (tampon rempli, horloge commune estimée)
            r.update = (...args) => {
                update(...args);
                const plane = r.planes.get(id);
                if (plane) out.push([performance.now(), ...plane.group.position.toArray(), (plane.buffer?.extrapolated ?? 0)]);
                for (const s of plane?.buffer?.samples ?? []) sent.add(s.t);
            };
            await new Promise((done) => setTimeout(done, seconds * 1000));
            r.update = update;
            return { track: out, sent: [...sent] };
        }, { id: PILOT, seconds: 12 });
        expect(track.length, 'images relevées').toBeGreaterThan(200);
        // Banc (US-011) : l'écart au cercle de 7,48 m du 11/12/2026 est exactement la prédiction en ligne droite de 0,5 s
        // (MAX_EXTRAPOLATION, 300 m/s sur 1 500 m de rayon) que SnapshotBuffer ne fait qu'après deux états gardés
        // espacés de plus de MAX_TURN_GAP (1 s), suivis d'un second trou au-delà du retard d'affichage (rejoué sur le
        // vrai SnapshotBuffer : un seul trou, même de 3 s, reste à 0,03 m ; un état entre deux trous de 1 s : 7,48 m ;
        // images figées de l'observateur seules : 0 m). Cause : pilote simulé (minuterie du worker) ou relais du test
        // (processus Node) figés deux fois de suite, poste surchargé ; le réseau simulé n'y suffit pas (5 % de pertes :
        // six pertes de suite pour 1 s). Relevés écrits à chaque passage et dans le message d'échec : trou le plus long
        // entre deux états gardés (s, horloge du pilote) et image la plus longue de l'observateur (s)
        sent.sort((a, b) => a - b);
        let silence = 0, frame = 0;
        for (let i = 1; i < sent.length; i++) silence = Math.max(silence, sent[i] - sent[i - 1]);
        for (let i = 1; i < track.length; i++) frame = Math.max(frame, (track[i][0] - track[i - 1][0]) / 1000);
        let radial = 0, backwards = 0, bound = 0, extrapolated = 0;
        for (let i = 1; i < track.length; i++) {
            const [t0, x0, , z0] = track[i - 1], [t1, x1, y1, z1, ex] = track[i];
            radial = Math.max(radial, Math.abs(Math.hypot(x1 - CENTER[0], z1 - CENTER[2]) - R), Math.abs(y1 - CENTER[1]));
            const step = Math.atan2(z1 - CENTER[2], x1 - CENTER[0]) - Math.atan2(z0 - CENTER[2], x0 - CENTER[0]);
            const da = ((step + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
            if (da < -1e-6) backwards++;
            // (pas angulaire comparé à celui du cercle pendant la même durée : ±60 %, marge du temps entre la mise à jour et
            // le relevé)
            const expected = W * (t1 - t0) / 1000;
            if (expected > 0.004 * W && Math.abs(da - expected) > 0.6 * expected + 2e-4) bound++;
            if (ex > 0) extrapolated++;
        }
        const bench = `banc : trou entre deux états gardés ${silence.toFixed(2)} s, image la plus longue de l'observateur ${frame.toFixed(2)} s`;
        console.log(`avion distant : ${track.length} images, écart au cercle ${radial.toFixed(2)} m, reculs ${backwards}, bonds ${bound}, prédictions ${extrapolated}, ${bench}`);
        expect(radial, `écart au cercle (m) ; ${bench}`).toBeLessThan(2.5);   // (prédiction d'avant le 03/12/2026 : 6,7 m)
        expect(backwards, 'images où l\'avion recule').toBe(0);
        expect(bound, 'images où l\'avion bondit ou s\'arrête').toBeLessThanOrEqual(Math.ceil(track.length * 0.01));
        expect(extrapolated / track.length, 'part des images prédites après le dernier état').toBeLessThan(0.15);
        // Qualité de la liaison (liste « En ligne », LinkQuality.js) : 5 % de pertes, 120 ms de gigue -> bonne ou moyenne
        const link = await page.evaluate((id) => window.esmeDebug.multiplayer.linkQuality(id), PILOT);
        console.log(`liaison : ${JSON.stringify(link)}`);
        expect(['bonne', 'moyenne']).toContain(link?.level);
        expect(link.loss, 'pertes mesurées').toBeLessThan(0.15);
        expect(errors).toEqual([]);
    } finally {
        await page.evaluate(() => window.__pagePilot?.stop()).catch(() => {});
        await relay.close();
    }
});
