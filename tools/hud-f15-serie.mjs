// Série de captures du HUD du F-15 (11/12/2026) : avion immobile puis en virage à 15°/s, gros plan du verre compris, sous
// un seul verrou de la carte graphique (tools/verrou-gpu.mjs : les captures, lancées comme processus enfants, héritent du
// verrou ; deux bancs séparés le laissaient à un autre entre les deux).
//   node tools/hud-f15-serie.mjs <nom> [options de hud-f15.mjs...] [arme...]
// Sortie : test-results/hud-f15/<nom>-arret/ et test-results/hud-f15/<nom>-virage/ (gun par défaut)
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prendreVerrouGpu } from './verrou-gpu.mjs';

const [nom, ...rest] = process.argv.slice(2);
if (!nom) throw new Error('usage : node tools/hud-f15-serie.mjs <nom> [options] [arme...]');
const extra = rest.length && rest.some((a) => !a.startsWith('--')) ? rest : [...rest, 'gun'];
const banc = fileURLToPath(new URL('./hud-f15.mjs', import.meta.url));
const rendre = await prendreVerrouGpu({ nom: 'hud-f15-serie' });
let status = 0;
try {
    for (const [suffixe, options] of [['arret', ['--fixe']], ['virage', ['--virage=15']]]) {
        const r = spawnSync(process.execPath, [banc, ...options, '--zoom', `--sortie=${nom}-${suffixe}`, ...extra], { stdio: 'inherit' });
        if (r.status !== 0) status = r.status ?? 1;
    }
} finally {
    rendre();
}
process.exit(status);
