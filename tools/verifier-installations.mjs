// Lot 9, point 3 : dans simulator.js, aucune utilisation d'un module installé (const x = installX(S)) par du code qui
// s'exécute au chargement avant la ligne d'installation (hors de toute fonction) : sinon accès avant définition.
//   node tools/verifier-installations.mjs   (code 1 et liste si un cas est trouvé)
// Aussi : poignée masquée par une variable locale, S.nom sans accesseur (ou écrit sans setter) dans js/sim/.
// Les appels faits pendant le chargement depuis une fonction (appelée plus haut) ne sont pas vus ici : tests e2e.
import { readFileSync, readdirSync } from 'node:fs';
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
// Variable locale qui porte le nom d'une poignée (const nav = nav.navReceiver(…) : la poignée écrite par l'outil devient
// la variable locale, accès avant définition ; trouvé le 03/12/2026 dans autopilotSensors)
const handles = new Set(scope.variables.filter((v) => /^install[A-Z]/.test(v.defs[0]?.node.init?.callee?.name ?? '')).map((v) => v.name));
const allScopes = analyze(ast, { ecmaVersion: 2024, sourceType: 'module' }).scopes;
for (const s of allScopes) {
    if (s.type === 'module' || s.type === 'global') continue;
    for (const v of s.variables) if (handles.has(v.name)) problems.push(`variable locale ${v.name} ligne ${v.defs[0]?.name.loc.start.line} : même nom qu'une poignée de module`);
}
// Chaque S.nom lu par un module de js/sim/ a son accesseur dans le bloc S (et un setter s'il est écrit) : sinon S.nom
// vaut undefined sans erreur de lint (trouvé le 03/12/2026 : accesseurs perdus, menu principal arrêté au chargement)
const block = source.slice(source.indexOf('// S : variables du fichier'), source.indexOf('// S : fin'));
const accessors = new Map([...block.matchAll(/^ {4}get ([\w$]+)\(\) \{ return [\w$.]+; \},( set)?/gm)].map((m) => [m[1], Boolean(m[2])]));
const simDir = resolve(dirname(file), 'js', 'sim');
for (const f of readdirSync(simDir)) {
    const text = readFileSync(resolve(simDir, f), 'utf8');
    for (const m of text.matchAll(/\bS\.([\w$]+)(\s*(?:[-+*/]?=|\+\+|--)(?!=))?/g)) {
        if (!accessors.has(m[1])) problems.push(`${f} : S.${m[1]} sans accesseur dans le bloc S`);
        else if (m[2] && !accessors.get(m[1])) problems.push(`${f} : S.${m[1]} écrit sans setter dans le bloc S`);
    }
}
console.log(problems.length ? [...new Set(problems)].join('\n') : 'aucune utilisation avant installation, aucune poignée masquée, bloc S complet');
process.exitCode = problems.length ? 1 : 0;
