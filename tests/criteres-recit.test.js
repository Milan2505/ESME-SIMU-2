// Critères d'acceptation d'un récit contrôlés par le train avant le check:full (US-107, décision de Milan du 16/12/2026) :
// tools/train-decisions.mjs criteresRecit(backlog, branche). Niveaux A, B et sécurité : « relu par Milan le JJ/MM »
// exigé (et Gherkin en A et B) ; niveaux C, D et E : les critères suffisent ; branche sans US : pas contrôlée.
// Le branchement dans le train (sortie sans check:full) est testé dans tests/train.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { criteresRecit, idRecitBranche, ficheRecit } from '../tools/train-decisions.mjs';

const GHERKIN = '  - Étant donné un iPhone 13, quand la carte Mer charge, alors aucune image ne dépasse 100 ms ;\n  - `npm run check` vert.\n';
const fiche = (id, niveau, { relu = false, criteres = GHERKIN, titre = '###' } = {}) => [
    `${titre} ${id} — récit de test`,
    '',
    '- Récit : En tant que joueur, je veux tester, afin de vérifier.',
    `- Statut : À faire · Priorité : Haute · Points : 2 · Niveau : ${niveau} · ENF : aucune`,
    ...(criteres === null ? [] : [`- Critères d'acceptation${relu ? ', relus par Milan le 16/12/2026' : ''} :`, criteres.trimEnd()]),
    '- Sources : aucune.',
    '',
].join('\n');

const BACKLOG = [
    '# Backlog', '', '## Règles du format', '',
    fiche('US-201', 'A'),
    fiche('US-202', 'A (rendu, préchauffage)', { relu: true }),
    fiche('US-203', 'B', { relu: true, criteres: '  - le Cessna décolle en 300 m ;\n  - `npm test` vert.\n' }),
    fiche('US-204', 'E (sécurité : secrets)', { criteres: '  - aucun jeton dans le dépôt.\n' }),
    fiche('US-205', 'S', { criteres: '  - aucun jeton dans le dépôt.\n' }),
    fiche('US-206', 'C', { criteres: '  - alarme de décrochage audible.\n' }),
    fiche('US-207', 'D', { criteres: '  - nuages sans scintillement.\n' }),
    fiche('US-208', 'E', { criteres: '  - outil vérifié par un test Node.\n' }),
    fiche('US-209', 'E', { criteres: null }),
    fiche('US-210', 'C (alarmes) ; B si la cause est dans le modèle de vol', { criteres: '  - alarme juste.\n' }),
    '#### US-211 — Épique', '', '- Niveau : D', '- Critères communs : un commit par cause.', '',
    '**US-211.1 — Sous-récit de niveau A** · À faire · Haute · 1 pt · A · ENF-1', '',
    '- Critères : Étant donné un iPad, quand le menu s\'affiche, alors la mémoire reste sous 1 Go.', '',
    '**US-211.2 — Sous-récit de niveau D, titre sur deux lignes** · À faire ·', 'Moyenne · 1 pt · D', '',
    '- Critères : bandes absentes au coucher.', '',
    '**US-211.3 — Sous-récit A relu** · À faire · Haute · 1 pt · A · ENF-1', '',
    '- Critères, relus par Milan le 16/12 : Étant donné un iPad, quand le menu s\'affiche, alors la mémoire reste sous 1 Go.', '',
].join('\n');

test('US-107 : identifiant du récit lu dans le nom de branche (chantier/US-123-…, US-123-…, sous-récit US-016.2)', () => {
    assert.equal(idRecitBranche('chantier/US-107-criteres'), 'US-107');
    assert.equal(idRecitBranche('US-135-gel-grave'), 'US-135');
    assert.equal(idRecitBranche('chantier/US-016.2-causes'), 'US-016.2');
    assert.equal(idRecitBranche('chantier/us-010-pas-manques'), 'US-010');
    assert.equal(idRecitBranche('chantier/US-005'), 'US-005');
    assert.equal(idRecitBranche('backlog-statuts-1612'), null);
    assert.equal(idRecitBranche('chantier/opt-lot08'), null);
    assert.equal(idRecitBranche('chantier/BUS-12-x'), null);
    // US-211 ne déborde pas sur ses sous-récits, US-211.1 s'arrête au titre en gras suivant
    assert.equal(ficheRecit(BACKLOG, 'US-211').some((l) => l.includes('Sous-récit')), false);
    assert.equal(ficheRecit(BACKLOG, 'US-211.1').length, 4);
    assert.equal(ficheRecit(BACKLOG, 'US-21'), null);
});

