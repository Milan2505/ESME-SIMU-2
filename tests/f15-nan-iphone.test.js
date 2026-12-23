// Rapports réels v640 (06/12/2026) : iPhone, F-15 en Ultra, 45 « sortie-nan » sur les tuyères et les flammes de
// postcombustion, mémoire au-delà du budget. Trois corrections : flammes et tuyères sans NaN possible (F15Model.js),
// exposition automatique qui écarte les points aberrants (Lighting.js), préréglage plafonné à Haut sur iPhone (Settings.js ;
// à Moyen depuis US-184, décision de Milan du 23/12/2026 : tests/cibles-iphone.test.js ; ici, le plafond à Haut du même
// mécanisme)
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Color, Group, Mesh } from 'three';

afterEach(() => { delete globalThis.localStorage; });

test('postcombustion : niveau non fini (NaN, infini, absent) -> éteint, jamais de NaN dans les uniformes ni l\'émission', async () => {
    const { setAfterburners, flameMaterial } = await import('../js/F15Model.js');
    const flame = () => {
        const g = new Group();
        g.add(new Mesh(undefined, flameMaterial(new Color(1, 0.5, 0.2), 0.7, 3)));
        return g;
    };
    const P = { flames: [flame(), flame()], burners: [{ emissiveIntensity: 0 }, { emissiveIntensity: 0 }] };
    for (const ab of [[NaN, Infinity], [undefined, -Infinity], [], [2, -1]]) {
        setAfterburners(P, ab, NaN);
        for (const f of P.flames) {
            const u = f.children[0].material.uniforms;
            assert.ok(Number.isFinite(u.uLevel.value) && u.uLevel.value >= 0 && u.uLevel.value <= 1, `uLevel ${u.uLevel.value} pour ${ab}`);
            assert.ok(Number.isFinite(u.uTime.value));
            assert.ok(Number.isFinite(f.scale.z));
        }
        for (const b of P.burners) assert.ok(Number.isFinite(b.emissiveIntensity), `émission ${b.emissiveIntensity} pour ${ab}`);
    }
    setAfterburners(P, [1, 0.5], 12);
    assert.equal(P.flames[0].visible, true);
    assert.equal(P.burners[0].emissiveIntensity, 2.5);
    assert.equal(P.burners[1].emissiveIntensity, 1.25);
});

test('flamme : shader sûr (normales et directions jamais normalisées à longueur nulle, NaN reconnu sur les bits, alpha borné)', async () => {
    const { flameMaterial } = await import('../js/F15Model.js');
    const m = flameMaterial(new Color(1, 1, 1), 0.9, 2.2);
    assert.doesNotMatch(m.vertexShader, /normalize\(/, 'aucun normalize() direct (longueur nulle : NaN)');
    assert.match(m.vertexShader, /l > 1e-6 \? v \/ l : fallback/);
    assert.match(m.vertexShader, /max\(uLength, 1e-3\)/);
    assert.match(m.fragmentShader, /floatBitsToUint/, 'NaN reconnu sur les bits (le compilateur Apple retire isnan)');
    assert.match(m.fragmentShader, /float a = safe01\(/, 'alpha borné');
    assert.match(m.fragmentShader, /clamp\(uColor, 0\.0, 1\.0\)/, 'couleur bornée');
});

test('exposition automatique : un point NaN ou infini est écarté de la moyenne (poids nul), pas compté', async () => {
    const { AutoExposurePass } = await import('../js/Lighting.js');
    const pass = new AutoExposurePass();
    const lum = pass.lumQuad.material.fragmentShader, adapt = pass.adaptQuad.material.fragmentShader;
    // (chaque échantillon rend sa validité ; poids du texel proportionnel aux échantillons valides)
    assert.match(lum, /return vec2\(0\.0\);/, 'échantillon aberrant : poids nul');
    assert.match(lum, /badFloat\(c\.r\) \|\| badFloat\(c\.g\) \|\| badFloat\(c\.b\)/);
    assert.match(lum, /s\.y \* 0\.25/);
    assert.doesNotMatch(lum, /l = 0\.15/, 'plus de luminance inventée à la place du point aberrant');
    assert.match(adapt, /if \(badFloat\(s\.r\) \|\| badFloat\(s\.g\)\) continue;/);
    pass.dispose();
});

const KEY = 'esme-fs-reglages';
function storage(saved) {
    const data = new Map(saved ? [[KEY, JSON.stringify(saved)]] : []);
    globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
}

test('plafond à Haut (maxPreset Haut, iPhone avant US-184) : Ultra ramené à Haut, avec un mot ; valeurs propres à Ultra plafonnées', async () => {
    const { Settings, capNotice } = await import('../js/Settings.js');
    storage(null);
    const phone = new Settings({ defaultPreset: 'haut', maxPreset: 'haut' });
    phone.applyPreset('ultra', { auto: false });
    assert.equal(phone.preset, 'haut');
    assert.equal(phone.values.shadows, 2048);
    assert.equal(phone.values.terrain, 384);
    assert.equal(phone.notice, capNotice('ultra', 'haut'));
    phone.applyPreset('moyen', { auto: false });
    assert.equal(phone.preset, 'moyen');
    assert.equal(phone.notice, '');
    // Réglage par réglage (« Personnalisé ») : ombres 4096 et relief 512 ramenés aux valeurs de Haut
    phone.set('shadows', 4096);
    phone.set('terrain', 512);
    assert.equal(phone.values.shadows, 2048);
    assert.equal(phone.values.terrain, 384);
    // Sauvegarde en Ultra (choisi avant la mise à jour) : Haut au chargement
    storage({ version: 5, preset: 'ultra', auto: false, values: { shadows: 4096, terrain: 512, fps: 0 } });
    const saved = new Settings({ defaultPreset: 'haut', maxPreset: 'haut' });
    assert.notEqual(saved.preset, 'ultra');
    assert.equal(saved.values.shadows, 2048);
    assert.equal(saved.values.terrain, 384);
    // Ordinateur (sans plafond) : Ultra comme avant
    storage(null);
    const pc = new Settings({ defaultPreset: 'haut' });
    pc.applyPreset('ultra', { auto: false });
    assert.equal(pc.preset, 'ultra');
    assert.equal(pc.values.shadows, 4096);
    assert.equal(pc.notice, '');
});
