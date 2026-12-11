// Petit serveur de fichiers pour les tests de bout en bout (Playwright, voir playwright.config.js) : sert le dossier du
// projet tel quel, sauf index.html où les bibliothèques du CDN (three, mqtt : import map et préchargements) sont
// remplacées par leurs copies de node_modules, aux versions épinglées dans package.json. Les tests tournent donc sans
// réseau. Seuls node_modules/three et node_modules/mqtt sont servis. Lancement à la main : node tests/e2e/server.js
import { createServer } from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// (ESME_SERVE_ROOT : autre copie servie par ce serveur, même réseau simulé ; mesure du poids avant / après, lot 8)
const ROOT = process.env.ESME_SERVE_ROOT ? resolve(process.env.ESME_SERVE_ROOT) : resolve(fileURLToPath(new URL('../..', import.meta.url)));
const PORT = Number(process.env.PORT) || 8765;   // (Playwright : port libre de chaque lancement, voir playwright.config.js ; à la main : 8765)
const PACKAGES = ['three', 'mqtt'];   // (servis depuis node_modules, versions de package.json)
const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
    '.csv': 'text/csv; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.mtl': 'text/plain', '.obj': 'text/plain',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.gif': 'image/gif', '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg',
    '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream',
    '.bin': 'application/octet-stream', '.woff2': 'font/woff2',
};

// Adresses du CDN -> copies locales, d'après les versions de package.json (un écart ferait charger le CDN : voir le test
// tests/import-map.test.js)
const pkg = JSON.parse(await fs.readFile(join(ROOT, 'package.json'), 'utf8'));
const cdnToLocal = PACKAGES.map((name) => [`https://cdn.jsdelivr.net/npm/${name}@${pkg.devDependencies[name]}/`, `/node_modules/${name}/`]);
function localize(html) {
    return cdnToLocal.reduce((text, [cdn, local]) => text.split(cdn).join(local), html);
}

