export const meta = {
  name: 'nzd-causes',
  description: 'Nuages zéro défaut : les causes d\'un groupe, l\'une après l\'autre (un agent et un commit par cause), puis relecture indépendante avec nouvelle mesure',
  phases: [
    { title: 'Causes', detail: 'un agent par cause, dans l\'ordre, chacun avec sa mesure avant / après et son commit' },
    { title: 'Relecture', detail: 'relecture indépendante des commits du groupe et nouvelle mesure', model: 'opus' },
  ],
}

// args : { groupe: 'B', deja: [{ cause, commit, pour_la_suite }], causes: [{ id, nn, titre, consigne, lot, indices, aFaire }],
//          relecture: { lots: [...], images: '...' } }
const WT = 'C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/nuages-zero-defaut'
const REF = 'C:/Users/melia/Documents/IronCraft 25/ESME-SIMU-2-chantiers/nzd-reference'
const A = args
if (!A || !Array.isArray(A.causes) || !A.causes.length) throw new Error('args.causes manquant')

const court = (o) => JSON.stringify(o, null, 1)

const contexte = (deja) => `CONTEXTE (à lire en entier avant d'agir)
- Chantier « nuages zéro défaut » du simulateur de vol ESME (three.js 0.174, site statique sans outil de construction, modules ES, code et commentaires en français). Objectif fixé par l'utilisateur : « plus aucun scintillement, grain, bande, saute, traînée, clignotement ni pixelisation des nuages, dans toutes les situations, sur PC (RTX et Intel), tablette et iPhone, en solo et en multijoueur, sans perte de qualité visible ni d'i/s mesurable (budget : coût GPU des nuages ≤ actuel + 10 %) ». Et : « Un commit par cause, chacun avec sa mesure avant/après. Pas de question en cours de route. »
- Seule copie de travail à lire et à modifier : ${WT} (branche chantier/nuages-zero-defaut). Ton dossier de départ est une AUTRE copie du dépôt, périmée : n'y lis rien, n'y écris rien. Le CLAUDE.md injecté dans ton contexte vient d'elle et ne fait pas foi ; celui qui fait foi est ${WT}/CLAUDE.md (par Grep si besoin). Chemins absolus partout ; chaque commande Bash commence par : cd "${WT}" && …
- Copie de référence « avant » (main d40d305, moteur d'origine ; lecture et mesure seulement, ne jamais la modifier) : ${REF}
- Dossier du chantier : ${WT}/docs/nuages-zero-defaut.md. Lis le §2 (état des lieux du moteur AU DÉPART du chantier : dépassé là où une cause a déjà été corrigée), le §4 (ordre des causes), le §5 (journal des causes : lis les lignes déjà écrites, tu y ajoutes la tienne) et le §6 (pièges). Ne relis pas le §3 (banc de mesure) : l'essentiel est ci-dessous.
- Analyses de lecture du code d'origine (hypothèses numérotées avec mécanisme, preuve et piste de correction ; les numéros de ligne cités sont ceux du moteur d'origine) : docs/nuages-zero-defaut/lecture-diagnostic.md et lecture-lumiere.md (60 Ko chacun) : n'y lis que les hypothèses que ta mission cite (Grep du titre « ### N. », puis Read d'une dizaine de lignes) et la section « ## Pièges ».
- Moteur des nuages : js/VolumetricClouds.js (marche, résolution de l'historique, composition), js/TemporalAA.js, js/Graphics.js (ordre des passes, décalage du TAA, résolution automatique), js/CloudField.js (champ des nuages et densité de jeu), js/Clouds.js (bouffées « Léger »), js/CloudLayer.js (nappe), js/BlueNoise.js, js/Overlay.js ; simulator.js par Grep seulement.
- Causes déjà corrigées sur cette branche (git log --oneline -15 ; détail de chacune au §5 du dossier) ; ce que leurs auteurs laissent à savoir :
${court(deja)}

BANC DE MESURE (tools/nuages/, validé ; ne le modifie pas, sauf défaut du banc prouvé : correction minimale, test Node, mention au §3.9 du dossier)
- Jouer un lot : node tools/nuages/banc.mjs --lot=<lot> --serie=<nom> [--sortie=<dossier>] [--garder] [--reprise] [--scenario=<id>,<id>] [--copie=<dossier>]. Chromium avec fenêtre sur la vraie carte graphique, cadence imposée ; ~20 s pour le premier scénario d'une page, ~10 s pour les suivants. Un lot cause-N dure 2 à 3 min, le lot e2e (non-régression, 5 scénarios dont un iPhone) 1,5 min.
- Sorties : <dossier>/metriques.json : scenarios[id].valeurs (20 métriques ; null = sans objet), .verdict.depassements [{ nom, valeur, limite }], .sansObjet, .etat ; par scénario une image <id>.jpg (à regarder par Read) et une séquence <id>.webm. Lis ces JSON par un petit node -e qui n'imprime que les métriques utiles.
- Seuils : tools/nuages/seuils.mjs, en lecture seule (un seuil ne se règle jamais pour faire passer une mesure). Planchers de bruit au même endroit ; deux métriques ont un plancher élevé : trainees (0,36) et lignesH (0,31).
- Référence « avant » de ton lot (moteur d'origine, commitée : n'y touche pas, ne la rejoue pas) : docs/captures/nuages-zero-defaut/causes/cause-NN/avant/. Le moteur a changé depuis : mesure d'abord l'état « juste avant », AVANT de modifier le moteur : --lot=cause-N --serie=juste-avant --sortie=.nzd/causes/cause-NN/juste-avant (hors dépôt). Juge ta correction contre « juste avant » et donne les deux (« avant » d'origine et « juste avant ») dans ton tableau.
- Ta mesure « après » : node tools/nuages/banc.mjs --lot=cause-N --serie=apres --garder (écrit docs/captures/nuages-zero-defaut/causes/cause-NN/apres/, à commiter avec ta cause). Essais et variantes : --sortie=.nzd/causes/cause-NN/<nom>.
- Coût : node tools/nuages/banc.mjs --cout "--copies=${REF},${WT}" --tours=2 --scenario=cout-002-rtx-c172-palier-dans-jour60-midi-campagne-ultra-ext,cout-005-intel-c172-palier-dans-jour60-midi-campagne-ultra-ext --sortie=.nzd/causes/cause-NN/cout (~6 min) : rapport B / A de gpuNuages dans cout.json (bruit 2,2 %). C'est le rapport CUMULÉ de tout le chantier contre le moteur d'origine ; limite de la consigne : 1,10 à la fin du chantier, et l'utilisateur ne veut aucune perte d'i/s mesurable : toute hausse se justifie et se compense si possible. Le banc attend une machine calme ; un passage marqué perturbé ne compte pas (réessaie plus tard, sinon dis-le).
- La sonde et l'outil de défauts provoqués lisent des champs internes du moteur (Grep de « clouds3d|_frame|_historyValid|uBlend|onHistoryReset|exposure|hidden » dans tools/nuages/*.mjs) : si tu renommes, déplaces ou supprimes l'un d'eux, mets le banc à jour dans le même commit et rejoue node --test tests/nuages-*.test.js.
- Dossier de travail : ${WT}/.nzd/ (ignoré par git et par ESLint : notes de reprise, journaux, essais, relevés gardés par --garder). N'écris RIEN dans test-results/ : Playwright vide ce dossier au début de chaque npx playwright test. Une autre session de travail lance parfois des tests Playwright dans une autre copie du dépôt sur ce poste : les métriques du banc n'en dépendent pas (cadence imposée), le coût si.

RÈGLES
- Interdits : git merge, push, pull, rebase, changement de branche, toucher à main ; npm run fusion, check:full, test:anomalies, test:initiation ; modifier package.json ou tools/nuages/seuils.mjs ; assouplir un test existant (un test lié au texte d'un shader s'adapte au nouveau texte en gardant son intention ; jamais les tolérances de tests/perf-c172*.test.js ni de tests/flight-regression.test.js) ; tuer un processus que tu n'as pas lancé ; écrire hors de ${WT} ; poser une question à l'utilisateur ; lancer des sous-agents.
- Sobriété (une limite d'utilisation coupe net un agent et lui fait perdre tout ce qui n'est pas sur le disque) : Grep puis Read avec offset et limit ; toute sortie longue dans un fichier de .nzd/ dont tu ne lis que la fin ; notes de reprise dans le fichier que ta mission nomme, complétées à chaque étape franchie (fait avec ses chiffres, décisions et leurs raisons, reste à faire). AU DÉMARRAGE : lis ce fichier s'il existe, puis git status et git diff --stat : un agent précédent a pu être coupé en laissant du travail non commité sur ta cause ; reprends-le sans recommencer.
- Moteur : commentaires en français qui disent le pourquoi ; aucune dépendance nouvelle ; pas de code mort ni d'option cachée. Doivent continuer de marcher : iPhone et iPad (Device.memoryLimited : pas de TAA, l'historique des nuages est la seule accumulation), préréglages Bas et Très bas (bouffées « Léger », pas de nuages volumiques), retour du contexte WebGL, changement de taille, résolution automatique, changement de vue, réglage changé en vol ; onHistoryReset(raison) reste appelé (le diagnostic continu le lit). Toute texture ou cible de rendu ajoutée est libérée (dispose) et comptée (js/MemoryInventory.js, budget mémoire de l'iPhone). Même image pour tous les joueurs : rien ne dépend d'un tirage local. Mode test (?test=1) : rendu déterministe, aucun accès au réseau.
- Qualité visible : regarde par Read 2 ou 3 de tes images « juste avant » et « après » (mêmes scénarios) ; les nuages doivent rester aussi beaux ou devenir plus beaux (forme, relief, lumière) : une métrique gagnée en rendant les nuages flous, plats ou délavés est un échec. Dis ce que tu as vu.
- Vérifications avant le commit, dans cet ordre : test Node de ta cause (tests/<nom>.test.js ; mets en fonctions pures ce qui se teste hors navigateur ; le test doit échouer sans ta correction) ; npm run check > .nzd/check-cause-NN.log 2>&1 (vert) ; npx playwright test tests/e2e/nuages-rendu.spec.js tests/e2e/stabilite.spec.js tests/e2e/visibilite.spec.js --project=chromium > .nzd/e2e-cause-NN.log 2>&1 ; si nuages-rendu échoue parce que l'image a légitimement changé, regarde l'image obtenue et la référence (Read des PNG de test-results/ et de tests/e2e/nuages-rendu.spec.js-snapshots/), puis refais les références volontairement (--update-snapshots, une fois avec la carte graphique, une fois avec ESME_E2E_GPU=0) et dis-le dans le commit ; mesure « après » du lot ; lot e2e du banc (--serie=e2e-apres --sortie=.nzd/causes/cause-NN/e2e), à comparer au même lot joué « juste avant » ; coût.
- Si la mesure ne confirme pas la cause telle que la consigne la décrit, ou si la correction n'amène pas les métriques visées sous leur seuil : ne maquille rien. Écris ce qui est mesuré, ce qui est corrigé, ce qui reste et pourquoi (au §5 du dossier et dans ta réponse) ; une cause voisine découverte se note comme « cause 14 » avec sa preuve, sans la corriger hors de ta mission.
- COMMIT : un seul commit pour ta cause. sh tools/version.sh (après la dernière modification de fichier ; ne modifie jamais js/Version.js à la main) ; git add explicite : fichiers du moteur, tests, docs/nuages-zero-defaut.md (ta ligne du §5), docs/captures/nuages-zero-defaut/causes/cause-NN/apres/, références d'images refaites, fichiers du banc si touchés, js/Version.js ; message dans .nzd/commit-msg-cause-NN.txt : première ligne « fix(scenery): … » (100 caractères au plus), ligne vide, détail (ce qui change, pourquoi, tableau « avant » d'origine / « juste avant » -> « après » des métriques visées du lot avec médiane et pire cas, coût, tests qui couvrent), ligne vide, dernière ligne exactement « Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com> » ; git commit -F ce fichier. Jamais le texte de ta réponse comme message de commit.
`