test('US-107 : niveau A sans « relu par Milan le » : branche refusée', () => {
    const r = criteresRecit(BACKLOG, 'chantier/US-201-rendu');
    assert.equal(r.ok, false);
    assert.match(r.raison, /US-201 niveau A : mention « relu par Milan le JJ\/MM » absente/);
    assert.doesNotMatch(r.raison, /Gherkin/, 'critères en Gherkin : seul le manque de relecture est signalé');
    const s = criteresRecit(BACKLOG, 'chantier/US-211.1-x');
    assert.equal(s.ok, false, 'sous-récit A (niveau en fin de titre en gras) sans relecture');
    assert.match(s.raison, /US-211\.1 niveau A : mention/);
});

test('US-107 : niveau A relu par Milan, critères en Gherkin : branche acceptée', () => {
    const r = criteresRecit(BACKLOG, 'chantier/US-202-rendu');
    assert.equal(r.ok, true, r.raison);
    assert.match(r.raison, /relus par Milan, en Gherkin/);
    assert.equal(criteresRecit(BACKLOG, 'US-211.3-x').ok, true, 'sous-récit A relu, « relus par Milan le 16/12 »');
});

test('US-107 : niveau B relu mais sans Gherkin (Étant donné / Quand / Alors) : branche refusée', () => {
    const r = criteresRecit(BACKLOG, 'chantier/US-203-vol');
    assert.equal(r.ok, false);
    assert.match(r.raison, /US-203 niveau B : critères sans Gherkin \(Étant donné, Quand, Alors absents\)/);
    assert.doesNotMatch(r.raison, /relu par Milan/);
    // Niveau double « C ; B si… » : le plus exigeant (B) compte
    const d = criteresRecit(BACKLOG, 'chantier/US-210-alarmes');
    assert.equal(d.ok, false);
    assert.match(d.raison, /mention « relu par Milan le JJ\/MM » absente ; critères sans Gherkin/);
});

test('US-107 : récit de sécurité sans « relu par Milan le » : branche refusée (« sécurité » dans le niveau, ou niveau S)', () => {
    for (const id of ['US-204', 'US-205']) {
        const r = criteresRecit(BACKLOG, `chantier/${id}-secrets`);
        assert.equal(r.ok, false, id);
        assert.match(r.raison, new RegExp(`${id} niveau .*\\(sécurité\\) : mention « relu par Milan le JJ/MM » absente`));
        assert.doesNotMatch(r.raison, /Gherkin/, 'Gherkin exigé en A et B seulement');
    }
});

test('US-107 : niveaux C, D et E avec critères : branches acceptées sans relecture de Milan', () => {
    for (const id of ['US-206', 'US-207', 'US-208', 'US-211.2']) {
        const r = criteresRecit(BACKLOG, `chantier/${id}-x`);
        assert.equal(r.ok, true, `${id} : ${r.raison}`);
        assert.match(r.raison, /relecture de Milan non exigée/);
    }
});

test('US-107 : niveau E sans rubrique « Critères d\'acceptation » : branche refusée', () => {
    const r = criteresRecit(BACKLOG, 'chantier/US-209-outil');
    assert.equal(r.ok, false);
    assert.match(r.raison, /US-209 sans rubrique « Critères d'acceptation »/);
});

test('US-107 : branche sans identifiant US acceptée ; US introuvable dans le backlog refusée', () => {
    for (const b of ['backlog-statuts-1612', 'chantier/opt-lot08', 'main']) {
        const r = criteresRecit(BACKLOG, b);
        assert.equal(r.ok, true, b);
        assert.match(r.raison, /sans identifiant US/);
    }
    const r = criteresRecit(BACKLOG, 'chantier/US-999-inconnu');
    assert.equal(r.ok, false);
    assert.match(r.raison, /US-999 introuvable dans docs\/backlog\.md/);
    assert.equal(criteresRecit('', 'chantier/US-201-x').ok, false, 'backlog absent de la copie : refusée');
});

test('US-107 : le vrai docs/backlog.md accepte la branche d\'US-107 (niveau E, critères écrits)', () => {
    const backlog = readFileSync(new URL('../docs/backlog.md', import.meta.url), 'utf8');
    const r = criteresRecit(backlog, 'chantier/US-107-criteres');
    assert.equal(r.ok, true, r.raison);
    assert.match(r.raison, /^US-107 niveau E : critères écrits/);
});
