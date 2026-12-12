// « Le moniteur montre » pour l'hélicoptère (lot 14, E8 ; leçon « Autorotation », js/lessons/autorotation.js) : pilote
// de démonstration du R44, séparé du pilote de l'avion (js/InstructorPilot.js, inchangé : leçons du Cessna intactes).
// Module pur, sans DOM ni three.js (testé par tests/lessons-autorotation.test.js sur le banc du R44, HeliModel et
// R44Systems réels). Il agit comme celui de l'avion par le canal du pilote automatique de PlaneControls (setAutopilotOutput :
// cyclique longitudinal, cyclique latéral, palonnier) ; le collectif est rendu à part (throttle : PlaneControls.throttle =
// pas collectif du R44), la poignée des gaz aussi (grip : R44Systems.setGrip, posée par Initiation.instructorOutput).
// Aide au stationnaire en marche (réglage par défaut du jeu, imposé par la leçon) : le cyclique commande une assiette ;
// cyclique latéral et palonnier laissés au neutre, l'aide tient l'inclinaison, la route et le cap.
//
// Lois : celles du pilote de test du banc de performances du R44 (tests/helpers/r44-perf.js), recopiées ici avec les mêmes
// gains (régulateurs du banc, non relus : ce n'est pas un système réel) :
//   vs (ft/min) : collectif sur le vario (holdVs) ; rotor (%) : collectif sur le régime du rotor (holdRotor, autorotation,
//   POH p. 3-2 : 97-108 %) ; collective 'down' : collectif baissé jusqu'en butée en lowerTime s (POH p. 3-1 : « lower
//   collective immediately ») ; collective (nombre) : imposé ; speed (KIAS) : cyclique sur la vitesse (holdSpeed) ;
//   flare : arrondi du POH p. 3-2 (« at about 40 ft AGL, begin cyclic flare… at about 8 ft AGL, apply forward cyclic to
//   level aircraft and raise collective just before touchdown ») avec la loi d'E3 du banc (flare de r44-perf.js, constantes
//   FLARE_POH, rétablie le 12/12/2026, décision de Milan « Banc d'E3 + récit ») : au-dessus de h1, plané (consignes rotor et
//   speed) ; puis arrondi au cyclique (descente visée qui décroît avec la hauteur) ; sous h2, remise à plat et amorti au
//   collectif. Comme au banc, cette loi pose l'appareil aux chargements « par défaut » et « arrière » (D46, D36 : l'arrondi
//   n'est jugé qu'à ces chargements ; centrage avant : récit du backlog, docs/lot-14-r44.md § 7) ;
//   grip (0..1) : poignée des gaz amenée à cette valeur à gripRate par seconde (POH p. 4-11 : « never chop throttle » ;
//   plan.gripRate pour une autre vitesse).
//   Au sol : cyclique au neutre, collectif baissé.
// Capteurs (Initiation._heliSensors) : iasKt, vy (m/s, + = montée), agl (m, bas des patins au-dessus du sol), gs (m/s, vitesse
//   sol), rotor (%), collective (0..1), grip (0..1), onGround.
// Sortie : { pitch (+ = cyclique en arrière), roll, yaw (0 : l'aide tient), trim (0), throttle (collectif, ou null),
//   grip (ou null) }.

const KT = 0.514444, FT = 0.3048;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Arrondi : FLARE_POH de tests/helpers/r44-perf.js (mêmes valeurs ; égalité vérifiée par tests/lessons-autorotation.test.js)
export const HELI_FLARE = { h1: 40, h2: 8, ha: 10, tau: 2, kp: 0.6, kd: 0.2, level: -0.03, gsLevel: 20, sinkLevel: 2,
    cushionTau: 1, cushionMin: 0.3, kc: 0.3, raise: 1, lower: 0.5 };

export const HELI_INSTRUCTOR = {
    vsGain: 0.06, vsIntegral: 0.05, vsIntegralMax: 0.8,         // holdVs du banc (collectif par m/s d'écart)
    speedGain: 0.04, speedIntegral: 0.01, speedIntegralMax: 0.6, // holdSpeed du banc (cyclique par kt d'écart)
    rotorGain: 0.004, rotorDamping: 0.02,                       // holdRotor du banc (collectif par % et par %/s)
    lowerTime: 1.5,                                             // s : collectif de la butée haute à la butée basse (banc : 1,5 s)
    gripRate: 0.5,                                              // poignée par seconde (non relu)
    groundLower: 0.5,                                           // collectif baissé au sol, par seconde (non relu)
    collectiveRate: 0.3,                                        // collectif levé ou baissé au plus, par seconde, sur le vario (non relu)
    flare: HELI_FLARE,
};

export class HeliInstructorPilot {
    constructor() {
        this.reset();
    }

