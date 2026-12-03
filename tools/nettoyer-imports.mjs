// Imports de simulator.js qui ne servent plus (noms utilisés seulement par une section déplacée dans un module, lot 9
// point 3) : retirés, déclaration entière si plus rien. Lancé par tools/extraire-module.mjs, ou seul :
//   node tools/nettoyer-imports.mjs [fichier]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as espree from 'espree';
import { analyze } from 'eslint-scope';

export function cleanImports(file) {
    const source = readFileSync(file, 'utf8');
    const ast = espree.parse(source, { ecmaVersion: 2024, sourceType: 'module', range: true });
    const scope = analyze(ast, { ecmaVersion: 2024, sourceType: 'module' }).globalScope.childScopes.find((s) => s.type === 'module');
    const unused = new Set(scope.variables.filter((v) => v.defs[0]?.type === 'ImportBinding' && v.references.length === 0).map((v) => v.defs[0].node));
    const edits = [];
    for (const decl of ast.body.filter((n) => n.type === 'ImportDeclaration' && n.specifiers.length)) {
        const kept = decl.specifiers.filter((s) => !unused.has(s));
        if (kept.length === decl.specifiers.length) continue;
        if (!kept.length) { edits.push({ start: decl.range[0], end: source.indexOf('\n', decl.range[1]) + 1, text: '' }); continue; }
        const def = kept.find((s) => s.type === 'ImportDefaultSpecifier'), ns = kept.find((s) => s.type === 'ImportNamespaceSpecifier');
        const named = kept.filter((s) => s.type === 'ImportSpecifier').map((s) => (s.imported.name === s.local.name ? s.local.name : `${s.imported.name} as ${s.local.name}`));
        const head = ns ? `* as ${ns.local.name}` : [def?.local.name, named.length ? `{ ${named.join(', ')} }` : null].filter(Boolean).join(', ');
        edits.push({ start: decl.range[0], end: decl.range[1], text: `import ${head} from '${decl.source.value}';` });
    }
    let out = source;
    for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    writeFileSync(file, out);
    return unused.size;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const file = resolve(dirname(fileURLToPath(import.meta.url)), '..', process.argv[2] ?? 'simulator.js');
    console.log(`imports retirés : ${cleanImports(file)}`);
}
