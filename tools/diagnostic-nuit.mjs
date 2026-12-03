// Séance de nuit du diagnostic (lancée par tools/diagnostic-nuit.ps1, tâche planifiée « ESME diagnostic de nuit ») :
//   node tools/diagnostic-nuit.mjs --claude=<chemin de claude.exe> [--essai] [--sans-campagne]
// 1. Sur batterie : rien (la tâche ne démarre pas sur batterie et s'arrête si le poste y passe ; vérifié ici aussi).
// 2. Copie de la séance ../ESME-SIMU-2-chantiers/diagnostic-AAAA-MM-JJ (branche chantier/diagnostic-AAAA-MM-JJ, depuis
//    origin/main : l'autre poste a pu pousser), npm ci.
// 3. Relevé : rapports des joueurs (relais), campagne npm run test:anomalies (échecs), relevés F9 de moins de 7 jours
//    (dossier Téléchargements). Chaque anomalie a une clé ; comparée à docs/diagnostics/connues.json (dans le dépôt).
// 4. Anomalies nouvelles (clé jamais vue, ou revenue après « corrigée ») : l'équipe d'agents /diagnostic est lancée
//    (claude -p "/diagnostic nuit") sur ces anomalies seulement, relevé dans test-results/diagnostic-nuit/releve.json ;
//    elle écrit le rapport docs/diagnostics/AAAA-MM-JJ.md et fusionne par le verrou.
//    Aucune anomalie nouvelle : pas d'agent ; le rapport est écrit ici, commité, check:full, npm run fusion.
//    Agents en échec (pas de rapport dans main à la fin) : rapport de repli écrit ici et fusionné de même.
// Journal de la séance : test-results/diagnostic-nuit/AAAA-MM-JJ.log de la copie de main (tools/diagnostic-nuit.ps1).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const KNOWN_FILE = 'docs/diagnostics/connues.json';
export const reportFile = (day) => `docs/diagnostics/${day}.md`;
const F9_DAYS = 7;

// ---- Parties pures (tests/diagnostic-nuit.test.js) ----

// Win32_Battery.BatteryStatus : 1 = se décharge (sur batterie) ; 2 et au-delà : secteur, en charge… ; vide : pas de batterie
export function onBatteryFromStatus(text) {
    return String(text ?? '').trim().split(/\s+/).includes('1');
}

// Clé d'une anomalie : ce qui la définit (pas la version : une anomalie connue reste connue d'une version à l'autre)
export function keyOf(a) {
    if (a.source === 'rapport') return `rapport|${a.type}|${a.appareil}`;
    if (a.source === 'campagne') return `campagne|${a.titre}`;
    return `f9|${a.fichier}`;
}

// Anomalies relevées -> { nouvelles, deja, known } ; known : connues.json mis à jour (première et dernière vue)
export function compare(found, known, day) {
    const next = structuredClone(known ?? {});
    const nouvelles = [], deja = [];
    for (const a of found) {
        const key = keyOf(a);
        const k = next[key];
        if (!k || k.statut === 'corrigee') {
            nouvelles.push({ ...a, cle: key, revenue: Boolean(k) });
            next[key] = { premiere: k?.premiere ?? day, derniere: day, statut: 'ouverte', ...(k ? { revenue: day } : {}) };
        } else {
            deja.push({ ...a, cle: key });
            next[key] = { ...k, derniere: day };
        }
    }
    return { nouvelles, deja, known: next };
}

