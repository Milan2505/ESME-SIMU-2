// Captures du HUD du F-15 en cabine, en vol (02/12/2026) : page entière (canvas 3D et calque des armes, #armement), une
// image par arme choisie (canon, AIM-9, missile air-sol), sur la vraie carte graphique (mesure-commun.mjs). Avion tenu en
// vol rectiligne à --vitesse m/s (200 par défaut), --hauteur m au-dessus du sol (1 500), cap de la première piste,
// légèrement cabré (--tangage °, 3) : vecteur vitesse (FPV) sous le repère de l'avion.
//   node tools/hud-f15.mjs [--carte=campagne] [--preset=ultra] [--meteo=jour] [--f1] [arme...]
// Cible factice 900 m devant (encadrée, verrouillée en aa-lock), sauf --sans-cible.
// --fixe : avion immobile dans l'air (vitesse affichée gardée : pas d'alarme) ; --virage=°/s : virage en palier à ce taux
// (inclinaison d'équilibre atan(v ω / g)) ; --sortie=nom : sous-dossier ; --zoom : en plus, gros plan du verre du HUD
// (<arme>-zoom.png : HUD_CLIP, pixels de l'écran sans mise à l'échelle) ; --oeil=dx : œil décalé de dx m sur le côté
// Sortie : test-results/hud-f15[/<nom>]/<arme>.png (gun, aa, aa-lock, missile)
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve, open, gamePage, ROOT, CONTEXT } from './mesure-commun.mjs';
import { startFlight } from './captures.mjs';

const args = process.argv.slice(2);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const map = option('carte') ?? 'campagne', preset = option('preset') ?? 'ultra';
const SPEED = Number(option('vitesse') ?? 200), HEIGHT = Number(option('hauteur') ?? 1500), PITCH = Number(option('tangage') ?? 3);
const chosen = args.filter((a) => !a.startsWith('--'));
const WEAPONS = chosen.length ? chosen : ['gun', 'aa', 'aa-lock', 'missile'];
Object.assign(CONTEXT, { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const HUD_CLIP = { x: 548, y: 175, width: 200, height: 225 };   // (verre du HUD en 1280 × 720, vue cabine par défaut)
const TURN = Number(option('virage') ?? 0), FIXED = args.includes('--fixe');
const OUT = resolve(ROOT, 'test-results/hud-f15', option('sortie') ?? '');
mkdirSync(OUT, { recursive: true });

const server = await serve(ROOT);
const browser = await open();
try {
    const page = await gamePage(browser.context);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await startFlight(page, server, map, preset, {}, false, 35, 'f15');
    await page.evaluate(({ speed, height, pitch, fake, turn, fixed }) => {
        const d = window.esmeDebug, controls = d.controls, rw = d.airport.runways[0];
        d.newWind?.(20261130);
        d.setWeather('jour');
        // (vitesse nulle : alarme de décrochage, bords rouges ; vol tenu à chaque pas)
        // (virage à droite : cap qui croît, inclinaison d'équilibre à droite)
        const omega = turn * Math.PI / 180, bank = Math.atan(speed * omega / 9.81);
        const st = { x: rw.threshold.x, z: rw.threshold.z, y: d.terrain.heightAt(rw.threshold.x, rw.threshold.z) + height, heading: rw.heading * Math.PI / 180 };
        const after = controls.afterTick;
        controls.afterTick = (dt) => {
            after?.(dt);
            st.heading += omega * dt;
            const fx = Math.sin(st.heading), fz = -Math.cos(st.heading), v = fixed ? 0 : speed;
            st.x += fx * v * dt;
            st.z += fz * v * dt;
            const m = controls.model;
            m.object.position.set(st.x, st.y, st.z);
            m.object.rotation.set(pitch * Math.PI / 180, -st.heading, -bank, 'YXZ');
            m.velocity.set(fx * v, 0, fz * v);
            m.airspeed = speed;
            m.onGround = false;
        };
        if (d.chaseView()) d.toggleView();
        // Cible factice (hors ligne : pas d'autres joueurs) : 900 m devant, un peu à droite et au-dessus, ajoutée aux
        // symboles du HUD (encadrée ; plus proche au canon, avec point d'anticipation ; accrochée puis verrouillée en AIM-9)
        if (fake) {
            const hud = d.weaponHud, build = hud._hudSymbols.bind(hud);
            hud._hudSymbols = (state) => {
                const out = build(state), a = state.aircraft;
                const position = a.position.clone().add(a.localToWorld(a.position.clone().set(40, 25, -900)).sub(a.position));
                const distance = position.distanceTo(a.position);
                out.targets.push({ id: 'cible', name: 'ALICE', position, distance });
                if (out.selected === 'gun') {
                    out.nearestId = 'cible';
                    out.range = distance;
                    out.lead = position.clone().add(a.localToWorld(a.position.clone().set(-15, 0, 0)).sub(a.position));
                    out.pipper = state.weapons.bulletPoint(a, state.velocity, distance, position.clone());
                }
                if (out.selected === 'aa') {
                    out.lockId = 'cible';
                    out.locked = window.__lockState === 'lock';
                    out.lockProgress = 0.5;
                    out.guide = { position, distance, locked: out.locked };
                }
                return out;
            };
        }
    }, { speed: SPEED, height: HEIGHT, pitch: PITCH, fake: !args.includes('--sans-cible'), turn: TURN, fixed: FIXED });
    await page.waitForTimeout(4000);
    // --oeil=dx : œil du pilote décalé de dx m sur le côté (+ : à droite) : un montant de la cabine passe devant le HUD
    // (occlusion du HUD par la profondeur de la scène, Overlay.js markHud)
    if (option('oeil')) await page.evaluate((dx) => { window.esmeDebug.jetCockpit.eye.x += dx; }, Number(option('oeil')));
    // (panneau P des performances et voyant des anomalies masqués : affichés par le profil du navigateur de mesure ou par
    // une anomalie, ils couvraient le verre du HUD, 11/12/2026)
    await page.addStyleTag({ content: '#perf { display: none !important; }' });
    // --f1 : touche F1 (ligne d'aide des armes masquée ou remise, WeaponHelp.js) avant les captures
    if (args.includes('--f1')) {
        await page.keyboard.press('F1');
        await page.waitForTimeout(500);
        console.log(`F1 : aide ${await page.evaluate(() => (window.esmeDebug.weaponHud.helpVisible ? 'affichée' : 'masquée'))}`);
    }
    for (const weapon of WEAPONS) {
        await page.evaluate((w) => { window.__lockState = w === 'aa-lock' ? 'lock' : ''; window.esmeDebug.weapons.select(w === 'aa-lock' ? 'aa' : w); }, weapon);
        await page.waitForTimeout(1500);
        const file = resolve(OUT, `${weapon}.png`);
        await page.screenshot({ path: file });
        if (args.includes('--zoom')) await page.screenshot({ path: resolve(OUT, `${weapon}-zoom.png`), clip: HUD_CLIP });
        const state = await page.evaluate(() => {
            const d = window.esmeDebug;
            return { selected: d.weapons.selected, speedKt: Math.round(d.controls.getSpeed?.() * 1.944 || 0), alpha: d.controls.model.alpha };
        });
        console.log(`${weapon} -> ${file} ${JSON.stringify(state)}`);
    }
    if (errors.length) console.log(`erreurs : ${[...new Set(errors)].slice(0, 3).join(' | ')}`);
} finally {
    await browser.close();
    server.close();
}
