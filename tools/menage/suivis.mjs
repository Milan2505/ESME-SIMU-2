// Inventaire du ménage (US-035) : fichiers suivis par dossier, publiés ou non (tools/publication.mjs), gros fichiers,
// docs et séries de captures citées ou non. Lecture seule.
//   node tools/menage/suivis.mjs <copie du dépôt>
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
const ROOT = process.argv[2]
const { trackedFiles, isPublished } = await import(pathToFileURL(resolve(ROOT, 'tools/publication.mjs')).href)
const files = trackedFiles(ROOT)
const tracked = new Set(files)
const mo = (x) => (x / 1048576).toFixed(2) + ' Mo'
const by = new Map()
const rows = []
for (const f of files) {
  const s = statSync(resolve(ROOT, f)).size
  const pub = isPublished(f, tracked)
  const parts = f.split('/')
  const key = parts.length === 1 ? '(racine)' : ['asset', 'data', 'docs', 'tests'].includes(parts[0]) && parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0]
  const e = by.get(key) ?? { n: 0, s: 0, pub: 0, npub: 0 }
  e.n++; e.s += s; if (pub) e.pub += s; else e.npub += s
  by.set(key, e)
  rows.push({ f, s, pub })
}
console.log('dossier | fichiers | total | publié | non publié')
for (const [k, e] of [...by].sort((a, b) => b[1].s - a[1].s)) console.log(`${k} | ${e.n} | ${mo(e.s)} | ${mo(e.pub)} | ${mo(e.npub)}`)
console.log('\n40 plus gros fichiers suivis')
for (const r of rows.sort((a, b) => b.s - a.s).slice(0, 40)) console.log(mo(r.s).padStart(10), r.pub ? 'publié   ' : 'non publié', r.f)
// sons d'origine non publiés
const orig = rows.filter((r) => /^asset\/.+\.(wav|flac)$/.test(r.f) && !r.pub)
console.log('\nsons d origine non publiés', orig.length, mo(orig.reduce((a, r) => a + r.s, 0)))
// docs : citées ailleurs ?
const docs = rows.filter((r) => r.f.startsWith('docs/') && !r.f.startsWith('docs/captures/'))
console.log('\ndocs (hors captures) : citations par nom de fichier dans le dépôt (hors soi)')
for (const d of docs.sort((a, b) => b.s - a.s)) {
  const base = d.f.split('/').pop()
  let n
  try { n = execFileSync('git', ['-C', ROOT, 'grep', '-l', '-F', base, '--', '.', `:!${d.f}`], { encoding: 'utf8' }).trim().split('\n').filter(Boolean).length } catch { n = 0 }
  console.log(mo(d.s).padStart(9), String(n).padStart(3), d.f)
}
const caps = rows.filter((r) => r.f.startsWith('docs/captures/'))
const capDirs = new Map()
for (const c of caps) { const k = c.f.split('/').slice(0, 3).join('/'); const e = capDirs.get(k) ?? { n: 0, s: 0 }; e.n++; e.s += c.s; capDirs.set(k, e) }
console.log('\ndocs/captures par sous-dossier')
for (const [k, e] of [...capDirs].sort((a, b) => b[1].s - a[1].s)) {
  const base = k.split('/').pop()
  let n
  try { n = execFileSync('git', ['-C', ROOT, 'grep', '-l', '-F', base, '--', '.', ':!docs/captures'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean).length } catch { n = 0 }
  console.log(mo(e.s).padStart(9), String(e.n).padStart(4), 'fichiers, cité par', n, k)
}
