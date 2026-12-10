// Leçon « Pannes » (lot 11, étape 4 ; registre : js/lessons/index.js, moteur : js/Initiation.js). Départ en vol à 3 000 ft
// au-dessus d'ESME, 95 kt en croisière, air calme, catégorie utilitaire, carte Campagne (grisée sur Provence comme les
// autres leçons du registre). Trois pannes posées par la leçon (outils fail / repair d'Initiation.js -> module des pannes
// js/Failures.js, cause « lecon », remises en état à la fin de la leçon et reposées après la touche R) :
// 1. Dépression (`vacuum`) : jauge SUCTION à zéro, horizon et conservateur qui ralentissent puis dérivent (js/Gyros.js) ;
//    l'élève tient cap, altitude et vitesse au compas, au coordonnateur (électrique), à l'altimètre et au badin pendant
//    2 min (panneau partiel), puis vire de 90° à droite au chronomètre (taux standard, 3°/s : 30 s).
// 2. Alternateur (`alternator`) : procédure du POH 172P p. 3-9 (AVIONICS OFF, disjoncteur vérifié, MASTER OFF puis ON,
//    voyant toujours allumé -> ALT OFF, délestage), puis l'instructeur rétablit l'alternateur.
// 3. Pitot (`pitot`, cause glace) en montée à 75 KIAS : l'anémomètre monte avec l'altitude ; l'élève met PITOT HT (la
//    glace part après 30 s de réchauffe tenue, js/InstrumentReadings.js) et vole à l'assiette et à la puissance connues.
//
// Critères et sources (degré de lecture de chacun dans `criteria`) :
// - FAA-S-ACS-6C (Private Pilot, Airplane, novembre 2023), Area VIII « Basic Instrument Maneuvers », lu le 10/12/2026
//   dans le texte du PDF de la FAA : PA.VIII.A.S2, p. 46 (« Maintain altitude ±200 feet, heading ±20°, and airspeed ±10
//   knots ») ; PA.VIII.B.S2 et S3, p. 47 (montée à vitesse constante ; ±10 kt) ; PA.VIII.D.S1, p. 49 (« maintain altitude
//   ±200 feet, maintain a standard rate turn, roll out on the assigned heading ±10°, and maintain airspeed ±10 knots »).
//   Choix de la source : l'ACS IFR (FAA-S-ACS-8, « Loss of Primary Flight Instrument Indicators » : ±100 ft, ±10°,
//   ±10 kt ; non relu dans ce lot) traite le panneau partiel, mais pour un pilote qualifié IFR ; cette leçon est une leçon
//   d'initiation comme celles du lot 6, d'où l'ACS du pilote privé ; l'ACS IFR est l'objectif suivant.
// - POH 172P p. 3-9 « Low-voltage light illuminates during flight » (OCR ManualsLib, scan non relu) : ordre des gestes ;
//   AFH FAA-H-8083-3C p. 18-14 (relu) : délester tout sauf le nécessaire.
// - PITOT HT : PHAK FAA-H-8083-25 p. 8-10/8-11, IFH FAA-H-8083-15B p. 5-3 (relu) ; délai de 60 s : délai de jeu, non relu.
// Mesures sur les valeurs VRAIES (ce qu'a fait l'avion : c.heading, c.trueIas ; altitude à l'altimètre, juste ici : la
// prise statique n'est pas en panne), pas sur les instruments en panne.
//
// Démonstration (bouton Montrer, et _autoDo des tests) : le moniteur (InstructorPilot) vole sur des capteurs VRAIS
// (simulator.js, trueSensors) ; ses gestes (interrupteurs) sont portés par demo(c).gestures et appliqués par Initiation.js
// au moyen de la dépendance setSwitch (js/sim/Lessons.js, comme un clic dans la cabine). Limite : le banc Node
// (tests/lessons-pannes.test.js) prouve que la leçon se joue et se note, pas qu'elle se vole au panneau partiel (le
// moniteur voit l'attitude vraie) ; un pilote de test qui ne lirait que c.readings reste à écrire (docs/lot-11-pannes.md).

const wrap360 = (a) => ((a % 360) + 360) % 360;
const DEG = Math.PI / 180;

