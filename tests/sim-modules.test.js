// Modules de simulator.js (lot 9, js/sim/) : tools/verifier-installations.mjs sans remarque (aucune utilisation d'un
// module avant son installation dans le code du chargement, aucune poignée masquée par une variable locale, chaque S.nom
// lu par un module a son accesseur dans le bloc S, avec un setter s'il est écrit).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('simulator.js et js/sim/ : installations, poignées et bloc S cohérents', () => {
    const tool = fileURLToPath(new URL('../tools/verifier-installations.mjs', import.meta.url));
    let out;
    try {
        out = execFileSync(process.execPath, [tool], { encoding: 'utf8' });
    } catch (error) {
        assert.fail(`tools/verifier-installations.mjs :\n${error.stdout}`);
    }
    assert.match(out, /aucune utilisation avant installation, aucune poignée masquée, bloc S complet/);
});
