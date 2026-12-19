// Inventaire du ménage (US-035) : poids de l'historique git, blobs de l'arbre de main ou seulement dans l'historique.
// Lecture seule. Commande lourde (tout l'historique) : pas pendant test:images ni test:anomalies.
//   git rev-list --objects --all | git cat-file --batch-check='%(objecttype) %(objectname) %(objectsize) %(objectsize:disk) %(rest)' > objets.txt
//   node tools/menage/historique.mjs <copie où main est extraite> objets.txt
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const [, , dir, fichier] = process.argv
const lignes = readFileSync(fichier, 'utf8').trim().split('\n')
const main = new Set(execFileSync('git', ['-C', dir, 'ls-tree', '-r', 'main', '--format=%(objectname)'], { encoding: 'utf8', maxBuffer: 1e8 }).trim().split('\n'))
let tot = { n: 0, size: 0, disk: 0 }, inMain = { n: 0, size: 0, disk: 0 }, hist = { n: 0, size: 0, disk: 0 }
const parChemin = new Map(), parDossier = new Map(), parExt = new Map()
for (const l of lignes) {
  const [type, sha, size, disk, ...rest] = l.split(' ')
  const path = rest.join(' ')
  const s = +size, d = +disk
  tot.n++; tot.size += s; tot.disk += d
  if (type !== 'blob') continue
  const c = main.has(sha) ? inMain : hist
  c.n++; c.size += s; c.disk += d
  if (!main.has(sha)) {
    const e = parChemin.get(path) ?? { n: 0, disk: 0 }
    e.n++; e.disk += d; parChemin.set(path, e)
    const top = path.split('/').slice(0, 2).join('/')
    parDossier.set(top, (parDossier.get(top) ?? 0) + d)
    const ext = (path.match(/\.([a-z0-9]+)$/i)?.[1] ?? '(aucune)').toLowerCase()
    parExt.set(ext, (parExt.get(ext) ?? 0) + d)
  }
}
const mo = (x) => (x / 1048576).toFixed(1) + ' Mo'
console.log('tous objets', tot.n, mo(tot.size), 'disque', mo(tot.disk))
console.log('blobs de main', inMain.n, mo(inMain.size), 'disque', mo(inMain.disk))
console.log('blobs hors main (historique seul)', hist.n, mo(hist.size), 'disque', mo(hist.disk))
console.log('\n30 chemins les plus lourds hors main (disque, versions)')
for (const [p, e] of [...parChemin].sort((a, b) => b[1].disk - a[1].disk).slice(0, 30)) console.log(mo(e.disk).padStart(9), String(e.n).padStart(3), p)
console.log('\nhors main par dossier')
for (const [p, d] of [...parDossier].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(mo(d).padStart(9), p)
console.log('\nhors main par extension')
for (const [p, d] of [...parExt].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(mo(d).padStart(9), p)
