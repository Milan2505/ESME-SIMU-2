// Comparaison avant / après du banc des nuages (chantier « nuages zéro défaut », docs/nuages-zero-defaut.md §3.8) : lit
// les metriques.json de deux séries (ou de la seule série « avant ») et écrit, dans le dossier parent de la série avant :
//  - comparaison.md : par métrique, médiane, 95e centile et pire cas avant et après, nombre de scénarios au-dessus du
//    seuil ; puis la liste des scénarios en dépassement et des échecs ;
//  - index.html : page statique sans dépendance, mêmes vues côte à côte (image et séquence), métriques et verdict, filtre
//    par dimension de la matrice.
//   node tools/nuages/rapport.mjs [--avant=<dossier>] [--apres=<dossier>] [--sortie=<dossier>] [--verifier]
// --verifier : ouvre index.html dans Chromium (sans fenêtre : ne gêne pas une mesure) et vérifie que chaque image et
// chaque séquence se charge (séquence : première image décodée).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CAPTURES = resolve(ROOT, 'docs/captures/nuages-zero-defaut');

// Dimensions de la matrice montrées et filtrables (§3.2)
export const DIMENSIONS = ['profil', 'appareil', 'manoeuvre', 'position', 'meteo', 'heure', 'carte', 'prereglage', 'camera', 'evenement'];

async function facultatif(nom) {
    const f = resolve(dirname(fileURLToPath(import.meta.url)), nom);
    return existsSync(f) ? import(pathToFileURL(f).href) : null;
}

export function lireSerie(dossier) {
    const f = resolve(dossier, 'metriques.json');
    if (!existsSync(f)) return null;
    return { dossier, ...JSON.parse(readFileSync(f, 'utf8')) };
}

// Sens d'un seuil : 'max' (plus haut = pire), 'min' (plus bas = pire, ex. i/s), 'relatif' (comme max)
// (sans max ni min, le sens de la métrique : METRIQUES[nom].sens de metriques.mjs, 'haut' = plus grand vaut mieux)
const sens = (seuil, info = null) => (seuil?.min !== undefined && seuil?.max === undefined ? 'min' : seuil?.max === undefined && info?.sens === 'haut' ? 'min' : 'max');
const nomDepassement = (d) => d.nom ?? d.metrique ?? d.name;
function centile(v, p) {
    const s = v.filter(Number.isFinite).sort((a, b) => a - b);
    if (!s.length) return null;
    return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}
const valeursDe = (serie, nom) => (serie ? Object.values(serie.scenarios).filter((e) => !e.echec).map((e) => e.valeurs?.[nom]).filter(Number.isFinite) : []);
const dessus = (serie, nom) => (serie ? Object.values(serie.scenarios).filter((e) => !e.echec && e.verdict?.depassements?.some((d) => nomDepassement(d) === nom)).length : null);

// Statistiques d'une métrique dans une série : médiane, 95e centile, pire cas (selon le sens du seuil), au-dessus du seuil
export function statistiques(serie, nom, seuil, info = null) {
    const v = valeursDe(serie, nom);
    if (!serie) return null;
    const s = sens(seuil, info);
    return {
        n: v.length, mediane: centile(v, 0.5), p95: s === 'min' ? centile(v, 0.05) : centile(v, 0.95),
        pire: v.length ? (s === 'min' ? Math.min(...v) : Math.max(...v)) : null, dessus: dessus(serie, nom),
    };
}

function texteSeuil(s) {
    if (!s) return '-';
    if (s.max !== undefined) return `≤ ${s.max}${s.unite ? ` ${s.unite}` : ''}`;
    if (s.min !== undefined) return `≥ ${s.min}${s.unite ? ` ${s.unite}` : ''}`;
    if (s.relatif) return `≤ ${s.relatif.facteur} × ${s.relatif.serie}`;
    return '-';
}
const f = (v) => (v === null || v === undefined ? '-' : Number.isInteger(v) ? String(v) : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3));

function descriptionSerie(nom, s) {
    if (!s) return `- ${nom} : absente`;
    const e = Object.values(s.scenarios), echecs = e.filter((x) => x.echec).length;
    const cartes = Object.entries(s.cartesGraphiques ?? {}).map(([p, c]) => `${p} : ${c}`).join(' ; ') || s.carteGraphique || '?';
    return `- ${nom} (${relative(ROOT, s.dossier).replaceAll('\\', '/')}) : lot${s.lots?.length > 1 ? `s ${s.lots.join(", ")}` : ` ${s.lot}`}, ${e.length} scénarios dont ${echecs} en échec, commit ${s.commit?.id?.slice(0, 7) ?? (s.simulation ? 'simulation' : '?')}${s.commit?.modifie ? ' (copie modifiée)' : ''}, ${s.date?.slice(0, 16).replace('T', ' ') ?? '?'}, carte graphique ${cartes}`;
}

