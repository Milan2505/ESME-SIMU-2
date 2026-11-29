// Analyse d'une trace de tools/mesure-menu.mjs --trace : chaque image de plus de 50 ms attribuée à sa cause.
//   node --max-old-space-size=12000 tools/mesure-menu-analyse.mjs <étiquette> [seuil ms]
//   node --max-old-space-size=12000 tools/mesure-menu-analyse.mjs <étiquette> --fenetre <de ms> <à ms> [durée min ms]
// Pour chaque image : temps du profileur V8 du fil principal par catégorie (shaders, textures, décodage audio, GLB/OBJ,
// ramasse-miettes, code du jeu par fichier...), fonctions du jeu sur la pile, événements de la trace (tâches, GC, vidéo,
// décodage d'images), et côté processus GPU : plus longue tâche et présentation de la fenêtre (DXGI Present) pendant
// l'image. --fenetre : liste des événements entre deux instants (ms depuis l'affichage du menu), tous fils confondus.
// Sortie : test-results/mesure-menu/results/<étiquette>-analyse.json et un résumé lisible.
import { closeSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { out } from './mesure-commun.mjs';

const [tag, ...args] = process.argv.slice(2);
const res = JSON.parse(readFileSync(out('results', `${tag}.json`), 'utf8'));
// (trace lue ligne par ligne : Chrome écrit un événement par ligne, et une trace de 30 s dépasse souvent la taille
// d'une chaîne de Node ; événements sans durée des autres processus que la page et le GPU laissés de côté)
const events = [];
{
    const fd = openSync(out('traces', `${tag}.json`), 'r'), chunk = Buffer.alloc(1 << 24);
    let rest = '', read;
    const take = (line) => {
        line = line.trim().replace(/,$/, '');
        if (!line.startsWith('{"')) return;
        try { events.push(JSON.parse(line)); } catch { /* en-tête ou fin du fichier */ }
    };
    while ((read = readSync(fd, chunk, 0, chunk.length, null)) > 0) {
        const text = rest + chunk.toString('utf8', 0, read);
        const lines = text.split('\n');
        rest = lines.pop();
        for (const line of lines) take(line);
    }
    take(rest);
    closeSync(fd);
}

const mark = events.find((e) => e.name === 'esme-menu' && e.cat?.includes('user_timing'));
if (!mark) throw new Error('marque esme-menu absente');
const pid = mark.pid;
const threadNames = new Map(), processNames = new Map();
for (const e of events) {
    if (e.ph === 'M' && e.name === 'thread_name') threadNames.set(`${e.pid}:${e.tid}`, e.args.name);
    if (e.ph === 'M' && e.name === 'process_name') processNames.set(e.pid, e.args.name);
}
const tid = Number([...threadNames].find(([k, n]) => k.startsWith(`${pid}:`) && n === 'CrRendererMain')?.[0].split(':')[1]);
const toPerf = (ts) => (ts - mark.ts) / 1000 + res.menuShownMs;   // µs de la trace -> ms de performance.now (marque posée à menuAt)

if (args[0] === '--fenetre') {
    const lo = Number(args[1]), hi = Number(args[2]), min = Number(args[3] ?? 1);
    const rows = [];
    for (const e of events) {
        if (!['X', 'B', 'I', 'i'].includes(e.ph)) continue;
        const s = (e.ts - mark.ts) / 1000, d = (e.dur ?? 0) / 1000;
        if (s + d < lo || s > hi || d < min) continue;
        const thread = `${processNames.get(e.pid) ?? e.pid}/${threadNames.get(`${e.pid}:${e.tid}`) ?? e.tid}`;
        rows.push([s, d, thread, e.name, JSON.stringify(e.args?.data ?? e.args ?? {}).slice(0, 160)]);
    }
    rows.sort((x, y) => x[0] - y[0]);
    for (const r of rows) console.log(`${r[0].toFixed(1).padStart(8)} +${r[1].toFixed(1).padStart(6)}  ${r[2].slice(0, 32).padEnd(32)} ${r[3]}  ${r[4]}`);
    process.exit(0);
}
const LIMIT = Number(args[0] ?? 50);

// Événements complets du fil principal ; tâches et présentations du processus GPU
const main = [], gpu = [], presents = [];
const open = [];
const gpuPid = [...processNames].find(([, n]) => n === 'GPU Process')?.[0];
for (const e of events) {
    if (e.pid === gpuPid && e.ph === 'X') {
        if (e.name === 'ThreadControllerImpl::RunTask' && threadNames.get(`${e.pid}:${e.tid}`) === 'CrGpuMain') gpu.push({ s: toPerf(e.ts), d: e.dur / 1000, src: e.args?.src_func });
        if (/Present/.test(e.name) && e.dur > 1000) presents.push({ s: toPerf(e.ts), d: e.dur / 1000, name: e.name });
    }
    if (e.pid !== pid || e.tid !== tid) continue;
    if (e.ph === 'X') main.push({ name: e.name, s: toPerf(e.ts), d: (e.dur ?? 0) / 1000, args: e.args });
    else if (e.ph === 'B') open.push(e);
    else if (e.ph === 'E') {
        const b = open.pop();
        if (b) main.push({ name: b.name, s: toPerf(b.ts), d: (e.ts - b.ts) / 1000, args: b.args });
    }
}
// Échantillons du profileur V8 du fil principal
const profiles = new Map();
for (const e of events) {
    if (e.name === 'Profile' && e.pid === pid) profiles.set(e.id, { tid: e.tid, nodes: new Map(), samples: [], t: e.args.data.startTime });
}
for (const e of events) {
    if (e.name !== 'ProfileChunk' || e.pid !== pid) continue;
    const p = profiles.get(e.id);
    if (!p) continue;
    const cp = e.args.data.cpuProfile ?? {};
    for (const n of cp.nodes ?? []) p.nodes.set(n.id, n);
    const deltas = e.args.data.timeDeltas ?? [];
    (cp.samples ?? []).forEach((id, i) => { p.t += deltas[i] ?? 0; p.samples.push([toPerf(p.t), id]); });
}
const prof = [...profiles.values()].find((p) => p.tid === tid) ?? [...profiles.values()].sort((a, b) => b.samples.length - a.samples.length)[0] ?? { samples: [], nodes: new Map() };
const short = (url) => (url ?? '').replace(/^https?:\/\/[^/]+\//, '').replace(/^node_modules\/three\/(build|examples\/jsm)\//, 'three/');
const frameName = (n) => `${n.callFrame.functionName || '(anon)'} ${short(n.callFrame.url)}${n.callFrame.url ? ':' + (n.callFrame.lineNumber + 1) : ''}`;
const stackOf = (id) => { const s = []; let n = prof.nodes.get(id); while (n) { s.push(n); n = prof.nodes.get(n.parent); } return s; };
const isProject = (n) => /(^|\/)(simulator\.js|js\/)/.test(short(n.callFrame.url)) && !short(n.callFrame.url).startsWith('three/');

function category(stack) {
    const leaf = stack[0], fn = leaf.callFrame.functionName, all = stack.map((n) => n.callFrame.functionName);
    if (fn === '(garbage collector)') return 'ramasse-miettes';
    if (fn === '(idle)' || fn === '(program)' || fn === '(root)') return fn;
    if (/^(linkProgram|compileShader|getProgramParameter|getShaderParameter|getProgramInfoLog|getShaderInfoLog|shaderSource|attachShader|getUniformLocation|getActiveUniform|getAttribLocation|getActiveAttrib)$/.test(fn)) return 'shaders (WebGL)';
    if (/^(texImage2D|texSubImage2D|texImage3D|texStorage2D|compressedTexImage2D|generateMipmap|texSubImage3D|copyTexSubImage2D)$/.test(fn)) return 'textures (WebGL)';
    if (/^(bufferData|bufferSubData)$/.test(fn)) return 'tampons (WebGL)';
    if (/^(drawElements|drawArrays|drawElementsInstanced|drawArraysInstanced|clear|blitFramebuffer|readPixels|finish|flush|invalidateFramebuffer)$/.test(fn)) return 'dessin (WebGL)';
    if (/^[a-z]+[A-Z0-9].*$/.test(fn) && leaf.callFrame.url === '' && all.some((f) => /^(render|renderBufferDirect|setProgram)/.test(f))) return 'autres appels WebGL';
    if (fn === 'decodeAudioData') return 'décodage audio';
    if (/^(AudioContext|webkitAudioContext)$/.test(fn)) return 'création du contexte audio';
    const urls = stack.map((n) => short(n.callFrame.url));
    if (urls.some((u) => /GLTFLoader|DRACOLoader|OBJLoader|MTLLoader/.test(u))) return 'chargement 3D (GLB/OBJ)';
    if (urls.some((u) => /ez-tree/.test(u))) return 'arbres EZ-Tree';
    if (urls.some((u) => /Journal|MemoryInventory|MemoryWatch/.test(u))) return 'journal / inventaire mémoire';
    if (urls.some((u) => /RadioVoices|VoiceWorker|onnx/.test(u))) return 'voix Piper';
    if (all.some((f) => /^(compile|compileAsync|getProgram|WebGLProgram|onFirstUse|getProgramInfoLog)$/.test(f)) && urls.some((u) => u.startsWith('three/'))) return 'three : préparation des programmes';
    if (urls.some((u) => u.startsWith('three/'))) return 'three (autre)';
    if (stack.some(isProject)) return 'jeu : ' + short(stack.find(isProject).callFrame.url);
    return 'autre JS / natif';
}

function analyzeWindow(a, b) {
    const cats = new Map(), selfs = new Map(), proj = new Map();
    let n = 0;
    for (let i = 0; i < prof.samples.length; i++) {
        const [t, id] = prof.samples[i];
        if (t < a || t > b) continue;
        const dt = i + 1 < prof.samples.length ? Math.min(5, prof.samples[i + 1][0] - t) : 0.5;
        const st = stackOf(id);
        if (!st.length) continue;
        const c = category(st);
        cats.set(c, (cats.get(c) ?? 0) + dt);
        const leafName = frameName(st[0]);
        selfs.set(leafName, (selfs.get(leafName) ?? 0) + dt);
        const pj = st.filter(isProject).reverse().slice(0, 3).map((x) => x.callFrame.functionName || '(anon)').join(' > ');
        if (pj) proj.set(pj, (proj.get(pj) ?? 0) + dt);
        n++;
    }
    const ev = new Map();
    for (const e of main) {
        if (e.s + e.d < a || e.s > b || e.d < 2) continue;
        if (/^(RunTask|ThreadControllerImpl::RunTask|ThreadPool|SequenceManager|RunMicrotasks|v8.run|ProfileChunk|Profile)$/.test(e.name)) continue;
        const k = e.name + (e.name === 'EvaluateScript' || e.name === 'v8.compile' ? ' ' + short(e.args?.data?.url ?? e.args?.fileName ?? '') : '');
        const d = Math.min(b, e.s + e.d) - Math.max(a, e.s);
        if (!ev.has(k)) ev.set(k, { ms: 0, n: 0 });
        ev.get(k).ms += d; ev.get(k).n++;
    }
    const top = (m, k = 6) => [...m].sort((x, y) => (y[1].ms ?? y[1]) - (x[1].ms ?? x[1])).slice(0, k).map(([name, v]) => `${Math.round(v.ms ?? v)} ms ${name}${v.n ? ` (×${v.n})` : ''}`);
    const overlap = (list) => list.filter((x) => x.s < b && x.s + x.d > a).sort((x, y) => y.d - x.d)[0];
    const g = overlap(gpu), p = overlap(presents);
    return { samples: n, causes: top(cats, 8), self: top(selfs, 8), jeu: top(proj, 6), evenements: top(ev, 10),
        gpu: g ? `${Math.round(g.d)} ms ${g.src}` : '', present: p ? `${Math.round(p.d)} ms ${p.name}` : '' };
}

const result = { tag, menuShownMs: res.menuShownMs, frames: [] };
for (const l of res.long.filter((x) => x.ms > LIMIT)) result.frames.push({ at: l.at, ms: l.ms, filPrincipal: l.main, ...analyzeWindow(l.start, l.end) });
result.dessinSuspendu = res.drawnLong.filter((d) => !res.long.some((l) => Math.abs(l.at - d.at) < 30 && l.ms >= d.ms - 20));
result.total30s = analyzeWindow(res.menuShownMs, res.menuShownMs + 30000);
writeFileSync(out('results', `${tag}-analyse.json`), JSON.stringify(result, null, 1));
for (const f of result.frames) {
    console.log(`\n=== ${f.at} ms : image de ${f.ms} ms (fil principal bloqué ${f.filPrincipal} ms ; GPU ${f.gpu || '-'} ; présentation ${f.present || '-'})`);
    console.log('  causes : ' + f.causes.join(' | '));
    console.log('  jeu    : ' + f.jeu.join(' | '));
    console.log('  feuilles: ' + f.self.join(' | '));
    console.log('  trace  : ' + f.evenements.join(' | '));
}
console.log('\n=== dessin suspendu (sans trou de requestAnimationFrame) : ' + JSON.stringify(result.dessinSuspendu));
console.log('=== 30 s : ' + result.total30s.causes.join(' | '));
