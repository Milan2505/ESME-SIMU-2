// Séance de nuit du diagnostic (tools/diagnostic-nuit.mjs) : batterie, anomalies nouvelles ou connues, agents lancés
// seulement s'il y a du nouveau, rapport docs/diagnostics/AAAA-MM-JJ.md écrit et publié sinon, repli si les agents
// n'en fusionnent pas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignFailures, compare, keyOf, night, onBatteryFromStatus, reportFile, reportText } from '../tools/diagnostic-nuit.mjs';

test('batterie : BatteryStatus 1 (se décharge) = sur batterie ; secteur, en charge ou sans batterie : non', () => {
    assert.equal(onBatteryFromStatus('1\r\n'), true);
    assert.equal(onBatteryFromStatus('2'), false);
    assert.equal(onBatteryFromStatus('6'), false);
    assert.equal(onBatteryFromStatus(''), false);
    assert.equal(onBatteryFromStatus('2 1'), true);
});

test('anomalies : clé sans la version, nouvelle, connue, revenue après correction', () => {
    const a = { source: 'rapport', type: 'gel', appareil: 'ANGLE X', version: 580 };
    const b = { ...a, version: 585 };
    assert.equal(keyOf(a), keyOf(b));
    const first = compare([a], {}, '2026-12-04');
    assert.equal(first.nouvelles.length, 1);
    const second = compare([b], first.known, '2026-12-05');
    assert.equal(second.nouvelles.length, 0);
    assert.equal(second.deja.length, 1);
    assert.equal(second.known[keyOf(a)].derniere, '2026-12-05');
    assert.equal(second.known[keyOf(a)].premiere, '2026-12-04');
    const fixed = { [keyOf(a)]: { ...second.known[keyOf(a)], statut: 'corrigee' } };
    const back = compare([a], fixed, '2026-12-09');
    assert.equal(back.nouvelles.length, 1);
    assert.equal(back.nouvelles[0].revenue, true);
    assert.equal(back.known[keyOf(a)].statut, 'ouverte');
});

test('campagne : échecs du rapport JSON de Playwright (réussis et instables ignorés)', () => {
    const report = { suites: [{ title: 'anomalies-vol.spec.js', specs: [
        { title: 'campagne · bas', tests: [{ status: 'unexpected', results: [{ status: 'failed', error: { message: '\u001b[31mexpect\u001b[39m: 2 anomalies\nsuite' } }] }] },
        { title: 'mer · ultra', tests: [{ status: 'expected', results: [{ status: 'passed' }] }] },
        { title: 'ville · moyen', tests: [{ status: 'flaky', results: [{ status: 'failed' }, { status: 'passed' }] }] },
    ] }] };
    const failures = campaignFailures(report);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].titre, 'anomalies-vol.spec.js › campagne · bas');
    assert.equal(failures[0].message, 'expect: 2 anomalies');
});