    reset() {
        this._mode = null;       // consigne de collectif du pas précédent ('vs', 'rotor', 'down', 'fixed')
        this._vsBase = 0.5;
        this._vsI = 0;
        this._speedI = 0;
        this._rotorPrev = null;
        this._phase = 'plané';   // arrondi : 'plané', 'arrondi', 'amorti'
        this._vyPrev = null;
        this._ay = 0;
        this.flareState = null;  // { phase, at8 } : relevé de l'arrondi (tests)
        this.plan = null;
    }

    update(dt, s, plan = this.plan) {
        if (!plan || !s || !(dt > 0)) return null;
        this.plan = plan;
        const P = HELI_INSTRUCTOR, F = P.flare;
        let collective = s.collective ?? 0;
        let pitch = null;
        // Accélération verticale filtrée sur 0,1 s (arrondi, comme le banc), suivie à chaque pas
        const vy = s.vy ?? 0;
        this._ay += (((vy - (this._vyPrev ?? vy)) / dt) - this._ay) * Math.min(1, dt / 0.1);
        this._vyPrev = vy;
        // Régime du rotor : dérivée suivie à chaque pas (holdRotor)
        const r = s.rotor ?? 100, rate = (r - (this._rotorPrev ?? r)) / dt;
        this._rotorPrev = r;

        if (s.onGround) {
            // Posé : cyclique au neutre, collectif baissé
            collective = Math.max(0, collective - P.groundLower * dt);
            pitch = 0;
        } else if (plan.flare && this._phase !== 'plané') {
            const hm = s.agl ?? 0, h = hm / FT;
            if (this._phase === 'arrondi') {
                const target = Math.min(0.3, -(hm - F.ha * FT) / F.tau);
                pitch = clamp(1 - F.kp * (vy - target) - F.kd * this._ay, 0, 1);
                const gsKt = (s.gs ?? 0) / KT;
                if (h < F.h2 && (gsKt < F.gsLevel || vy < -F.sinkLevel)) {
                    this._phase = 'amorti';
                    this.flareState = { phase: 'amorti', at8: { h, gsKt, fpm: vy / FT * 60, rotor: r } };
                }
            } else {
                pitch = F.level;
                const target = -(F.cushionMin + hm / F.cushionTau);
                const raise = clamp(F.kc * (target - vy) - 0.05 * this._ay, -F.lower, F.raise);
                collective = clamp(collective + raise * dt, 0, 1);
            }
        }
        if (pitch === null) {
            // Collectif selon la consigne
            const mode = plan.collective === 'down' ? 'down' : typeof plan.collective === 'number' ? 'fixed'
                : plan.rotor !== undefined ? 'rotor' : plan.vs !== undefined ? 'vs' : null;
            if (mode === 'vs' && this._mode !== 'vs') {   // (reprise sans à-coup : base = collectif du moment)
                this._vsBase = collective;
                this._vsI = 0;
            }
            this._mode = mode;
            if (mode === 'down') collective = Math.max(0, collective - dt / P.lowerTime);
            else if (mode === 'fixed') collective = clamp(plan.collective, 0, 1);
            else if (mode === 'rotor') collective = clamp(collective + ((r - plan.rotor) * P.rotorGain + rate * P.rotorDamping) * dt, 0, 1);
            else if (mode === 'vs') {
                const e = plan.vs * FT / 60 - vy;
                this._vsI = clamp(this._vsI + e * P.vsIntegral * dt, -P.vsIntegralMax, P.vsIntegralMax);
                const wanted = clamp(this._vsBase + P.vsGain * e + this._vsI, 0, 1), most = P.collectiveRate * dt;
                collective = clamp(wanted, collective - most, collective + most);
            }
            // Cyclique sur la vitesse (sans consigne : manche au neutre)
            if (plan.speed !== undefined) {
                const e = (s.iasKt ?? 0) - plan.speed;
                this._speedI = clamp(this._speedI + P.speedIntegral * e * dt, -P.speedIntegralMax, P.speedIntegralMax);
                pitch = clamp(P.speedGain * e + this._speedI, -1, 1);
            } else pitch = 0;
            // Entrée dans l'arrondi (sous h1)
            if (plan.flare && (s.agl ?? Infinity) / FT < F.h1) {
                this._phase = 'arrondi';
                this.flareState = { phase: 'arrondi', at8: null };
            }
        }
        // Poignée des gaz amenée à la consigne, sans à-coup
        let grip = null;
        if (plan.grip !== undefined && s.grip !== undefined) {
            const step = (plan.gripRate ?? P.gripRate) * dt;
            grip = clamp(s.grip + clamp(plan.grip - s.grip, -step, step), 0, 1);
        }
        return { pitch, roll: 0, yaw: 0, trim: 0, throttle: collective, grip };
    }
}
