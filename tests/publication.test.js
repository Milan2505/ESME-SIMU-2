// Copie publiée (lot 8, tools/publication.mjs) : tout ce que le jeu lit est publié, rien de l'outillage ni des sources
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, publishedFiles, trackedFiles, isPublished } from '../tools/publication.mjs';

const published = new Set(publishedFiles());
const tracked = new Set(trackedFiles());

// Fichiers du site qui nomment d'autres fichiers
function siteSources() {
    const js = (dir) => readdirSync(resolve(ROOT, dir), { recursive: true }).filter((f) => /\.js$/.test(f)).map((f) => `${dir}/${f.replaceAll('\\', '/')}`);
    return [ 'index.html', 'manuel.html', 'manuel.js', 'simulator.js', 'sw.js', 'manifest.webmanifest', ...js('js'),
        ...readdirSync(resolve(ROOT, 'css')).map((f) => `css/${f}`) ];
}

test('cœur du site publié : page, modules, styles, bibliothèques, service worker, manuel', () => {
    for (const f of [ 'index.html', 'simulator.js', 'sw.js', 'manuel.html', 'manuel.js', 'manuel.css', 'manifest.webmanifest', '.nojekyll' ])
        assert.ok(published.has(f), f);
    for (const f of tracked) if (/^(js|css|lib)\//.test(f)) assert.ok(published.has(f), f);
});

test('tout fichier de asset/ ou data/ nommé par le code du site est publié', () => {
    const missing = [];
    for (const source of siteSources()) {
        const text = readFileSync(resolve(ROOT, source), 'utf8');
        for (const [ path ] of text.matchAll(/(?:asset|data)\/[\w\-./]+\.[a-z0-9]{2,5}\b/g)) {
            const file = path.replace(/^\.\//, '');
            // (sources citées dans les commentaires : scripts Blender, modèles AC3D d'origine)
            if (/^asset\/(blender|airport\/source)\//.test(file)) continue;
            if (tracked.has(file) && !published.has(file)) missing.push(`${source} : ${file}`);
        }
    }
    assert.deepEqual(missing, []);
});

test('jamais publiés : sources Blender et AC3D, outillage, tests, documentation', () => {
    for (const f of published) assert.doesNotMatch(f, /^(asset\/blender|asset\/airport\/source|tools|tests|docs|\.claude|\.githooks|\.vscode)\//, f);
    for (const f of [ 'package.json', 'package-lock.json', 'CLAUDE.md', 'eslint.config.js', 'playwright.config.js', 'playwright.images.config.js' ])
        assert.equal(published.has(f), false, f);
});

test('son d\'origine retiré seulement quand ses deux copies compressées sont suivies', () => {
    const only = new Set([ 'asset/sounds/x.wav', 'asset/sounds/x.ogg' ]);
    assert.equal(isPublished('asset/sounds/x.wav', only), true);
    const both = new Set([ 'asset/sounds/x.wav', 'asset/sounds/x.flac', 'asset/sounds/x.ogg', 'asset/sounds/x.m4a' ]);
    assert.equal(isPublished('asset/sounds/x.wav', both), false);
    assert.equal(isPublished('asset/sounds/x.flac', both), false);
    assert.equal(isPublished('asset/sounds/x.ogg', both), true);
});
