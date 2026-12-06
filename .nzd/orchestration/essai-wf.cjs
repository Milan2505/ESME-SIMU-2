// Essai à blanc d'un script de workflow : agents remplacés par des bouchons ; compare l'invite du premier agent à celle
// d'un script de référence (cache de reprise), montre la taille des invites et quelques lignes choisies
// node essai-wf.cjs <script> [<script de référence>] [<motif de lignes à montrer>]
const fs = require('fs');
const jouer = async (fichier, args) => {
    const texte = fs.readFileSync(fichier, 'utf8');
    const invites = [];
    const agent = async (p, o = {}) => {
        invites.push({ label: o.label, p, o: JSON.stringify(o) });
        if (!o.schema) return 'x';
        const r = {};
        for (const [k, d] of Object.entries(o.schema.properties)) r[k] = d.type === 'array' ? [] : d.type === 'boolean' ? true : d.type === 'number' ? 1 : d.enum ? d.enum[0] : 'x';
        if ('commit' in r) r.commit = 'abc1234 fix(scenery): essai';
        return r;
    };
    const parallel = (l) => Promise.all(l.map((f) => f().catch(() => null)));
    const pipeline = async (items, ...stages) => Promise.all(items.map(async (it, i) => { let v = it; for (const s of stages) v = await s(v, it, i); return v; }));
    const fn = new Function('agent', 'phase', 'log', 'args', 'budget', 'parallel', 'pipeline', 'return (async () => {' + texte.replace('export const meta = ', 'const meta = ') + '})()');
    const retour = await fn(agent, () => {}, (m) => console.log('  [log]', String(m).slice(0, 160)), args, { total: null, spent: () => 0, remaining: () => Infinity }, parallel, pipeline);
    return { invites, retour };
};
(async () => {
    const [, , script, reference, motif] = process.argv;
    const args = process.env.WF_ARGS ? JSON.parse(fs.readFileSync(process.env.WF_ARGS, 'utf8')) : undefined;
    const a = await jouer(script, args);
    console.log('retour :', a.retour && typeof a.retour === 'object' ? Object.keys(a.retour).join(', ') : a.retour);
    if (reference && reference !== '-') {
        const b = await jouer(reference, args);
        a.invites.forEach((x, i) => console.log(`  ${x.label} : ${b.invites[i] && b.invites[i].p === x.p && b.invites[i].o === x.o ? 'inchangée (cache)' : 'modifiée'}`));
    }
    for (const { label, p } of a.invites) console.log(`${label} : ${p.length} car. ; test-results/nzd : ${p.split('test-results/nzd').length - 1} ; .nzd : ${p.split('.nzd').length - 1}`);
    if (motif) for (const { label, p } of a.invites) for (const l of p.split('\n')) if (new RegExp(motif).test(l)) console.log(`--- ${label} : ${l.slice(0, 500)}${l.length > 500 ? ' […]' : ''}`);
})().catch((e) => { console.error('ERREUR', e); process.exit(1); });