test('rapport : relevé, nouvelles, connues', () => {
    const text = reportText({ day: '2026-12-04', sources: ['campagne : 0 échec'], nouvelles: [], deja: [{ source: 'f9', fichier: 'esme-diagnostic-1.json' }] });
    assert.match(text, /^# Diagnostic de nuit du 2026-12-04/);
    assert.match(text, /Aucune : l'équipe d'agents n'a pas été lancée/);
    assert.match(text, /relevé F9 : esme-diagnostic-1\.json/);
});

// Séance avec des étapes factices
function session({ battery = '2', groups = [], failures = [], known = null, agentsWriteReport = false }) {
    const dir = mkdtempSync(join(tmpdir(), 'esme-nuit-'));
    if (known) { mkdirSync(join(dir, 'docs/diagnostics'), { recursive: true }); writeFileSync(join(dir, 'docs/diagnostics/connues.json'), JSON.stringify(known)); }
    const calls = { agents: 0, published: [], worktrees: [] };
    const steps = {
        battery: () => battery,
        worktree: (main, day) => { calls.worktrees.push(day); return { dir, branch: `chantier/diagnostic-${day}` }; },
        reports: async () => ({ messages: groups.length, groups }),
        campaign: (out) => { writeFileSync(out, JSON.stringify({ suites: [{ title: 'a', specs: failures.map((t) => ({ title: t, tests: [{ status: 'unexpected', results: [{ status: 'failed', error: { message: 'x' } }] }] })) }] })); return { status: failures.length ? 1 : 0 }; },
        f9: () => [],
        agents: () => { calls.agents++; return 0; },
        reportInMain: () => agentsWriteReport,
        publish: (p) => { calls.published.push(p); return true; },
    };
    return { dir, calls, steps, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('nuit : sur batterie, rien (ni copie, ni relevé, ni agent)', async () => {
    const s = session({ battery: '1' });
    try {
        const r = await night({ mainDir: s.dir, day: '2026-12-04', claude: 'claude', log: () => {}, steps: s.steps });
        assert.equal(r.status, 'batterie');
        assert.equal(s.calls.worktrees.length, 0);
        assert.equal(s.calls.agents, 0);
    } finally { s.cleanup(); }
});

test('nuit : rien de nouveau -> pas d\'agent, rapport écrit et publié', async () => {
    const group = { type: 'gel', appareil: 'GPU', version: 585, gravite: 'grave', sessions: 1, fois: 2, cartes: [] };
    const known = { 'rapport|gel|GPU': { premiere: '2026-12-01', derniere: '2026-12-03', statut: 'ouverte' } };
    const s = session({ groups: [group], known });
    try {
        const r = await night({ mainDir: s.dir, day: '2026-12-04', claude: 'claude', log: () => {}, steps: s.steps });
        assert.equal(r.status, 'rien de nouveau');
        assert.equal(s.calls.agents, 0);
        assert.equal(s.calls.published.length, 1);
        const p = s.calls.published[0];
        assert.equal(p.day, '2026-12-04');
        assert.match(p.text, /Anomalies nouvelles : 0/);
        assert.match(p.text, /déjà connues, encore vues : 1/);
        assert.equal(p.known['rapport|gel|GPU'].derniere, '2026-12-04');
        assert.equal(reportFile('2026-12-04'), 'docs/diagnostics/2026-12-04.md');
        const releve = JSON.parse(readFileSync(join(s.dir, 'test-results/diagnostic-nuit/releve.json'), 'utf8'));
        assert.equal(releve.nouvelles.length, 0);
    } finally { s.cleanup(); }
});

test('nuit : anomalie nouvelle -> agents lancés sur elle seule, pas de repli si leur rapport est dans main', async () => {
    const s = session({ failures: ['mer · ultra'], agentsWriteReport: true });
    try {
        const r = await night({ mainDir: s.dir, day: '2026-12-04', claude: 'claude', log: () => {}, steps: s.steps });
        assert.equal(r.status, 'agents');
        assert.equal(s.calls.agents, 1);
        assert.equal(s.calls.published.length, 0);
        const releve = JSON.parse(readFileSync(join(s.dir, 'test-results/diagnostic-nuit/releve.json'), 'utf8'));
        assert.deepEqual(releve.nouvelles.map((a) => a.titre), ['a › mer · ultra']);
    } finally { s.cleanup(); }
});

test('nuit : agents sans rapport fusionné -> rapport de repli publié depuis une copie neuve', async () => {
    const s = session({ failures: ['mer · ultra'], agentsWriteReport: false });
    try {
        const r = await night({ mainDir: s.dir, day: '2026-12-04', claude: 'claude', log: () => {}, steps: s.steps });
        assert.equal(r.status, 'repli');
        assert.deepEqual(s.calls.worktrees, ['2026-12-04', '2026-12-04-rapport']);
        assert.equal(s.calls.published.length, 1);
        assert.equal(s.calls.published[0].day, '2026-12-04');
        assert.match(s.calls.published[0].text, /code 0 sans rapport fusionné/);
    } finally { s.cleanup(); }
});
