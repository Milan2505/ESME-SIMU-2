// Inventaire du ménage (US-035, docs/menage/inventaire-2026-12-19.md) : branches, étiquettes et copies de travail
// face à main. Lecture seule : rien n'est supprimé ni modifié.
//   node tools/menage/refs.mjs <dossier de sortie> [<copie où main est extraite>]
// Écrit refs.tsv (branches et étiquettes : dans main, commits hors main, patchs absents selon git cherry, copie),
// copies.tsv (copies : branche, état, fichiers non suivis et ignorés, node_modules) et hors-copies.tsv (entrées du
// dossier des chantiers qui ne sont pas des copies).
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, statSync, lstatSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const DIR = (process.argv[3] ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..')).replace(/\\/g, '/')
const W = dirname(DIR)
const OUT = process.argv[2]
const git = (...a) => { try { return execFileSync('git', ['-C', DIR, ...a], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null } }
const gitIn = (d, ...a) => { try { return execFileSync('git', ['-C', d, ...a], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null } }

// copies de travail
const wt = []
let cur = null
for (const l of git('worktree', 'list', '--porcelain').split('\n')) {
  if (l.startsWith('worktree ')) { cur = { path: l.slice(9) }; wt.push(cur) }
  else if (l.startsWith('HEAD ')) cur.head = l.slice(5, 12)
  else if (l.startsWith('branch ')) cur.branch = l.slice(7).replace('refs/heads/', '')
  else if (l === 'detached') cur.branch = '(détachée)'
  else if (l.startsWith('prunable')) cur.prunable = l
  else if (l.startsWith('locked')) cur.locked = l
}
const parBranche = new Map(wt.filter((w) => w.branch).map((w) => [w.branch, w.path]))

const refs = git('for-each-ref', '--format=%(refname)|%(objectname:short)|%(committerdate:short)|%(subject)', 'refs/heads', 'refs/remotes', 'refs/tags').split('\n')
const lignes = ['ref\tcommit\tdate\tdans_main\tcommits_hors_main\tpatchs_absents(cherry +)\tcopie\tsujet']
for (const l of refs) {
  const [r, h, d, ...s] = l.split('|')
  if (r.endsWith('/HEAD')) continue
  const anc = git('merge-base', '--is-ancestor', r, 'main') !== null
  let n = 0, plus = 0
  if (!anc) {
    n = +git('rev-list', '--count', `main..${r}`)
    const ch = git('cherry', 'main', r) ?? ''
    plus = ch.split('\n').filter((x) => x.startsWith('+')).length
  }
  const b = r.replace('refs/heads/', '')
  lignes.push([r.replace('refs/', ''), h, d, anc ? 'oui' : 'non', n, plus, parBranche.get(b)?.replace(W + '/', '') ?? '', s.join('|').slice(0, 90)].join('\t'))
}
writeFileSync(join(OUT, 'refs.tsv'), lignes.join('\n') + '\n')

// copies : état, non suivis, ignorés
const wl = ['copie\tbranche\thead\tdans_main\tmodifs\tnon_suivis\tignores_principaux\tnode_modules\tprunable\tmtime']
for (const w of wt) {
  const p = w.path
  const nm = join(p, 'node_modules')
  let nmk = 'absent'
  if (existsSync(nm)) { const st = lstatSync(nm); nmk = st.isSymbolicLink() ? 'jonction' : 'réel' }
  let modifs = '', untr = '', ign = ''
  if (existsSync(p)) {
    const st = gitIn(p, 'status', '--porcelain', '--ignored') ?? ''
    const ls = st.split('\n').filter(Boolean)
    modifs = ls.filter((x) => !x.startsWith('??') && !x.startsWith('!!')).length
    untr = ls.filter((x) => x.startsWith('??')).map((x) => x.slice(3)).join(' ; ').slice(0, 200)
    ign = ls.filter((x) => x.startsWith('!!')).map((x) => x.slice(3)).filter((x) => !x.startsWith('node_modules')).join(' ; ').slice(0, 300)
  }
  const anc = w.branch && w.branch !== '(détachée)' ? (git('merge-base', '--is-ancestor', w.branch, 'main') !== null ? 'oui' : 'non') : (git('merge-base', '--is-ancestor', w.head, 'main') !== null ? 'oui' : 'non')
  let mt
  try { mt = statSync(p).mtime.toISOString().slice(0, 10) } catch { mt = 'disparue' }
  wl.push([p.replace(W + '/', ''), w.branch ?? '', w.head, anc, modifs, untr, ign, nmk, w.prunable ? 'oui' : '', mt].join('\t'))
}
writeFileSync(join(OUT, 'copies.tsv'), wl.join('\n') + '\n')

// dossiers de W qui ne sont pas des copies
const chemins = new Set(wt.map((w) => w.path.toLowerCase()))
const autres = []
for (const e of readdirSync(W)) {
  const p = `${W}/${e}`
  if (chemins.has(p.toLowerCase())) continue
  const st = statSync(p)
  autres.push([e, st.isDirectory() ? 'dossier' : 'fichier', st.size, st.mtime.toISOString().slice(0, 10), st.isDirectory() && existsSync(join(p, '.git')) ? 'a un .git' : ''].join('\t'))
}
writeFileSync(join(OUT, 'hors-copies.tsv'), 'nom\ttype\toctets\tmtime\tnote\n' + autres.join('\n') + '\n')
console.log(wt.length, 'copies ;', lignes.length - 1, 'refs ;', autres.length, 'autres entrées')
