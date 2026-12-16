// Tests Node en échec -> annotations GitHub (16/12/2026). Le journal d'une exécution de GitHub Actions ne se lit
// qu'une fois connecté ; les annotations (::error) se lisent sans connexion, par l'onglet Actions ou par l'API publique
// (check-runs/<id>/annotations). check.yml rejoue les tests Node au format TAP quand npm run check échoue, et ce script
// en tire une annotation par test en échec : nom du test, fichier et ligne, message d'erreur.
// Usage : node tools/ci-annotations.mjs <fichier TAP>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const MESSAGE_MAX = 1500;

// Lit un scalaire YAML du bloc de diagnostic : 'texte' (apostrophes doublées), "texte" ou bloc |- sur les lignes suivantes.
function lireValeur(lignes, i, indent, cle) {
  const debut = `${' '.repeat(indent)}${cle}: `;
  const ligne = lignes[i];
  if (!ligne.startsWith(debut)) return null;
  const brut = ligne.slice(debut.length);
  if (brut === '|-' || brut === '|' || brut === '>-') {
    const corps = [];
    for (let j = i + 1; j < lignes.length; j++) {
      const l = lignes[j];
      if (l.trim() !== '' && !l.startsWith(' '.repeat(indent + 2))) break;
      corps.push(l.slice(indent + 2));
    }
    return corps.join('\n').trimEnd();
  }
  // node --test double les barres obliques inverses même entre apostrophes (chemins Windows)
  if (brut.startsWith("'") && brut.endsWith("'")) return brut.slice(1, -1).replace(/''/g, "'").replace(/\\\\/g, "\\");
  if (brut.startsWith('"') && brut.endsWith('"')) {
    try { return JSON.parse(brut); } catch { return brut.slice(1, -1); }
  }
  return brut;
}

// Échappements des commandes de GitHub Actions (::error propriétés::message).
const echapperMessage = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const echapperPropriete = (s) => echapperMessage(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

// Chemin du test relatif à la racine du dépôt, avec des barres obliques (location vient de Windows ou de Linux).
function emplacement(location, racine) {
  const m = /^(.*):(\d+):(\d+)$/.exec(location || '');
  if (!m) return { fichier: null, ligne: null };
  let fichier = m[1].replace(/^file:\/\//, '');
  const rel = path.relative(racine, fichier);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) fichier = rel;
  return { fichier: fichier.replace(/\\/g, '/'), ligne: Number(m[2]) };
}

// Tests en échec d'une sortie TAP de node --test : { nom, fichier, ligne, message }. Les parents dont l'échec
// ne vient que de leurs sous-tests (failureType subtestsFailed) sont omis : le sous-test en échec est déjà relevé.
export function echecsTap(tap, racine = RACINE) {
  const lignes = tap.split(/\r?\n/);
  const echecs = [];
  for (let i = 0; i < lignes.length; i++) {
    const m = /^( *)not ok \d+ - (.*)$/.exec(lignes[i]);
    if (!m) continue;
    const indent = m[1].length + 2;
    if (lignes[i + 1] !== `${' '.repeat(indent)}---`) continue;
    const diag = {};
    let j = i + 2;
    for (; j < lignes.length && lignes[j] !== `${' '.repeat(indent)}...`; j++) {
      for (const cle of ['location', 'failureType', 'error']) {
        const v = lireValeur(lignes, j, indent, cle);
        if (v !== null) diag[cle] = v;
      }
    }
    i = j;
    if (diag.failureType === 'subtestsFailed') continue;
    const nom = m[2].replace(/\\#/g, '#').replace(/\\\\/g, '\\');
    echecs.push({ nom, ...emplacement(diag.location, racine), message: (diag.error || diag.failureType || 'échec').trim() });
  }
  return echecs;
}

// Une ligne ::error par test en échec.
export function annotations(tap, racine = RACINE) {
  return echecsTap(tap, racine).map(({ nom, fichier, ligne, message }) => {
    const props = [];
    if (fichier) props.push(`file=${echapperPropriete(fichier)}`);
    if (ligne) props.push(`line=${ligne}`);
    props.push(`title=${echapperPropriete(nom.slice(0, 200))}`);
    const texte = message.length > MESSAGE_MAX ? `${message.slice(0, MESSAGE_MAX)}…` : message;
    return `::error ${props.join(',')}::${echapperMessage(texte)}`;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fichier = process.argv[2];
  if (!fichier) { console.error('usage : node tools/ci-annotations.mjs <fichier TAP>'); process.exit(2); }
  const tap = fs.existsSync(fichier) ? fs.readFileSync(fichier, 'utf8') : '';
  const lignes = annotations(tap);
  for (const l of lignes) console.log(l);
  console.log(`${lignes.length} test(s) Node en échec relevé(s) en annotations`);
}
