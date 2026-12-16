// Données réelles de l'aérodrome d'Aix-les-Milles (LFMA) pour la carte « Provence » (lot 7, docs/archive/feuille-de-route.md).
// Rien de ce script n'est publié (outillage, comme package.json) ; il produit data/provence/lfma.json (section « sol »)
// et garde la trace exacte des téléchargements. Sources et licences : docs/provence-sources.md.
//
//   node tools/provence-lfma.mjs telecharger   : télécharge les sources brutes (PDF du SIA, extraction OpenStreetMap)
//                                                dans ESME-SIMU-2-sources/lfma (hors dépôt, à côté de la copie de travail),
//                                                puis les met en texte (pdftotext, s'il est installé) pour la relecture
//   node tools/provence-lfma.mjs sol           : réécrit la section « sol » de data/provence/lfma.json (voies de
//                                                circulation, aires de trafic, points d'attente, postes, bâtiments)
//                                                depuis l'extraction OpenStreetMap déjà téléchargée
//
// Les valeurs de l'AIP (piste, seuils, fréquences, points VFR…) ne sont PAS générées : elles sont relevées à la main
// dans data/provence/lfma.json, chacune avec sa source (document, AIRAC, page) ; ce script ne touche qu'à « sol ».
// Requêtes : services publics seulement, sans donnée personnelle (User-Agent générique « esme-simu-tools »).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const JSON_FILE = resolve(ROOT, 'data/provence/lfma.json');
const USER_AGENT = 'esme-simu-tools';

// Cycle AIRAC relu : 26 NOV 2026 (AIRAC AMDT 12/26 en vigueur le 29/11/2026). Pour un autre cycle, changer ces deux
// valeurs (dossier du DVD du SIA : eAIP_JJ_MMM_AAAA, AIRAC-AAAA-MM-JJ) et relire les PDF (les numéros de page changent)
const AIRAC = { dvd: 'eAIP_26_NOV_2026', cycle: 'AIRAC-2026-11-26' };
const SIA = `https://www.sia.aviation-civile.gouv.fr/media/dvd/${AIRAC.dvd}`;
const PDF = {
    [`FR-AD-2.LFMA-fr-FR_${AIRAC.cycle}.pdf`]: `${SIA}/FRANCE/${AIRAC.cycle}/pdf/FR-AD-2.LFMA-fr-FR.pdf`,      // AD 2 LFMA
    [`VAC-AD-2.LFMA_${AIRAC.cycle}.pdf`]: `${SIA}/Atlas-VAC/PDF_AIPparSSection/VAC/AD/AD-2.LFMA.pdf`,          // carte VAC
    [`FR-ENR-4.1-fr-FR_${AIRAC.cycle}.pdf`]: `${SIA}/FRANCE/${AIRAC.cycle}/pdf/FR-ENR-4.1-fr-FR.pdf`,           // VOR, NDB
    [`FR-ENR-2.1-fr-FR_${AIRAC.cycle}.pdf`]: `${SIA}/FRANCE/${AIRAC.cycle}/pdf/FR-ENR-2.1-fr-FR.pdf`,           // TMA
    [`FR-AD-2.LFML-fr-FR_${AIRAC.cycle}.pdf`]: `${SIA}/FRANCE/${AIRAC.cycle}/pdf/FR-AD-2.LFML-fr-FR.pdf`,      // Provence
};
// OpenStreetMap (ODbL) par l'API Overpass : tout objet « aeroway » dans un cadre de ~2 km autour de la piste
const OSM_FILE = 'osm-aeroway-lfma.json';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const OVERPASS_QUERY = '[out:json][timeout:60];(way["aeroway"](43.495,5.355,43.515,5.380);node["aeroway"](43.495,5.355,43.515,5.380););out tags geom;';

// Dossier des sources brutes : ESME-SIMU-2-sources/lfma, frère du dépôt principal (cherché en remontant depuis la copie de
// travail, qui peut être dans ESME-SIMU-2-chantiers/<chantier>) ; ESME_SOURCES pour un autre endroit
function sourcesDir() {
    if (process.env.ESME_SOURCES) return resolve(process.env.ESME_SOURCES, 'lfma');
    for (let dir = dirname(ROOT); ; dir = dirname(dir)) {
        const candidate = resolve(dir, 'ESME-SIMU-2-sources');
        if (existsSync(candidate)) return resolve(candidate, 'lfma');
        if (dirname(dir) === dir) return resolve(dirname(ROOT), 'ESME-SIMU-2-sources', 'lfma');
    }
}

