// Poste libre (tests/e2e/poste-libre.js, benchesAmong) : autres bancs reconnus sur une liste de processus donnée. Un banc
// qui attend le verrou commun de la carte graphique (sans navigateur) n'est pas compté ; avec son navigateur, il l'est ;
// nos propres processus (lanceur, worker, navigateurs) et les interpréteurs de commandes jamais.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benchesAmong, parseWin } from './e2e/poste-libre.js';

const CHROME = 'C:/Users/x/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe --no-sandbox';
const pids = (list) => list.map((l) => Number(l.split(' ')[0]));

// Nous : lanceur Playwright 10 -> worker 11 (self) -> navigateur 12 (et son processus graphique 13)
const OURS = [
    { pid: 10, ppid: 1, cmd: 'node node_modules/@playwright/test/cli.js test -c playwright.images.config.js' },
    { pid: 11, ppid: 10, cmd: 'node node_modules/playwright/lib/common/process.js' },
    { pid: 12, ppid: 11, cmd: CHROME },
    { pid: 13, ppid: 12, cmd: `${CHROME} --type=gpu-process` },
];

test('banc en attente du verrou (sans navigateur) : pas compté', () => {
    const list = [...OURS, { pid: 20, ppid: 1, cmd: 'node tools/nuages/banc.mjs --cout' }];
    assert.deepEqual(benchesAmong(list, 11), []);
});

test('banc qui mesure (navigateur parmi ses descendants) : compté, lui et son navigateur principal', () => {
    const list = [...OURS,
        { pid: 20, ppid: 1, cmd: 'node tools/nuages/banc.mjs --cout' },
        { pid: 21, ppid: 20, cmd: 'node tests/e2e/server.js' },
        { pid: 22, ppid: 20, cmd: CHROME },
        { pid: 23, ppid: 22, cmd: `${CHROME} --type=renderer` },
    ];
    assert.deepEqual(pids(benchesAmong(list, 11)), [20, 22]);
});

test('autre lancement Playwright : compté seulement avec un navigateur ; interpréteurs jamais', () => {
    const other = { pid: 30, ppid: 1, cmd: 'node C:/autre/node_modules/@playwright/test/cli.js test' };
    const shell = { pid: 40, ppid: 1, cmd: 'bash -c "grep tools/mesure-vol.mjs journal"' };
    assert.deepEqual(benchesAmong([...OURS, other, shell], 11), []);
    const worker = { pid: 31, ppid: 30, cmd: 'node worker.js' }, browser = { pid: 32, ppid: 31, cmd: CHROME };
    assert.deepEqual(pids(benchesAmong([...OURS, other, shell, worker, browser], 11)), [30, 32]);
});

test('banc d\'un autre chantier qui lance lui-même son navigateur (script quelconque) : compté par son navigateur', () => {
    // (05/12/2026 : essai.mjs d'une autre copie, chrome.exe ms-playwright relancé à chaque essai, sans le verrou commun)
    const essai = { pid: 50, ppid: 1, cmd: 'node .nzd/causes/cause-02/essai.mjs' };
    assert.deepEqual(benchesAmong([...OURS, essai], 11), []);   // (entre deux essais : rien de visible)
    const list = [...OURS, essai, { pid: 51, ppid: 50, cmd: CHROME }, { pid: 52, ppid: 51, cmd: `${CHROME} --type=gpu-process` }];
    assert.deepEqual(pids(benchesAmong(list, 11)), [51]);
});

test('liste des processus Windows lue (tabulations, fins de ligne CRLF, ligne de commande vide ou à tabulation)', () => {
    const out = '10\t1\tnode a.js\r\n11\t10\t\r\n12\t11\tchrome.exe --x\ty\r\n\r\n';
    assert.deepEqual(parseWin(out), [
        { pid: 10, ppid: 1, cmd: 'node a.js' },
        { pid: 11, ppid: 10, cmd: '' },
        { pid: 12, ppid: 11, cmd: 'chrome.exe --x\ty' },
    ]);
});
