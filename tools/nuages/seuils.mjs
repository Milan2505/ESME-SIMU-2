// Seuils de réussite du banc « nuages zéro défaut » (docs/nuages-zero-defaut.md, §3.6) : le SEUL fichier de seuils.
// Module pur, sans import : utilisable par Node et par un test Playwright. Couvre exactement les noms de METRIQUES
// (metriques.mjs ; vérifié par tests/nuages-seuils.test.js).
//
// Règles :
//  - chaque seuil vient de ce que l'œil voit, pas de l'état du jeu : il est écrit avant la série « avant » et ne bouge
//    plus, sauf erreur de métrique démontrée et notée au §5 du dossier ;
//  - `plancher` : bruit de mesure de la métrique (lot `repetabilite`, §3.9) : le plus grand écart d'un passage à la
//    médiane de son scénario, tous scénarios et passages confondus ; null tant qu'il n'est pas mesuré. Un seuil doit
//    rester au moins 3 fois au-dessus de son plancher (`verifierPlanchers`), sinon la métrique est à revoir : on
//    cherche alors ce qui la rend bruyante, on ne touche jamais au seuil ;
//  - « non relu » : chiffre cité de mémoire, pas relu dans la source pendant ce chantier.
//
// Bases communes des justifications :
//  (a) Un niveau sur 255 est le plus petit écart affichable. Dans un dégradé lisse, une marche d'un niveau se voit (c'est
//      la raison d'être du tramage de la passe finale) : à 180 sur 255, un niveau vaut 0,56 % de la valeur codée, soit
//      ~1,2 % de luminance (gamma 2,2), au-dessus de la fraction de Weber d'un bord net entre deux plages (~1 %, non relu).
//  (b) Contraste temporel : l'œil est le plus sensible entre 8 et 20 Hz, où une modulation de 0,5 à 1 % de la luminance
//      se voit sur une grande plage claire (de Lange 1958, Kelly 1961 : non relu). Sur un nuage clair (180 sur 255),
//      1 % de luminance vaut 0,82 niveau d'amplitude ; un bruit d'une image à l'autre de même énergie a un écart type de
//      0,58 niveau et un écart moyen d'une image à la suivante de 0,58 × 2 / √π = 0,65 niveau ; 0,5 % : la moitié.
//  (c) L'œil intègre la lumière sur ~100 ms (loi de Bloch, non relu) : un défaut plus bref se voit en proportion de sa
//      durée, un défaut de 6 images à 60 i/s se voit en entier.
//  (d) Un point d'écran est le plus petit déplacement affichable : un à-coup d'un point dans un mouvement régulier se voit.

const MONTEES = ['montee', 'montee5000', 'descente', 'pique25'];

// Planchers mesurés le 04/12/2026 (dossier §3.9) : lot `repetabilite` (6 scénarios), 6 passages par scénario, chacun
// dans son propre lancement du navigateur (`banc.mjs --repetitions --garder`, puis `--planchers` ; cumul de deux jets
// de 3 lancements joués avec le même placement), RTX 5070 Ti et carte Intel du même poste. Valeur arrondie au-dessus,
// à 2 chiffres : un plancher ne se sous-estime pas. 0 : métrique identique à tous les passages. Coût (`gpuNuages`,
// `gpuImage`) : bruit du rapport B / A de deux mesures de la même copie (part : demi-étendue des rapports des tours sur
// le rapport médian), lot `cout` joué deux fois sur la copie de référence (`banc.mjs --cout`, 3 tours puis 5 tours en
// alternance fine, §3.9) ; `ips` : null (seuil absolu de 30 i/s, pas de rapport).
// À REVOIR (seuil à moins de 3 fois le plancher, `verifierPlanchers`) : `lignesH`, `trainees` et `gpuImage`, voir leur
// commentaire.