async function download(url, file, init = {}) {
    const response = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...init.headers } });
    if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    console.log(`${file} (${(readFileSync(file).length / 1024).toFixed(0)} ko)`);
}

async function telecharger() {
    const dir = sourcesDir();
    mkdirSync(dir, { recursive: true });
    for (const [name, url] of Object.entries(PDF)) {
        const file = resolve(dir, name);
        await download(url, file);
        // Texte pour la relecture (mise en page gardée) ; pdftotext : Xpdf ou Poppler
        try {
            execFileSync('pdftotext', ['-enc', 'UTF-8', '-layout', file, file.replace(/\.pdf$/, '.utf8.txt')]);
        } catch {
            console.log('  (pdftotext absent : texte non extrait)');
        }
    }
    await download(OVERPASS, resolve(dir, OSM_FILE), {
        method: 'POST', body: new URLSearchParams({ data: OVERPASS_QUERY }),
    });
}

// --- Section « sol » depuis OpenStreetMap ---------------------------------------------------------------------------
const round = (v) => Math.round(v * 1e6) / 1e6;   // 1e-6 degré : ~0,1 m, bien assez pour un plan simplifié
const line = (e) => e.geometry.map((g) => [round(g.lat), round(g.lon)]);

function sol() {
    const raw = JSON.parse(readFileSync(resolve(sourcesDir(), OSM_FILE), 'utf8'));
    const ways = raw.elements.filter((e) => e.type === 'way');
    const nodes = raw.elements.filter((e) => e.type === 'node');
    const of = (kind) => ways.filter((e) => e.tags?.aeroway === kind);
    const point = (e) => ({ ref: e.tags.ref ?? null, lat: round(e.lat), lon: round(e.lon), osm: `node/${e.id}` });
    const byRef = (a, b) => String(a.ref).localeCompare(String(b.ref), 'fr', { numeric: true });
    const data = {
        source: `OpenStreetMap, contributeurs (ODbL 1.0, https://www.openstreetmap.org/copyright) ; extraction Overpass du ${raw.osm3s.timestamp_osm_base} (tools/provence-lfma.mjs). Plan simplifié : position approximative, à ne pas confondre avec l'AIP`,
        licence: 'ODbL-1.0',
        piste_osm: of('runway').map((e) => ({ ref: e.tags.ref, largeur_m: Number(e.tags.width) || null, revetement: e.tags.surface ?? null, axe: line(e), osm: `way/${e.id}` })),
        voies: [...of('taxiway'), ...of('taxilane')].map((e) => ({
            type: e.tags.aeroway, ref: e.tags.ref ?? null, largeur_m: Number(e.tags.width) || null, axe: line(e), osm: `way/${e.id}`,
        })),
        aires_de_trafic: of('apron').map((e) => ({ revetement: e.tags.surface ?? null, contour: line(e), osm: `way/${e.id}` })),
        points_attente: nodes.filter((e) => e.tags?.aeroway === 'holding_position').map(point).sort(byRef),
        postes: nodes.filter((e) => e.tags?.aeroway === 'parking_position').map(point).sort(byRef),
        manches_a_air: nodes.filter((e) => e.tags?.aeroway === 'windsock').map(point),
        tour: nodes.filter((e) => e.tags?.aeroway === 'tower').map(point),
        batiments: [...of('hangar'), ...of('terminal'), ...of('tower')].map((e) => ({ type: e.tags.aeroway, contour: line(e), osm: `way/${e.id}` })),
        aires_helicopteres: of('helipad').map((e) => ({ ref: e.tags.ref ?? null, contour: line(e), osm: `way/${e.id}` })),
    };
    const json = JSON.parse(readFileSync(JSON_FILE, 'utf8'));
    json.sol = data;
    writeFileSync(JSON_FILE, format(json));
    console.log(`${JSON_FILE} : sol = ${data.voies.length} voies, ${data.aires_de_trafic.length} aires de trafic, ${data.postes.length} postes`);
}

// JSON indenté, mais chaque point [lat, lon] (et toute liste de nombres) sur une ligne
function format(json) {
    return JSON.stringify(json, null, 2).replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)*)\s+\]/g, (m, inner) => `[${inner.split(/,\s+/).join(', ')}]`) + '\n';
}

const action = process.argv[2];
if (action === 'telecharger') await telecharger();
else if (action === 'sol') sol();
else console.log('Usage : node tools/provence-lfma.mjs telecharger | sol');