const CAUSE_SCHEMA = {
  type: 'object',
  properties: {
    cause: { type: 'string' },
    commit: { type: 'string', description: 'identifiant court et première ligne, ou « aucun » avec la raison' },
    resume: { type: 'string', description: '12 lignes au plus : preuve, correction, résultat' },
    preuve_avant: { type: 'string', description: 'ce que la mesure montre avant la correction (chiffres par scénario pour les métriques visées)' },
    correction: { type: 'string', description: 'ce qui a changé dans le moteur, fichier par fichier' },
    mesure_apres: { type: 'string', description: 'mêmes chiffres après ; dépassements restants' },
    cout: { type: 'string', description: 'rapport B / A cumulé de gpuNuages par scénario mesuré, ou pourquoi il n\'a pas pu l\'être' },
    qualite_visible: { type: 'string', description: 'ce que tu as vu en comparant les images « juste avant » et « après »' },
    tests: { type: 'array', items: { type: 'string' } },
    references_refaites: { type: 'array', items: { type: 'string' }, description: 'références d\'images refaites, avec ce que tu as vu ; vide sinon' },
    reste: { type: 'array', items: { type: 'string' }, description: 'ce qui n\'a pas pu être corrigé et pourquoi ; causes voisines découvertes (cause 14) avec preuve' },
    pour_la_suite: { type: 'array', items: { type: 'string' }, description: 'ce que les agents des causes suivantes doivent savoir (structure du code après ta correction, pièges)' },
    check: { type: 'string' },
  },
  required: ['cause', 'commit', 'resume', 'preuve_avant', 'correction', 'mesure_apres', 'cout', 'qualite_visible', 'tests', 'references_refaites', 'reste', 'pour_la_suite', 'check'],
}