export const PANNES = {
    cruise: 95,              // KIAS de croisière (départ de la leçon)
    altTol: 200,             // ft    FAA-S-ACS-6C PA.VIII.A.S2 p. 46, PA.VIII.D.S1 p. 49
    headingTol: 20,          // °     PA.VIII.A.S2 p. 46
    speedTol: 10,            // kt    PA.VIII.A.S2 p. 46, PA.VIII.B.S3 p. 47, PA.VIII.D.S1 p. 49
    rollTol: 10,             // °     PA.VIII.D.S1 p. 49 (sortie sur le cap)
    partialPanel: 120,       // s de vol au panneau partiel (plan du lot 11 : 2 min ; choix de la leçon)
    turn: 90,                // ° de virage au chronomètre
    rate: 3,                 // °/s : taux standard (PA.VIII.D.S1 ; « standard rate » = 3°/s, 360° en 2 min)
    climb: 75,               // KIAS de montée (choix de la leçon, entre Vx et Vy du 172P, non relu)
    pitotHeatTime: 60,       // s pour mettre PITOT HT après la panne (délai de jeu, non relu)
    settle: 5,               // s après une panne avant de mesurer la tenue (le temps de la voir)
};

// Gestes de la procédure du POH p. 3-9 relevés dans l'ordre (le disjoncteur « vérifier enclenché » ne se manœuvre pas :
// pas un geste relevé)
export const ALTERNATOR_STEPS = ['avionicsOff', 'masterOff', 'masterOn', 'altOff'];
const ALT_OFF_HOLD = 2;      // s : ALT coupé, BAT sur ON, tenu (une coupure des deux moitiés du MASTER n'est pas « ALT OFF »)

// Équipement non nécessaire après la panne d'alternateur (AFH p. 18-14, relu : « all nonessential electrical equipment
// should be turned off » ; ce qui est « nécessaire » est un choix du jeu : une radio (avionique 1), feux anticollision et
// de navigation) : phares, réchauffe Pitot, barre avionique 2
export const SHED = ['land', 'taxi', 'pitotHeat', 'avionics2'];
export const shedDone = (sw) => SHED.every((id) => !sw[id]);

// Gestes faits relevés sur les interrupteurs (pur ; state : mémoire de l'étape, t : s). Rend state.events (ordre des
// premiers relevés)
export function watchAlternator(state, sw, t) {
    state.events ??= [];
    const seen = (e) => state.events.includes(e);
    const note = (e) => { if (!seen(e)) state.events.push(e); };
    if (!sw.avionics && !sw.avionics2) note('avionicsOff');
    if (!sw.masterBat) note('masterOff');
    if (seen('masterOff') && sw.masterBat && sw.masterAlt) note('masterOn');
    if (sw.masterBat && !sw.masterAlt) {
        state.altSince ??= t;
        if (t - state.altSince >= ALT_OFF_HOLD - 1e-9) note('altOff');
    } else state.altSince = null;
    return state.events;
}

// Oublis et inversions : gestes attendus qui ne sont pas dans la suite relevée, dans l'ordre (plus longue sous-suite
// commune) ; 0 = procédure faite dans l'ordre
export function procedureErrors(events, expected = ALTERNATOR_STEPS) {
    const n = expected.length, m = events.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) L[i][j] = expected[i - 1] === events[j - 1] ? L[i - 1][j - 1] + 1 : Math.max(L[i - 1][j], L[i][j - 1]);
    }
    return n - L[n][m];
}

// Inclinaison du taux standard (°) pour la vitesse vraie tas (m/s) : tan φ = ω·V/g
export const standardRateBank = (tas) => Math.atan(PANNES.rate * DEG * tas / 9.81) / DEG;

