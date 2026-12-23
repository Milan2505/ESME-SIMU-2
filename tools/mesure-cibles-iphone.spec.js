// US-184 (22/12/2026) : mesure des cibles de rendu du parcours iPhone, cible par cible. Rejoue le troisième test du
// parcours iPhone d'US-177 (tests/e2e/iphone.spec.js de chantier/US-177-fuite-geometries : Provence, menu, hangar LFMA,
// F-15 en vol réaliste, hangar, R44 choisi, départ du R44), sans rien juger : à chaque étape, l'inventaire du jeu
// (window.__sim.memory, poste « renderTargets » = cibles de rendu + tampon d'affichage, comme overBudget) ET une liste
// indépendante de chaque cible de rendu vivante (texture attachée à un framebuffer, ou renderbuffer) : taille, format,
// octets, et le module du jeu qui l'a créée (pile d'appels à l'allocation, three.js sauté).
// Lancement (sous le verrou GPU, pris par le globalSetup commun) :
//   npx playwright test --config playwright.cibles-iphone.config.js
// Variables : ESME_QUALITE (préréglage, « moyen » par défaut ; « haut »…), ESME_SERVE_ROOT (autre copie servie, ex. la
// copie d'US-177 : rien n'y est écrit), ESME_VOL_REALISTE (chemin du pilote commun tests/helpers/vol-realiste.js, s'il
// n'est pas encore dans cette copie), ESME_CIBLES_SORTIE (fichier JSON du relevé), ESME_VOL_DUREE (s simulées, 120),
// ESME_ARRET=hangar (menu et hangar seulement : version ancienne servie par ESME_SERVE_ROOT, « depuis quand »),
// ESME_RAPPORT=1.5 (rapport de pixels imposé dès le démarrage, résolution fixe : décision de Milan du 23/12/2026 ; sans
// lui, celui de la résolution automatique, 1,0 au banc en Moyen).
import { test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { LOADING, waitPhase, waitStarted } from '../tests/e2e/sim-time.js';
import { iphoneInit } from '../tests/e2e/webkit-iphone.js';

const MB = 1048576;
const QUALITE = process.env.ESME_QUALITE || 'moyen';
const DUREE = Number(process.env.ESME_VOL_DUREE) || 120;
const RAPPORT = Number(process.env.ESME_RAPPORT) || 0;

// Script injecté avant ceux de la page : suivi propre des cibles de rendu (indépendant de MemoryInventory.js, pour
// vérifier sa mesure), sur le prototype de WebGL2RenderingContext (MemoryWatch.js enveloppe l'instance par-dessus)
function suiviCibles() {
    const P = WebGL2RenderingContext.prototype;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        const c = getContext.call(this, type, ...rest);
        if (c && (type === 'webgl2' || type === 'webgl')) window.__glCibles = c;
        return c;
    };
    try { Error.stackTraceLimit = 60; } catch { /* lecture seule */ }
    const BPT = { 0x8058: 4, 0x881A: 8, 0x8C3A: 4, 0x822F: 4, 0x822D: 2, 0x8229: 1, 0x88F0: 4, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4,
        0x8CAD: 8, 0x8814: 16, 0x8230: 8, 0x822E: 4, 0x8C43: 4, 0x8D62: 2, 0x8056: 2, 0x8057: 2, 0x8C41: 4, 0x8051: 4, 0x8815: 16, 0x822B: 2 };
    const NOMS = { 0x8058: 'RGBA8', 0x881A: 'RGBA16F', 0x8C3A: 'R11F_G11F_B10F', 0x822F: 'RG16F', 0x822D: 'R16F', 0x8229: 'R8',
        0x88F0: 'DEPTH24_STENCIL8', 0x81A5: 'DEPTH16', 0x81A6: 'DEPTH24', 0x8CAC: 'DEPTH32F', 0x8CAD: 'DEPTH32F_STENCIL8',
        0x8814: 'RGBA32F', 0x8230: 'RG32F', 0x822E: 'R32F', 0x8C43: 'SRGB8_ALPHA8', 0x822B: 'RG8', 0x1908: 'RGBA', 0x1907: 'RGB' };
    const TYPE = { 0x1401: 1, 0x140B: 2, 0x8D61: 2, 0x1406: 4, 0x1405: 4, 0x84FA: 4 };
    const bpt = (internal, format, type) => BPT[internal] ?? ((internal === 0x1907 || internal === 0x1908 || format === 0x1908 || format === 0x1907) ? 4 * (TYPE[type] ?? 1) : 4);
    const origine = () => {
        const lignes = String(new Error().stack ?? '').split('\n');
        const jeu = lignes.filter((l) => /\/js\/|simulator\.js/.test(l) && !/\/lib\/|three|MemoryWatch|MemoryInventory/.test(l));
        return jeu.slice(0, 3).map((l) => l.replace(/^.*?([A-Za-z0-9_$.<>]*)@?.*\/([^/]+\.js):(\d+):\d+.*$/, '$1 $2:$3').trim()).join(' < ');
    };
    const textures = new Map(), renderbuffers = new Map();
    let unite = 0, rbLie = null;
    const lies = new Map();
    const enveloppe = (nom, crochet) => {
        const o = P[nom];
        P[nom] = function (...a) { try { crochet.call(this, a); } catch { /* jamais bloquer */ } return o.apply(this, a); };
    };
    const CUBE = 0x8513, CUBE_X = 0x8515;
    const cible = (t) => (t >= CUBE_X && t < CUBE_X + 6 ? CUBE : t);
    const fiche = (target) => {
        const tex = lies.get(unite * 0x10000 + cible(target));
        if (!tex) return null;
        let f = textures.get(tex);
        if (!f) textures.set(tex, f = { niveaux: new Map(), rt: false, l: 0, h: 0, format: '', origine: '' });
        return f;
    };
    enveloppe('activeTexture', ([u]) => { unite = u - 0x84C0; });
    enveloppe('bindTexture', ([t, tex]) => { lies.set(unite * 0x10000 + t, tex); });
    enveloppe('texStorage2D', ([t, niveaux, internal, l, h]) => {
        const f = fiche(t); if (!f) return;
        let o = 0;
        for (let n = 0; n < niveaux; n++) o += Math.max(1, l >> n) * Math.max(1, h >> n) * bpt(internal) * (t === CUBE ? 6 : 1);
        f.niveaux = new Map([[-1, o]]);
        Object.assign(f, { l, h, format: (NOMS[internal] ?? internal.toString(16)) + (t === CUBE ? ' cube' : ''), origine: origine() });
    });
    enveloppe('texStorage3D', ([t, niveaux, internal, l, h, p]) => {
        const f = fiche(t); if (!f) return;
        f.niveaux = new Map([[-1, l * h * p * bpt(internal)]]);
        Object.assign(f, { l, h, format: `${NOMS[internal] ?? internal} ×${p}`, origine: origine() });
    });
    enveloppe('texImage2D', (a) => {
        const [t, niveau, internal] = a;
        if (a.length < 9 || typeof a[3] !== 'number' || typeof a[4] !== 'number') return;
        const f = fiche(t); if (!f) return;
        const [, , , l, h, , format, type] = a;
        f.niveaux.set(t * 32 + niveau, l * h * bpt(internal, format, type));
        if (niveau === 0) Object.assign(f, { l, h, format: NOMS[internal] ?? internal.toString(16), origine: f.origine || origine() });
    });
    const attacher = (tex) => { if (!tex) return; const f = textures.get(tex); if (f) f.rt = true; };
    enveloppe('framebufferTexture2D', ([, , , tex]) => attacher(tex));
    enveloppe('framebufferTextureLayer', ([, , tex]) => attacher(tex));
    enveloppe('deleteTexture', ([tex]) => { textures.delete(tex); });
    enveloppe('bindRenderbuffer', ([, rb]) => { rbLie = rb; });
    enveloppe('renderbufferStorage', ([, internal, l, h]) => {
        if (rbLie) renderbuffers.set(rbLie, { l, h, ech: 1, format: NOMS[internal] ?? internal.toString(16), octets: l * h * bpt(internal), origine: origine() });
    });
    enveloppe('renderbufferStorageMultisample', ([, ech, internal, l, h]) => {
        if (rbLie) renderbuffers.set(rbLie, { l, h, ech, format: NOMS[internal] ?? internal.toString(16), octets: l * h * bpt(internal) * Math.max(1, ech), origine: origine() });
    });
    enveloppe('deleteRenderbuffer', ([rb]) => { renderbuffers.delete(rb); });
    // Nom de chaque cible d'après les objets three.js du jeu (window.esmeDebug : graphics, renderer, scene) : texture ou
    // renderbuffer WebGL de chaque WebGLRenderTarget connu (propriétés internes de three.js 0.174, WebGLTextures)
    const nommer = () => {
        const noms = new Map(), d = window.esmeDebug;
        if (!d?.graphics || !d.renderer) return noms;
        const G = d.graphics, P = d.renderer.properties;
        const liste = (v) => (Array.isArray(v) ? v : [v]).filter(Boolean);
        const ajouter = (rt, nom) => {
            if (!rt) return;
            const p = P.get(rt);
            (rt.textures ?? [rt.texture]).forEach((tx, i) => { const t = P.get(tx)?.__webglTexture; if (t) noms.set(t, nom + (i ? ` [${i}]` : '')); });
            if (rt.depthTexture) { const t = P.get(rt.depthTexture)?.__webglTexture; if (t) noms.set(t, `${nom} (texture de profondeur)`); }
            for (const rb of liste(p.__webglDepthbuffer)) noms.set(rb, `${nom} (profondeur)`);
            for (const rb of liste(p.__webglDepthRenderbuffer)) noms.set(rb, `${nom} (profondeur MSAA)`);
            for (const rb of liste(p.__webglColorRenderbuffer)) noms.set(rb, `${nom} (couleur MSAA)`);
        };
        const essai = (f) => { try { f(); } catch { /* objet absent dans cette version */ } };
        essai(() => ajouter(G.composer.renderTarget1, 'scène (composer.renderTarget1)'));
        essai(() => ajouter(G.composer.renderTarget2, 'composer.renderTarget2'));
        essai(() => ajouter(G.skyCamera.renderTarget, 'cubemap du ciel (skyCamera)'));
        essai(() => G.taa.targets.forEach((t, i) => ajouter(t, `lissage temporel ${i}`)));
        essai(() => ajouter(G.clouds3d.current, 'nuages volumiques : current (2 sorties)'));
        essai(() => G.clouds3d.targets.forEach((t, i) => ajouter(t, `nuages volumiques : historique ${i}`)));
        essai(() => ajouter(G.ao.target, 'occlusion ambiante'));
        essai(() => [G.bloom.renderTargetBright, ...G.bloom.renderTargetsHorizontal, ...G.bloom.renderTargetsVertical].forEach((t) => ajouter(t, 'halo (bloom)')));
        essai(() => ajouter(G.environment.cube, 'IBL : cube du ciel (Lighting)'));
        essai(() => ajouter(G.environment.target, 'IBL : carte PMREM (Lighting)'));
        essai(() => ajouter(G.environment.pmrem._pingPongRenderTarget, 'IBL : ping-pong du PMREM'));
        essai(() => { ajouter(G.exposure.lum, 'exposition auto'); G.exposure.adapted.forEach((t) => ajouter(t, 'exposition auto')); });
        essai(() => ajouter(G.atmosphere.target, 'atmosphère (table du ciel)'));
        essai(() => ajouter(G.probe.target, 'sonde de l\'image'));
        essai(() => d.scene.traverse((o) => { if (o.isLight && o.shadow?.map) ajouter(o.shadow.map, o === G.detailLight ? 'ombre : carte fine (avion)' : 'ombre : soleil'); }));
        return noms;
    };
    window.__ciblesRendu = () => {
        const noms = nommer(), liste = [];
        for (const [tex, f] of textures) {
            if (!f.rt) continue;
            let o = 0; for (const v of f.niveaux.values()) o += v;
            liste.push({ genre: 'texture', taille: `${f.l}x${f.h}`, format: f.format, octets: o, nom: noms.get(tex) ?? '?', origine: f.origine });
        }
        for (const [rb, r] of renderbuffers) liste.push({ genre: `renderbuffer${r.ech > 1 ? ` ×${r.ech}` : ''}`, taille: `${r.l}x${r.h}`, format: r.format, octets: r.octets, nom: noms.get(rb) ?? '?', origine: r.origine });
        return liste.sort((a, b) => b.octets - a.octets);
    };
}