const REVUE_SCHEMA = {
  type: 'object',
  properties: {
    resume: { type: 'string', description: '10 lignes au plus' },
    verdicts: { type: 'array', items: { type: 'object', properties: { cause: { type: 'string' }, verdict: { type: 'string', enum: ['RETENUE', 'A CORRIGER'] }, raisons: { type: 'string' } }, required: ['cause', 'verdict', 'raisons'] } },
    constats: { type: 'array', items: { type: 'object', properties: { cause: { type: 'string' }, gravite: { type: 'string', enum: ['bloquant', 'important', 'mineur'] }, fichier: { type: 'string' }, ligne: { type: 'string' }, constat: { type: 'string' }, preuve: { type: 'string' }, correction_proposee: { type: 'string' } }, required: ['cause', 'gravite', 'fichier', 'constat', 'preuve', 'correction_proposee'] } },
    mesures: { type: 'string', description: 'lots rejoués sur HEAD : métriques visées par scénario contre seuils, « après » des auteurs et « avant » ; écarts' },
    tests_juges: { type: 'array', items: { type: 'string' }, description: 'pour chaque test de cause : échoue-t-il sans la correction ?' },
  },
  required: ['resume', 'verdicts', 'constats', 'mesures', 'tests_juges'],
}

const suite = (r) => ({ cause: r.cause, commit: r.commit, correction: r.correction, reste: r.reste, pour_la_suite: r.pour_la_suite })