// Réseau simulé (chargement robuste, 02/12/2026), coupé par défaut ; variables d'environnement du serveur :
//   ESME_NET_RATE     octets par seconde du lien, partagés par toutes les connexions (4G : ~1,1 Mo/s)
//   ESME_NET_LATENCY  ms avant le premier octet de chaque réponse
//   ESME_NET_DROP     probabilité qu'une réponse soit coupée en cours de transfert (connexion fermée)
//   ESME_NET_ERROR    probabilité d'une réponse 503
// Mise en ligne simulée : GET /__net/deploy?ms=8000 -> pendant ce temps, 30 % des fichiers de asset/ et data/ en 404 et
// 20 % en 503 (fichiers absents ou serveur occupé pendant une publication), et l'en-tête x-esme-deploy change.
// GET /__net/log -> requêtes servies (adresse, code, octets, coupure) ; GET /__net/reset -> relevé vidé.
// (aléa à graine : ESME_NET_SEED, mêmes coupures d'un lancement à l'autre)
// Compression comme GitHub Pages (rapport iPhone v587, 03/12/2026) : les .bin (data/provence/sol/, déjà en zlib) servis
// en gzip quand le navigateur l'accepte, Content-Length = taille compressée (plus grande que le fichier : incompressible).
// Net.js ne doit pas les prendre pour des réponses incomplètes (tests/e2e/provence.spec.js). ESME_NET_GZIP=0 : coupé
const GZIP = process.env.ESME_NET_GZIP !== '0';
// ESME_NET_PAGES=1 (mesure du poids, tools/mesure-poids.mjs ; lot 8) : en-têtes de cache comme GitHub Pages
// (Cache-Control: max-age=600) et réponse 304 sans corps quand l'ETag demandé (If-None-Match) est le bon : une
// revérification du service worker ne retélécharge pas un fichier inchangé. Sans : no-store, comme avant (tests)
const PAGES = process.env.ESME_NET_PAGES === '1';
const NET = {
    rate: Number(process.env.ESME_NET_RATE) || 0, latency: Number(process.env.ESME_NET_LATENCY) || 0,
    drop: Number(process.env.ESME_NET_DROP) || 0, error: Number(process.env.ESME_NET_ERROR) || 0,
};
let seed = Number(process.env.ESME_NET_SEED) || 1234567;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
let deployUntil = 0, deployCount = 0;
const netLog = [];
// Lien partagé : jeton de débit commun (seau de 64 Ko), chaque morceau attend son tour
let linkFree = 0;
function linkDelay(bytes) {
    if (!NET.rate) return 0;
    const now = Date.now();
    linkFree = Math.max(linkFree, now) + bytes / NET.rate * 1000;
    return Math.max(0, linkFree - now - 64 * 1024 / NET.rate * 1000);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Envoi d'un flux à travers le lien simulé ; coupure à un octet tiré au hasard si drop
async function sendThrough(stream, response, size, entry) {
    const cutAt = NET.drop && random() < NET.drop ? Math.floor(random() * size * 0.9) : -1;
    let sent = 0;
    for await (const chunk of stream) {
        let part = chunk;
        if (cutAt >= 0 && sent + part.length > cutAt) part = part.subarray(0, Math.max(0, cutAt - sent));
        const wait = linkDelay(part.length);
        if (wait > 0) await sleep(wait);
        if (part.length && !response.write(part)) await new Promise((resolve) => response.once('drain', resolve));
        sent += part.length;
        if (cutAt >= 0 && sent >= cutAt) {
            entry.cut = sent;
            stream.destroy();
            response.socket?.destroy();
            return;
        }
    }
    entry.bytes = sent;
    response.end();
}

function allowed(relative) {
    const parts = relative.split('/');
    if (parts[0] === 'node_modules') return parts.length > 2 && PACKAGES.includes(parts[1]);
    return parts[0] !== '.git';
}

const server = createServer(async (request, response) => {
    try {
        const url = new URL(request.url, `http://localhost:${PORT}`);
        if (url.pathname === '/__net/deploy') {
            deployUntil = Date.now() + Number(url.searchParams.get('ms') ?? 8000);
            deployCount++;
            response.writeHead(200, { 'Content-Type': 'text/plain' });
            return response.end('ok');
        }
        if (url.pathname === '/__net/log') {
            response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            return response.end(JSON.stringify(netLog));
        }
        if (url.pathname === '/__net/reset') {
            netLog.length = 0;
            response.writeHead(200, { 'Content-Type': 'text/plain' });
            return response.end('ok');
        }
        const entry = { url: url.pathname + url.search, status: 0, bytes: 0, time: Date.now() };
        netLog.length < 20000 && netLog.push(entry);
        if (NET.latency) await sleep(NET.latency);
        const data = url.pathname.startsWith('/asset/') || url.pathname.startsWith('/data/');
        if (data && Date.now() < deployUntil) {
            const r = random();
            if (r < 0.3) { entry.status = 404; return deny(response, 404); }
            if (r < 0.5) { entry.status = 503; return deny(response, 503); }
        }
        if (NET.error && random() < NET.error && url.pathname !== '/' && !url.pathname.endsWith('.html')) { entry.status = 503; return deny(response, 503); }
        let relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
        if (relative === '' || relative.endsWith('/')) relative += 'index.html';
        const file = normalize(join(ROOT, relative));
        if (!file.startsWith(ROOT + sep) || !allowed(relative.split(sep).join('/'))) return deny(response, 403);
        const stat = await fs.stat(file).catch(() => null);
        if (!stat?.isFile()) { entry.status = 404; return deny(response, 404); }
        const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
        const headers = { 'Content-Type': type, 'Cache-Control': PAGES ? 'max-age=600' : 'no-store', 'Accept-Ranges': 'bytes', 'x-esme-deploy': String(deployCount), 'ETag': `"${stat.size}-${stat.mtimeMs}"` };
        if (PAGES && request.headers['if-none-match'] === headers.ETag) {
            entry.status = 304;
            response.writeHead(304, { 'Cache-Control': headers['Cache-Control'], 'ETag': headers.ETag });
            return response.end();
        }
        if (relative === 'index.html') {
            const body = localize(await fs.readFile(file, 'utf8'));
            response.writeHead(200, { ...headers, 'Content-Length': Buffer.byteLength(body) });
            return response.end(body);
        }
        // Lecture partielle (sons, vidéos) : Chromium la demande pour les médias
        const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
        if (range && (range[1] || range[2])) {
            const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
            const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
            if (start > end || start >= stat.size) return deny(response, 416);
            response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
            entry.status = 206;
            if (NET.rate || NET.drop) return sendThrough(createReadStream(file, { start, end }), response, end - start + 1, entry);
            return createReadStream(file, { start, end }).pipe(response);
        }
        if (GZIP && extname(file).toLowerCase() === '.bin' && /gzip/.test(request.headers['accept-encoding'] ?? '')) {
            const packed = gzipSync(await fs.readFile(file));
            response.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': packed.length, 'Vary': 'Accept-Encoding' });
            entry.status = 200;
            entry.gzip = true;
            if (request.method === 'HEAD') return response.end();
            if (NET.rate || NET.drop) return sendThrough(Readable.from([packed]), response, packed.length, entry);
            return response.end(packed);
        }
        response.writeHead(200, { ...headers, 'Content-Length': stat.size });
        entry.status = 200;
        if (request.method === 'HEAD') return response.end();
        if (NET.rate || NET.drop) return sendThrough(createReadStream(file), response, stat.size, entry);
        createReadStream(file).pipe(response);
    } catch (error) {
        console.error(error);
        deny(response, 500);
    }
});
function deny(response, status) {
    response.writeHead(status, { 'Content-Type': 'text/plain' });
    response.end(String(status));
}

server.listen(PORT, '127.0.0.1', () => console.log(`Serveur de test : http://localhost:${PORT}/?test=1 (${ROOT})`));
