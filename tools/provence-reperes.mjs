// Repères du tour de piste de LFMA (carte « Provence ») relevés dans OpenStreetMap : prison de Luynes (VAC TXT 01 :
// départ en 14, virer après la prison ; arrivée en 32, l'éviter par le sud) et centre commercial survolé en vent arrière
// (VAC TXT 01 : « passer verticale centre commercial »). Écrit data/provence/lfma.json (champ reperes).
//
// Source : extrait Geofabrik PACA déjà téléchargé par tools/provence-osm.mjs (commande : node tools/provence-osm.mjs
// telecharger ; curl équivalente en tête de ce script-là), dans ESME-SIMU-2-sources/osm/. Licence ODbL 1.0
// (© les contributeurs d'OpenStreetMap).
//
// Commande : node tools/provence-reperes.mjs [--sources=<dossier>] [--extrait=<fichier .osm.pbf>]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPbf } from './osm-pbf.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const SOURCES = arg('sources', resolve(ROOT, '..', '..', 'ESME-SIMU-2-sources'));
const file = arg('extrait', (() => {
    const dir = join(SOURCES, 'osm');
    const pbf = readdirSync(dir).filter((f) => f.endsWith('.osm.pbf')).sort().pop();
    if (!pbf) throw new Error(`aucun extrait .osm.pbf dans ${dir} : node tools/provence-osm.mjs telecharger`);
    return join(dir, pbf);
})());

// Emprise de recherche : 6 km autour de l'ARP de LFMA
const ARP = { lat: 43.5052778, lon: 5.3672222 };
const BOX = { south: ARP.lat - 0.055, north: ARP.lat + 0.055, west: ARP.lon - 0.075, east: ARP.lon + 0.075 };
const inBox = (lat, lon) => lat > BOX.south && lat < BOX.north && lon > BOX.west && lon < BOX.east;

// Ce qu'on cherche : prison (amenity=prison), surfaces commerciales (shop=mall, landuse=retail, building=retail)
const wanted = (tags) => tags.amenity === 'prison' || tags.shop === 'mall' || tags.landuse === 'retail'
    || (tags.building === 'retail' && tags.name);

console.log(`Lecture de ${file}`);
const ways = [];
const refs = new Set();
readPbf(file, {
    way(id, tags, wayRefs) {
        if (!wanted(tags)) return;
        ways.push({ id, tags, refs: wayRefs });
        for (const r of wayRefs) refs.add(r);
    },
});
const nodes = new Map();
readPbf(file, {
    node(id, lat, lon) {
        if (refs.has(id)) nodes.set(id, { lat, lon });
    },
});
// Centre (moyenne des sommets) et surface approchée (m², formule du lacet dans un plan local)
const R = 6371008.8;
const shapes = ways.map((w) => {
    const pts = w.refs.map((r) => nodes.get(r)).filter(Boolean);
    if (pts.length < 3) return null;
    const lat = pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
    if (!inBox(lat, lon)) return null;
    const k = Math.cos(lat * Math.PI / 180) * R * Math.PI / 180, m = R * Math.PI / 180;
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        area += (a.lon * k) * (b.lat * m) - (b.lon * k) * (a.lat * m);
    }
    return { osm: `way/${w.id}`, tags: w.tags, lat: +lat.toFixed(6), lon: +lon.toFixed(6), area: Math.round(Math.abs(area) / 2) };
}).filter(Boolean);
for (const s of shapes.sort((a, b) => b.area - a.area).slice(0, 25)) {
    console.log(`${s.osm} ${s.lat} ${s.lon} ${s.area} m² ${s.tags.name ?? ''} ${s.tags.amenity ?? s.tags.shop ?? s.tags.landuse ?? s.tags.building}`);
}

// Prison : la plus grande surface amenity=prison ; centre commercial : la plus grande surface commerciale (supermarché
// compris) à l'est de l'axe de la piste (VAC : circuit à l'est), à 1,2 à 2,5 km de l'axe (écart d'une branche vent arrière),
// au travers de la piste (à moins de 2 km de l'ARP le long de l'axe). Axe : seuils de lfma.json (AIP)
const prison = shapes.filter((s) => s.tags.amenity === 'prison').sort((a, b) => b.area - a.area)[0];
const lfmaPath = join(ROOT, 'data', 'provence', 'lfma.json');
const lfma = JSON.parse(readFileSync(lfmaPath, 'utf8'));
const [t14, t32] = lfma.pistes[0].seuils;
const m = R * Math.PI / 180, k = Math.cos(ARP.lat * Math.PI / 180) * m;
const ax = (t32.lon - t14.lon) * k, ay = (t32.lat - t14.lat) * m, al = Math.hypot(ax, ay);
// le long de l'axe depuis l'ARP (m, vers le seuil 32) ; écart à l'axe (m, > 0 : à l'est, à gauche du cap 145)
const axis = (s) => {
    const x = (s.lon - ARP.lon) * k, y = (s.lat - ARP.lat) * m;
    return { along: (x * ax + y * ay) / al, lateral: (y * ax - x * ay) / al };
};
const mall = shapes.filter((s) => s.tags.amenity !== 'prison' && axis(s).lateral > 1200 && axis(s).lateral < 2500 && Math.abs(axis(s).along) < 2000)
    .sort((a, b) => b.area - a.area)[0];
if (!prison || !mall) throw new Error('repères introuvables dans l\'extrait');
const entry = (s, nom, usage) => ({ nom: s.tags.name ?? nom, lat: s.lat, lon: s.lon, surface_m2: s.area, osm: s.osm,
    axe_m: Object.fromEntries(Object.entries(axis(s)).map(([key, v]) => [key, Math.round(v)])), usage });
lfma.reperes = {
    source: `OpenStreetMap (ODbL 1.0, © les contributeurs d'OpenStreetMap), extrait ${file.split(/[\\/]/).pop()} ; centre : moyenne des sommets du contour (tools/provence-reperes.mjs)`,
    prison: entry(prison, 'Prison de Luynes', 'VAC TXT 01 : départ en 14, virer à gauche au-delà de la prison ; arrivée en 32, l\'éviter par le sud'),
    centre_commercial: entry(mall, 'Centre commercial', "VAC TXT 01 : vent arrière à l'est, verticale du centre commercial (choisi : la plus grande surface commerciale d'OSM à 1,2 à 2,5 km à l'est de l'axe, au travers de la piste ; la VAC le place graphiquement à ~1,5 à 2 km de l'axe : choix non relu)"),
};
// (même mise en forme que tools/provence-lfma.mjs : listes de nombres sur une ligne)
writeFileSync(lfmaPath, JSON.stringify(lfma, null, 2).replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)*)\s+\]/g, (m, inner) => `[${inner.split(/,\s+/).join(', ')}]`) + '\n');
console.log('Repères écrits :', JSON.stringify(lfma.reperes, null, 2));
