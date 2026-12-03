// Avions des autres joueurs fluides à travers un réseau dégradé (lot 10, js/SnapshotBuffer.js, 03/12/2026). Relais local
// (tests/e2e/relais-local.js) avec latence 80 ms, gigue de 0 à 120 ms (messages désordonnés) et 5 % de pertes. Un pilote
// simulé (client mqtt du test, horloge à lui, décalée de celle de la page) vole un cercle à 300 m/s (F-15) (rayon 1 500 m, 600 m
// de haut) et envoie son état toutes les 0,15 s, comme le jeu (instant d'envoi `sent` compris). Dans la page, chaque
// mise à jour des avions distants est relevée (position montrée). Attendu, sur 12 s : l'avion montré reste sur le cercle
// (écart au rayon), avance d'image en image sans recul ni bond (pas angulaire d'une image comparé à la vitesse du
// cercle), peu de prédiction après le dernier état (un message perdu, 0,3 s sans état, dépasse le retard de 0,2 s). Un pilote simulé plutôt qu'une seconde page de simulateur : sa
// trajectoire est connue exactement, et le poste n'a qu'un simulateur à faire tourner.
import { test, expect } from '@playwright/test';
import mqtt from 'mqtt';
import { startRelay } from './relais-local.js';
import { waitPhase, waitStarted } from './sim-time.js';

const CODE = 'ESMEFL';
const PILOT = 'pilote0001';
const topic = (id) => `esme-fs/v2/${CODE}/${id}`;
const R = 1500, SPEED = 300, W = SPEED / R, CENTER = [0, 600, -3000];

test('avion distant fluide : relais avec latence, gigue et pertes', async ({ page }) => {
    const relay = await startRelay({ latency: 80, jitter: 120, drop: 0.05, seed: 7 });
    const client = mqtt.connect(relay.url);
    await new Promise((done) => client.on('connect', done));
    const clock0 = performance.now() - 777_000;   // (horloge du pilote simulé : sa page tourne depuis 777 s)
    let seq = 1;
    const state = () => {
        const sent = performance.now() - clock0, t = sent / 1000, a = W * t;
        return { n: seq++, sent: Math.round(sent), name: 'Cercle', o: 1, cr: 'campagne', t: 0.7, a: 'c172',
            p: [CENTER[0] + R * Math.cos(a), CENTER[1], CENTER[2] + R * Math.sin(a)],
            v: [-SPEED * Math.sin(a), 0, SPEED * Math.cos(a)], q: [0, 0, 0, 1] };
    };
    client.subscribe(`esme-fs/v2/${CODE}/+`);
    client.on('message', (t, payload) => {
        if (t.endsWith(`/${PILOT}`)) return;
        try { if (JSON.parse(payload.toString()).hello) client.publish(topic(PILOT), JSON.stringify(state())); } catch { /* */ }
    });
    const beat = setInterval(() => client.publish(topic(PILOT), JSON.stringify(state())), 150);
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
        await page.evaluate((code) => window.esmeDebug.multiplayer.join(code, 'Observateur'), CODE);
        await expect.poll(() => page.evaluate((id) => window.esmeDebug.remotePlayers.planes.has(id), PILOT), { timeout: 60_000 }).toBe(true);
        // Relevé : position montrée après chaque mise à jour des avions distants (temps réel : le réseau l'est aussi)
        const track = await page.evaluate(async ({ id, seconds }) => {
            const r = window.esmeDebug.remotePlayers, update = r.update.bind(r), out = [];
            await new Promise((done) => setTimeout(done, 2000));   // (tampon rempli, horloge commune estimée)
            r.update = (...args) => {
                update(...args);
                const plane = r.planes.get(id);
                if (plane) out.push([performance.now(), ...plane.group.position.toArray(), (plane.buffer?.extrapolated ?? 0)]);
            };
            await new Promise((done) => setTimeout(done, seconds * 1000));
            r.update = update;
            return out;
        }, { id: PILOT, seconds: 12 });
        expect(track.length, 'images relevées').toBeGreaterThan(200);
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
        console.log(`avion distant : ${track.length} images, écart au cercle ${radial.toFixed(2)} m, reculs ${backwards}, bonds ${bound}, prédictions ${extrapolated}`);
        expect(radial, 'écart au cercle (m)').toBeLessThan(2.5);   // (prédiction d'avant le 03/12/2026 : 6,7 m)
        expect(backwards, 'images où l\'avion recule').toBe(0);
        expect(bound, 'images où l\'avion bondit ou s\'arrête').toBeLessThanOrEqual(Math.ceil(track.length * 0.01));
        // (part des images prédites : banc d'essai, le pilote simulé publie par un setInterval de Node, en retard quand trois
        // simulateurs tournent à côté : 7 à 16 % relevés le 03/12/2026 ; l'écart au cercle et les bonds jugent la qualité)
        expect(extrapolated / track.length, 'part des images prédites après le dernier état').toBeLessThan(0.3);
        // Qualité de la liaison (liste « En ligne », LinkQuality.js) : 5 % de pertes, 120 ms de gigue -> bonne ou moyenne
        const link = await page.evaluate((id) => window.esmeDebug.multiplayer.linkQuality(id), PILOT);
        console.log(`liaison : ${JSON.stringify(link)}`);
        expect(['bonne', 'moyenne']).toContain(link?.level);
        expect(link.loss, 'pertes mesurées').toBeLessThan(0.15);
        expect(errors).toEqual([]);
    } finally {
        clearInterval(beat);
        client.end(true);
        await relay.close();
    }
});
