// Balisage lumineux de piste (lot 15, vol de nuit) et allumage par le pilote (PCL, clics radio). Module pur : Airport.js
// dessine les feux de ce plan (points lumineux et feux surélevés), simulator.js compte les coups d'alternat.
// Testé par tests/runway-lights.test.js.
//
// Feux bidirectionnels (OACI Annexe 14 vol. I, 5.3.9 à 5.3.12) : chaque feu a une couleur vue des avions qui arrivent
// par le bout « sud » du repère de l'aérodrome (piste locale 0, sens -z : face +z) et une autre vue de l'autre sens
// (face -z). Couleurs : 'W' blanc, 'Y' jaune, 'R' rouge, 'G' vert, 'B' bleu (taxiway, omnidirectionnel), null : éteint
// dans ce sens.
// - bord de piste (5.3.9) : blanc ; jaune sur les 600 derniers mètres ou le dernier tiers de la piste, le plus court
//   (5.3.9.7, piste aux instruments ; LFMA : « R / W / Y », AD 2 LFMA.14) ; rouge entre le bout de la piste et un seuil
//   décalé, vu de l'approche (5.3.9.8) ;
// - seuil (5.3.10) : vert vers l'approche ; extrémité de piste (5.3.11) : rouge vers la piste. Seuil au bout de la piste :
//   un même feu vert d'un côté, rouge de l'autre ; seuil décalé : barre verte au seuil, barre rouge au bout physique.

export const EDGE_SPACING_ICAO = 60;   // m : espacement maximal des feux de bord (5.3.9.4, piste aux instruments)
export const CAUTION_ZONE = 600;       // m : zone de prudence en jaune (5.3.9.7)
export const BAR_SPACING = 3;          // m : feux de seuil et d'extrémité (5.3.10.4 : au moins 6 feux sur la largeur ; jeu : tous les 3 m)

// Plan des feux d'une piste dans le repère de l'aérodrome : piste le long de z, centrée en (x, z), de longueur length et
// largeur width ; spacing : espacement des feux de bord ; displaced : seuils décalés { south, north } (m depuis le bout
// physique ; south : seuil de la piste locale 0, qui arrive par le sud) ; skipEdge(x, z) : pas de feu de bord ici (on y
// roule : bretelle, raquette). Rend [{ x, z, kind, plus, minus }] : plus, couleur vue de +z (avion qui arrive par le sud) ;
// minus, vue de -z
export function runwayLightPlan({ x = 0, z = 0, length, width, spacing = EDGE_SPACING_ICAO, displaced = {}, skipEdge = () => false, edgeOffset = 1.5 }) {
    const half = length / 2;
    const south = z + half, north = z - half;                  // bouts physiques (sud : +z)
    const thrSouth = south - (displaced.south ?? 0);           // seuil de la piste 0 (avions qui volent vers -z)
    const thrNorth = north + (displaced.north ?? 0);           // seuil de la piste 180
    const caution = Math.min(CAUTION_ZONE, length / 3);
    // Couleur d'un feu de bord en lz, vue d'un avion qui roule vers -z (piste 0) puis vers +z (piste 180)
    const edgeColor = (lz, towardNorth) => {
        if (towardNorth) {
            if (lz > thrSouth + 0.01) return 'R';               // avant le seuil décalé
            if (lz < north + caution) return 'Y';               // fin de piste
            return 'W';
        }
        if (lz < thrNorth - 0.01) return 'R';
        if (lz > south - caution) return 'Y';
        return 'W';
    };
    const lights = [];
    const side = width / 2 + edgeOffset;
    // Feux de bord : du bout sud au bout nord, tous les spacing m (le dernier au bout exact)
    const count = Math.max(1, Math.round(length / spacing));
    for (let i = 0; i <= count; i++) {
        const lz = south - i * length / count;
        for (const sx of [-1, 1]) {
            const lx = x + sx * side;
            if (skipEdge(lx, lz)) continue;
            // (vu de +z : avion de la piste 0, qui roule vers le nord)
            lights.push({ x: lx, z: lz, kind: 'edge', plus: edgeColor(lz, true), minus: edgeColor(lz, false) });
        }
    }
    // Barres de seuil et d'extrémité, juste hors du bout (0,5 m), sur la largeur de la piste
    const bar = (lz, plus, minus, kind) => {
        for (let lx = -width / 2; lx <= width / 2 + 1e-6; lx += BAR_SPACING) lights.push({ x: x + lx, z: lz, kind, plus, minus });
    };
    // Bout sud : seuil 0 vu de +z (vert), extrémité de la piste 180 vue de -z (rouge)
    if (displaced.south) {
        bar(thrSouth, 'G', null, 'threshold');
        bar(south + 0.5, null, 'R', 'end');
    } else bar(south + 0.5, 'G', 'R', 'threshold');
    if (displaced.north) {
        bar(thrNorth, null, 'G', 'threshold');
        bar(north - 0.5, 'R', null, 'end');
    } else bar(north - 0.5, 'R', 'G', 'threshold');
    return lights;
}