// Échecs d'un rapport JSON de Playwright (reporter json) -> anomalies de la campagne
export function campaignFailures(report) {
    const out = [];
    const walk = (suite, path) => {
        for (const s of suite.suites ?? []) walk(s, [...path, s.title]);
        for (const spec of suite.specs ?? []) {
            for (const t of spec.tests ?? []) {
                const bad = (t.results ?? []).filter((r) => r.status === 'failed' || r.status === 'timedOut');
                if (!bad.length || t.status === 'flaky') continue;
                const message = (bad[0].error?.message ?? bad[0].status).split('\n')[0].replace(/\u001b\[[0-9;]*m/g, '').slice(0, 300);
                out.push({ source: 'campagne', titre: [...path, spec.title].filter(Boolean).join(' › '), message });
            }
        }
    };
    walk(report ?? {}, []);
    return out;
}

// Groupes de tools/rapports.mjs -> anomalies
export function reportAnomalies(groups) {
    return (groups ?? []).map((g) => ({ source: 'rapport', type: g.type, appareil: g.appareil, gravite: g.gravite, version: g.version,
        sessions: g.sessions, fois: g.fois, cartes: g.cartes }));
}

const describe = (a) => (a.source === 'rapport'
    ? `rapport des joueurs : ${a.type} (${a.appareil}, gravité ${a.gravite}, v${a.version}, ${a.sessions} session(s), ${a.fois} fois${a.cartes?.length ? `, ${a.cartes.join(', ')}` : ''})`
    : a.source === 'campagne' ? `campagne test:anomalies : ${a.titre} : ${a.message}` : `relevé F9 : ${a.fichier}`);

// Rapport de la nuit (docs/diagnostics/AAAA-MM-JJ.md) quand l'équipe d'agents ne l'écrit pas
export function reportText({ day, sources, nouvelles, deja, agents = null, version = null, main = null }) {
    const lines = [`# Diagnostic de nuit du ${day}`, '',
        `Séance automatique (tools/diagnostic-nuit.mjs, tâche planifiée « ESME diagnostic de nuit »)${version ? `, version 0.${version}` : ''}${main ? `, main ${main}` : ''}.`, '',
        '## Relevé', ''];
    for (const s of sources) lines.push(`- ${s}`);
    lines.push('', `## Anomalies nouvelles : ${nouvelles.length}`, '');
    if (!nouvelles.length) lines.push('Aucune : l\'équipe d\'agents n\'a pas été lancée.');
    for (const a of nouvelles) lines.push(`- ${describe(a)}${a.revenue ? ' (revenue après correction)' : ''}`);
    if (agents) lines.push('', '## Équipe d\'agents', '', agents);
    lines.push('', `## Anomalies déjà connues, encore vues : ${deja.length}`, '');
    for (const a of deja) lines.push(`- ${describe(a)}`);
    if (!deja.length) lines.push('Aucune.');
    return `${lines.join('\n')}\n`;
}

// ---- Séance ----

// (shell seulement pour npm : npm.cmd sous Windows ; git et PowerShell sans shell, arguments passés tels quels)
const WIN = process.platform === 'win32';
const run = (cmd, args, opts) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: WIN && cmd === 'npm', ...opts });

// sh de Git for Windows (absent du PATH de PowerShell, où tourne la tâche planifiée) : Git\bin\sh.exe à côté de git
export function findSh() {
    if (!WIN) return 'sh';
    try {
        // (git de Git\cmd, ou de Git\mingw64\bin selon le PATH)
        for (const git of run('where', ['git']).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
            for (const up of [['..'], ['..', '..']]) {
                const sh = resolve(dirname(git), ...up, 'bin', 'sh.exe');
                if (existsSync(sh)) return sh;
            }
        }
    } catch { /* where absent */ }
    return 'sh';
}

export function batteryStatus() {
    if (!WIN) return '';
    try {
        return run('powershell', ['-NoProfile', '-Command', "(Get-CimInstance Win32_Battery | ForEach-Object BatteryStatus) -join ' '"]);
    } catch { return ''; }
}

// Relevés F9 récents du dossier Téléchargements
export function recentF9(dir = join(homedir(), 'Downloads'), now = Date.now()) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => /^esme-diagnostic-.*\.json$/.test(f))
        .filter((f) => now - statSync(join(dir, f)).mtimeMs < F9_DAYS * 86400e3)
        .map((f) => ({ source: 'f9', fichier: f }));
}