export const SEUILS = Object.freeze({
    scintillementFixe: {
        max: 0.5, unite: 'niveaux', plancher: 0.00052,
        justification: 'Base (b) : 0,65 niveau d\'écart moyen d\'une image à la suivante correspond à 1 % de modulation sur un nuage clair, 0,33 à 0,5 %. 0,5 est pris entre les deux (0,75 %) : caméra fixe, rien ne masque le scintillement. Mesuré sur l\'image lissée 3 × 3, l\'échelle où l\'œil est sensible : un bruit de point à point d\'écart type 1,3 niveau donne 0,5.',
    },
    scintillementFixeP99: {
        max: 1, unite: 'niveaux', plancher: 0.0096,
        justification: 'Le 99e centile porte sur 1 % des points : une tache de ~19 points de côté dans le cadrage. Une petite cible se voit à un contraste environ double de celui d\'une grande plage (non relu) : 2 fois le seuil de la moyenne.',
    },
    scintillementMouvement: {
        max: 0.75, unite: 'niveaux', plancher: 0.0059,
        justification: 'Base (b), borne haute de la fourchette (0,65 niveau pour 1 %) : le mouvement de l\'image masque en partie le scintillement (non relu). 0,75 laisse en plus la part du tramage fixe à l\'écran, qui ne suit pas le nuage (~0,15 à 0,2 niveau après lissage 3 × 3 et rééchantillonnage).',
    },
    scintillementMouvementP99: {
        max: 1.5, unite: 'niveaux', plancher: 0.019,
        justification: '2 fois le seuil de la moyenne, comme caméra fixe (petite zone : contraste double, non relu).',
    },
    grain: {
        max: 1.5, unite: 'niveaux', plancher: 0.0057,
        justification: 'Le tramage de la passe finale (± 1 niveau en triangle, plus l\'arrondi) donne à lui seul ~0,5 et ne se voit pas : c\'est le plancher. 1,5 = 3 fois ce plancher, soit un bruit de point ajouté d\'écart type ~1,4 niveau (0,8 % de la valeur d\'un nuage clair, ~1,7 % de luminance). À l\'échelle du point d\'écran l\'œil est plusieurs fois moins sensible qu\'à quelques points (fonction de sensibilité au contraste, non relu) : en dessous, le grain ne se distingue pas du tramage ; au-dessus, il se voit comme du sable.',
    },
    grainFige: {
        max: 1.5, unite: 'niveaux', plancher: 0.0062,
        justification: 'Même base que le grain : le tramage est fixe à l\'écran, il reste entier dans la moyenne temporelle (plancher ~0,5). Un motif figé de plus de 1,4 niveau en plus du tramage (pixelisation, trame de la marche) ne se moyenne pas dans l\'œil : même limite, 3 fois le plancher.',
    },
    bandes: {
        max: 0.05, unite: 'part', plancher: 0.0044,
        justification: 'Base (a) : une marche franche d\'un niveau entre deux paliers se voit dans un dégradé lisse. La métrique compte les points à 8 points au plus d\'une telle marche : une seule ligne de niveau qui traverse le cadrage (144 points de haut, bande de 16 points) couvre 6 % d\'un cadrage plein de nuage. 5 % : moins d\'une ligne de niveau entière.',
    },
    lignesH: {
        // Plancher 0,304 sur rep-004 seul (R44 sous la nappe, valeur 1,80 à 2,12, loin au-dessus du seuil : la ligne
        // la plus forte est au bord déchiqueté du masque, 2 points de plus ou de moins sur ~108 déplacent sa moyenne
        // de 0,3) ; sur les scénarios sous le seuil : 0,013 au plus. Rapport 2,3 : à revoir (§3.9).
        max: 0.7, unite: 'niveaux', plancher: 0.31,
        justification: 'Base (a) : une ligne droite d\'un niveau, longue, se voit (l\'œil détecte une ligne fine bien mieux qu\'un point de même contraste, non relu). La métrique vaut l\'écart de la ligne × la part de la largeur du nuage qu\'elle couvre : 0,7 = une ligne d\'un niveau sur 70 % de la largeur. Plancher attendu du tramage seul : ~0,2 (au moins 96 points par ligne).',
    },
    lignesV: {
        // (mesurée sur deux scénarios seulement, rep-001 et rep-002, où elle vaut 0 aux 6 passages : sans objet ailleurs)
        max: 0.7, unite: 'niveaux', plancher: 0,
        justification: 'Même base et même limite que lignesH, pour les colonnes : une colonne d\'un niveau sur 70 % de la hauteur du nuage (base (a), détection d\'une ligne fine : non relu).',
    },
    sautes: {
        max: 1, unite: 'niveaux', plancher: 0.15,
        justification: 'Bases (b) et (c) : une image isolée dure 17 à 33 ms, 3 à 6 fois moins que le temps d\'intégration de l\'œil ; elle se voit si elle s\'écarte de ~3 à 6 % en luminance (6 à 12 niveaux sur un nuage clair). La métrique est une moyenne sur le masque : 1 niveau = un dixième du nuage qui saute de 10 niveaux, ou tout le nuage d\'un niveau. Limite prudente : une saute plus petite ne se voit pas, une saute visible la dépasse toujours.',
    },
    sautesNombre: {
        max: 0, unite: 'sautes', plancher: 0,
        justification: 'Nombre d\'images dont l\'excès dépasse 1 niveau (le seuil de `sautes`, constante SAUTE_COMPTEE de metriques.mjs) : aucune n\'est admise, pour la même raison. Sert au rapport (combien, où).',
    },
    trainees: {
        // Plancher 0,351 sur rep-001 seul (F-15 en montée à travers), qui a deux états stables : 4,297 aux 3
        // lancements d'un jet, 4,998 aux 3 de l'autre, cause non trouvée ; dans un même jet : 0,135 au plus.
        // Rapport 2,85 : à revoir (§3.9).
        max: 1, unite: 'niveaux × images', plancher: 0.36,
        justification: 'Bases (b) et (c) : un fantôme se voit s\'il garde ~1 % de contraste (2 niveaux) pendant le temps d\'intégration de l\'œil (6 images à 60 i/s). Sur un bord qui couvre 5 à 10 % du masque : 0,05 à 0,1 × 2 niveaux × 6 images = 0,6 à 1,2 niveau × image en moyenne sur le masque. 1 : au-delà, la traînée d\'un bord de nuage se voit après l\'arrêt.',
    },
    traineesImages: {
        max: 6, unite: 'images', plancher: 0.5,
        justification: 'Base (c) : 6 images = 100 ms à 60 i/s, le temps d\'intégration de l\'œil ; une trace plus brève se confond avec le flou du mouvement. À 30 i/s cela fait 200 ms : toléré, parce que les accumulations du moteur se règlent par image (dossier §2) ; à resserrer si elles passent en secondes.',
    },
    clignotementLointain: {
        max: 1, unite: 'bascules par 1 000 cellules et par s', plancher: 0,
        justification: 'Une cellule fait 8 × 8 points de l\'image réduite (1/40 de la largeur de l\'écran) : un nuage qui y apparaît ou disparaît pour une ou deux images se voit toujours (c\'est un saut de tout ou rien, bien au-dessus de la base (b)). 1 bascule par millier de cellules et par seconde : avec 200 cellules lointaines pendant 3,5 s, une seule bascule (1,4) dépasse déjà ; la marge ne sert qu\'aux scènes de plus de 300 cellules, pour une cellule au seuil d\'opacité (non relu : à confirmer par le plancher).',
    },
    monteeIrregularite: {
        // (plancher des scénarios où elle se juge, les montées ; hors portée, sur le virage de rep-003 : 0,022)
        max: 0.5, unite: 'points', plancher: 0.0047, portee: (scenario) => MONTEES.includes(scenario?.manoeuvre),
        justification: 'Base (d) : un à-coup d\'un point d\'écran dans une montée régulière se voit. 0,5 point : moitié de cet à-coup, et plus de 3 fois le bruit attendu de la compensation sous le point (quelques centièmes). Ne vaut que pour les montées et les descentes (montee, montee5000, descente, pique25) : ailleurs le déplacement vertical des nuages n\'a pas à être régulier.',
    },
    pompage: {
        max: 0.05, unite: 'part par s', plancher: 0.00064,
        justification: 'Variation lente de toute l\'image, caméra fixe : sous 1 Hz l\'œil est peu sensible (base (b) : la sensibilité chute aux basses fréquences), une dérive se remarque vers 5 à 10 % par seconde (non relu). 5 % par seconde de la valeur codée, soit ~11 % de luminance. Pour mémoire, sans avoir servi à fixer le seuil : l\'exposition automatique du jeu est bornée à 0,6 par seconde en logarithme de la luminance adaptée, exposant 0,2, soit 12 % par seconde au plus.',
    },
    remisesInattendues: {
        max: 0, unite: 'remises', plancher: 0,
        justification: 'Une remise à zéro de l\'historique rend une image brute (grain entier, puis reconvergence sur une dizaine d\'images) : toujours visible. Seules celles que le scénario attend sont admises (coupure de vue, préréglage, cran de résolution sur ordinateur).',
    },
    // Halo autour de l'avion (ajoutés le 05/12/2026 avec leur métrique, avant toute correction du halo). Ne se mesurent que
    // sur les scénarios du lot halo (silhouette relevée). Planchers : lot halo joué 3 fois sur la copie de référence (deux
    // séries de 3 passages, `.nzd/causes/halo/plancher-ref*`) : halo 0,09 point (halo-001 : 20,9 / 20,8 / 20,8 ; seuil = 22
    // fois le plancher), haloEcart 0,036 niveau (pire des deux séries ; 28 fois). Largeur en points entiers d'abord :
    // plancher 1 (19 / 20 / 20), d'où la fin de bande interpolée (metriques.mjs, largeurHalo).
    halo: {
        max: 2, unite: 'points', plancher: 0.09,
        justification: 'Base (a) : un écart d\'un niveau le long d\'un bord net se voit ; la largeur compte les points, à partir de 3 points de la silhouette, où le nuage s\'écarte d\'au moins un niveau du nuage voisin plus loin. Les 2 premiers points sont le bord anticrénelé de l\'appareil (un point, plus le décalage du TAA et le flou de sa reprojection) : une bande qui ne dépasse pas 2 points de plus se confond avec ce bord et ne se voit pas comme un liseré séparé (base (d) : un point d\'écran est le plus petit écart de position affichable). Au-delà, c\'est le liseré signalé (10 à 20 points sur la capture du joueur).',
    },
    haloEcart: {
        max: 1, unite: 'niveaux', plancher: 0.036,
        justification: 'Base (a) : un niveau sur 255 est le plus petit écart affichable et une marche d\'un niveau se voit dans un dégradé lisse ; un liseré d\'un niveau de plus que le nuage voisin, le long de toute la silhouette d\'un côté, se voit donc déjà. Moyenne sur des centaines de rayons et sur la phase : le bruit du nuage et le tramage s\'y moyennent (cas sain de synthèse : moins de 0,5).',
    },
    // Lignes fixes (ajouté le 06/12/2026 avec sa métrique, aucun seuil existant touché). Consigne de l'utilisateur du
    // 05/12/2026 : « lignes claires à 0 % (> 2 niveaux) ». Plancher : lot halo joué 3 fois sur la copie de référence d40d305
    // (`.nzd/mesure-c2/plancher-ref`, puis `--planchers`) : 0,000 % aux 12 passages (et à la série « avant » du lot halo),
    // aucun groupe compté ; points à plus de 2 niveaux de la médiane : 0,00 à 0,002 % ; 99,9e centile de l'écart 1,13 à
    // 1,25 niveau. Seuil 0 : aucune ligne admise, comme sautesNombre (la plus petite ligne comptée, 6 points, fait déjà
    // 0,006 % des ~100 000 points de nuage d'un palier en RTX).
    lignesFixes: {
        max: 0, unite: '%', plancher: 0,
        justification: 'Consigne de l\'utilisateur (05/12/2026) : aucune ligne claire de plus de 2 niveaux à travers le nuage (0 %). Base (a) : un trait de 2 niveaux, long et figé, se voit dans un nuage lisse (l\'œil détecte une ligne fine mieux qu\'un point de même contraste, non relu). La copie de référence n\'en a aucune (plancher 0 sur 12 passages) : toute ligne comptée vient du moteur.',
    },
    gpuNuages: {
        // Plancher 0,022 sur cout-004 (Provence, Haut, cabine : 0,63 ms), 5 tours ; ailleurs 0,0017 à 0,0096. Rapport
        // médian des deux jets : 0,994 à 1,008. 10 % = 4,5 fois le plancher : jugeable.
        relatif: { serie: 'avant', facteur: 1.10 }, unite: 'ms', plancher: 0.022,
        justification: 'Consigne du chantier : coût GPU des nuages ≤ coût actuel + 10 %, même scénario, série « avant ». Le bruit du rapport de deux mesures doit rester sous 3 % pour juger ces 10 % (§3.8).',
    },
    gpuImage: {
        // Plancher 0,082 sur cout-003 (F-15 rapide, RTX) ; profils rtx et iphone 0,021 à 0,082, intel 0,002 à 0,011.
        // Le temps de l'image compte les attentes de la carte graphique entre deux commandes (la passe « rendu », des
        // milliers de dessins, varie de ±43 % d'un lancement à l'autre sur la RTX, les passes plein écran de ±1 %) : il
        // ne mesure le coût que quand la carte est le goulot (intel). Rapport médian : 0,959 à 1,060. 10 % < 3 fois le
        // plancher : à revoir (seuil intact) ; sur rtx et iphone, un dépassement de gpuImage seul se lit dans ses passes.
        relatif: { serie: 'avant', facteur: 1.10 }, unite: 'ms', plancher: 0.082,
        justification: 'Même règle pour l\'image entière : une correction des nuages ne doit pas reporter son coût sur une autre passe.',
    },
    ips: {
        min: 30, unite: 'i/s', plancher: null, portee: (scenario) => scenario?.appareil === 'f15' && scenario?.manoeuvre === 'rapide' && scenario?.profil === 'iphone',
        justification: 'Consigne du chantier : pas de perte d\'i/s ; 30 i/s est la cadence du profil iPhone (§3.3), en dessous le mouvement d\'un F-15 rapide saccade. Ne se juge que pour le F-15 rapide en profil iPhone, le cas le plus lourd.',
    },
});

