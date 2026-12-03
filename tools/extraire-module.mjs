// Lot 9, point 3 : déplace une section de simulator.js dans un module, sans changer le comportement.
//   node tools/extraire-module.mjs --de=7270 --a=7896 --module=js/sim/Diagnostic.js --nom=installDiagnostic --appel=diagnostic \
//        --titre="Diagnostic en temps réel"
// La section (lignes --de à --a, instructions entières du niveau du fichier) devient le corps de
// `export function <nom>(S)` dans le module ; dans simulator.js, elle est remplacée par `const <appel> = <nom>(S);`.
// Analyse de portée (espree + eslint-scope, ceux d'ESLint) :
// - dans la section, chaque référence à une variable du fichier (déclarée hors de la section) devient `S.nom` : S est
//   l'objet `const S = { get nom() { return nom; }, set … }` de simulator.js (lecture à la demande : ni copie figée, ni
//   accès avant définition au moment de l'installation ; écriture par un setter quand la section l'écrit) ; les imports
//   utilisés sont réimportés par le module ;
// - hors de la section, chaque référence à une variable déclarée dans la section devient `<appel>.nom` (objet rendu par
//   <nom>, getters et setters pour les let) ;
// - propriétés abrégées ({ nom }) développées ({ nom: S.nom }).
// Refuse : section qui coupe une instruction, await au niveau de la section, identifiant S ou <appel> déjà pris.
// Ensuite : npm run lint (no-undef : rien d'oublié), npm run check, tests e2e.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, relative, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as espree from 'espree';
import { analyze } from 'eslint-scope';
import estraverse from 'estraverse';
import { cleanImports } from './nettoyer-imports.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/s); return m ? [m[1], m[2]] : [a, true]; }));
const FILE = resolve(ROOT, args.fichier ?? 'simulator.js');
const from = Number(args.de), to = Number(args.a), modulePath = args.module, fnName = args.nom, handle = args.appel;
if (!from || !to || !modulePath || !fnName || !handle) throw new Error('usage : --de= --a= --module= --nom= --appel= [--titre=]');
const fail = (m) => { throw new Error(m); };

const source = readFileSync(FILE, 'utf8');
const lines = source.split('\n');
const lineStart = []; { let o = 0; for (const l of lines) { lineStart.push(o); o += l.length + 1; } }
const blockStart = lineStart[from - 1], blockEnd = lineStart[to - 1] + lines[to - 1].length;   // [début, fin)

const ast = espree.parse(source, { ecmaVersion: 2024, sourceType: 'module', range: true, loc: true, comment: false });
const parents = new Map();
estraverse.traverse(ast, { enter(node, parent) { parents.set(node, parent); }, fallback: 'iteration' });
const scopes = analyze(ast, { ecmaVersion: 2024, sourceType: 'module' });
const moduleScope = scopes.globalScope.childScopes.find((s) => s.type === 'module');

// Instructions entières
for (const st of ast.body) {
    const inside = st.range[0] >= blockStart && st.range[1] <= blockEnd;
    const outside = st.range[1] <= blockStart || st.range[0] >= blockEnd;
    if (!inside && !outside) fail(`ligne ${st.loc.start.line} : instruction coupée par la section`);
}
const inBlock = (node) => node.range[0] >= blockStart && node.range[1] <= blockEnd;
// await au niveau de la section (hors fonction)
estraverse.traverse(ast, {
    enter(node) {
        if (/Function/.test(node.type) && inBlock(node)) return estraverse.VisitorOption.Skip;
        if (node.type === 'AwaitExpression' && inBlock(node)) fail(`await au niveau de la section (ligne ${node.loc.start.line})`);
    }, fallback: 'iteration',
});
for (const v of moduleScope.variables) if (v.name === handle || (v.name === 'S' && !source.includes('// S : variables du fichier'))) fail(`identifiant ${v.name} déjà pris`);

const replacements = [];   // { start, end, text }
const rewrite = (identifier, text) => {
    const parent = parents.get(identifier);
    if (parent?.type === 'Property' && parent.shorthand && parent.value === identifier) {
        replacements.push({ start: parent.range[0], end: parent.range[1], text: `${identifier.name}: ${text}` });
    } else if (parent?.type === 'Property' && parent.shorthand && parent.value?.type === 'AssignmentPattern') {
        fail(`propriété abrégée avec valeur par défaut (ligne ${identifier.loc.start.line})`);
    } else replacements.push({ start: identifier.range[0], end: identifier.range[1], text });
};

const imports = new Map();     // source -> Map(imported -> local)
const needS = new Map();       // nom -> écrit ?
const exported = new Map();    // nom -> { kind, written }
for (const v of moduleScope.variables) {
    const def = v.defs[0];
    if (!def) continue;
    const declared = inBlock(def.name);
    for (const ref of v.references) {
        const refIn = inBlock(ref.identifier);
        if (declared && !refIn) {
            const e = exported.get(v.name) ?? { kind: def.type === 'Variable' ? def.parent.kind : def.type, written: false };
            if (ref.isWrite()) e.written = true;
            exported.set(v.name, e);
            rewrite(ref.identifier, `${handle}.${v.name}`);
        } else if (!declared && refIn) {
            if (def.type === 'ImportBinding') {
                const decl = def.parent;
                const spec = def.node;
                const from = decl.source.value;
                const map = imports.get(from) ?? new Map();
                map.set(spec.type === 'ImportDefaultSpecifier' ? 'default' : spec.type === 'ImportNamespaceSpecifier' ? '*' : spec.imported.name, v.name);
                imports.set(from, map);
            } else {
                needS.set(v.name, needS.get(v.name) || ref.isWrite());
                rewrite(ref.identifier, `S.${v.name}`);
            }
        }
    }
}
// Identifiant S libre dans la section
estraverse.traverse(ast, { enter(node) { if (node.type === 'Identifier' && node.name === 'S' && inBlock(node)) fail('identifiant S utilisé dans la section'); }, fallback: 'iteration' });