export async function collect({ cwd, campaign = true, log = console.log, steps = {} }) {
    const sources = [];
    const found = [];
    // Rapports des joueurs
    try {
        const rapports = steps.reports ?? (async () => {
            const { collect: fromRelays } = await import(pathToFileURL(join(cwd, 'tools/rapports.mjs')).href);
            const { groupReports } = await import(pathToFileURL(join(cwd, 'js/AnomalyReport.js')).href);
            const messages = await fromRelays({ seconds: 30 });
            return { messages: messages.length, groups: groupReports(messages) };
        });
        const r = await rapports();
        found.push(...reportAnomalies(r.groups));
        sources.push(`rapports des joueurs (relais, 30 s) : ${r.messages} rapport(s), ${r.groups.length} groupe(s)`);
    } catch (error) {
        sources.push(`rapports des joueurs : relais injoignables (${error.message})`);
    }
    // Campagne
    if (campaign) {
        const out = join(cwd, 'test-results/diagnostic-nuit/campagne.json');
        mkdirSync(dirname(out), { recursive: true });
        const started = Date.now();
        const result = steps.campaign ? steps.campaign(out) : spawnSync('npx', ['playwright', 'test', '-c', 'playwright.anomalies.config.js', '--reporter=json'],
            { cwd, shell: WIN, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out }, stdio: 'ignore' });
        let failures = [];
        try { failures = campaignFailures(JSON.parse(readFileSync(out, 'utf8'))); } catch {
            failures = [{ source: 'campagne', titre: 'campagne test:anomalies', message: `pas de résultat lisible (code ${result?.status})` }];
        }
        found.push(...failures);
        sources.push(`campagne npm run test:anomalies : ${Math.round((Date.now() - started) / 60000)} min, ${failures.length} échec(s)`);
    } else sources.push('campagne npm run test:anomalies : non lancée (--sans-campagne)');
    // Relevés F9
    const f9 = steps.f9 ? steps.f9() : recentF9();
    found.push(...f9);
    sources.push(`relevés F9 de moins de ${F9_DAYS} jours (Téléchargements) : ${f9.length}`);
    log(`[nuit] relevé : ${found.length} anomalie(s)`);
    return { sources, found };
}

// Copie de la séance (créée depuis origin/main si besoin)
export function sessionWorktree(mainDir, day, { log = console.log } = {}) {
    const dir = resolve(mainDir, '..', `diagnostic-${day}`);
    const branch = `chantier/diagnostic-${day}`;
    if (!existsSync(dir)) {
        try { run('git', ['fetch', 'origin', 'main'], { cwd: mainDir }); } catch { log('[nuit] origin injoignable : copie depuis main locale'); }
        let base = 'main';
        try { run('git', ['rev-parse', '--verify', 'origin/main'], { cwd: mainDir }); base = 'origin/main'; } catch { /* pas d'origin */ }
        run('git', ['worktree', 'add', '-b', branch, dir, base], { cwd: mainDir });
        run('npm', ['ci', '--silent'], { cwd: dir });
    }
    return { dir, branch };
}

// Rapport commité sur la branche de la séance, check:full, fusion par le verrou
export function publish({ dir, branch, day, text, known, log = console.log, steps = {} }) {
    const write = (rel, content) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), content); };
    write(reportFile(day), text);
    write(KNOWN_FILE, `${JSON.stringify(known, null, 1)}\n`);
    const sh = steps.run ?? ((cmd, args) => spawnSync(cmd, args, { cwd: dir, shell: WIN && cmd === 'npm', stdio: 'inherit' }).status);
    sh(steps.run ? 'sh' : findSh(), ['tools/version.sh']);
    sh('git', ['add', reportFile(day), KNOWN_FILE, 'js/Version.js']);
    sh('git', ['commit', '-q', '-m', `docs(tooling): diagnostic de nuit du ${day}`, '-m',
        'Rapport de la séance automatique (tools/diagnostic-nuit.mjs) et anomalies connues mises à jour. Tests : check:full avant fusion.']);
    if (sh('npm', ['run', 'check:full']) !== 0) { log('[nuit] check:full rouge : rapport commité sur la branche, pas fusionné'); return false; }
    const ok = sh('npm', ['run', 'fusion', '--', branch]) === 0;
    log(ok ? `[nuit] rapport fusionné dans main (${reportFile(day)})` : '[nuit] fusion refusée : rapport sur la branche seulement');
    return ok;
}