// Valeurs de la série de référence pour un scénario : l'entrée de metriques.json ({ valeurs }) ou les valeurs seules
function valeursDe(reference) {
    return reference?.valeurs ?? reference?.metriques ?? reference ?? null;
}

// Limite d'une métrique pour un scénario : { limite, sens: 'max' | 'min' } ; null si le seuil ne s'applique pas
// (hors portée) ou ne peut pas se calculer (seuil relatif sans référence).
export function limite(nom, scenario = {}, reference = null) {
    const s = SEUILS[nom];
    if (!s || (s.portee && !s.portee(scenario))) return null;
    if (s.max !== undefined) return { limite: s.max, sens: 'max' };
    if (s.min !== undefined) return { limite: s.min, sens: 'min' };
    const ref = valeursDe(reference)?.[nom];
    return typeof ref === 'number' && Number.isFinite(ref) ? { limite: ref * s.relatif.facteur, sens: 'max' } : null;
}

// Juge les valeurs d'un scénario. `reference` : valeurs du même scénario dans la série « avant » (seuils relatifs).
// Rend { ok, depassements: [{ nom, valeur, limite }], nonJuges: [{ nom, raison }] }. Une métrique null (sans objet)
// est ignorée ; une métrique hors portée ou relative sans référence est listée dans nonJuges, sans faire échouer.
export function juger(valeurs, scenario = {}, reference = null) {
    const depassements = [], nonJuges = [];
    for (const [nom, s] of Object.entries(SEUILS)) {
        const v = valeurs?.[nom];
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        const lim = limite(nom, scenario, reference);
        if (!lim) {
            nonJuges.push({ nom, raison: s.portee && !s.portee(scenario) ? 'hors portée pour ce scénario' : `pas de valeur de la série « ${s.relatif.serie} »` });
            continue;
        }
        // (`seuil` : même nombre que `limite`, sous le nom que lit rapport.mjs)
        if (lim.sens === 'max' ? v > lim.limite : v < lim.limite) depassements.push({ nom, valeur: v, limite: lim.limite, seuil: lim.limite });
    }
    return { ok: !depassements.length, depassements, nonJuges };
}

// Seuils à moins de 3 fois leur plancher mesuré (§3.6) : la métrique est alors à revoir. Seuil relatif (coût) : la marge
// (facteur - 1, part) contre le plancher (bruit du rapport, part) ; rendu avec `marge` au lieu de `max`. Un plancher null
// (pas encore mesuré) et un seuil minimal (i/s) ne se jugent pas ici.
export function verifierPlanchers(seuils = SEUILS) {
    const trop = [];
    for (const [nom, s] of Object.entries(seuils)) {
        if (typeof s.plancher !== 'number') continue;
        if (s.max !== undefined) { if (s.max < 3 * s.plancher) trop.push({ nom, max: s.max, plancher: s.plancher }); continue; }
        const marge = s.relatif ? Math.round((s.relatif.facteur - 1) * 1e9) / 1e9 : null;
        if (marge !== null && marge < 3 * s.plancher) trop.push({ nom, marge, plancher: s.plancher });
    }
    return trop;
}