test(`US-184 : cibles de rendu du parcours iPhone, Provence, ${QUALITE}`, async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'webkit-iphone', 'parcours iPhone : WebKit seulement');
    test.setTimeout(10 * 60_000);   // (règle du poste : jamais plus de 10 min d'affilée)
    const chemin = process.env.ESME_VOL_REALISTE ? resolve(process.env.ESME_VOL_REALISTE) : resolve('tests/helpers/vol-realiste.js');
    const { volRealiste, texteResume } = await import(pathToFileURL(chemin).href);
    await context.addInitScript(iphoneInit);
    await context.addInitScript(suiviCibles);
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        return !url.protocol.startsWith('http') || url.hostname === 'localhost' ? route.continue() : route.abort();
    });
    const sim = (f, a) => page.evaluate(f, a);
    const click = (s) => page.evaluate((x) => document.querySelector(x).click(), s);
    const etapes = [];
    async function relever(etape) {
        const r = await sim(() => {
            const s = window.__sim, gl = window.__glCibles, canvas = gl?.canvas;
            return { memoire: s.memory(), depasse: s.overBudget(), caps: s.graphicsCaps(), preset: s.preset, phase: s.phase, appareil: s.aircraftType,
                tampon: gl ? { l: gl.drawingBufferWidth, h: gl.drawingBufferHeight, attributs: gl.getContextAttributes() } : null,
                canvas: canvas ? { l: canvas.width, h: canvas.height, cssL: canvas.clientWidth, cssH: canvas.clientHeight } : null,
                dpr: devicePixelRatio, cibles: window.__ciblesRendu() };
        });
        const mo = (o) => Math.round(o / MB * 10) / 10;
        const somme = r.cibles.reduce((a, c) => a + c.octets, 0);
        const ligne = { etape, phase: r.phase, appareil: r.appareil, preset: r.preset, pixelRatio: r.caps.pixelRatio, dpr: r.dpr, maxSamples: r.caps.maxSamples,
            tampon: r.tampon, canvas: r.canvas,
            jeu: { renderTargets: mo(r.memoire.renderTargets), drawingBuffer: mo(r.memoire.drawingBuffer), poste: mo(r.memoire.renderTargets + r.memoire.drawingBuffer), total: mo(r.memoire.total) },
            suivi: { cibles: mo(somme), nombre: r.cibles.length },
            depasse: r.depasse.map((o) => `${o.poste} ${mo(o.octets)} Mo > ${mo(o.max)} Mo`),
            cibles: r.cibles.map((c) => ({ ...c, mo: mo(c.octets) })) };
        etapes.push(ligne);
        console.log(`[US-184 ${QUALITE}] ${etape.padEnd(34)} poste ${ligne.jeu.poste} Mo (cibles ${ligne.jeu.renderTargets} + affichage ${ligne.jeu.drawingBuffer} ; suivi ${ligne.suivi.cibles}) `
            + `rapport ${ligne.pixelRatio}, tampon ${r.tampon?.l}x${r.tampon?.h}${ligne.depasse.length ? ` DÉPASSE ${ligne.depasse.join(', ')}` : ''}`);
        for (const c of ligne.cibles.filter((x) => x.mo >= 0.5)) console.log(`      ${String(c.mo).padStart(5)} Mo  ${c.genre.padEnd(16)} ${c.taille.padEnd(10)} ${c.format.padEnd(18)} ${c.nom} · ${c.origine}`);
        if (process.env.ESME_CIBLES_SORTIE) writeFileSync(process.env.ESME_CIBLES_SORTIE, JSON.stringify({ qualite: QUALITE, rapport: RAPPORT || 'auto', racine: process.env.ESME_SERVE_ROOT ?? '.', etapes }, null, 1));
    }

    await page.goto(`/?test=1&carte=provence&qualite=${QUALITE}`);
    await waitStarted(page);
    if (RAPPORT) await sim((r) => window.esmeDebug.graphics.setResolution(r), RAPPORT);
    await page.waitForFunction(() => window.__sim.loadingDone, null, { timeout: LOADING, polling: 500 });
    await relever('menu');
    await click('#mp-vol-libre');
    await waitPhase(page, 'carte');
    await click('#carte-liste button[data-carte="provence"]');
    await click('#carte-continuer');
    await waitPhase(page, 'aerodrome');
    await click('#aerodrome-liste button');
    await waitPhase(page, 'hangar');
    await relever('hangar LFMA');
    if (process.env.ESME_ARRET === 'hangar') return;   // (version ancienne : menu et hangar seulement)
    await click('#hangar-avions [data-avion="f15"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'f15' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await relever('départ f15');
    await sim(() => {
        const b = [...document.querySelectorAll('#depart-liste button')];
        (b.find((x) => /Piste/.test(x.textContent)) ?? b[0]).click();
    });
    await waitPhase(page, 'vol');
    const vol = await volRealiste(page, { duree: DUREE, vitesseTemps: 4, intervalleReleve: 40,
        releve: (_, l) => relever(`f15 vol réaliste ${l.phase} t ${Math.round(l.t)} s`) });
    await relever('f15 fin du vol réaliste');
    console.log(`[US-184 ${QUALITE}] vol réaliste : ${texteResume(vol.resume)}`);
    await sim(() => window.__sim.setTimeScale(1));
    await click('#retour-hangar');
    await waitPhase(page, 'hangar');
    await relever('hangar après f15');
    await click('#hangar-avions [data-avion="r44"]');
    await page.waitForFunction(() => window.__sim.aircraftType === 'r44' && !document.querySelector('#hangar-avions button:disabled'), null, { timeout: LOADING, polling: 250 });
    await relever('r44 choisi');
    await click('#hangar-partir');
    await waitPhase(page, 'depart');
    await relever('départ r44');
});
