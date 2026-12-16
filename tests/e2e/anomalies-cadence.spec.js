// US-155 : une cadence d'images basse qui dure est une anomalie (iPhone 16 Pro, F-15 sur Provence, 16/12/2026 : chute de
// cadence sans aucune anomalie, ni journal ni rapport). Seuils validés par Milan le 16/12/2026 (js/AnomalyThresholds.js,
// cadence) : en vol, moyenne sous 30 i/s plus de 10 s = alerte, sous 20 i/s = grave. Cadence forcée basse par le mode
// test (__sim.anomalies.provoke('cadence', s) : chaque image tenue 70 ms de plus, ~12 i/s au plus), temps réel (×1).
// Banc chargé (SwiftShader : ~10 i/s d'eux-mêmes) : une cadence-basse grave du banc peut précéder celle provoquée ; elle
// est alors comptée dans la même entrée (derniere après la marque), d'où la recherche par derniere.
import { test, expect } from '@playwright/test';
import { simWait, waitSimSeconds } from './sim-time.js';
import { startFlight, describeEntries, markAnomalies } from './anomalies-commun.js';

test('US-155 : cadence tenue sous 20 i/s plus de 10 s en vol : cadence-basse grave, détail, instantané, message au joueur', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startFlight(page);
    await page.evaluate(() => window.__sim.setTimeScale(1));
    await waitSimSeconds(page, 2);
    const mark = await markAnomalies(page);
    await page.evaluate(() => window.__sim.anomalies.provoke('cadence', 16));
    await simWait(page, (m) => window.__sim.anomalies.entries.some((e) => e.type === 'cadence-basse' && e.gravite === 'grave' && e.derniere >= m),
        mark, { sim: 30 });
    const grave = (await page.evaluate(() => window.__sim.anomalies.entries))
        .find((e) => e.type === 'cadence-basse' && e.gravite === 'grave' && e.derniere >= mark);
    console.log(`cadence provoquée : ${describeEntries([grave])}`);
    expect(grave.famille).toBe('performance');
    expect(grave.valeurs.ifs).toBeLessThan(20);
    expect(grave.valeurs.etape).toBe('vol');
    expect(grave.valeurs).toMatchObject({ carte: 'campagne', avion: 'c172', preset: 'bas' });
    for (const key of ['js', 'appels', 'triangles', 'resolution', 'partJs']) expect(Number.isFinite(grave.valeurs[key]), key).toBe(true);
    expect(grave.valeurs.taille).toMatch(/^\d+x\d+$/);
    expect(['processeur', 'carte graphique']).toContain(grave.valeurs.cause);
    expect(['cabine', 'exterieure']).toContain(grave.valeurs.vue);
    // Grave : instantané comme F9, message au joueur au « vous »
    await expect.poll(() => page.evaluate(() => window.__sim.anomalies.snapshots().map((s) => s.type))).toContain('cadence-basse');
    const messages = await page.evaluate(() => window.__sim.anomalies.cadenceMessages());
    expect(messages.some((m) => /images par seconde/.test(m) && /\bvous\b/i.test(m)), messages.join(' | ')).toBe(true);
    expect(errors).toEqual([]);
});
