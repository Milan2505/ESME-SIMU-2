// Résumé des relevés de tests/e2e/images-vol.spec.js (mesures/images-vol/*.json) : tableau appareil × carte × profil
// (pire image vue par le joueur dans la première minute de vol, nombre au-delà de 50 et de 100 ms, entrée en vol, pire
// image du choix de la carte au vol), puis chaque image de plus de 50 ms avec sa cause (sorte de travail, appels lents
// nommés, fonctions du processeur si ESME_IMAGES_CPU=1), anomalies du diagnostic, programmes au premier usage en vol,
// poste partagé (mesure non valable : tests/e2e/poste-libre.js).
//   node tools/images-vol-resume.mjs [dossier] [--detail]
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const dir = resolve(args.find((a) => !a.startsWith('--')) ?? 'mesures/images-vol');
const detail = args.includes('--detail');
const rows = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')));
const line = (l) => {
    const calls = (l.appels ?? []).map((c) => `${c.cat} ${c.objet} ${c.appels}× ${Math.round(c.ms)}`).join(' ; ');
    const gl = Object.entries(l.gl ?? {}).filter(([, ms]) => ms >= 5).map(([k, ms]) => `${k} ${Math.round(ms)}`).join(', ');
    return `${Math.round(l.ms)} ms [${l.vol !== null ? `+${l.vol} s` : l.etape} ${l.etape} ${l.vue} ${l.cause}${l.sautees ? `, ${l.sautees} sans dessin` : ''}] travail ${Math.round(l.travail)} ; ${gl}`
        + `${calls ? ` | ${calls}` : ''}${l.cpu ? ` | cpu ${l.cpu.join(', ')}` : ''}`;
};
console.log('| Profil (navigateur) | Carte | Appareil | 1er vol | Préréglage | Pire (ms) | > 50 ms | > 100 ms | Entrée en vol (ms) | Pire carte -> vol (ms, étape, cause) | Anomalies | Programmes neufs en vol | Poste |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of rows) {
    const anomalies = r.anomalies.map((a) => `${a.type}${a.valeurs?.ms ? ` ${a.valeurs.ms}` : ''}${a.valeurs?.perdues ? ` ${a.valeurs.perdues} s` : ''}${a.fois > 1 ? ` ×${a.fois}` : ''}`).join(', ');
    console.log(`| ${r.profil} (${r.projet}) | ${r.carte} | ${r.avion} | ${r.premier ? 'oui' : ''} | ${r.preset} | ${Math.round(r.pire)} | ${r.plus50} | ${r.plus100} | ${Math.round(r.entree?.ms ?? 0)} | ${Math.round(r.hangar?.ms ?? 0)} (${r.hangar?.etape}, ${r.hangar?.cause}) | ${anomalies} | ${(r.programmesEnVol ?? []).map((x) => `${x.n} à +${x.vol} s`).join(', ')} | ${r.postePartage === undefined ? '?' : r.postePartage.length ? 'PARTAGÉ' : 'libre'} |`);
}
if (detail) {
    for (const r of rows) {
        console.log(`\n### ${r.profil} (${r.projet}) ${r.carte} ${r.avion}${r.premier ? ' (premier vol)' : ''} : ${r.renderer}, parallel ${r.parallel}`);
        for (const l of r.longues) console.log(`- ${line(l)}`);
        for (const k of r.cles ?? []) console.log(`  - clé : ${k.objet ?? k.nom} : ${Array.isArray(k.differe) ? k.differe.join(' ; ') : k.differe}`);
        for (const p of r.programmesEnVol ?? []) console.log(`- premier dessin en vol : ${p.n} à +${p.vol} s (${p.vue})${p.objets?.length ? ` : ${p.objets.join(' ; ')}` : ''}`);
        if (r.hangar) console.log(`- carte -> vol : ${line(r.hangar)}`);
        for (const l of r.hangarLongues ?? []) if (l !== r.hangar) console.log(`  - avant le vol : ${line(l)}`);
    }
}
