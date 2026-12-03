// Lot 9, point 3 : dans simulator.js, aucune utilisation d'un module installé (const x = installX(S)) par du code qui
// s'exécute au chargement avant la ligne d'installation (hors de toute fonction) : sinon accès avant définition.
//   node tools/verifier-installations.mjs   (code 1 et liste si un cas est trouvé)
// Les appels faits pendant le chargement depuis une fonction (appelée plus haut) ne sont pas vus ici : tests e2e.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as espree from 'espree';
import { analyze } from 'eslint-scope';
import estraverse from 'estraverse';

const file = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'simulator.js');
const source = readFileSync(file, 'utf8');
const ast = espree.parse(source, { ecmaVersion: 2024, sourceType: 'module', range: true, loc: true });
const parents = new Map();
estraverse.traverse(ast, { enter(n, p) { parents.set(n, p); }, fallback: 'iteration' });
const scope = analyze(ast, { ecmaVersion: 2024, sourceType: 'module' }).globalScope.childScopes.find((s) => s.type === 'module');
const inFunction = (node) => { for (let p = parents.get(node); p; p = parents.get(p)) if (/Function/.test(p.type)) return true; return false; };
const problems = [];
for (const v of scope.variables) {
    const def = v.defs[0];
    if (def?.type !== 'Variable' || def.node.init?.type !== 'CallExpression' || !/^install[A-Z]/.test(def.node.init.callee.name ?? '')) continue;
    for (const ref of v.references) {
        if (ref.identifier.range[0] < def.node.range[0] && !inFunction(ref.identifier)) problems.push(`${v.name} utilisé ligne ${ref.identifier.loc.start.line}, installé ligne ${def.node.loc.start.line}`);
    }
}
console.log(problems.length ? problems.join('\n') : 'aucune utilisation avant installation');
process.exitCode = problems.length ? 1 : 0;