phase('Causes')
const deja = [...(A.deja ?? [])]
const faits = []
for (const c of A.causes) {
  const r = await agent(`${contexte(deja)}
TA MISSION : cause ${c.id} de la consigne de l'utilisateur, mot pour mot : « ${c.consigne} » Notes de reprise : ${WT}/.nzd/notes-cause-${c.nn}.md. Dans les commandes ci-dessus, cause-N = cause-${c.id} et cause-NN = cause-${c.nn}. Lot du banc : ${c.lot}

Indices (à vérifier par la mesure, pas à croire) : ${c.indices}

À faire :
${c.aFaire}`, { label: `cause:${c.id}`, phase: 'Causes', effort: 'high', schema: CAUSE_SCHEMA })
  if (!r) return { interrompu: `cause ${c.id}`, faits }
  log(`Cause ${c.id} : ${r.commit}`)
  faits.push(r)
  deja.push(suite(r))
}

phase('Relecture')
const R = A.relecture ?? {}
const revue = await agent(`${contexte(A.deja ?? [])}
TA MISSION : relecture indépendante des causes ${A.causes.map((c) => c.id).join(', ')} (groupe ${A.groupe}), que ${A.causes.length} agents viennent de corriger, un commit chacun. Tu ne modifies ni le moteur ni le banc et tu ne commites rien : tu cherches à mettre chaque correction en défaut et tu rends un verdict. Notes de reprise : ${WT}/.nzd/notes-relecture-${A.groupe}.md.
Commits à relire (git log --oneline -8 pour les retrouver, git show --stat <commit>, puis lecture des fichiers du moteur touchés dans leur état final) :
${faits.map((r) => `- ${r.cause.slice(0, 60)} : ${r.commit}`).join('\n')}
Ce que les auteurs disent avoir fait (à vérifier, pas à croire) :
${court(faits.map((r) => ({ cause: r.cause, correction: r.correction, mesure_apres: r.mesure_apres, cout: r.cout, qualite_visible: r.qualite_visible, reste: r.reste })))}

À faire :
1. Lecture critique du code final : erreurs de mathématiques (repères, signes, ordre des matrices, espaces de couleur, unités), cas limites (première image, historique invalide, changement de taille, résolution automatique, retour du contexte WebGL, changement de vue, réglage changé en vol, TAA coupé ou absent : iPhone et iPad, préréglages Bas et Très bas), cibles de rendu ou textures non libérées ou non comptées dans le budget mémoire, coût caché (lectures de texture ajoutées par point de la marche), dépendance à la cadence d'images, différences entre joueurs (tirage local, horloge locale), travail sur le fil principal qui fige l'image, accès au réseau en mode test, champs internes lus par le banc (tools/nuages/) renommés sans mise à jour.
2. Chaque test de cause doit échouer sans sa correction : vérifie-le sur une copie des fichiers concernés sous .nzd/verif/ (jamais par git stash, git checkout ou une modification de la copie de travail).
3. Nouvelle mesure sur HEAD : lots ${(R.lots ?? A.causes.map((c) => `cause-${c.id}`)).join(', ')} et e2e (--serie=verif --sortie=.nzd/verif/groupe-${A.groupe}/<lot>). Compare aux seuils, aux mesures « après » commitées par les auteurs (docs/captures/nuages-zero-defaut/causes/cause-NN/apres/metriques.json) et à « avant ». Une cause ultérieure a-t-elle défait le gain d'une précédente (y compris celles des groupes d'avant) ? Coût cumulé : node tools/nuages/banc.mjs --cout "--copies=${REF},${WT}" --tours=2 --sortie=.nzd/verif/groupe-${A.groupe}/cout (lot cout entier, 8 scénarios, ~25 min ; machine calme) : rapport B / A de gpuNuages par scénario contre la limite de 1,10.
4. Qualité visible : regarde 8 images par Read, « avant » d'origine et « après » des mêmes scénarios (${R.images ?? 'dont une de Provence, une en cabine, une en profil iPhone, une au coucher'}) : un défaut visible que les métriques ne disent pas ? des nuages moins beaux qu'avant (flous, plats, délavés, répétés) ?
5. Verdict par cause : RETENUE, ou A CORRIGER avec la preuve et la correction proposée. Classe chaque constat (bloquant, important, mineur). Ne signale que ce que tu as vérifié dans le code ou par la mesure.`, { label: `relecture:${A.groupe}`, phase: 'Relecture', effort: 'high', model: 'opus', schema: REVUE_SCHEMA })

return { groupe: A.groupe, faits, revue }