// Texte de la section réécrite, indentée de 4 (sauf les lignes au milieu d'un gabarit `…` sur plusieurs lignes)
replacements.sort((a, b) => b.start - a.start);
let out = source;
for (const r of replacements) out = out.slice(0, r.start) + r.text + out.slice(r.end);
const shift = (offset) => replacements.reduce((d, r) => (r.end <= offset ? d + r.text.length - (r.end - r.start) : d), 0);
const newStart = blockStart + shift(blockStart), newEnd = blockEnd + shift(blockEnd);
const templateLines = new Set();
for (const token of espree.tokenize(source, { ecmaVersion: 2024, sourceType: 'module', range: true, loc: true })) {
    if (token.type === 'Template' && token.loc.end.line > token.loc.start.line && token.range[0] >= blockStart && token.range[1] <= blockEnd) {
        for (let l = token.loc.start.line + 1; l <= token.loc.end.line; l++) templateLines.add(l - from);   // (rang dans la section)
    }
}
const body = out.slice(newStart, newEnd).split('\n').map((l, i) => (l && !templateLines.has(i) ? `    ${l}` : l)).join('\n');

// Module
const moduleFile = resolve(ROOT, modulePath);
const rel = (p) => { if (!p.startsWith('.')) return p; const r = posix.normalize(relative(dirname(moduleFile), resolve(dirname(FILE), p)).split('\\').join('/')); return r.startsWith('.') ? r : `./${r}`; };
const importLines = [...imports].map(([from, map]) => {
    const names = [...map].filter(([imp]) => imp !== 'default' && imp !== '*').map(([imp, local]) => (imp === local ? imp : `${imp} as ${local}`));
    const def = [...map].find(([imp]) => imp === 'default')?.[1];
    const ns = [...map].find(([imp]) => imp === '*')?.[1];
    if (ns) return `import * as ${ns} from '${rel(from)}';`;
    return `import ${[def, names.length ? `{ ${names.join(', ')} }` : null].filter(Boolean).join(', ')} from '${rel(from)}';`;
});
const returned = [...exported].map(([name, e]) => (e.kind === 'let' || e.kind === 'var'
    ? `get ${name}() { return ${name}; }${e.written ? `, set ${name}(v) { ${name} = v; }` : ''}` : name));
const title = args.titre ?? fnName;
mkdirSync(dirname(moduleFile), { recursive: true });
writeFileSync(moduleFile, `// ${title} (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : ${handle}.<nom>).
${importLines.join('\n')}

export function ${fnName}(S) {
${body}
${returned.length ? `    return {
        ${returned.join(',\n        ')},
    };
` : ''}}
`);

// simulator.js : section remplacée, import, S complété
const importPath = `./${posix.normalize(relative(dirname(FILE), moduleFile).split('\\').join('/'))}`;
let sim = out.slice(0, newStart) + `// ${title} : ${importPath}\n${exported.size ? `const ${handle} = ` : ''}${fnName}(S);` + out.slice(newEnd);
const S_OPEN = '// S : variables du fichier lues par les modules de simulator.js (tools/extraire-module.mjs) : début\n';
const S_CLOSE = '// S : fin\n';
// (expr : la variable, ou `<poignée>.nom` quand une extraction précédente l'a déplacée dans un module)
const getter = (name, { expr, written }) => `    get ${name}() { return ${expr}; },${written ? ` set ${name}(v) { ${expr} = v; },` : ''}`;
if (!sim.includes(S_OPEN)) {
    // (après le dernier import)
    const lastImport = [...sim.matchAll(/^import [^;]*;\n/gms)].at(-1);
    const at = lastImport.index + lastImport[0].length;
    sim = sim.slice(0, at) + `\n${S_OPEN}const S = {\n};\n${S_CLOSE}` + sim.slice(at);
}
const sOpen = sim.indexOf(S_OPEN), sClose = sim.indexOf(S_CLOSE);
const sBlock = sim.slice(sOpen, sClose);
const entries = [...sBlock.matchAll(/^ {4}get ([\w$]+)\(\) \{ return ([\w$.]+); \},( set)?/gm)];
if (entries.length !== (sBlock.match(/^ {4}get /gm) ?? []).length) fail('bloc S : accesseur de forme inattendue');
const present = new Map(entries.map((m) => [m[1], { expr: m[2], written: Boolean(m[3]) }]));
for (const [name, written] of needS) {
    const p = present.get(name) ?? { expr: name, written: false };
    present.set(name, { expr: p.expr, written: p.written || written });
}
const sText = `${S_OPEN}const S = {\n${[...present].sort(([a], [b]) => a.localeCompare(b)).map(([n, e]) => getter(n, e)).join('\n')}\n};\n`;
sim = sim.slice(0, sOpen) + sText + sim.slice(sClose);
const lastImport = [...sim.matchAll(/^import [^;]*;\n/gms)].at(-1);
sim = sim.slice(0, lastImport.index + lastImport[0].length) + `import { ${fnName} } from '${importPath}';\n` + sim.slice(lastImport.index + lastImport[0].length);
writeFileSync(FILE, sim);
cleanImports(FILE);
console.log(`${modulePath} : ${body.split('\n').length} lignes ; S : ${needS.size} variables (${[...needS].filter(([, w]) => w).length} écrites) ; rendues : ${exported.size} ; imports : ${imports.size} ; simulator.js : ${sim.split('\n').length} lignes`);