export function comparaisonMd(avant, apres, { metriques = null, seuils = {}, infos = {} } = {}) {
    const noms = metriques ?? [...new Set([avant, apres].filter(Boolean).flatMap((s) => Object.values(s.scenarios).flatMap((e) => Object.keys(e.valeurs ?? {}))))];
    const l = ['# Nuages zéro défaut : comparaison avant / après', '',
        'Écrit par `node tools/nuages/rapport.mjs` (ne pas modifier à la main). Seuils : `tools/nuages/seuils.mjs`. Vues côte à côte : `index.html`.', '',
        '## Séries', '', descriptionSerie('avant', avant), descriptionSerie('après', apres), '',
        '## Par métrique', '',
        '« Au-dessus » : scénarios dont le verdict relève un dépassement de cette métrique. Pire cas : le plus haut (le plus bas pour un seuil minimal).', '',
        '| Métrique | Seuil | Médiane avant | Médiane après | 95e centile avant | 95e centile après | Pire avant | Pire après | Au-dessus avant | Au-dessus après |',
        '|---|---|---|---|---|---|---|---|---|---|'];
    for (const nom of noms) {
        const a = statistiques(avant, nom, seuils[nom], infos[nom]), b = statistiques(apres, nom, seuils[nom], infos[nom]);
        l.push(`| \`${nom}\` | ${texteSeuil(seuils[nom])} | ${f(a?.mediane)} | ${f(b?.mediane)} | ${f(a?.p95)} | ${f(b?.p95)} | ${f(a?.pire)} | ${f(b?.pire)} | ${f(a?.dessus)} | ${f(b?.dessus)} |`);
    }
    for (const [titre, s] of [['après', apres], ['avant', avant]]) {
        if (!s) continue;
        const e = Object.entries(s.scenarios);
        const dep = e.filter(([, x]) => !x.echec && x.verdict && !x.verdict.ok);
        l.push('', `## Scénarios en dépassement (${titre}) : ${dep.length} sur ${e.length}`, '');
        if (!dep.length) l.push('Aucun.');
        for (const [id, x] of dep) {
            const d = (x.verdict.depassements ?? []).map((d) => `\`${nomDepassement(d)}\` ${f(d.valeur)}${d.seuil !== undefined ? ` (seuil ${f(typeof d.seuil === 'object' ? d.seuil.max ?? d.seuil.min : d.seuil)})` : ''}`);
            l.push(`- ${id} : ${d.join(', ')}`);
        }
        const ech = e.filter(([, x]) => x.echec);
        if (ech.length) {
            l.push('', `### Échecs (${titre}) : ${ech.length}`, '');
            for (const [id, x] of ech) l.push(`- ${id} : ${x.raison}`);
        }
    }
    return `${l.join('\n')}\n`;
}

// Données de la page : par scénario, dimensions et, pour chaque série, valeurs, verdict, fichiers (chemins relatifs à la page)
function donneesPage(avant, apres, sortie, seuils, metriques) {
    const ids = [...new Set([avant, apres].filter(Boolean).flatMap((s) => s.ordre ?? Object.keys(s.scenarios)))].filter((id) => avant?.scenarios[id] || apres?.scenarios[id]);
    const cote = (s, id) => {
        const e = s?.scenarios[id];
        if (!e) return null;
        const chemin = (x) => (x ? relative(sortie, resolve(s.dossier, x)).replaceAll('\\', '/') : null);
        return { valeurs: e.valeurs ?? {}, verdict: e.verdict ?? null, echec: e.echec ? e.raison : null, image: chemin(e.fichiers?.image), sequence: chemin(e.fichiers?.sequence), compose: e.etat?.compose ?? false };
    };
    const seuilsTexte = Object.fromEntries(Object.entries(seuils).map(([k, s]) => [k, { texte: texteSeuil(s), sens: sens(s) }]));
    return {
        dimensions: DIMENSIONS, metriques, seuils: seuilsTexte,
        series: { avant: avant ? descriptionSerie('avant', avant).slice(2) : null, apres: apres ? descriptionSerie('après', apres).slice(2) : null },
        scenarios: ids.map((id) => ({ id, dim: (avant?.scenarios[id] ?? apres?.scenarios[id]).scenario ?? {}, avant: cote(avant, id), apres: cote(apres, id) })),
    };
}