export async function night({ mainDir, day, claude, campaign = true, essai = false, log = console.log, steps = {} }) {
    if (onBatteryFromStatus(steps.battery ? steps.battery() : batteryStatus())) {
        log('[nuit] poste sur batterie : séance annulée');
        return { status: 'batterie' };
    }
    if (essai) {
        log(`[nuit] essai : secteur, copie de main ${mainDir}, claude ${claude}, rapport ${reportFile(day)}`);
        return { status: 'essai' };
    }
    const { dir, branch } = (steps.worktree ?? sessionWorktree)(mainDir, day, { log });
    const { sources, found } = await collect({ cwd: dir, campaign, log, steps });
    let known = {};
    try { known = JSON.parse(readFileSync(join(dir, KNOWN_FILE), 'utf8')); } catch { /* première nuit */ }
    const { nouvelles, deja, known: next } = compare(found, known, day);
    const releve = join(dir, 'test-results/diagnostic-nuit/releve.json');
    mkdirSync(dirname(releve), { recursive: true });
    writeFileSync(releve, JSON.stringify({ jour: day, sources, nouvelles, deja, connues: next, rapport: reportFile(day) }, null, 1));
    log(`[nuit] ${nouvelles.length} nouvelle(s), ${deja.length} déjà connue(s)`);
    const publishReport = (agents) => (steps.publish ?? publish)({ dir, branch, day, known: next, log, steps,
        text: reportText({ day, sources, nouvelles, deja, agents }) });
    if (!nouvelles.length) return { status: 'rien de nouveau', published: publishReport(null) };
    // Équipe d'agents, sur les anomalies nouvelles seulement
    const code = steps.agents ? steps.agents(dir) : spawnSync(claude, ['-p', '/diagnostic nuit', ...(steps.claudeArgs ?? [])], { cwd: dir, stdio: 'inherit' }).status;
    const inMain = steps.reportInMain ? steps.reportInMain() : (() => {
        try { run('git', ['fetch', 'origin', 'main'], { cwd: mainDir }); } catch { /* hors ligne */ }
        try { run('git', ['cat-file', '-e', `main:${reportFile(day)}`], { cwd: mainDir }); return true; } catch { return false; }
    })();
    if (inMain) return { status: 'agents', code };
    log(`[nuit] pas de rapport des agents dans main (code ${code}) : rapport de repli`);
    // (copie de la séance laissée telle quelle par les agents : le repli part d'une copie neuve)
    const fallback = (steps.worktree ?? sessionWorktree)(mainDir, `${day}-rapport`, { log });
    return { status: 'repli', code, published: (steps.publish ?? publish)({ ...fallback, day, known: next, log, steps,
        text: reportText({ day, sources, nouvelles, deja, agents: `Lancée (claude -p "/diagnostic nuit"), terminée avec le code ${code} sans rapport fusionné : voir le journal de la nuit et la branche ${branch}.` }) }) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const args = process.argv.slice(2);
    const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    const mainDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const day = option('jour') ?? new Date().toLocaleDateString('sv-SE');
    const allowed = option('outils')?.split(',') ?? [];
    const result = await night({ mainDir, day, claude: option('claude') ?? 'claude', campaign: !args.includes('--sans-campagne'), essai: args.includes('--essai'),
        steps: { claudeArgs: ['--permission-mode', 'acceptEdits', ...(allowed.length ? ['--allowedTools', ...allowed] : [])] } });
    console.log(`[nuit] fin : ${result.status}`);
}