export default {
    id: 'pannes',
    title: { fr: 'Pannes en vol', en: 'In-flight failures' },
    summary: { fr: 'Dépression (panneau partiel), alternateur (procédure du POH), Pitot givré en montée.',
        en: 'Vacuum (partial panel), alternator (POH procedure), iced pitot in the climb.' },
    objectives: [
        { fr: 'Panneau partiel : altitude ±200 ft, cap ±20°, vitesse ±10 kt', en: 'Partial panel: altitude ±200 ft, heading ±20°, airspeed ±10 kt' },
        { fr: 'Virage au chronomètre : sortie au cap ±10°', en: 'Timed turn: roll out on heading ±10°' },
        { fr: 'Alternateur : procédure du POH dans l\'ordre, délestage', en: 'Alternator: POH procedure in order, load shedding' },
        { fr: 'Pitot givré : PITOT HT dans la minute, 75 kt ±10 tenus', en: 'Iced pitot: pitot heat within a minute, 75 kt ±10 held' },
    ],
    setup: { place: 'air', runway: '18', along: -6000, lateral: 3000, altitudeFt: 3000, heading: 'runway', speedKt: PANNES.cruise,
        flaps: 0, throttle: 0.68, trimDeg: 12, wind: 'calm', load: 'utility' },
    advice: ['stall'],
    reviewKinds: [],
    criteria: [
        { key: 'altitude', label: { fr: 'Altitude (écart, dépression et virage)', en: 'Altitude (deviation, vacuum and turn)' }, limit: PANNES.altTol,
          compare: 'max', unit: 'ft', source: 'FAA-S-ACS-6C, PA.VIII.A.S2, p. 46 et PA.VIII.D.S1, p. 49 (relu, PDF de la FAA)' },
        { key: 'cap', label: { fr: 'Cap au panneau partiel (écart)', en: 'Heading on partial panel (deviation)' }, limit: PANNES.headingTol,
          compare: 'max', unit: '°', source: 'FAA-S-ACS-6C, PA.VIII.A.S2, p. 46 (relu, PDF de la FAA)' },
        { key: 'vitesse', label: { fr: 'Vitesse au panneau partiel (écart à 95 kt)', en: 'Airspeed on partial panel (deviation from 95 kt)' }, limit: PANNES.speedTol,
          compare: 'max', unit: 'kt', source: 'FAA-S-ACS-6C, PA.VIII.A.S2, p. 46 et PA.VIII.D.S1, p. 49 (relu, PDF de la FAA)' },
        { key: 'sortie', label: { fr: 'Sortie du virage au chronomètre (écart au cap)', en: 'Timed turn roll-out (heading deviation)' }, limit: PANNES.rollTol,
          compare: 'max', unit: '°', source: 'FAA-S-ACS-6C, PA.VIII.D.S1, p. 49 (relu, PDF de la FAA)' },
        { key: 'procedure', label: { fr: 'Procédure alternateur : gestes oubliés ou inversés', en: 'Alternator procedure: steps missed or out of order' }, limit: 0,
          compare: 'max', source: 'POH 172P p. 3-9 (OCR ManualsLib, scan non relu)' },
        { key: 'delestage', label: { fr: 'Délestage après la panne d\'alternateur', en: 'Load shedding after the alternator failure' }, limit: true,
          compare: 'bool', source: 'AFH FAA-H-8083-3C p. 18-14 (relu) ; équipement « nécessaire » : choix du jeu' },
        { key: 'rechauffe', label: { fr: 'PITOT HT après la panne', en: 'Pitot heat after the failure' }, limit: PANNES.pitotHeatTime,
          compare: 'max', unit: 's', source: 'PHAK p. 8-10/8-11, IFH p. 5-3 (relu) ; délai de 60 s : délai de jeu, non relu' },
        { key: 'montee', label: { fr: 'Vitesse vraie en montée (écart à 75 kt)', en: 'True airspeed in the climb (deviation from 75 kt)' }, limit: PANNES.speedTol,
          compare: 'max', unit: 'kt', source: 'FAA-S-ACS-6C, PA.VIII.B.S2 et S3, p. 47 (relu, PDF de la FAA ; ±10 kt appliqué à la montée)' },
    ],
    build(lang, tools) {
        const { T, headingDiff } = tools;
        const plan = tools.plan;
        const fmt = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(lang === 'en' ? 'en' : 'fr');
        // Croisière : altitude et cap du départ, 95 kt aux gaz
        const ref = (c) => (plan.ref ??= { altitude: Math.round(c.altitudeFt / 10) * 10, heading: Math.round(c.heading), speed: PANNES.cruise });
        const cruise = (c) => {
            const r = ref(c);
            return { altitude: r.altitude, heading: plan.heading ?? r.heading, maxBank: 15, throttleSpeed: r.speed };
        };
        // Tenue au panneau partiel (dépression, virage) : altitude et vitesse de croisière ; cap pendant le palier
        const holdMeasure = (c, withHeading) => {
            const r = ref(c);
            tools.measure('altitude', Math.abs(c.altitudeFt - r.altitude));
            tools.measure('vitesse', Math.abs(c.trueIas - r.speed));
            if (withHeading) tools.measure('cap', headingDiff(c.heading, r.heading));
        };
        const climb = (c) => ({ speed: PANNES.climb, throttle: 1, heading: plan.heading ?? ref(c).heading, maxBank: 15 });
        return [
            { title: T('Trois pannes', 'Three failures'), next: true, flight: true, camera: 'pilot', demo: cruise,
              enter: (c) => { ref(c); },
              say: T('Nous sommes en croisière à 3000 pieds, 95 nœuds. Je vais simuler trois pannes : la pompe à dépression, l\'alternateur, puis la prise Pitot en montée. À chaque fois : identifier, appliquer la procédure, continuer à piloter.',
                  'We are cruising at 3000 feet, 95 knots. I will simulate three failures: the vacuum pump, the alternator, then the pitot tube in the climb. Each time: identify, apply the procedure, keep flying.'),
              why: T('Une panne ne fait pas tomber l\'avion : c\'est le pilote qui le perd en oubliant de piloter. D\'abord voler, ensuite la check-list.',
                  'A failure does not bring the aeroplane down: the pilot loses it by forgetting to fly. Fly first, then the checklist.') },
            { title: T('Panne de dépression', 'Vacuum failure'), flight: true, camera: 'none', urgent: true, target: ['inst:vac', 'inst:ai', 'inst:dg', 'inst:tc'],
              enter: (c) => {
                  ref(c);
                  tools.fail('vacuum');
                  tools.mark('vide');
              },
              demo: cruise,
              measure: (c) => { if (tools.since('vide') > PANNES.settle) holdMeasure(c, true); },
              done: () => tools.since('vide') >= PANNES.partialPanel,
              say: T('Panne de dépression : la jauge SUCTION tombe à zéro. L\'horizon et le conservateur vont ralentir puis dériver : couvrez-les. Tenez l\'altitude à l\'altimètre, les ailes à plat au coordonnateur, le cap au compas, 95 nœuds au badin. Deux minutes.',
                  'Vacuum failure: the SUCTION gauge drops to zero. The attitude and heading indicators will slow down and drift: cover them. Hold altitude on the altimeter, wings level on the turn coordinator, heading on the compass, 95 knots on the airspeed indicator. Two minutes.'),
              why: T('Le coordonnateur de virage est électrique : il marche sans dépression. Le compas et l\'altimètre ne dépendent de rien. Au début, l\'horizon semble juste : c\'est le piège.',
                  'The turn coordinator is electric: it works without vacuum. The compass and altimeter depend on nothing. At first the attitude indicator looks right: that is the trap.') },
            { title: T('Virage au chronomètre', 'Timed turn'), flight: true, camera: 'none', target: ['inst:tc'],
              enter: (c) => {
                  plan.turn = { target: wrap360(ref(c).heading + PANNES.turn), out: false };
                  tools.mark('virage');
              },
              demo: (c) => {
                  const r = ref(c);
                  const base = { altitude: r.altitude, throttleSpeed: r.speed };
                  // (au chronomètre : 30 s au taux standard, inclinaison tirée de la vitesse vraie, puis ailes à plat)
                  if (tools.since('virage') < PANNES.turn / PANNES.rate) return { ...base, bank: standardRateBank(c.controls.model.airspeed) };
                  return { ...base, bank: 0 };
              },
              measure: (c) => {
                  holdMeasure(c, false);
                  const turn = plan.turn;
                  if (!turn.out && tools.since('virage') > PANNES.turn / PANNES.rate && Math.abs(c.bank) < 3) {
                      turn.out = true;
                      turn.outAt = tools.since('virage');
                      tools.measure('sortie', headingDiff(c.heading, turn.target));
                  }
              },
              done: () => plan.turn?.out && tools.since('virage') - plan.turn.outAt > 3,
              say: T('Virage de 90 degrés à droite, au chronomètre : la maquette du coordonnateur sur le repère du taux standard, 3 degrés par seconde. Top chrono à la mise en virage, ailes à plat après 30 secondes. Altitude et vitesse tenues.',
                  'Turn 90 degrees right, timed: the turn coordinator\'s wings on the standard-rate mark, 3 degrees per second. Start the clock as you roll in, wings level after 30 seconds. Hold altitude and airspeed.'),
              why: T('Sans conservateur, le compas tourne mal en virage : il avance ou il traîne. Le chronomètre et le taux standard donnent le cap à quelques degrés près.',
                  'Without the heading indicator, the compass is unreliable in turns: it leads or lags. The clock and the standard rate give the heading to within a few degrees.') },
            { title: T('Panne d\'alternateur', 'Alternator failure'), flight: true, camera: 'none', urgent: true,
              target: ['inst:davtron', 'switch:avionics', 'switch:masterBat', 'switch:masterAlt'],
              enter: (c) => {
                  tools.repair('vacuum');
                  plan.heading = plan.turn?.target ?? Math.round(c.heading);
                  plan.alt = {};
                  tools.fail('alternator');
                  tools.mark('alternateur');
              },
              // (gestes du moniteur dans l'ordre du POH p. 3-9 ; s depuis le début de l'étape)
              demo: (c) => ({ ...cruise(c), gestures: [
                  { at: 4, name: 'avionics', value: false }, { at: 4.5, name: 'avionics2', value: false },
                  { at: 8, name: 'masterBat', value: false }, { at: 8.2, name: 'masterAlt', value: false },
                  { at: 10, name: 'masterBat', value: true }, { at: 10.2, name: 'masterAlt', value: true },
                  { at: 15, name: 'masterAlt', value: false },
                  { at: 17, name: 'land', value: false }, { at: 17.2, name: 'taxi', value: false }, { at: 17.4, name: 'pitotHeat', value: false },
              ] }),
              measure: (c) => {
                  const st = plan.alt;
                  const since = tools.since('alternateur');
                  const events = watchAlternator(st, c.sys.switches, since);
                  st.complete = events.includes('altOff') && shedDone(c.sys.switches) && c.sys.switches.masterBat;
                  st.completeSince = st.complete ? st.completeSince ?? since : null;
                  tools.set('procedure', procedureErrors(events));
                  tools.set('delestage', shedDone(c.sys.switches) && events.includes('altOff'));
              },
              // (procédure finie et tenue, ou 3 min passées : l'étape finit, oublis comptés)
              done: () => {
                  const since = tools.since('alternateur'), st = plan.alt;
                  return (st?.complete && since - st.completeSince > 3 && since > 10) || since > 180;
              },
              say: T('Voyant LOW VOLTAGE, ampèremètre en décharge : panne d\'alternateur. Procédure : avionique sur OFF ; disjoncteur de l\'alternateur enclenché ; MASTER, les deux moitiés, sur OFF puis ON. Le voyant reste allumé : MASTER ALT sur OFF, et délestez : phares, réchauffe Pitot, avionique 2.',
                  'LOW VOLTAGE light, ammeter showing discharge: alternator failure. Procedure: avionics OFF; alternator circuit breaker in; master switch, both halves, OFF then ON. The light stays on: alternator half OFF, and shed the load: lights, pitot heat, avionics 2.'),
              why: T('La batterie seule tient de quelques minutes à trois quarts d\'heure selon ce qui est allumé. Gardez-la pour la radio et les volets, et posez-vous dès que possible.',
                  'The battery alone lasts from a few minutes to three quarters of an hour depending on the load. Keep it for the radio and the flaps, and land as soon as practical.') },
            { title: T('Alternateur rétabli', 'Alternator restored'), flight: true, camera: 'none', target: ['switch:masterAlt', 'switch:avionics', 'switch:avionics2'],
              enter: () => tools.repair('alternator'),
              act: (c) => {
                  for (const id of ['masterAlt', 'avionics', 'avionics2']) if (!c.sys.switches[id]) c.sys.toggle(id);
              },
              demo: (c) => ({ ...cruise(c), gestures: [
                  { at: 3, name: 'masterAlt', value: true }, { at: 4, name: 'avionics', value: true }, { at: 4.5, name: 'avionics2', value: true },
              ] }),
              done: (c) => c.sys.switches.masterAlt && c.sys.switches.avionics && c.sys.switches.avionics2,
              say: T('Je rétablis l\'alternateur pour la suite : MASTER ALT sur ON, avionique sur ON. Le voyant s\'éteint, l\'ampèremètre recharge la batterie.',
                  'I restore the alternator for the rest of the lesson: alternator ON, avionics ON. The light goes out, the ammeter shows the battery charging.') },
            { title: T('Montée', 'Climb'), flight: true, camera: 'none', demo: climb,
              enter: () => tools.mark('montee'),
              done: (c) => tools.since('montee') > 20 && Math.abs(c.trueIas - PANNES.climb) < 5 && c.vs > 200,
              say: T('Montée : plein gaz, 75 nœuds. Retenez l\'assiette et le régime de cette montée.',
                  'Climb: full power, 75 knots. Remember the pitch attitude and the RPM of this climb.') },
            { title: T('Pitot givré', 'Iced pitot'), flight: true, camera: 'none', urgent: true, target: ['inst:asi', 'switch:pitotHeat'],
              enter: () => {
                  plan.lie = 0;
                  tools.fail('pitot', { cause: 'glace' });
                  tools.mark('pitot');
              },
              demo: (c) => ({ ...climb(c), gestures: [{ at: 20, name: 'pitotHeat', value: true }] }),
              measure: (c) => {
                  const since = tools.since('pitot');
                  if (since > PANNES.settle) tools.measure('montee', Math.abs(c.trueIas - PANNES.climb));
                  if (c.readings) plan.lie = Math.max(plan.lie, c.readings.iasKt - c.trueIas);
                  if (c.sys.switches.pitotHeat) {
                      if (plan.heatAt === undefined) {
                          plan.heatAt = since;
                          tools.measure('rechauffe', since);
                      }
                  } else if (plan.heatAt === undefined && since > PANNES.pitotHeatTime) tools.measure('rechauffe', since);
              },
              // (glace partie, ou 2 min sans réchauffe)
              done: (c) => (tools.since('pitot') > 30 && !c.failures?.failed('pitot')) || tools.since('pitot') > 120,
              say: T('Regardez l\'anémomètre : en montée, il monte avec l\'altitude. La prise Pitot est givrée : il se comporte comme un altimètre. Réchauffe Pitot sur ON. Ne le croyez plus : gardez l\'assiette et la puissance de la montée.',
                  'Look at the airspeed indicator: in the climb it rises with altitude. The pitot tube is iced: it behaves like an altimeter. Pitot heat ON. Stop trusting it: keep the climb pitch attitude and power.'),
              why: T('Prise et purge bouchées, l\'air piégé garde sa pression : la vitesse lue monte quand la pression extérieure baisse. Tirer pour la ramener ferait décrocher.',
                  'With the tube and drain blocked, the trapped air keeps its pressure: the indicated speed rises as outside pressure falls. Pulling up to slow it down would stall the aeroplane.') },
            { title: T('Retour en palier', 'Level off'), flight: true, camera: 'none',
              enter: (c) => { plan.level = Math.round(c.altitudeFt / 100) * 100; tools.mark('palier'); },
              demo: (c) => ({ altitude: plan.level ?? Math.round(c.altitudeFt / 100) * 100, heading: plan.heading ?? ref(c).heading, maxBank: 15, throttleSpeed: PANNES.cruise }),
              done: (c) => tools.since('palier') > 15 && Math.abs(c.vs) < 300,
              say: (c) => (c.failures?.failed('pitot')
                  ? T('L\'anémomètre ment toujours. Mettez-vous en palier à l\'assiette et à la puissance de croisière.', 'The airspeed indicator is still wrong. Level off with cruise pitch attitude and power.')
                  : T(`La glace est partie : l'anémomètre dit de nouveau vrai. Il a menti jusqu'à ${fmt(plan.lie ?? 0)} nœuds de trop. Mettez-vous en palier, croisière.`,
                      `The ice has gone: the airspeed indicator reads true again. It overread by up to ${fmt(plan.lie ?? 0)} knots. Level off, cruise power.`)) },
        ];
    },
};