export function indexHtml(donnees) {
    const json = JSON.stringify(donnees).replaceAll('<', '\\u003c');
    return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nuages zéro défaut : avant / après</title>
<style>
body { font: 14px/1.4 system-ui, sans-serif; margin: 0; background: #15181c; color: #dde3ea; }
header { position: sticky; top: 0; background: #1d2228; padding: 10px 16px; border-bottom: 1px solid #333; z-index: 1; }
h1 { font-size: 18px; margin: 0 0 6px; }
.series { font-size: 12px; color: #9aa6b2; }
.filtres { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; align-items: center; }
.filtres label { font-size: 12px; color: #9aa6b2; }
select { background: #262c33; color: #dde3ea; border: 1px solid #3a424b; border-radius: 4px; padding: 2px 4px; }
main { padding: 12px 16px; }
.carte { background: #1d2228; border: 1px solid #2d343c; border-radius: 6px; margin-bottom: 16px; padding: 10px; }
.carte h2 { font-size: 13px; margin: 0 0 4px; font-family: ui-monospace, monospace; word-break: break-all; }
.dims { font-size: 12px; color: #9aa6b2; margin-bottom: 8px; }
.cotes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.cote h3 { font-size: 12px; margin: 0 0 4px; color: #9aa6b2; }
.medias { display: flex; gap: 6px; align-items: flex-start; flex-wrap: wrap; }
.medias img.image { width: 480px; max-width: 100%; height: auto; background: #000; }
.medias .sequence { width: 512px; max-width: 100%; aspect-ratio: 16 / 9; height: auto; image-rendering: pixelated; background: #000; }   /* (cadrage de 256 × 144 agrandi 2 fois : à 256, les commandes de la vidéo cachaient la moitié du nuage) */
.vide { color: #6c7680; font-style: italic; }
table { border-collapse: collapse; font-size: 12px; margin-top: 8px; width: 100%; }
td, th { border-bottom: 1px solid #2d343c; padding: 2px 6px; text-align: right; }
td:first-child, th:first-child { text-align: left; font-family: ui-monospace, monospace; }
.ko { color: #ff7b72; font-weight: 600; }
.badge { display: inline-block; border-radius: 3px; padding: 0 6px; font-size: 11px; margin-left: 6px; }
.badge.ok { background: #1f6f3f; } .badge.ko { background: #8b2b25; color: #fff; } .badge.echec { background: #6b4e00; }
#compte { font-size: 12px; color: #9aa6b2; margin-left: auto; }
</style>
</head>
<body>
<header>
<h1>Nuages zéro défaut : avant / après</h1>
<div class="series" id="series"></div>
<div class="filtres" id="filtres"></div>
</header>
<main id="liste"></main>
<script type="application/json" id="donnees">${json}</script>
<script>
// Page statique écrite par tools/nuages/rapport.mjs : rien à charger d'autre que les images et séquences des séries
const D = JSON.parse(document.getElementById('donnees').textContent);
const tout = new URLSearchParams(location.search).has('tout');   // (vérification : tout charger, sans attendre le défilement)
const el = (tag, attrs = {}, ...enfants) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); } for (const c of enfants) if (c) e.append(c); return e; };
document.getElementById('series').append(...['avant', 'apres'].map((k) => el('div', { text: D.series[k] ? (k === 'avant' ? 'Avant : ' : 'Après : ') + D.series[k] : (k === 'avant' ? 'Avant : absente' : 'Après : absente') })));
const choix = {};
const filtres = document.getElementById('filtres');
for (const dim of D.dimensions) {
    const valeurs = [...new Set(D.scenarios.map((s) => String(s.dim[dim] ?? '-')))].sort();
    if (valeurs.length < 2) continue;
    const s = el('select', { 'data-dim': dim }, el('option', { value: '', text: 'tous' }), ...valeurs.map((v) => el('option', { value: v, text: v })));
    s.onchange = () => { choix[dim] = s.value; montrer(); };
    filtres.append(el('label', { text: dim + ' ' }, s));
}
const verdictSel = el('select', {}, ...[['', 'tous'], ['ko-apres', 'dépassement après'], ['ko-avant', 'dépassement avant'], ['echec', 'échec'], ['ok', 'sous les seuils']].map(([v, t]) => el('option', { value: v, text: t })));
verdictSel.onchange = () => montrer();
filtres.append(el('label', { text: 'verdict ' }, verdictSel), el('span', { id: 'compte' }));
const ko = (c, nom) => !!c?.verdict?.depassements?.some((d) => (d.nom ?? d.metrique ?? d.name) === nom);
const nombre = (v) => (v === null || v === undefined ? '-' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3));
function badge(c) {
    if (!c) return el('span', { class: 'badge', text: 'absent' });
    if (c.echec) return el('span', { class: 'badge echec', text: 'échec' });
    return c.verdict?.ok ? el('span', { class: 'badge ok', text: 'sous les seuils' }) : el('span', { class: 'badge ko', text: (c.verdict?.depassements?.length ?? '?') + ' dépassement(s)' });
}
const observateur = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { for (const e of es) { if (e.isIntersecting) e.target.play?.().catch(() => {}); else e.target.pause?.(); } }) : null;
function medias(c) {
    const m = el('div', { class: 'medias' });
    if (!c) { m.append(el('span', { class: 'vide', text: 'pas dans cette série' })); return m; }
    if (c.echec) m.append(el('div', { class: 'vide', text: 'échec : ' + c.echec }));
    if (c.image) m.append(el('img', { class: 'image', src: c.image, alt: 'image', loading: tout ? 'eager' : 'lazy' }));
    if (c.sequence) {
        if (/\\.webm$/i.test(c.sequence)) {
            const v = el('video', { class: 'sequence', src: c.sequence, muted: '', loop: '', playsinline: '', controls: '', preload: tout ? 'auto' : 'metadata' });
            v.muted = true;
            observateur?.observe(v);
            m.append(v);
        } else m.append(el('img', { class: 'sequence', src: c.sequence, alt: 'séquence', loading: tout ? 'eager' : 'lazy' }));
    }
    return m;
}
function tableau(s) {
    const noms = D.metriques ?? [...new Set([s.avant, s.apres].filter(Boolean).flatMap((c) => Object.keys(c.valeurs)))];
    const t = el('table', {}, el('tr', {}, el('th', { text: 'métrique' }), el('th', { text: 'avant' }), el('th', { text: 'après' }), el('th', { text: 'seuil' })));
    for (const n of noms) {
        const a = s.avant?.valeurs?.[n], b = s.apres?.valeurs?.[n];
        if ((a === undefined || a === null) && (b === undefined || b === null)) continue;
        t.append(el('tr', {}, el('td', { text: n }), el('td', { class: ko(s.avant, n) ? 'ko' : '', text: nombre(a) }), el('td', { class: ko(s.apres, n) ? 'ko' : '', text: nombre(b) }), el('td', { text: D.seuils[n]?.texte ?? '-' })));
    }
    return t;
}
const cartes = D.scenarios.map((s) => {
    const dims = D.dimensions.filter((d) => s.dim[d] !== undefined && s.dim[d] !== null).map((d) => d + ' ' + s.dim[d]).join(' · ');
    const carte = el('section', { class: 'carte', id: s.id },
        el('h2', { text: s.id }, badge(s.avant), badge(s.apres)),
        el('div', { class: 'dims', text: dims + ((s.avant?.compose || s.apres?.compose) ? ' · composé par le pilote' : '') }),
        el('div', { class: 'cotes' }, el('div', { class: 'cote' }, el('h3', { text: 'avant' }), medias(s.avant)), el('div', { class: 'cote' }, el('h3', { text: 'après' }), medias(s.apres))),
        tableau(s));
    return { s, carte };
});
document.getElementById('liste').append(...cartes.map((c) => c.carte));
function montrer() {
    let n = 0;
    for (const { s, carte } of cartes) {
        let ok = D.dimensions.every((d) => !choix[d] || String(s.dim[d] ?? '-') === choix[d]);
        const v = verdictSel.value;
        if (v === 'ko-apres') ok &&= !!s.apres && !s.apres.echec && s.apres.verdict && !s.apres.verdict.ok;
        if (v === 'ko-avant') ok &&= !!s.avant && !s.avant.echec && s.avant.verdict && !s.avant.verdict.ok;
        if (v === 'echec') ok &&= !!(s.avant?.echec || s.apres?.echec);
        if (v === 'ok') ok &&= [s.avant, s.apres].filter(Boolean).every((c) => !c.echec && c.verdict?.ok);
        carte.hidden = !ok;
        if (ok) n++;
    }
    document.getElementById('compte').textContent = n + ' / ' + cartes.length + ' scénarios';
}
montrer();
</script>
</body>
</html>
`;
}

// Vérification de la page dans Chromium : chaque image chargée (naturalWidth > 0), chaque séquence décodée
// (WebM : readyState ≥ 2 et durée ; GIF : image chargée) -> { images, sequences, erreurs }
export async function verifierPage(fichier) {
    const { chromium } = await import('../mesure-commun.mjs');
    const navigateur = await chromium.launch({ headless: true });
    try {
        const page = await navigateur.newPage();
        await page.goto(`${pathToFileURL(fichier).href}?tout`);
        return await page.evaluate(async () => {
            const fin = Date.now() + 120_000;
            const imgs = [...document.querySelectorAll('img')], vids = [...document.querySelectorAll('video')];
            const pret = () => imgs.every((i) => i.complete) && vids.every((v) => v.readyState >= 2 || v.error);
            while (!pret() && Date.now() < fin) await new Promise((r) => setTimeout(r, 200));
            const erreurs = [];
            const r = { images: { ok: 0, ko: 0 }, sequences: { ok: 0, ko: 0, webm: 0, gif: 0 }, erreurs };
            for (const i of imgs) {
                const seq = i.classList.contains('sequence'), bon = i.complete && i.naturalWidth > 0;
                const k = seq ? r.sequences : r.images;
                if (bon) k.ok++; else { k.ko++; erreurs.push(i.getAttribute('src')); }
                if (seq) r.sequences.gif++;
            }
            for (const v of vids) {
                r.sequences.webm++;
                if (v.readyState >= 2 && !v.error && v.videoWidth > 0 && v.duration > 0) r.sequences.ok++; else { r.sequences.ko++; erreurs.push(`${v.getAttribute('src')} (${v.error?.message ?? `readyState ${v.readyState}`})`); }
            }
            const v = vids[0];
            if (v) r.exempleWebm = { largeur: v.videoWidth, hauteur: v.videoHeight, duree: v.duration };
            r.cartes = document.querySelectorAll('section.carte').length;
            return r;
        });
    } finally {
        await navigateur.close();
    }
}

export async function rapport({ avant: dAvant, apres: dApres, sortie } = {}) {
    dAvant = resolve(dAvant ?? resolve(CAPTURES, 'avant'));
    dApres = dApres ? resolve(dApres) : (existsSync(resolve(dirname(dAvant), 'apres', 'metriques.json')) ? resolve(dirname(dAvant), 'apres') : null);
    sortie = resolve(sortie ?? dirname(dAvant));
    const avant = lireSerie(dAvant), apres = dApres ? lireSerie(dApres) : null;
    if (!avant && !apres) throw new Error(`aucune série : ${dAvant}${dApres ? `, ${dApres}` : ''}`);
    const mSeuils = await facultatif('seuils.mjs'), mMetriques = await facultatif('metriques.mjs');
    const seuils = mSeuils?.SEUILS ?? {};
    const liste = mMetriques?.METRIQUES ? (Array.isArray(mMetriques.METRIQUES) ? mMetriques.METRIQUES.map((m) => (typeof m === 'string' ? m : m.nom)) : Object.keys(mMetriques.METRIQUES)) : null;
    mkdirSync(sortie, { recursive: true });
    const md = resolve(sortie, 'comparaison.md'), html = resolve(sortie, 'index.html');
    const infos = mMetriques?.METRIQUES && !Array.isArray(mMetriques.METRIQUES) ? mMetriques.METRIQUES : {};
    writeFileSync(md, comparaisonMd(avant, apres, { metriques: liste, seuils, infos }));
    writeFileSync(html, indexHtml(donneesPage(avant, apres, sortie, seuils, liste)));
    return { md, html, avant: !!avant, apres: !!apres };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const args = process.argv.slice(2);
    const o = (n) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
    const r = await rapport({ avant: o('avant'), apres: o('apres'), sortie: o('sortie') });
    console.log(`[rapport] ${relative(ROOT, r.md)}, ${relative(ROOT, r.html)} (avant ${r.avant ? 'lue' : 'absente'}, après ${r.apres ? 'lue' : 'absente'})`);
    if (args.includes('--verifier')) {
        const v = await verifierPage(r.html);
        console.log(`[rapport] page dans Chromium : ${v.cartes} scénarios, images ${v.images.ok} chargées / ${v.images.ko} en échec, séquences ${v.sequences.ok} lues / ${v.sequences.ko} en échec (WebM ${v.sequences.webm}, GIF ${v.sequences.gif})${v.exempleWebm ? `, WebM ${v.exempleWebm.largeur} × ${v.exempleWebm.hauteur} ${v.exempleWebm.duree.toFixed(2)} s` : ''}`);
        if (v.erreurs.length) console.log(`   en échec : ${v.erreurs.slice(0, 5).join(' | ')}`);
        process.exit(v.images.ko + v.sequences.ko ? 1 : 0);
    }
}