// Couleurs des feux (linéaires, pour le halo additif)
export const LIGHT_COLORS = {
    W: [1, 0.95, 0.8], Y: [1, 0.72, 0.12], R: [1, 0.08, 0.05], G: [0.1, 1, 0.2], B: [0.15, 0.3, 1],
};

// Allumage du balisage par le pilote (PCL : « pilot controlled lighting »), LFMA : AD 2 LFMA.23.2 (p. AD-2.LFMA-8) :
// en dehors des horaires ATS, 3 coups d'alternat : brillance 2/4 ; 5 coups : 4/4 ; 7 coups : éteint. Balisage commandé :
// feux latéraux de piste, taxiway C, PAPI 14 et 32, aires de trafic.
// Fenêtre de comptage : 5 s après le premier coup (FAA AIM 2-1-9 ; non relu pour la France). Durée d'allumage : ni
// l'AD 2 LFMA ni la VAC ne la donnent ; 15 min (FAA AIM 2-1-9 : « illuminated for 15 minutes »), non relu pour la France.
// Le jeu applique le même PCL aux terrains inventés (ESME, AIX : sans horaires publiés), la nuit, tour fermée.
export const PCL = { window: 5, duration: 15 * 60, levels: { 3: 0.5, 5: 1, 7: 0 } };

export class PilotLighting {
    constructor(rules = PCL) {
        this.rules = rules;
        this.level = 0;          // 0 : éteint ; 0,5 : brillance 2/4 ; 1 : 4/4
        this._clicks = 0;
        this._first = null;      // instant du premier coup de la série (s)
        this._until = 0;         // fin de l'allumage (s)
    }

    // Coup d'alternat à l'instant t (s, temps simulé)
    click(t) {
        if (this._first === null || t - this._first > this.rules.window) {
            this._first = t;
            this._clicks = 0;
        }
        this._clicks++;
    }

    // Niveau du balisage à l'instant t : série de coups jugée à la fin de sa fenêtre ; extinction au bout de la durée
    update(t) {
        if (this._first !== null && t - this._first > this.rules.window) {
            const level = this.rules.levels[this._clicks];
            if (level !== undefined) {
                this.level = level;
                this._until = level > 0 ? t + this.rules.duration : 0;
                this.decided = { level, seconds: level > 0 ? this.rules.duration : 0 };   // (à transmettre aux autres joueurs)
            }
            this._first = null;
            this._clicks = 0;
        }
        if (this.level > 0 && t >= this._until) this.level = 0;
        return this.level;
    }

    // Série de coups en cours (pas encore jugée)
    get pending() {
        return this._first !== null;
    }

    // Allumé d'office (tour ouverte, ou départ de nuit choisi au parking prêt à voler) jusqu'à until (s)
    set(level, until = Infinity) {
        this.level = level;
        this._until = until;
    }
}
