import { MathUtils, Quaternion, Vector3 } from 'three';
import { FlightModel } from './FlightModel.js';
import { isa } from './Atmosphere.js';

// Modèle de vol d'hélicoptère (Robinson R44 Raven II), à la place de FlightModel quand on pilote le R44. Même interface
// que FlightModel pour le reste du jeu (commandes, événements 'liftoff', 'touchdown', 'crash', obstacles…) :
// - commandes : controls.pitch (+ = cyclique en arrière), controls.roll (+ = à gauche), controls.yaw (+ = pied gauche),
//   throttle = pas collectif (0 en bas, 1 en haut) ;
// - rotor principal (théorie de l'élément de pale et de la quantité de mouvement) : traction selon le pas, la vitesse
//   de rotation et l'écoulement à travers le disque (vitesse induite, montée ou descente, vitesse d'avancement :
//   portance de translation, effet de sol, état d'anneaux tourbillonnaires), puissance et couple absorbés ;
// - disque rotor basculé par le cyclique, qui suit avec un léger retard (battement) et recule avec la vitesse : la
//   traction, appliquée au moyeu au-dessus du centre de gravité, fait pencher l'appareil (rotor bipale semi-rigide,
//   comme le vrai : pas de moment au moyeu, d'où le danger du « mast bumping » sous facteur de charge faible) ;
// - régime du rotor : couple du moteur (embrayage, roue libre) moins couple du rotor et du rotor anticouple ;
//   autorotation possible (moteur coupé, pas en bas, l'écoulement montant entraîne le rotor) ;
// - rotor anticouple aux palonniers : il compense le couple du rotor (et pousse l'appareil vers la droite) ;
// - patins : quatre points de contact (ressorts amortis, frottement), d'où posé en pente, glissade, renversement.
// Le moteur (régulateur, embrayage) vient de R44Systems (engine.drive).

const G = 9.81;
const RHO0 = 1.225;
const STEP = 1 / 240;
const deg = MathUtils.degToRad;
// Aide au stationnaire : assiettes et vitesse de lacet obtenues commandes à fond
const HELI_PITCH_RANGE = deg( 30 );
const HELI_ROLL_RANGE = deg( 45 );
const HELI_YAW_RATE = deg( 75 );    // par s (avant : 45°/s)
// Panne hydraulique (lot 11, R44Systems.controlAuthority < 1) : commandes dures et retour vibrant (POH R44 II p. 3-7,
// relu, sans chiffre) : autorité du cyclique réduite (facteur de R44Systems), vibration du cyclique et de la cabine
// (amplitude et fréquence : non relu). Le collectif et les palonniers ne changent pas (non modélisé)
const HYD_SHAKE = 0.03;             // part de la course du cyclique
const HYD_SHAKE_HZ = 8;
const HYD_BUFFET = 0.3;             // secousses de la cabine (buffet, 0 -> 1 : simulator.js, comme celui du Cessna)
// Aide au stationnaire en faible facteur de charge (lot 14, E5 ; décision D12 de docs/lot-14-r44.md) : sous HELI_LOWG_START
// (facteur de charge), elle passe progressivement (à HELI_LOWG_FULL, entièrement) à la sortie du POH R44 II p. 2-5 et de
// SN-11 (relus) : cyclique ramené en arrière doucement (HELI_LOWG_AFT de sa course par seconde) pour recharger le rotor,
// aucun cyclique latéral de l'aide tant qu'il n'est pas rechargé (cyclique latéral gardé où il était, plus ce que demande
// le joueur, borné comme le reste : voir HELI_FLAP_MARGIN). Seuils et vitesse : non relus (le POH dit « gently », sans
// chiffre). Décision de Milan du 11/12/2026 (D41) : aide en marche, le geste du joueur est borné lui aussi, le mât ne casse
// pas ; aide coupée, le joueur peut le casser (avant : le cyclique latéral du joueur passait sans la borne, D12)
const HELI_LOWG_START = 0.5;
const HELI_LOWG_FULL = 0.25;
const HELI_LOWG_AFT = 0.3;
// L'aide reprend l'assiette plus tôt (D41, décidé par Milan le 12/12/2026 : aide en marche, un manche tourné en rond à fond ne
// doit ni casser le mât ni mettre l'appareil sur le dos ; avant, 6 cas sur 126 du balayage de tests/perf-r44.test.js finissaient
// sur le dos : faible G qui dure, cyclique latéral de l'aide gardé à fond, joueur qui continue de tourner le manche) :
// - rotor peu chargé (facteur de charge de HELI_FLAP_GUARD, 0,8, à R44_HELI.unloadedLoad, 0,5) : roulis demandé au manche
//   réduit jusqu'à rien (SN-11, relu : pas de cyclique latéral avant d'avoir rechargé le rotor) ;
// - faible G et assiette au-delà de celles de l'aide (nez plus bas que HELI_RESCUE_PITCH, inclinaison au-delà de
//   HELI_RESCUE_ROLL, rad, début et plein) : cyclique ramené en arrière plus vite (HELI_RESCUE_AFT de sa course par seconde
//   en plus de HELI_LOWG_AFT), cyclique latéral de l'aide qui remet les ailes à plat, geste latéral du joueur ignoré.
// Tout reste sous la borne de l'écart disque / mât (HELI_FLAP_MARGIN). Valeurs non relues (balayage du 12/12/2026,
// docs/lot-14-r44.md, note de reprise « D41, cas limite ») ; aide coupée : rien ne change
const HELI_RESCUE_PITCH = [ deg( 15 ), deg( 30 ) ];
const HELI_RESCUE_ROLL = [ deg( 30 ), deg( 45 ) ];
const HELI_RESCUE_AFT = 1;
// Rotor peu chargé (facteur de charge sous HELI_FLAP_GUARD, garde pleine sous R44_HELI.unloadedLoad) : l'aide ne mène pas
// le disque, ni d'elle-même ni sous le geste du joueur (D41), à moins de HELI_FLAP_MARGIN de la butée du balancier
// (teeterStop) : écart disque / mât prévu
// (cyclique demandé + part qui ne vient pas du cyclique : recul du disque, retard du battement) borné. Rotor chargé : sans
// objet (la butée retient le disque, pas de mast bumping). Marge et seuil non relus (D12)
const HELI_FLAP_MARGIN = deg( 1.5 );
const HELI_FLAP_GUARD = 0.8;

// Caractéristiques : repère du modèle 3D (x à droite, y en haut, z vers l'arrière, mètres ; origine celle du modèle
// FlightGear, ~2,2 m en arrière du mât)
const R44_HELI = {
	label: 'Robinson R44 Raven II',
	mass: 930,                          // kg : à vide 685 + pilote, passager et ~2/3 du carburant (masse de départ de
	                                    // l'instance : les forces lisent this.mass, propriété de FlightModel ; lot 14)
	// Centre de gravité et inertie du chargement par défaut (R44WeightBalance.js : R44_DEFAULT_LOAD, 930 kg) ; ceux de
	// l'instance (this.cg, this.inertia) suivent le chargement et le carburant (setLoad ; lot 14, E7). Centre de gravité
	// du POH à ce chargement (D46, décidé par Milan le 12/12/2026) : station 96,72 in, bras latéral -0,064 in
	// (R44WeightBalance.js, p. 6-4 et exemple p. 6-6, relus), l'axe du mât (moyeu) étant la station 100 (POH p. 1-7, 2-4) :
	// 8,33 cm devant le moyeu, 0,16 cm à gauche. Avant (lot 14, E7) : (0 ; -0,3 ; -2,25), station ~98,7 in, ~2 in en
	// arrière du POH, d'avant le lot, non relu. Hauteur (-0,3 m, 1,905 m sous le moyeu) et inertie non relues
	cg: new Vector3( - 0.0016347, - 0.3, - 2.3012664 ),
	inertia: new Vector3( 1650, 1500, 600 ),   // kg·m² : tangage (x), lacet (y), roulis (z)
	// Rotor principal : bipale, 10,06 m, 400 tr/min (100 %)
	hub: new Vector3( 0, 1.605, - 2.218 ),
	// Mât incliné vers l'avant (non relu). Avant (lot 14, E7) : 3°, avec le centre de gravité ~2 in en arrière du POH.
	// Centrage aligné sur le POH (D46) : 1,46°, pour que la ligne de traction, cyclique au neutre, passe toujours à 13,2 cm
	// derrière le centre de gravité à sa hauteur (1,905 tan 3° + 3,2 cm = 1,905 tan 1,46° + 8,33 cm) : même cyclique de
	// compensation et même marge du cyclique qu'avant à chaque vitesse, donc même débattement jusqu'aux butées (aucune
	// valeur relue ne les chiffre ; elles étaient calées sur les bancs d'E3 à E7 : arrondi, faible G, centrage hors
	// enveloppe). Le fuselage pend 1,5° plus bas qu'avant (centre de gravité sous le moyeu : physique, pas réglage)
	mastTilt: deg( 1.4606 ),
	radius: 5.03,
	solidity: 2 * 0.254 / ( Math.PI * 5.03 ),
	liftSlope: 5.7,
	// Profil des pales (Cd0, non relu) : d'avant le lot 14, gardé par l'étape E2 (au-delà, le plané maxi à 1 134 kg et la
	// VH sortaient de leurs tolérances : voir dragArea)
	profileDrag: 0.009,
	// Puissance induite / puissance idéale de la quantité de mouvement (sillage non uniforme, pertes en bout de pale ; et
	// ici, en bloc, ce que le modèle ne calcule pas : pertes de la boîte, ventilateur de refroidissement, anticouple
	// au-delà de sa puissance idéale). Non relu : calé (lot 14, E2) sur le plafond hors effet de sol à 2 500 lb, jour
	// standard, ~4 400 ft (POH R44 II p. 5-5, abaque ±300 ft) au banc (tests/perf-r44.test.js : bilan de puissance) ;
	// avant : 1,15, plafond 11 300 ft. Recoupé sans retouche par le taux de descente mini et le plané maxi de
	// l'autorotation (POH p. 3-3, relu). Appliqué à la seule puissance induite (avant : à toute la puissance T·λ·ΩR,
	// montée et traînée du fuselage comprises, et pas en autorotation)
	inducedFactor: 1.59,
	// Effet de sol : vitesse induite du stationnaire × (1 - groundEffect (R / 4z)², au plus groundEffectMax), z hauteur du
	// moyeu (forme de Cheeseman et Bennett ; HFH ch. 2 : effet jusqu'à ~1 diamètre, relu sans chiffre). Coefficient non
	// relu : calé (lot 14, E2) sur le plafond dans l'effet de sol, 2 ft de patins, 2 500 lb, jour standard, ~8 800 ft
	// (POH p. 5-4, abaque ±200 ft ; écart HIGE - HOGE ~4 400 ft avec p. 5-5) ; avant : 1, appliqué dans le point fixe de
	// la vitesse induite, soit une réduction réelle deux fois plus faible (HIGE 12 400 ft avec l'ancien facteur induit)
	groundEffect: 1.5,
	groundEffectMax: 0.28,              // (jamais atteint sur sol plat : 0,23 au posé)
	rotorRpm: 400,
	rotorInertia: 620,                  // kg·m² (pales et moyeu)
	// Décrochage du rotor à bas régime (lot 14, E3) : charge des pales CT/σ bornée. Au-delà, la traction ne monte plus
	// (part décrochée du disque) et la traînée des pales monte : sous le régime où la borne ne porte plus le poids, l'appareil
	// s'enfonce, le pilote qui lève le collectif creuse le décrochage et le régime s'effondre (SN-10, SN-24, relus). Le
	// régime de décrochage monte avec la masse, l'altitude-densité et le facteur de charge d'eux-mêmes (CT/σ = poids / (ρ A σ (ΩR)²)). Valeur non relue : calée sur la mise en garde du
	// POH R44 II p. 4-11 (relu : « catastrophic rotor stall could occur if the rotor RPM ever drops below 80 % plus 1 % per
	// 1000 feet of altitude ») à 2 500 lb, en stationnaire hors effet de sol au niveau de la mer : 80 % (CT/σ = 0,080 à
	// 100 %, 0,125 à 80 %) ; à 8 000 ft, la même borne donne ~90 % (POH : 88 %). HFH p. 11-15 (relu) : les pales décrochent
	// vers 15° d'incidence ; le modèle n'a pas d'incidence par élément de pale (pas à 75 % du rayon, vrillage non
	// modélisé) : à la borne, θ75 ≈ 11,4°, incidence moyenne θ - 1,5 λ ≈ 7,5°. Avant : facteur de traction
	// smoothstep(Ω/Ω100, 0,62, 0,82), le même à toute masse et toute altitude (0,97 à 80 %, 0,35 à 70 %)
	bladeLoadingMax: 0.125,
	// Plancher de la ligne de décrochage (D35, décidé par Milan le 12/12/2026) : la règle du POH p. 4-11 (relu : 80 % plus
	// 1 % par 1 000 ft) ne dépend pas de la masse ; la borne CT/σ seule la suit à 2 500 lb, mais décroche plus bas quand
	// l'appareil est léger (~65 % à 746 kg). Sous le plancher stallFloor[0] + stallFloor[1] × altitude (ft, celle de
	// l'appareil), la borne qui sert à la profondeur du décrochage (pertes de profil et puissance induite : le régime
	// s'effondre) baisse comme (régime / plancher) ^ stallFloorExp ; la traction reste bornée par bladeLoadingMax (une
	// traction coupée sous le plancher faisait tomber un appareil léger de 10 ft avant que le régime ne s'effondre, SN-10).
	// Au-dessus du plancher, rien ne change (2 500 lb : la borne décroche déjà à 80 % au niveau de la mer, ~90 % à
	// 8 000 ft ; empreinte du vol inchangée). Exposant non relu : début du décrochage à moins de 3 % sous le plancher à toute
	// masse (77,5 % à 726 kg au niveau de la mer, 85,6 % à 8 000 ft ; 8 : 76,5 %), banc rotorStallRpm
	stallFloor: [ 0.80, 0.01 / 1000 ],
	stallFloorExp: 12,
	// Le plancher ne vaut que pour des pales chargées (relecture du 12/12/2026) : la règle du POH p. 4-11 parle du vol, un
	// rotor à pas plat ne décroche pas. Part du plancher appliquée : smoothstep de la charge demandée par le pas et
	// l'écoulement (CT/σ, en part de bladeLoadingMax) entre stallFloorLoad[0] et stallFloorLoad[1]. Haut : stationnaire de
	// l'appareil le plus léger (1 600 lb, p. 2-3, relue) à 100 % : CT/σ 0,080 × 1 600 / 2 500 = 0,051, soit 0,41 (mesuré au
	// banc : 0,410 à 726 kg) ; un rotor qui porte un R44 en vol, à 100 % ou moins, est toujours au-dessus. Bas : moitié,
	// non relu. Au sol collectif en bas : 0,045, plus de plancher. Avant : rotor compté décroché à fond pendant toute la
	// mise en route et l'arrêt (sous 80 %), traînée des pales × 4 (démarrage : 7 s « décroché », montée en régime ralentie)
	stallFloorLoad: [ 0.2, 0.41 ],
	// Profondeur du décrochage (0 -> 1) : excès de CT/σ demandé par le pas et l'écoulement au-delà de la borne, en part de
	// la borne (non relu). La traction reste à la borne (pas de chute : une chute laissait le rotor décroché à 100 % après
	// une simple pointe de charge, piège sans sortie au collectif tenu par le pilote de test) ; pertes de profil × 4 et
	// puissance induite × 3,3 au plus (forme d'avant le lot, non relue)
	stallSpan: 0.25,
	stallBlowback: deg( 6 ),            // disque basculé en arrière, rotor décroché en vol en avant (SN-24 ; angle non relu)
	// Décrochage de pale reculante (lot 14, E4) : à grande vitesse, la pale qui recule voit un vent faible, ΩR (1 - μ), et
	// doit porter sa part de la traction à forte incidence ; elle décroche la première. Indicateur de charge de la pale
	// reculante : CT/σ + retreatingMu × μ (forme classique d'une limite de charge des pales qui baisse avec la vitesse
	// d'avancement, non relue). Pente retreatingMu tirée de la plaque Vne du POH R44 II p. 2-9 (relue) là où elle baisse
	// avec l'altitude-densité : la Vne de la plaque suit une même charge (CT/σ, μ) de 6 000 à 12 000 ft d'altitude-densité,
	// CT/σ de 0,082 à 0,097 quand μ va de 0,317 à 0,272 (2 200 lb ; déduit, docs/lot-14-r44.md, D10 et D37). Seuil
	// retreatingLimit calé (non relu, D10, D37) pour que le décrochage commence ~10 KIAS au-delà de la Vne de la plaque là où
	// elle dépend de l'altitude-densité (au-dessus de ~4 000 ft) : indicateur moyen de 0,189 à la Vne de la plaque (piqués
	// du banc, 4 000 à 10 000 ft, 2 200 et 2 500 lb), +0,0009 par nœud, soit 0,198 ; près du niveau de la mer, la plaque (130 / 120 KIAS) est bornée
	// par autre chose (non dit) : le décrochage n'y vient que bien plus loin (D37). Le seuil monte et descend de lui-même
	// avec la masse, l'altitude-densité, le régime du rotor et le facteur de charge (virage serré, ressource), comme le dit le
	// HFH p. 11-10 (relu). Effets (HFH p. 11-10, relu pour les signes ; amplitudes non relues) : vibration, nez qui monte,
	// roulis du côté de la pale reculante (à gauche : rotor qui tourne en sens inverse d'horloge vu de dessus) ; sortie :
	// baisser le collectif (la charge des pales baisse aussitôt), ralentir
	retreatingMu: 0.344,
	retreatingLimit: 0.198,
	retreatingSpan: 0.015,              // excès de l'indicateur pour un décrochage pleinement installé (non relu)
	retreatingPitch: deg( 1.5 ),        // disque basculé en arrière (nez qui monte), décrochage installé (non relu)
	retreatingRoll: deg( 1 ),           // … et vers la gauche (côté de la pale reculante ; non relu)
	retreatingShake: 2000,              // N·m : secousses de tangage et de roulis (comme l'anneau ; non relu)
	retreatingBuffet: 0.5,              // vibrations de la cabine (buffet, 0 -> 1 : simulator.js ; non relu)
	// Anneau tourbillonnaire (lot 14, E6 ; SN-22, HFH p. 11-9 / 11-10, relus) : descente presque verticale d'au moins
	// ~300 ft/min, sous l'ETL (16-24 kt, HFH p. 2-21, relu), rotor qui donne de la puissance ; signes : vibrations,
	// oscillations en tangage et en roulis, descente qui s'accélère ; lever le collectif l'AUGMENTE (la part décrochée du
	// disque grandit) ; sortie : sortir le disque de son sillage (vitesse vers l'avant, ou cyclique latéral de Vuichard).
	// Descente en vitesses induites du stationnaire (vh) : début vrsEntry (0,2 vh ≈ 300 ft/min à 930 kg et 5 000 ft comme à
	// 2 500 lb au niveau de la mer), plein à vrsFull, fin entre vrsOut (état de moulinet : le sillage passe au-dessus) ;
	// vitesse dans le plan du disque : effacé entre les deux bornes de l'ETL (vrsEtl, m/s) ; hors effet de sol : effacé
	// sous un diamètre de hauteur du moyeu (HFH ch. 2, relu sans chiffre). Traction perdue (part du disque décrochée : le pied
	// des pales, qui voit l'écoulement montant de la descente, décroche) : vrsLossDescent par vh de descente (la descente
	// s'accélère d'elle-même, collectif tenu, jusqu'à l'état de moulinet) plus vrsLossPitch × (pas - pas tenu quand l'anneau
	// s'est installé), au plus vrsLossMax. Le pas de référence (_vrsPitch) suit le pas tant que l'anneau est sous vrsHold,
	// puis seulement quand le pilote baisse le collectif : toute levée du collectif dans l'anneau augmente la perte, et la
	// référence ne remonte pas tant que l'anneau dure (sortie seulement en quittant le sillage : SN-22). Formes et valeurs
	// non relues : calées sur les signes relus (D13 : collectif levé de 0,05 à 0,25 depuis 800 ft/min : descente au moins
	// égale pendant 10 s, ≥ 1 500 ft/min 3 s après la levée de 0,25 ; collectif tenu : descente qui augmente ; le plafond du
	// HFH, ~6 000 ft/min, n'est pas atteint : au-delà de vrsOut, le rotor sort de l'anneau). Avant E6 : entrée de 0,3 à
	// 0,7 vh, vitesse totale de 6 à 12 m/s (au-delà de ~2 300 ft/min de descente verticale, plus d'anneau), perte fixe de
	// 30 %, puissance de la traction réduite : le collectif levé faisait remonter (+1 100 à +1 800 ft/min). E6 (ec0d3ed) :
	// perte seulement au-delà du pas du stationnaire hors effet de sol : une levée de 0,05 à 0,12 depuis 800 ft/min restait
	// sous ce pas, ne coûtait rien et faisait sortir en montant ; collectif tenu, la descente ralentissait (relecture D43)
	vrsEntry: 0.2,
	vrsFull: 0.7,
	vrsOut: [ 1.4, 2 ],
	vrsEtl: [ 16 * 0.514444, 24 * 0.514444 ],
	// Puissance de référence : 205 ch, puissance maxi continue (POH p. 1-5, relu) ; anneau effacé sous 10 %, plein à 20 % de
	// cette puissance donnée au rotor principal par le mât (HFH p. 11-9 : « 20 à 100 % de la puissance » ; le bas de la
	// rampe, non relu) : pas d'anneau en autorotation (descente verticale moteur coupé : état de moulinet)
	vrsPower: 205 * 745.7,
	// Installation de l'anneau : 1/s (~2 s, le sillage doit s'accumuler sous le disque : une rafale montante de tempête ne
	// l'installe pas ; non relu) ; il se dissipe à 2/s (comme avant la relecture d'E6, où il s'installait aussi à 2/s)
	vrsBuild: 0.5,
	vrsHold: 0.3,                       // anneau installé : le pas de référence ne suit plus que les baisses (non relu)
	vrsLossDescent: 0.2,                // par vh de descente le long de l'arbre (non relu)
	vrsLossPitch: 18,                   // par radian de pas au-delà du pas de référence (0,31 par degré ; non relu)
	vrsLossMax: 0.9,
	// Pas à 75 % du rayon, collectif en bas (butée basse, « autorotation rigging » du manuel d'entretien, non publié :
	// non relu). Calé (lot 14, E2) sur le régime de l'autorotation collectif en bas, 70 KIAS, niveau de la mer : ~97 % à
	// 1 600 lb, masse mini (POH p. 3-2, relu : appareil léger qui ne dépasse pas 97 % collectif en bas ; plage du banc
	// 93-101 %, décision D6) ; avant : -0,5°, rotor à 112 % (726 kg), 128 % (930 kg), 142 % (1 134 kg)
	collectiveMin: deg( 0.75 ),
	collectiveMax: deg( 14 ),           // … et en haut
	cyclicPitch: deg( 10 ),             // basculement du disque, cyclique à fond (avant / arrière)
	cyclicRoll: deg( 8 ),               // (gauche / droite)
	flapTime: 0.09,                     // s : le disque suit le cyclique et le mât
	// Butée du balancier (lot 14, E5) : écart maxi entre le disque et le mât (rotor bipale à balancier, POH p. 1-4 relu :
	// « free to teeter and cone »). Rotor chargé (facteur de charge d'au moins unloadedLoad), le moyeu sur sa butée retient
	// le disque (écart borné, la traction ramène le fuselage vers le disque) ; rotor déchargé en vol, le fuselage ne suit
	// plus le disque et le moyeu frappe le mât : mast bumping, mât rompu (HFH p. 11-13, SN-11, POH p. 2-5, relus).
	// Valeurs non publiées (manuel d'entretien), non relues, choisies (décisions D11 et D41 de docs/lot-14-r44.md) : une
	// butée seule ne sépare pas les cas dans ce modèle (cyclique arrière à fond à 100 KIAS sous 1,8 g : écart 11,9° ; cyclique
	// latéral franc en faible G : 11 à 13°, le cyclique et la rotation du fuselage qui s'éloigne du disque) ; d'où le seuil du
	// rotor déchargé. 10° : en faible G, poussée seule ou sortie du POH (cyclique arrière doux) 6 à 8,6°, cyclique latéral
	// franc au-delà de 10° à 726, 930 et 1 134 kg, 80 et 100 KIAS (mesures : docs/lot-14-r44.md, E5)
	teeterStop: deg( 10 ),
	unloadedLoad: 0.5,                  // facteur de charge sous lequel le rotor est « déchargé » (« low G », non relu)
	// Avertissement de contact rotor-mât (D41, décision de Milan du 11/12/2026 : vibrations et bruit avant la rupture, aide
	// en marche ou non) : aucune source ne chiffre ces signes (SN-11, HFH p. 11-13 décrivent la rupture, pas d'avertissement) ;
	// valeurs choisies, non relues : début 3° avant la butée (au-delà de l'écart d'une poussée gardée sans geste, 6,8 à 8,5°,
	// avertissement faible ; borne de l'aide, butée - 1,5° : moitié), rotor « peu chargé » jusqu'à 0,8 g (garde de l'aide,
	// HELI_FLAP_GUARD), vibrations pleines au contact (buffet 1, plus fortes que la pale reculante : 0,5)
	mastWarnSpan: deg( 3 ),
	mastWarnLoad: 0.8,
	mastBuffet: 1,
	// Rupture du mât après mastBreakRevs tours de rotor moyeu contre le mât, comptés sur tout le vol (mât abîmé : pas de
	// réparation en vol) ; SN-11 et HFH p. 11-13 (relus) disent « mât rompu » sans nombre de coups : valeur choisie, non
	// relue (D41) : ~0,45 s de contact au régime de vol, de quoi entendre et sentir les coups avant la rupture
	mastBreakRevs: 3,
	// Contact des pales avec la poutre de queue (US-153 ; option A, géométrique, décidée par Milan le 19/12/2026 ; sources et
	// mesures : docs/recherches/US-153-pales-poutre.md). Rotor décroché à bas régime en vol en avant, la pale reculante
	// décroche la première, le disque bascule en arrière, les pales souples fléchissent et coupent la poutre ; les butées
	// du balancier ne l'empêchent pas (SN-24, SN-10, FAA HFH p. 11-16, relus). Battement vers le bas au-dessus de la poutre :
	//   β = battement vers l'arrière du disque (borné par la butée, teeterStop) + bladeFlex × part décrochée (rotorStall)
	//       × ((Ω100 / Ω)² - 1)
	// (flexion en 1/Ω² : force centrifuge, Stepniewski NASA CR-3082 éq. 1.6-1.7, déduit ; nulle au régime normal et rotor
	// non décroché). Contact quand β ≥ boomStrikeAngle (AAIB Bulletin 5/2005, G-OUEL, p. 107-108, relu : « approximately
	// 15° » ; le modèle 3D donne 14,8° avec bladeDroop), en vol (patins sans appui), rotor tournant, jamais à boomStrikeRpm
	// ou plus (même source : essais Robinson / FAA de 1995, régime au plus bas 80 %, aucun contact), après boomStrikeRevs
	// tours de rotor de condition tenue
	boomStrikeAngle: deg( 15 ),
	boomStrikeRpm: 0.80,
	// Flexion K : non relu (aucune source ne chiffre la flexion des pales du R44) ; calée pour que le disque sur la butée
	// (10°) ne touche pas à 80 % ou plus (10 + 7,75 × 0,5625 = 14,4°) et que le recul du décrochage sans geste (~7,8°)
	// touche vers 72 % (AAIB 5/2005 p. 108, « reportedly irreversible below about 72 % »)
	bladeFlex: deg( 7.75 ),
	// Délai du contact : non relu (NTSB SIR-96/03 p. 27, R22 : « un ou deux tours », moins de 0,5 s)
	boomStrikeRevs: 1.5,
	// Poutre coupée (non relu : aucune donnée de vol après coupure) : rotor anticouple, dérive et stabilisateur perdus,
	// amortissement en lacet réduit à sa part sans rotor anticouple (boomYawDamping de yawDamping) ; masse et centrage
	// inchangés (masse de l'empennage non publiée). Coup des pales : le rotor perd boomStrikeLoss de son régime et son
	// moment cinétique passe au fuselage (lacet, nez à gauche : rotor qui tourne en sens inverse d'horloge vu de dessus ;
	// NTSB SIR-96/03 annexe B, D-HTOP : « yawed sharply »). boomStrikeLoss (5 %) : non relu, décision de Milan du
	// 19/12/2026 : gardé pour le lacet du choc, ~31°/s ; sans lui ~6°/s
	boomYawDamping: 0.3,
	boomStrikeLoss: 0.05,
	// Vibrations avant le contact (AAIB 5/2005 p. 108, relu : « extremely violent airframe vibration immediately
	// preceded » le contact, vidéo d'un R44 en 2004 ; sans chiffre) : buffet de la cabine qui monte de boomWarnSpan sous
	// boomStrikeAngle jusqu'à boomBuffet au contact, dans les conditions du contact (en vol, rotor tournant, sous
	// boomStrikeRpm) ; après, rotor déséquilibré : boomCutBuffet. Début et amplitudes non relus (comme mastWarnSpan, D41)
	boomWarnSpan: deg( 3 ),
	boomBuffet: 1,
	boomCutBuffet: 0.6,
	// Rotor anticouple (à gauche de la queue, poussant la queue vers la droite)
	tailRotor: new Vector3( - 0.247, 0.395, 3.609 ),
	tailThrust: 1350,                   // N, palonniers au neutre … (x tailPitch)
	tailPitchZero: 0.36,
	tailPitchPedal: 0.62,
	tailRadius: 0.73,
	// Fuselage : surfaces de traînée équivalentes (m²) avant, côté, dessus ; stabilité de route et de tangage
	// (non relues, d'avant le lot 14 ; surface avant 0,8 m² gardée par l'étape E2 : VH 106 KTAS au niveau de la mer à
	// 2 500 lb, POH p. 5-7 : 108 ; 0,72 m² donnerait 109 KTAS mais une finesse de 5,3 au plané maxi à 1 134 kg, POH p. 3-3 :
	// ~4,7 ±0,5)
	dragArea: new Vector3( 5.5, 5.0, 0.8 ),    // x : côté, y : dessus, z : avant
	finStability: 3.2,                  // m² × bras (dérive et poutre de queue)
	stabilizerStability: 2.4,           // stabilisateur horizontal
	yawDamping: 1400,                   // N·m·s (rotor anticouple, dérive)
	pitchDamping: 500,
	rollDamping: 300,
	// Patins : bas des tubes, à l'avant et à l'arrière, de chaque côté ; sabot de queue
	skids: [
		new Vector3( - 1.05, - 1.64, - 3.603 ), new Vector3( 1.05, - 1.64, - 3.603 ),
		new Vector3( - 1.05, - 1.64, - 1.465 ), new Vector3( 1.05, - 1.64, - 1.465 ),
	],
	tailSkid: new Vector3( 0.183, - 0.445, 4.018 ),
	skidStiffness: 120000,              // N/m par point
	skidDamping: 9000,                  // N·s/m par point
	skidFriction: { asphalt: 0.45, grass: 0.6, water: 0.05 },
	crashSink: 3.6,                     // m/s : au-delà, les patins cassent
	// Renversement (dynamic rollover, SN-9, HFH p. 11-11, relus) : centre de gravité au-delà du patin d'appui (géométrie des
	// patins et de cg ; angle statique atan(1,05 / 1,34) ≈ 38° sur sol plat, non relu : géométrie du modèle 3D) ; avant le
	// lot 14 (E5) : inclinaison fixe de 32° au sol (crashBank, non sourcée). Pales au sol : bout de pale dans le plan du
	// disque (rayon, hauteur du moyeu ; le plus bas des bouts de pale, plus devant, derrière et sur les côtés), moins
	// bladeDroop le long de la normale du disque (0,15 m d'avant le lot, « conicité » ; non relu)
	bladeDroop: 0.15,                   // m
	vne: 130 * 0.5144,                  // (inutilisé : Vne du jour dans R44Limits.js, plaque p. 2-9)
	obstacleMargin: 5.2,                // rayon du rotor
	// (champs de FlightModel, sans objet ici)
	rotateSpeed: 20, flapLevels: [ 0 ], flapRate: 1, gearTime: 0, airStartSpeed: 25,
	trimTabMin: 0, trimTabMax: 0, takeoffTrim: 0, alphaStall: deg( 40 ), flapStallAlpha: 0,
	minSlopeNormal: 0.85,
};

const _q = new Quaternion();
const _v = new Vector3();
const _w = new Vector3();
const _f = new Vector3();
const _air = new Vector3();
const _bodyAir = new Vector3();
const _shaft = new Vector3();
const _target = new Vector3();
const _hub = new Vector3();
const _arm = new Vector3();
const _moment = new Vector3();
const _force = new Vector3();
const _cg = new Vector3();
const _point = new Vector3();
const _pointVelocity = new Vector3();
const _normal = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _forward = new Vector3();
const _tangent = new Vector3();
const _inverse = new Quaternion();
const _turn = new Quaternion();
const _down = new Vector3( 0, - 1, 0 );
// Patins (sommets du polygone d'appui, vus de dessus) : avant gauche, avant droit, arrière droit, arrière gauche
const _support = [ new Vector3(), new Vector3(), new Vector3(), new Vector3() ];
const SUPPORT_ORDER = [ 0, 1, 3, 2 ];
const _xAxis = new Vector3( 1, 0, 0 );
const _zAxis = new Vector3( 0, 0, 1 );

class HeliModel extends FlightModel {

	constructor( object, aircraft = R44_HELI ) {
		super( object, aircraft );
		this.heli = true;
		this.engine = null;                 // R44Systems : drive(Ω, dt) -> couple au rotor (N·m)
		this.rotorSpeed = 0;                // rad/s
		this.rotorRpm = 0;                  // tr/min
		this.tailRotorRpm = 0;
		this.collective = 0;                // pas (rad) à 75 % du rayon
		this.cyclic = { pitch: 0, roll: 0 };   // position effective du cyclique (-1 -> 1), aussi pour le cockpit
		this.pedal = 0;
		this.rotorThrust = 0;               // N
		this.rotorPower = 0;                // W absorbés par le rotor principal
		this.rotorTorque = 0;               // N·m (couple aérodynamique du rotor principal)
		this.shaftTorque = 0;               // N·m transmis au rotor par le mât (réaction sur le fuselage)
		this.tailThrust = 0;
		this.inflow = 0.03;                 // λ (écoulement à travers le disque / vitesse en bout de pale)
		this.vortexRing = 0;                // 0 -> 1 : état d'anneaux tourbillonnaires
		this._vrsPitch = 0;                 // rad : pas de référence de l'anneau (pas tenu quand il s'est installé)
		this.rotorStall = 0;                // 0 -> 1 : part décrochée du rotor (bas régime, forte charge ; lot 14, E3)
		this.retreatingLoad = 0;            // indicateur de charge de la pale reculante, CT/σ + k μ (lot 14, E4)
		this.retreatingStall = 0;           // 0 -> 1 : décrochage de pale reculante (lot 14, E4)
		this.rotorBrake = false;
		this.disc = new Vector3( 0, 1, 0 );   // normale au disque rotor (repère monde)
		this.groundLoad = 1;                // part du poids sur les patins (0 -> 1)
		this.lowG = 0;                      // s passées sous 0,25 g (relevé ; plus de règle de casse depuis le lot 14, E5)
		this.flapping = 0;                  // rad : écart entre le disque et le mât (butée du balancier : teeterStop)
		this.mastBump = false;              // moyeu sur sa butée, rotor déchargé en vol : mast bumping (lot 14, E5)
		this.mastContact = 0;               // avertissement de contact rotor-mât, 0 -> 1 (vibrations, bruit ; D41)
		this.mastStrikes = 0;               // tours de rotor passés moyeu contre le mât (rupture à mastBreakRevs ; D41)
		this.aftFlap = 0;                   // rad : battement vers l'arrière du disque (+ = bord arrière vers la poutre ; US-153)
		this.boomFlap = 0;                  // rad : battement vers le bas au-dessus de la poutre, flexion comprise (US-153)
		this.boomRevs = 0;                  // tours de rotor passés condition de contact remplie (contact à boomStrikeRevs)
		this.boomWarning = 0;               // vibrations avant le contact des pales avec la poutre, 0 -> 1 (US-153)
		this.tailboomCut = false;           // pales dans la poutre : poutre coupée, rotor anticouple et empennage perdus
		this._tiltBack = 0;                // basculement du disque visé qui ne vient pas du cyclique (recul, décrochages ;
		this._tiltLeft = 0;                 // rad, vers l'arrière et vers la gauche, repère du mât) : écart prévu par l'aide
		this._lastQuaternion = new Quaternion();   // attitude à la fin du dernier pas (attitude imposée hors du calcul)
		this._unload = 0;                   // aide : part du mode « faible G » (0 -> 1)
		this._lowGRoll = null;              // aide : cyclique latéral gardé pendant un faible G
		this._stallPitch = null;            // aide : cyclique en tangage et manche au début du décrochage du rotor (US-153)
		this.assists.heliStability = true;  // aide au vol stationnaire (assiette tenue, cap tenu)
		this._omega = new Vector3();        // vitesse angulaire (repère appareil) : x tangage, y lacet, z roulis
		this._contact = 0;
		this._airborneTime = 0;
		this._heading = 0;                  // cap tenu par l'aide (rad)
		this._trimPitch = 0;                // intégrateurs de l'aide
		this._trimRoll = 0;
		this._trimYaw = 0;
		this._shake = 0;
		this.buffet = 0;                    // vibrations des commandes (panne hydraulique) : 0 -> 1
		this._hydraulicTime = 0;            // (phase de la vibration)
	}

	// Caractéristiques : les changer remet la masse (FlightModel), le centre de gravité et l'inertie de l'instance à ceux de
	// l'objet (chargement par défaut ; l'objet n'est jamais modifié)
	get aircraft() {
		return super.aircraft;
	}
	set aircraft( aircraft ) {
		super.aircraft = aircraft;
		this.cg = aircraft.cg.clone();
		this.inertia = aircraft.inertia.clone();
	}

	// Chargement (lot 14, E7 ; R44WeightBalance.js, r44ModelLoad : masse, centrage et inertie du POH R44 II p. 6-4) :
	// écarts au chargement par défaut des caractéristiques ; massShift (kg), cgShift (m, repère du modèle : x à droite,
	// z vers l'arrière), inertiaShift (kg·m² : tangage x, lacet y, roulis z). Écarts nuls : masse, centre de gravité et
	// inertie de l'objet, au bit près. Appelé à chaque pas de la physique par le jeu (carburant brûlé : simulator.js,
	// updateLoad) ; le centre de gravité qui bouge entre deux pas ne déplace pas l'appareil (la position est celle de
	// l'origine du modèle)
	setLoad( { massShift = 0, cgShift = null, inertiaShift = null } ) {
		const A = this.aircraft;
		this.mass = A.mass + massShift;
		this.cg.copy( A.cg );
		if ( cgShift ) this.cg.add( cgShift );
		this.inertia.copy( A.inertia );
		if ( inertiaShift ) this.inertia.add( inertiaShift );
	}

	// Rotor à son régime de vol (départ en vol, ou au sol moteur tournant)
	spinUp() {
		this.rotorSpeed = this.aircraft.rotorRpm * Math.PI / 30 * 1.02;
	}

	placeOnGround() {
		super.placeOnGround();
		this._resetDynamics();
		this.onGround = true;
		this.groundLoad = 1;
		this.throttle = 0;
		this.rotorSpeed = 0;   // (prêt à décoller : relancé par le simulateur, voir spinUp)
	}

	restart( onGround ) {
		super.restart( onGround );
		this._resetDynamics();
		this.groundLoad = onGround ? 1 : 0;
		this._contact = 0;   // (avant le 01/12/2026 : 4 posé, d'où un faux décollage puis un faux toucher à chaque remise au sol)
		if ( ! onGround ) {
			// Départ en vol : 25 m/s, rotor à son régime, collectif de croisière
			this.spinUp();
			this.throttle = 0.45;
		}
	}

	_resetDynamics() {
		this._omega.set( 0, 0, 0 );
		this.disc.set( 0, 1, 0 ).applyQuaternion( this.object.quaternion );
		this._lastQuaternion.copy( this.object.quaternion );
		this.flapping = this._tiltBack = this._tiltLeft = 0;
		this.mastBump = false;
		this.mastContact = 0;
		this.mastStrikes = 0;
		this.aftFlap = this.boomFlap = this.boomRevs = this.boomWarning = 0;
		this.tailboomCut = false;
		this._unload = 0;
		this._lowGRoll = null;
		this._stallPitch = null;
		this._trimPitch = this._trimRoll = this._trimYaw = 0;
		this._heading = this._currentHeading();
		// Route et hauteur tenues par l'aide au pilotage reprises au premier pas (avant le 01/12/2026, la route du vol
		// précédent restait : virage de plus de 150° tout seul après la touche R ou un crash)
		this._track = undefined;
		this._hold = 0;
		this.vortexRing = 0;
		this.rotorStall = 0;
		this.retreatingStall = 0;
		this.lowG = 0;
		this.stalled = false;
	}

	// --- Interface de FlightModel (avion) sans objet ici ---
	setFlapLevel() { this.flapLevel = 0; }
	setGear() { return false; }
	stallAlpha() { return this.aircraft.alphaStall; }
	stallSpeed() { return 0; }
	trimAlpha() { return 0; }
	trimSpeed() { return 0; }
	nearStall() { return false; }
	flapSetting() { return 0; }

	// Régime du rotor en % (100 % = 400 tr/min)
	get rotorPercent() {
		return this.rotorSpeed / ( this.aircraft.rotorRpm * Math.PI / 30 ) * 100;
	}

	step( delta ) {
		if ( this.crashed ) return;
		this._updateGusts( delta );
		const steps = Math.ceil( delta / STEP );
		for ( let i = 0; i < steps && ! this.crashed; i ++ ) this._physics( delta / steps );
		this.rotorRpm = this.rotorSpeed * 30 / Math.PI;
		this.tailRotorRpm = this.rotorRpm * 6.0;
		if ( ! this.crashed ) this._checkObstacles();
	}

	_currentHeading() {
		_forward.set( 0, 0, - 1 ).applyQuaternion( this.object.quaternion );
		return Math.atan2( - _forward.x, - _forward.z );
	}

	// Un pas de calcul (dt s)
	_physics( dt ) {
		const A = this.aircraft;
		const object = this.object;
		const q = object.quaternion;
		// Air (atmosphère type et écart de température de la météo, comme FlightModel.airDensity) : rotor et moteur
		const air = isa( object.position.y, this.temperatureOffset );
		const rho = air.density;
		// Attitude imposée hors du calcul sans remise à zéro (départ, leçon, vol repris) : le disque tourne avec le mât, sans
		// quoi l'écart disque / mât serait faux au pas suivant (faux mast bumping ; lot 14, E5)
		if ( ! q.equals( this._lastQuaternion ) ) {
			this.disc.applyQuaternion( _turn.copy( this._lastQuaternion ).invert().premultiply( q ) ).normalize();
		}
		_right.set( 1, 0, 0 ).applyQuaternion( q );
		_up.set( 0, 1, 0 ).applyQuaternion( q );
		_forward.set( 0, 0, - 1 ).applyQuaternion( q );
		_inverse.copy( q ).invert();

		// Vent relatif (repère monde) et dans le repère de l'appareil
		_air.copy( this.velocity ).sub( this._wind ).sub( this.wind );
		_bodyAir.copy( _air ).applyQuaternion( _inverse );
		const speed = _air.length();
		this.airspeed = speed;
		// Anémomètre : vitesse d'avancement (peu fiable sous ~20 kt, comme le vrai)
		this.indicatedSpeed = Math.max( 0, - _bodyAir.z ) * Math.sqrt( rho / RHO0 );
		this.beta = speed > 3 ? Math.asin( MathUtils.clamp( _bodyAir.x / speed, - 1, 1 ) ) : 0;
		this.alpha = speed > 3 ? Math.atan2( _bodyAir.y, - _bodyAir.z ) : 0;

		// --- Commandes : collectif, cyclique (aide au vol stationnaire), palonniers ---
		const input = this.controls;
		this.collective = MathUtils.lerp( A.collectiveMin, A.collectiveMax, MathUtils.clamp( this.throttle, 0, 1 ) );
		let cyclicPitch = input.pitch, cyclicRoll = input.roll, pedal = input.yaw;
		if ( this.assists.heliStability ) [ cyclicPitch, cyclicRoll, pedal ] = this._stabilize( dt, input, speed );
		// Panne hydraulique (controlAuthority < 1, posée par simulator.js d'après R44Systems) ; 1 : rien de calculé
		if ( this.controlAuthority !== 1 ) [ cyclicPitch, cyclicRoll ] = this._hardControls( dt, cyclicPitch, cyclicRoll );
		else if ( this.buffet !== 0 ) this.buffet = 0;
		this.cyclic.pitch = MathUtils.clamp( cyclicPitch, - 1, 1 );
		this.cyclic.roll = MathUtils.clamp( cyclicRoll, - 1, 1 );
		this.pedal = MathUtils.clamp( pedal, - 1, 1 );

		// --- Rotor principal ---
		const omega100 = A.rotorRpm * Math.PI / 30;
		const Omega = Math.max( 0, this.rotorSpeed );
		const tip = Math.max( 1, Omega * A.radius );
		const area = Math.PI * A.radius * A.radius;
		// Arbre (mât) et disque visé : cyclique (en arrière : disque basculé vers l'arrière), recul du disque avec la
		// vitesse (il faut pousser le cyclique pour avancer vite)
		_shaft.set( 0, Math.cos( A.mastTilt ), - Math.sin( A.mastTilt ) );
		const mu = Math.min( 0.45, Math.hypot( _bodyAir.x, _bodyAir.z ) / tip );
		const blowback = Omega > 5 ? 2 * mu * ( 4 / 3 * this.collective - this.inflow ) : 0;
		const flowDir = Math.hypot( _bodyAir.x, _bodyAir.z ) > 0.5 ? Math.atan2( _bodyAir.x, - _bodyAir.z ) : 0;
		// Basculement (rad) : + tangage = disque vers l'arrière (cabrer) ; + roulis = disque vers la gauche
		// (rotor décroché en vol en avant : la pale reculante décroche la première, le disque bascule en arrière, SN-24 relu ;
		// lot 14, E3 ; part décrochée du pas précédent)
		const stallBack = this.rotorStall * A.stallBlowback * Math.min( 1, mu / 0.1 );
		let tiltPitch = this.cyclic.pitch * A.cyclicPitch + blowback * Math.cos( flowDir ) * 0.5 + stallBack * Math.cos( flowDir );
		let tiltRoll = this.cyclic.roll * A.cyclicRoll - blowback * Math.sin( flowDir ) * 0.25 - stallBack * Math.sin( flowDir );
		// (décrochage de pale reculante, du pas précédent : disque basculé en arrière de la vitesse et vers le côté de la pale
		// reculante, à gauche de la vitesse ; lot 14, E4)
		if ( this.retreatingStall > 0 ) {
			const back = this.retreatingStall * A.retreatingPitch, left = this.retreatingStall * A.retreatingRoll;
			tiltPitch += back * Math.cos( flowDir ) - left * Math.sin( flowDir );
			tiltRoll += back * Math.sin( flowDir ) + left * Math.cos( flowDir );
		}
		this._tiltBack = tiltPitch - this.cyclic.pitch * A.cyclicPitch;
		this._tiltLeft = tiltRoll - this.cyclic.roll * A.cyclicRoll;
		_target.copy( _shaft ).applyAxisAngle( _xAxis, tiltPitch ).applyAxisAngle( _zAxis, tiltRoll ).applyQuaternion( q );
		// Le disque suit (battement) : plus lentement si le rotor tourne lentement
		const follow = Omega > 3 ? Math.min( 1, dt / A.flapTime * Omega / omega100 ) : 1;
		this.disc.lerp( _target, follow ).normalize();
		// Écart disque / mât (balancier, lot 14, E5) : angle entre la normale au disque et l'arbre (butée : teeterStop). Le
		// moyeu sur sa butée retient le disque (écart borné à la butée). Rotor chargé, rien de plus (D41) ; rotor déchargé en
		// vol, le moyeu frappe le mât à chaque tour (mast bumping, mastBump) : rupture du mât au bout de mastBreakRevs tours de
		// contact (_checkHazards ; D41, décision de Milan du 11/12/2026 : avertissement avant la rupture). Avant : rupture au
		// premier contact, écart non borné rotor déchargé
		_v.copy( this.disc ).applyQuaternion( _inverse );
		this.flapping = Math.acos( MathUtils.clamp( _v.dot( _shaft ), - 1, 1 ) );
		// (facteur de charge et appui des patins du pas précédent)
		const onStop = this.flapping > A.teeterStop;
		this.mastBump = onStop && this.loadFactor < A.unloadedLoad && this.groundLoad < 0.05;
		if ( this.mastBump ) this.mastStrikes += Omega * dt / ( 2 * Math.PI );
		if ( onStop ) {
			_v.applyQuaternion( q );
			_w.copy( _shaft ).applyQuaternion( q );
			// (disque ramené vers l'arbre jusqu'à la butée, dans le plan arbre-disque)
			this.disc.copy( _w ).multiplyScalar( Math.cos( A.teeterStop ) )
				.addScaledVector( _v.addScaledVector( _w, - _v.dot( _w ) ).normalize(), Math.sin( A.teeterStop ) ).normalize();
			this.flapping = A.teeterStop;
		}
		// Contact rotor-mât (D41, décision de Milan du 11/12/2026) : avertissement progressif avant la rupture, aide en marche
		// ou non : écart qui approche de la butée (de teeterStop - mastWarnSpan à la butée) pendant que le rotor est peu chargé
		// (plein sous unloadedLoad, nul au-dessus de mastWarnLoad), en vol : vibrations (buffet) et bruit de contact (son du
		// R44, simulator.js). Rotor chargé : sans objet (la butée retient le disque, D41)
		this.mastContact = this.groundLoad < 0.05 && Omega > 5
			? MathUtils.smoothstep( this.flapping, A.teeterStop - A.mastWarnSpan, A.teeterStop )
				* ( 1 - MathUtils.smoothstep( this.loadFactor, A.unloadedLoad, A.mastWarnLoad ) )
			: 0;
		if ( this.mastContact > 0 ) this.buffet = Math.max( this.buffet, A.mastBuffet * this.mastContact );
		// Battement vers l'arrière (US-153) : angle entre la normale au disque et le mât dans le plan longitudinal du mât (+ =
		// disque basculé en arrière, son bord arrière vers la poutre ; borné par la butée comme l'écart)
		_v.copy( this.disc ).applyQuaternion( _inverse );
		this.aftFlap = Math.atan2( _v.y * Math.sin( A.mastTilt ) + _v.z * Math.cos( A.mastTilt ), _v.dot( _shaft ) );

		// Écoulement : composante du vent relatif perpendiculaire au disque (montée : > 0), vitesse d'avancement
		const climb = _air.dot( this.disc );         // vitesse le long de la normale du disque (montée : > 0)
		const lambdaC = climb / tip;
		const muDisc = Math.sqrt( Math.max( 0, speed * speed - climb * climb ) ) / tip;
		const theta = this.collective;
		const sa = A.solidity * A.liftSlope;
		// Effet de sol : hauteur du moyeu au-dessus du sol, en rayons (s'estompe avec la vitesse)
		_hub.copy( A.hub ).applyQuaternion( q ).add( object.position );
		const hubHeight = Math.max( 0.3, _hub.y - this.groundHeight( _hub.x, _hub.z ) );
		const ige = MathUtils.clamp( A.groundEffect * ( A.radius / ( 4 * hubHeight ) ) ** 2, 0, A.groundEffectMax )
			* MathUtils.clamp( 1 - muDisc / 0.12, 0, 1 );
		this.groundEffect = ige;
		// Vitesse induite (point fixe sur λ) : CT de l'élément de pale, λi de la quantité de mouvement (Glauert)
		// (effet de sol au carré dans le point fixe : en stationnaire, λi = CT·k / 2λ donne λi ∝ √k ; avec k = (1 - ige)², la
		// vitesse induite est bien × (1 - ige), forme de Cheeseman et Bennett ; lot 14, E2)
		// (décrochage du rotor : CT de l'élément de pale au-delà de la borne de charge des pales, bladeLoadingMax ; dans le
		// point fixe, pour que la vitesse induite suive la traction réelle)
		let lambda = this.inflow, ct = 0, ctLinear = 0, lambdaI = 0;
		const igeF = ( 1 - ige ) * ( 1 - ige );
		const ctMax = A.solidity * A.bladeLoadingMax;
		for ( let k = 0; k < 6; k ++ ) {
			ctLinear = sa / 2 * ( theta * ( 1 / 3 + muDisc * muDisc / 2 ) - lambda / 2 );
			ct = Math.min( ctLinear, ctMax );
			lambdaI = Math.max( 0, ct ) / ( 2 * Math.sqrt( muDisc * muDisc + lambda * lambda + 1e-4 ) ) * igeF;
			lambda += ( lambdaC + lambdaI - lambda ) * 0.5;
		}
		this.inflow = lambda;
		// Profondeur du décrochage du rotor (0 -> 1, lot 14, E3)
		const rpmFraction = Omega / omega100;
		const rpmFloor = A.stallFloor[ 0 ] + A.stallFloor[ 1 ] * Math.max( 0, object.position.y ) / 0.3048;
		const floorShare = MathUtils.smoothstep( ctLinear / ctMax, A.stallFloorLoad[ 0 ], A.stallFloorLoad[ 1 ] );
		const ctFloor = ctMax * MathUtils.lerp( 1, Math.min( 1, ( rpmFraction / rpmFloor ) ** A.stallFloorExp ), floorShare );
		const stall = Omega > 3 ? MathUtils.clamp( ( ctLinear / ctFloor - 1 ) / A.stallSpan, 0, 1 ) : 0;
		this.rotorStall = stall;
		// Pales dans la poutre de queue (US-153 ; voir R44_HELI.boomStrikeAngle) : battement vers le bas au-dessus de la poutre,
		// flexion de la pale décrochée comprise ; contact après boomStrikeRevs tours de condition tenue (en vol, rotor
		// tournant, sous boomStrikeRpm)
		this.boomFlap = this.aftFlap + ( stall > 0 && Omega > 5
			? A.bladeFlex * stall * Math.max( 0, ( omega100 / Omega ) ** 2 - 1 ) : 0 );
		const boomRisk = ! this.tailboomCut && this.groundLoad < 0.05 && Omega > 5 && rpmFraction < A.boomStrikeRpm;
		if ( boomRisk && this.boomFlap >= A.boomStrikeAngle ) {
			this.boomRevs += Omega * dt / ( 2 * Math.PI );
			if ( this.boomRevs >= A.boomStrikeRevs ) this._cutTailboom();
		} else this.boomRevs = 0;
		// (vibrations avant le contact, puis rotor déséquilibré : buffet de la cabine, son)
		this.boomWarning = boomRisk ? MathUtils.smoothstep( this.boomFlap, A.boomStrikeAngle - A.boomWarnSpan, A.boomStrikeAngle ) : 0;
		if ( this.boomWarning > 0 ) this.buffet = Math.max( this.buffet, A.boomBuffet * this.boomWarning );
		if ( this.tailboomCut && Omega > 5 ) this.buffet = Math.max( this.buffet, A.boomCutBuffet );
		// Décrochage de pale reculante (lot 14, E4) : charge de la pale reculante (CT/σ du pas et de l'écoulement, borné par
		// le décrochage à bas régime, plus la part de la vitesse d'avancement), installé en ~0,25 s
		const retreating = ct / A.solidity + A.retreatingMu * muDisc;
		this.retreatingLoad = retreating;
		const retreatingTarget = Omega > 3 ? MathUtils.clamp( ( retreating - A.retreatingLimit ) / A.retreatingSpan, 0, 1 ) : 0;
		this.retreatingStall += ( retreatingTarget - this.retreatingStall ) * Math.min( 1, dt * 4 );
		if ( this.retreatingStall < 1e-4 && retreatingTarget === 0 ) this.retreatingStall = 0;
		if ( this.retreatingStall > 0 ) this.buffet = Math.max( this.buffet, A.retreatingBuffet * this.retreatingStall );
		// État d'anneaux tourbillonnaires (lot 14, E6 ; SN-22, HFH p. 11-9 / 11-10, relus) : descente le long de la normale du
		// disque, en vitesses induites du stationnaire (vh) ; sous l'ETL ; hors effet de sol (le sillage doit pouvoir revenir
		// sur le disque) ; puissance donnée au rotor par le mât (moteur ; pas précédent) : pas d'anneau en autorotation
		const vh = Math.sqrt( Math.max( 1, this.mass * G ) / ( 2 * rho * area ) );
		const descent = - climb / vh;
		const vrs = MathUtils.smoothstep( descent, A.vrsEntry, A.vrsFull ) * ( 1 - MathUtils.smoothstep( descent, A.vrsOut[ 0 ], A.vrsOut[ 1 ] ) )
			* ( 1 - MathUtils.smoothstep( muDisc * tip, A.vrsEtl[ 0 ], A.vrsEtl[ 1 ] ) )
			* MathUtils.smoothstep( hubHeight / ( 2 * A.radius ), 0.5, 1 )
			* MathUtils.smoothstep( this.shaftTorque * Omega / A.vrsPower, 0.1, 0.2 );
		this.vortexRing += ( vrs - this.vortexRing ) * Math.min( 1, dt * ( vrs > this.vortexRing ? A.vrsBuild : 2 ) );
		// Traction perdue : part du disque décrochée (pied des pales), qui grandit avec la descente (écoulement montant) et
		// avec toute levée du collectif depuis que l'anneau s'est installé (pas de référence _vrsPitch : suit le pas sous
		// vrsHold, puis seulement les baisses) ; elle bat (oscillations) ; la puissance reste celle de la traction sans anneau
		// (elle part dans le tourbillon). Lot 14, relecture d'E6 : avant, seul le pas au-delà de celui du stationnaire hors
		// effet de sol coûtait
		if ( this.vortexRing < A.vrsHold ) this._vrsPitch = theta;
		else this._vrsPitch = Math.min( this._vrsPitch, theta );
		const vrsDepth = this.vortexRing > 0
			? MathUtils.clamp( A.vrsLossDescent * Math.max( 0, descent ) + A.vrsLossPitch * ( theta - this._vrsPitch ), 0, A.vrsLossMax )
			: 0;
		const vrsLoss = 1 - vrsDepth * this.vortexRing * ( 0.7 + 0.3 * Math.sin( this._airborneTime * 7.3 ) );
		const rotorThrust = Math.max( 0, ct ) * rho * area * tip * tip;
		const thrust = rotorThrust * vrsLoss;
		this.rotorThrust = thrust;
		// Puissance : écoulement à travers le disque (T·λ·ΩR : induite, montée, traînée du fuselage par l'inclinaison du
		// disque) + pertes de la puissance induite + profil des pales ; en descente rapide elle devient négative
		// (autorotation : l'air entraîne le rotor)
		const profile = A.solidity * A.profileDrag / 8 * ( 1 + 4.65 * muDisc * muDisc ) * rho * area * tip ** 3
			* ( 1 + 3 * stall );
		// (pertes de la puissance induite, × inducedFactor : sur la seule vitesse induite, en autorotation aussi ; avant le
		// lot 14 (E2) : T·λ·ΩR × 1,15 quand λ > 0, d'où la montée et la traînée du fuselage majorées de 15 % et aucune
		// perte en autorotation) ; disque décroché : pertes en plus, pas en autorotation (forme d'avant le lot 14, E3 :
		// 1 / facteur de traction, au plus × 3,3 ; non relu)
		// (anneau : puissance de la traction sans anneau, rotorThrust ; lot 14, E6 : avant, de la traction réduite)
		const flowPower = rotorThrust * tip * ( lambda + ( A.inducedFactor - 1 ) * lambdaI );
		this.rotorPower = ( flowPower > 0 ? flowPower / ( 1 - 0.7 * stall ) : flowPower ) + profile;
		this.rotorTorque = Omega > 0.5 ? this.rotorPower / Omega : 0;

		// --- Rotor anticouple ---
		// (poutre coupée par les pales, US-153 : plus de rotor anticouple, ni poussée ni puissance)
		const tail = this.tailboomCut ? 0 : 1;
		const tailPitch = A.tailPitchZero + A.tailPitchPedal * this.pedal;
		const tailThrust = tail * A.tailThrust * tailPitch * rpmFraction * rpmFraction * ( rho / RHO0 )
			// (vent de travers sur le rotor anticouple : sa poussée change, le nez part)
			* ( 1 - 0.25 * MathUtils.clamp( _bodyAir.x / 15, - 1, 1 ) * Math.sign( tailPitch ) );
		this.tailThrust = tailThrust;
		const tailPower = Math.abs( tailThrust ) ** 1.5 / Math.sqrt( 2 * rho * Math.PI * A.tailRadius ** 2 ) + tail * 0.02 * profile;
		const tailTorque = Omega > 0.5 ? tailPower / Omega : 0;

		// --- Régime du rotor : moteur (embrayage, roue libre), rotor, rotor anticouple, frottements, frein ---
		const drive = this.engine ? this.engine.drive( Omega, dt, air ) : 0;
		const friction = 25 + 0.6 * Omega + ( this.rotorBrake ? 900 : 0 );
		// Couple transmis au rotor principal par le mât (boîte de transmission, réaction sur le fuselage) : couple venu
		// des courroies, moins celui du rotor anticouple (pris dans la boîte), moins les frottements et le frein (appuyés
		// sur la structure) ; soit le couple aérodynamique du rotor plus celui qui l'accélère. Roue libre (panne moteur) :
		// il tombe d'un coup (seuls l'anticouple et les frottements restent, entraînés par le rotor)
		this.shaftTorque = drive - tailTorque - friction * Math.sign( Omega );
		this.rotorSpeed = Math.max( 0, Omega + ( this.shaftTorque - this.rotorTorque ) / A.rotorInertia * dt );

		// --- Forces (repère monde) ---
		_force.set( 0, - this.mass * G, 0 );
		_force.addScaledVector( this.disc, thrust );
		// Traînée du fuselage (repère appareil), et le souffle du rotor sur le dessus de la cabine
		_f.set(
			- 0.5 * rho * A.dragArea.x * Math.abs( _bodyAir.x ) * _bodyAir.x,
			- 0.5 * rho * A.dragArea.y * Math.abs( _bodyAir.y ) * _bodyAir.y,
			- 0.5 * rho * A.dragArea.z * Math.abs( _bodyAir.z ) * _bodyAir.z );
		_f.applyQuaternion( q );
		_force.add( _f );
		// Poussée du rotor anticouple : vers la droite de l'appareil (dérive vers la droite en stationnaire)
		_force.addScaledVector( _right, tailThrust );

		// --- Moments (repère appareil) ---
		_moment.set( 0, 0, 0 );
		// Traction appliquée au moyeu : r × F (repère appareil, par rapport au centre de gravité)
		_arm.copy( A.hub ).sub( this.cg );
		_f.copy( this.disc ).applyQuaternion( _inverse ).multiplyScalar( thrust );
		_moment.add( _w.crossVectors( _arm, _f ) );
		// Couple transmis au rotor (sens inverse d'horloge vu de dessus) : l'appareil tourne en sens horaire (nez à droite).
		// Lot 14 (E1) : avant, le couple AÉRODYNAMIQUE du rotor (rotorTorque) : à la panne moteur, le nez ne partait à gauche
		// qu'avec le ralentissement du rotor (+0,1° en 1 s, +4° en 3 s, commandes figées) ; le couple transmis tombe d'un
		// coup et la poussée de l'anticouple tourne le nez à gauche aussitôt (POH R44 II p. 3-1, relu : « nose left yaw »)
		_moment.y -= this.shaftTorque;
		// Rotor anticouple : poussée vers la droite à la queue -> nez à gauche (et un peu de roulis)
		_arm.copy( A.tailRotor ).sub( this.cg );
		_moment.add( _w.crossVectors( _arm, _f.set( tailThrust, 0, 0 ) ) );
		// Stabilité de route (dérive) et de tangage (stabilisateur) : pression dynamique × dérapage / incidence
		const dyn = 0.5 * rho * speed * speed;
		// (poutre coupée, US-153 : dérive et stabilisateur perdus, amortissement en lacet réduit à sa part sans rotor
		// anticouple ; non relu)
		_moment.y += - tail * A.finStability * dyn * this.beta;
		_moment.x += - tail * A.stabilizerStability * dyn * ( speed > 8 ? Math.atan2( - _bodyAir.y, - _bodyAir.z ) : 0 ) * 0.5;
		// Amortissements
		_moment.x -= A.pitchDamping * this._omega.x;
		_moment.y -= A.yawDamping * this._omega.y * ( tail ? 0.3 + 0.7 * rpmFraction : A.boomYawDamping );
		_moment.z -= A.rollDamping * this._omega.z;
		// Anneaux tourbillonnaires : secousses
		if ( this.vortexRing > 0.2 ) {
			_moment.x += ( this.random() - 0.5 ) * 3000 * this.vortexRing;
			_moment.z += ( this.random() - 0.5 ) * 3000 * this.vortexRing;
		}
		// Décrochage de pale reculante : vibration (HFH p. 11-10, relu ; amplitude non relue)
		if ( this.retreatingStall > 0.05 ) {
			_moment.x += ( this.random() - 0.5 ) * A.retreatingShake * this.retreatingStall;
			_moment.z += ( this.random() - 0.5 ) * A.retreatingShake * this.retreatingStall;
		}

		// --- Patins : contacts avec le sol ---
		this._contactForces( dt, _force, _moment );

		// --- Intégration ---
		_cg.copy( this.cg ).applyQuaternion( q ).add( object.position );
		this.velocity.addScaledVector( _force, dt / this.mass );
		_cg.addScaledVector( this.velocity, dt );
		const I = this.inertia;
		this._omega.x += _moment.x / I.x * dt;
		this._omega.y += _moment.y / I.y * dt;
		this._omega.z += _moment.z / I.z * dt;
		this._omega.clampScalar( - 4, 4 );
		_q.set( this._omega.x * dt / 2, this._omega.y * dt / 2, this._omega.z * dt / 2, 1 ).normalize();
		q.multiply( _q ).normalize();
		this._lastQuaternion.copy( q );
		object.position.copy( _cg ).sub( _v.copy( this.cg ).applyQuaternion( q ) );

		// Facteur de charge (traction / poids) et accélération latérale (bille)
		this.loadFactor = thrust / ( this.mass * G );
		this.sideAcceleration = _f.copy( _force ).setY( _force.y + this.mass * G ).dot( _right ) / this.mass;
		this._airborneTime += dt;
		this._checkHazards( dt );
	}

	// Aide au vol stationnaire (assists.heliStability) : le cyclique commande une assiette (tenue d'elle-même manche
	// lâché, et l'appareil s'arrête de glisser à basse vitesse), les palonniers une vitesse de lacet (cap tenu)
	_stabilize( dt, input, speed ) {
		const q = this.object.quaternion;
		_forward.set( 0, 0, - 1 ).applyQuaternion( q );
		_right.set( 1, 0, 0 ).applyQuaternion( q );
		const pitch = Math.asin( MathUtils.clamp( _forward.y, - 1, 1 ) );
		const roll = Math.asin( MathUtils.clamp( _right.y, - 1, 1 ) );   // + = penché à gauche (aile droite haute)
		const onGround = this.groundLoad > 0.5;
		// Vitesse sol dans le repère de l'appareil (glissade à arrêter près du stationnaire)
		const fl = Math.hypot( _forward.x, _forward.z ) || 1, rl = Math.hypot( _right.x, _right.z ) || 1;
		const vForward = ( this.velocity.x * _forward.x + this.velocity.z * _forward.z ) / fl;
		const vRight = ( this.velocity.x * _right.x + this.velocity.z * _right.z ) / rl;
		const hover = 1 - MathUtils.smoothstep( speed, 8, 18 );
		// Vol en avant (au-delà de ~25 kt) : vol « bille au centre » (sans glissade), comme le pilote qui penche un peu
		// à gauche contre la poussée du rotor anticouple. Avant, ailes à plat et cap bloqué : l'appareil avançait en crabe
		// (5 à 11° de glissade) et l'aide la corrigeait d'un côté puis de l'autre à chaque touche : il se balançait
		const cruise = MathUtils.smoothstep( speed, 10, 16 );
		const beta = this.beta;
		// Maintien en stationnaire (manche lâché, à basse vitesse) : il s'installe et s'efface en douceur (avant : d'un
		// coup au lâcher de la touche, un à-coup d'assiette)
		const holdTarget = ( Math.abs( input.pitch ) < 0.05 && Math.abs( input.roll ) < 0.05 ) ? hover : 0;
		this._hold = ( this._hold ?? 0 ) + ( holdTarget - ( this._hold ?? 0 ) ) * Math.min( 1, dt * 1.5 );
		const hold = this._hold;
		// Assiettes visées (rad) : manche à fond = ±30° en tangage, ±45° en roulis (avant : ±18° et ±22°, l'appareil
		// semblait bridé : virages et accélérations mous) ; près du stationnaire, manche lâché, contre la glissade
		// Assiette de référence (manche au neutre) : celle où le fuselage pend en stationnaire au chargement par défaut,
		// centre de gravité sous le moyeu (rotor en balancier : pas de moment au moyeu), soit -2,5° avec le centrage du POH
		// (D46, décidé par Milan le 12/12/2026). Avant : 0°, l'aide basculait la traction vers l'arrière de l'écart (1° avec
		// l'ancien centrage, 2,5° avec celui du POH). Centrage du POH et référence à 0° : en stationnaire, glissade vers
		// l'arrière de ~1 m/s que le maintien ne rattrapait pas (gain seul ; plafond hors effet de sol du banc +450 ft, hors
		// tolérance), en vol lent manche agité (turbulence de tempête, D22) l'appareil restait sous l'ETL et entrait dans
		// l'anneau, et manche lâché en croisière il ralentissait jusqu'au stationnaire. Fixe : celle du chargement
		// par défaut (avec celle du chargement courant, les centrages hors enveloppe avant visaient -7,5° et le banc de
		// compensation à 100 KIAS oscillait sans fin)
		const hub = this.aircraft.hub, cg0 = this.aircraft.cg;
		const hang = - Math.atan2( hub.z - cg0.z, hub.y - cg0.y );
		const pitchTarget = hang + input.pitch * HELI_PITCH_RANGE + hold * MathUtils.clamp( vForward * 0.035, - 0.18, 0.18 );
		// Rotor peu chargé (facteur de charge sous HELI_FLAP_GUARD, en vol ; facteur du pas précédent) : le roulis demandé au
		// manche est réduit, plus rien rotor déchargé (unloadedLoad) (D41, décidé par Milan le 12/12/2026 : l'aide reprend
		// l'assiette plus tôt ; sans cela, un manche tourné en rond à fond engageait un roulis que le rotor déchargé ne pouvait
		// plus arrêter). Facteur de charge compté avec la réaction du sol (groundLoad, part du poids sur les patins, pas
		// précédent) : appareil léger sur les patins (décollage, posé), le rotor ne porte qu'une part du poids sans aucun faible
		// G ; sans elle, le cyclique latéral du joueur était presque supprimé de 0,5 à 0,2 d'appui (relecture du 12/12/2026)
		const unloadRoll = onGround ? 1
			: MathUtils.smoothstep( this.loadFactor + this.groundLoad, this.aircraft.unloadedLoad, HELI_FLAP_GUARD );
		// Route tenue en vol en avant, manche lâché (+ = à gauche, comme le cap) : l'aide penche du côté où revenir
		const track = Math.atan2( - this.velocity.x, - this.velocity.z );
		if ( Math.abs( input.roll ) > 0.05 || this._track === undefined || cruise < 0.5 ) this._track = track;
		const trackError = Math.atan2( Math.sin( this._track - track ), Math.cos( this._track - track ) );
		const rollTarget = input.roll * unloadRoll * HELI_ROLL_RANGE - hold * MathUtils.clamp( - vRight * 0.035, - 0.18, 0.18 )
			+ cruise * ( MathUtils.clamp( beta * 0.8, - 0.2, 0.2 ) + MathUtils.clamp( trackError * 1.2, - 0.15, 0.15 ) );
		// (gain plus fort qu'avant, 2,2 : l'assiette demandée est prise plus vite ; amortissement relevé d'autant)
		const kp = 2.8, kd = 1.3, ki = 0.6;
		const ePitch = pitchTarget - pitch, eRoll = rollTarget - roll;
		// Faible facteur de charge (lot 14, E5, D12) : part du mode « faible G » (facteur de charge du pas précédent), lissée
		const unload = onGround ? 0 : 1 - MathUtils.smoothstep( this.loadFactor, HELI_LOWG_FULL, HELI_LOWG_START );
		this._unload += ( unload - this._unload ) * Math.min( 1, dt * 10 );
		if ( this._unload < 1e-3 && unload === 0 ) this._unload = 0;
		const u = this._unload;
		if ( ! onGround ) {
			// (intégrateurs figés pendant un faible G : pas d'accumulation pendant que l'aide laisse le cyclique)
			this._trimPitch = MathUtils.clamp( this._trimPitch + ePitch * ki * dt * ( 1 - u ), - 0.6, 0.6 );
			this._trimRoll = MathUtils.clamp( this._trimRoll + eRoll * ki * dt * ( 1 - u ), - 0.6, 0.6 );
		}
		let cyclicPitch = kp * ePitch - kd * this._omega.x + this._trimPitch;
		let cyclicRoll = kp * eRoll - kd * this._omega.z + this._trimRoll;
		// Au sol : manche au neutre (sauf ce que demande le pilote) pour ne pas basculer sur les patins
		if ( onGround ) {
			cyclicPitch = input.pitch * 0.7;
			cyclicRoll = input.roll * 0.7;
			this._stallPitch = null;   // (borne du rotor décroché oubliée au sol : US-153, voir plus bas)
		} else {
			// Faible G : sortie de SN-11 (relu) : cyclique ramené en arrière doucement depuis sa position, cyclique latéral de
			// l'aide gardé où il était. Assiette au-delà de celles de l'aide (nez sous HELI_RESCUE_PITCH, inclinaison au-delà de
			// HELI_RESCUE_ROLL ; part rescue, 0 -> 1) : l'aide reprend l'assiette (D41, décidé par Milan le 12/12/2026) : cyclique
			// ramené en arrière plus vite (HELI_RESCUE_AFT en plus), cyclique latéral qui ramène les ailes à plat au lieu d'être
			// gardé, geste latéral du joueur plus pris en compte
			if ( u > 0 ) {
				const rescue = Math.max( MathUtils.smoothstep( - pitch, HELI_RESCUE_PITCH[ 0 ], HELI_RESCUE_PITCH[ 1 ] ),
					MathUtils.smoothstep( Math.abs( roll ), HELI_RESCUE_ROLL[ 0 ], HELI_RESCUE_ROLL[ 1 ] ) );
				if ( this._lowGRoll === null ) this._lowGRoll = this.cyclic.roll;
				cyclicPitch = MathUtils.lerp( cyclicPitch, this.cyclic.pitch + ( HELI_LOWG_AFT + rescue * HELI_RESCUE_AFT ) * dt, u );
				const level = - kp * roll - kd * this._omega.z;
				cyclicRoll = MathUtils.lerp( cyclicRoll, MathUtils.lerp( this._lowGRoll, level, rescue ), u );
				// (cyclique latéral du joueur ajouté avant la borne : l'aide borne aussi son geste, D41)
				cyclicRoll += u * ( 1 - rescue ) * input.roll;
			} else this._lowGRoll = null;
			// Rotor décroché (US-153, décision de Milan du 19/12/2026) : l'aide n'ajoute pas de cyclique arrière (SN-24, relu :
			// le cyclique arrière précipite les pales dans la poutre) : cyclique en tangage borné par celui du début du
			// décrochage, plus ce que le joueur tire en plus depuis (son geste passe) ; le disque garde son recul propre
			// (décrochage, vitesse). L'aide n'empêche pas le contact : elle ne touche pas au collectif (l'alarme LOW RPM avertit).
			// Avant la coupe, rotor qui ne décroche plus : borne oubliée (vol de 736e48e inchangé au bit près). Poutre coupée
			// (appareil perdu) : borne gardée jusqu'à la fin du vol, même pendant les répits du rotor, jamais réancrée (celle du
			// décrochage en cours à la coupe, sinon celle du premier qui suit). Relectures du 19/12/2026, 930 kg : borne oubliée
			// au répit (60 KIAS, manche tiré de 0,5 : rotor qui cesse de décrocher deux sous-pas, l'aide sautait de 0,27 à 0,59
			// de la course en arrière et la borne se réancrait là : 0,32 ajoutés) ; borne relâchée en douceur (b3a9401 : rotor à
			// ~7 %, sur le seuil de 3 rad/s du décrochage, qui décroche et se reprend d'un sous-pas à l'autre, 100 KIAS, manche
			// poussé à fond : 0,39 ajoutés ; et vol changé avant la coupe, contact à 7,72 s au lieu de 6,58 s)
			let stallCap = Infinity;
			if ( this.rotorStall > 0 ) this._stallPitch ??= { cyclic: this.cyclic.pitch, input: input.pitch };
			else if ( ! this.tailboomCut ) this._stallPitch = null;
			if ( this._stallPitch !== null ) {
				stallCap = this._stallPitch.cyclic + Math.max( 0, input.pitch - this._stallPitch.input );
				cyclicPitch = Math.min( cyclicPitch, stallCap );
			}
			// Rotor peu chargé : l'aide ne mène pas le disque près de la butée du balancier (lot 14, E5, D12) : écart établi
			// prévu = cyclique demandé + basculement qui ne vient pas du cyclique (recul du disque avec la vitesse, décrochages ;
			// pas précédent) - retard du battement sur la rotation du fuselage (vitesse de rotation × constante de temps du
			// battement), borné ; la borne s'efface en douceur au-dessus de unloadedLoad (sans objet rotor chargé)
			const A = this.aircraft;
			const limit = A.teeterStop - HELI_FLAP_MARGIN + deg( 30 ) * MathUtils.smoothstep( this.loadFactor, A.unloadedLoad, HELI_FLAP_GUARD );
			const lag = A.flapTime * A.rotorRpm * Math.PI / 30 / Math.max( 3, this.rotorSpeed );
			const otherBack = this._tiltBack - this._omega.x * lag, otherLeft = this._tiltLeft - this._omega.z * lag;
			const back = cyclicPitch * A.cyclicPitch + otherBack, left = cyclicRoll * A.cyclicRoll + otherLeft;
			const flap = Math.hypot( back, left );
			if ( flap > limit ) {
				let backOut = back * limit / flap, leftOut = left * limit / flap;
				// Faible G (part u) : l'arrière d'abord, le latéral dans ce qui reste sous la borne (SN-11, relu : recharger le
				// rotor au cyclique arrière avant tout cyclique latéral). Avant (relecture du 12/12/2026) : borne
				// proportionnelle ; fuselage qui roule vite, le disque en retard prenait presque toute la borne en latéral, le
				// cyclique arrière ne progressait plus et le rotor restait déchargé jusqu'à l'appareil sur le dos (manche en
				// rond, 100 KIAS, 930 kg, tour de 2,25 s). Corde entre deux points du cercle : reste sous la borne
				if ( u > 0 && back > 0 ) {
					const aftFirst = Math.min( back, limit );
					backOut = MathUtils.lerp( backOut, aftFirst, u );
					leftOut = MathUtils.lerp( leftOut, Math.sign( left ) * Math.sqrt( limit * limit - aftFirst * aftFirst ), u );
				}
				cyclicPitch = ( backOut - otherBack ) / A.cyclicPitch;
				cyclicRoll = ( leftOut - otherLeft ) / A.cyclicRoll;
				// Poutre coupée, borne du rotor décroché posée (US-153, décision de Milan du 19/12/2026 : l'aide n'ajoute pas de
				// cyclique arrière, faible G compris) : la borne ne ramène pas le disque en arrière au-delà de la borne du rotor
				// décroché (avant : disque penché en avant et latéral fort du mode faible G, D41, réduits ensemble, d'où jusqu'à
				// 0,39 de la course en arrière, appareil perdu) ; l'avant du disque est gardé, le latéral réduit dans ce qui reste
				// sous la borne. Avant la coupe : rien ne change (empreinte du R44). Écart longitudinal seul déjà au-delà de la
				// borne du battement (|backCap| > limit) : la règle de Milan passe avant la borne du battement (cyclique en
				// tangage laissé à la borne du rotor décroché, rien de ramené en arrière) et le latéral du disque est annulé
				// (choix du 19/12/2026, note § 7.1). Cas vécu par l'ancien banc assisted (D12, 1 134 kg, 120 KIAS, mise en palier
				// par holdVs, pales dans la poutre avant le geste) : |backCap| jusqu'à 1,54 de la borne. Depuis le passage de ce
				// banc à holdVsMcp, aucun test ne joue ce cas (relevé sur tous les tests Node, relecture du 19/12/2026) ;
				// tailboomCut 726 à 1 134 kg, 60 et 100 KIAS, manche lâché, tiré de 0,3 et de 0,5, poussé à fond, 180 s :
				// |backCap| au plus 0,93 de la borne
				if ( this.tailboomCut && cyclicPitch > stallCap ) {
					cyclicPitch = stallCap;
					const backCap = stallCap * A.cyclicPitch + otherBack;
					cyclicRoll = ( Math.sign( left ) * Math.sqrt( Math.max( 0, limit * limit - backCap * backCap ) ) - otherLeft ) / A.cyclicRoll;
				}
			}
		}
		// Lacet : vitesse de lacet visée (palonniers : ±HELI_YAW_RATE), cap tenu palonniers lâchés
		// (appareil bien posé, rotor lent : cap pris tel quel ; dès qu'il s'allège, il est tenu)
		const heading = this._currentHeading();
		const firm = this.groundLoad > 0.85;
		// (vol en avant : le cap suit la trajectoire, voir plus bas ; il est repris tel quel au retour en stationnaire)
		if ( Math.abs( input.yaw ) > 0.05 || firm || cruise > 0.5 ) this._heading = heading;
		let headingError = this._heading - heading;
		headingError = Math.atan2( Math.sin( headingError ), Math.cos( headingError ) );
		// Palonniers lâchés : stationnaire, cap tenu ; vol en avant, nez dans la trajectoire (glissade annulée : + = vent
		// relatif de la droite, le nez doit venir à droite)
		const yawRateTarget = Math.abs( input.yaw ) > 0.05 ? input.yaw * HELI_YAW_RATE
			: ( 1 - cruise ) * headingError * 1.5 - cruise * MathUtils.clamp( beta * 2, - 0.6, 0.6 );
		const eYaw = yawRateTarget - this._omega.y;
		if ( ! onGround ) this._trimYaw = MathUtils.clamp( this._trimYaw + eYaw * 0.8 * dt, - 0.8, 0.8 );
		// Palonnier qui compense le couple du collectif (anticipation) + correction de la vitesse de lacet
		const torqueFeed = - 0.3 + 0.6 * this.throttle;
		const pedal = firm ? input.yaw : 1.6 * eYaw + this._trimYaw + torqueFeed;
		return [ cyclicPitch, cyclicRoll, pedal ];
	}

	// Commandes sans hydraulique : débattement du cyclique réduit à controlAuthority, vibration (retour vibrant)
	_hardControls( dt, cyclicPitch, cyclicRoll ) {
		this._hydraulicTime += dt;
		const a = this.controlAuthority, phase = 2 * Math.PI * HYD_SHAKE_HZ * this._hydraulicTime;
		this.buffet = HYD_BUFFET;
		return [ MathUtils.clamp( cyclicPitch, - 1, 1 ) * a + HYD_SHAKE * Math.sin( phase ),
			MathUtils.clamp( cyclicRoll, - 1, 1 ) * a + HYD_SHAKE * Math.sin( phase * 0.83 ) ];
	}

	// Contacts des patins (ressort amorti le long de la normale du sol, frottement) ; atterrissage, envol, chocs
	_contactForces( dt, force, moment ) {
		const A = this.aircraft;
		const object = this.object;
		const q = object.quaternion;
		this.surface = this.surfaceAt( object.position.x, object.position.z );
		const friction = A.skidFriction[ this.surface ] ?? 0.55;
		let contacts = 0, load = 0, impact = 0;
		_cg.copy( this.cg ).applyQuaternion( q ).add( object.position );
		for ( const skid of A.skids ) {
			_point.copy( skid ).applyQuaternion( q ).add( object.position );
			const ground = this.groundHeight( _point.x, _point.z );
			const depth = ground - _point.y;
			if ( depth <= 0 ) continue;
			contacts ++;
			this._groundNormal( _point.x, _point.z, _normal );
			// Vitesse du point : v + ω × r (ω en repère monde)
			_w.copy( this._omega ).applyQuaternion( q );
			_arm.copy( _point ).sub( _cg );
			_pointVelocity.crossVectors( _w, _arm ).add( this.velocity );
			const vn = _pointVelocity.dot( _normal );
			impact = Math.max( impact, - vn );
			const normalForce = Math.max( 0, A.skidStiffness * Math.min( depth, 0.4 ) - A.skidDamping * vn );
			_f.copy( _normal ).multiplyScalar( normalForce );
			// Frottement : opposé au glissement, borné par μ·N (adhérence presque totale à l'arrêt)
			_tangent.copy( _pointVelocity ).addScaledVector( _normal, - vn );
			const slide = _tangent.length();
			if ( slide > 1e-4 ) {
				const limit = friction * normalForce;
				const stick = 20000 * slide;   // (visqueux à très faible vitesse : pas de tremblement)
				_f.addScaledVector( _tangent, - Math.min( limit, stick ) / slide );
			}
			force.add( _f );
			// Moment : r × F, dans le repère de l'appareil
			_v.copy( _arm ).applyQuaternion( _inverse );
			_f.applyQuaternion( _inverse );
			moment.add( _w.crossVectors( _v, _f ) );
			load += normalForce;
		}
		this.groundLoad = MathUtils.clamp( load / ( this.mass * G ), 0, 1 );
		// Poutre coupée par les pales (US-153, décision de Milan du 19/12/2026 : vol continué jusqu'au sol) : l'appareil est
		// perdu au premier contact avec le sol
		if ( contacts && this.tailboomCut ) return this._crash( R44_TAILBOOM_CRASH );
		// Patins touchés trop vite : ils cassent (et l'appareil avec)
		if ( contacts && ! this.onGround && impact > A.crashSink ) {
			return this._crash( `Atterrissage trop dur (${Math.round( impact / 0.3048 * 60 )} ft/min)` );
		}
		const touching = contacts >= 2 && this.groundLoad > 0.03;
		if ( touching ) {
			this._contact = 0;
			if ( ! this.onGround ) {
				this.onGround = true;
				this._airborneTime = 0;
				this.dispatchEvent( { type: 'touchdown', impact } );
			}
		} else if ( this.onGround ) {
			// Envol : plus aucun appui depuis 0,2 s (pas sur un simple rebond)
			this._contact += dt;
			if ( this._contact > 0.2 ) {
				this.onGround = false;
				this._contact = 0;
				this._heading = this._currentHeading();
				this.dispatchEvent( { type: 'liftoff' } );
			}
		}
		if ( this.onGround ) {
			// Vitesse de roulage (instruments) : vitesse sur le sol
			this.airspeed = Math.hypot( this.velocity.x, this.velocity.z );
		}
	}

	// Dangers propres à l'hélicoptère : pales ou queue dans le sol, renversement, mast bumping, survitesse
	_checkHazards( dt ) {
		const A = this.aircraft;
		const object = this.object;
		const q = object.quaternion;
		_up.set( 0, 1, 0 ).applyQuaternion( q );
		// Poutre coupée par les pales (US-153) : l'appareil tombe sans commande de lacet ; vol continué (lacet, roulis, sur le
		// dos s'il le faut) jusqu'au sol, crash au premier contact : patins (_contactForces), pales, moyeu ou cabine
		if ( this.tailboomCut ) {
			if ( this._bodyNearGround( q ) ) return this._crash( R44_TAILBOOM_CRASH );
			return;
		}
		// Sur le dos, ou trop penché sur les patins
		if ( _up.y < 0 ) return this._crash( 'Hélicoptère sur le dos' );
		// Renversement (dynamic rollover ; lot 14, E5) : en appui sur les patins, centre de gravité sorti du polygone d'appui
		// vu de dessus (au-delà du patin d'appui : le poids ne ramène plus l'appareil ; SN-9, HFH p. 11-11, relus). Avant :
		// inclinaison fixe de 32° (non sourcée)
		if ( this.groundLoad > 0.05 && this._overSkid() ) return this._crash( 'Renversement sur un patin (dynamic rollover)' );
		// Pales du rotor (tournant) qui touchent le sol : bouts de pale dans le plan du disque (devant, derrière, à gauche, à
		// droite du moyeu, et le point le plus bas), sous le plan du moyeu de bladeDroop
		_hub.copy( A.hub ).applyQuaternion( q ).add( object.position );
		if ( this.rotorSpeed > 5 ) {
			_right.set( 1, 0, 0 ).applyQuaternion( q );
			_forward.set( 0, 0, - 1 ).applyQuaternion( q );
			for ( let k = 0; k < 5; k ++ ) {
				if ( k < 4 ) _w.copy( k < 2 ? _right : _forward ).multiplyScalar( k % 2 ? - 1 : 1 );
				else _w.copy( _down );
				_w.addScaledVector( this.disc, - _w.dot( this.disc ) );
				if ( _w.lengthSq() < 1e-8 ) continue;
				_point.copy( _hub ).addScaledVector( _w.normalize(), A.radius ).addScaledVector( this.disc, - A.bladeDroop );
				if ( _point.y < this.groundHeight( _point.x, _point.z ) + 0.1 ) return this._crash( 'Les pales du rotor ont touché le sol' );
			}
		}
		// Queue (sabot, rotor anticouple) dans le sol
		_point.copy( A.tailSkid ).applyQuaternion( q ).add( object.position );
		const tailDepth = this.groundHeight( _point.x, _point.z ) - _point.y;
		if ( tailDepth > 0.25 ) return this._crash( 'Le rotor anticouple a touché le sol' );
		// Mast bumping (lot 14, E5 ; HFH p. 11-13, SN-11, relus) : rotor déchargé en vol (facteur de charge sous
		// unloadedLoad), le disque s'écarte du mât au-delà de la butée du balancier (mastBump, posé dans _physics). En faible
		// G, la traction ne retient plus le fuselage : il roule sous la poussée de l'anticouple pendant que le disque suit le
		// cyclique ; un cyclique latéral franc contre ce roulis écarte le disque du mât de plus que le cyclique lui-même.
		// Le mât casse après mastBreakRevs tours de contact (D41 : coups sentis et entendus avant). Avant E5 : règle sans
		// géométrie (moins de 0,25 g pendant 0,6 s et roulis de plus de 0,6 rad/s), jamais atteinte
		if ( this.rotorSpeed > 5 && this.mastStrikes >= A.mastBreakRevs ) {
			return this._crash( 'Mast bumping : le moyeu a heurté le mât jusqu\'à le rompre (rotor déchargé, faible facteur de charge)' );
		}
		// (relevé : secondes passées sous 0,25 g en vol)
		if ( ! this.onGround && this.loadFactor < 0.25 && this.rotorSpeed > 5 ) this.lowG += dt;
		else this.lowG = 0;
		// Plus de rotor en vol (régime effondré) : l'appareil tombe ; au sol, les pales s'arrêtent seules
	}

	// Centre de gravité hors du polygone d'appui des patins, vu de dessus (le long de la verticale : le poids ne ramène plus
	// l'appareil sur ses patins). Polygone : quatre bouts des patins (skids, ordre SUPPORT_ORDER), convexe
	_overSkid() {
		const A = this.aircraft, object = this.object, q = object.quaternion;
		_cg.copy( this.cg ).applyQuaternion( q ).add( object.position );
		for ( let i = 0; i < 4; i ++ ) _support[ i ].copy( A.skids[ SUPPORT_ORDER[ i ] ] ).applyQuaternion( q ).add( object.position );
		let sign = 0;
		for ( let i = 0; i < 4; i ++ ) {
			const a = _support[ i ], b = _support[ ( i + 1 ) % 4 ];
			const cross = ( b.x - a.x ) * ( _cg.z - a.z ) - ( b.z - a.z ) * ( _cg.x - a.x );
			if ( cross === 0 ) continue;
			if ( sign === 0 ) sign = Math.sign( cross );
			else if ( Math.sign( cross ) !== sign ) return true;
		}
		return false;
	}

	// Pales dans la poutre (US-153) : poutre coupée (rotor anticouple, dérive et stabilisateur perdus : _physics), coup des
	// pales : le rotor perd boomStrikeLoss de son régime, son moment cinétique passe au fuselage (lacet, nez à gauche).
	// Événement 'tailboom' { rotor } (régime en %, au contact) : son, image, carnet de vols
	_cutTailboom() {
		const A = this.aircraft;
		this.tailboomCut = true;
		this.boomRevs = 0;
		const rotor = this.rotorPercent;
		const loss = this.rotorSpeed * A.boomStrikeLoss;
		this.rotorSpeed -= loss;
		this._omega.y += A.rotorInertia * loss / this.inertia.y;
		this.dispatchEvent( { type: 'tailboom', rotor } );
	}

	// Poutre coupée (US-153) : pales, moyeu ou centre de gravité au sol (les patins : _contactForces)
	_bodyNearGround( q ) {
		const A = this.aircraft, object = this.object;
		_hub.copy( A.hub ).applyQuaternion( q ).add( object.position );
		if ( _hub.y < this.groundHeight( _hub.x, _hub.z ) + 0.3 ) return true;
		_cg.copy( this.cg ).applyQuaternion( q ).add( object.position );
		if ( _cg.y < this.groundHeight( _cg.x, _cg.z ) + 0.5 ) return true;
		// (bout de pale le plus bas du disque, rotor tournant)
		if ( this.rotorSpeed <= 5 ) return false;
		_w.copy( _down ).addScaledVector( this.disc, - _down.dot( this.disc ) );
		if ( _w.lengthSq() < 1e-8 ) return false;
		_point.copy( _hub ).addScaledVector( _w.normalize(), A.radius );
		return _point.y < this.groundHeight( _point.x, _point.z ) + 0.1;
	}

	_crash( reason ) {
		this._omega.set( 0, 0, 0 );
		// (poutre coupée : l'accident vient des pales dans la poutre, quoi que l'appareil touche ensuite ; US-153)
		super._crash( this.tailboomCut ? R44_TAILBOOM_CRASH : reason );
	}
}

// Raison du crash après le contact des pales avec la poutre (US-153, décision de Milan du 19/12/2026)
const R44_TAILBOOM_CRASH = 'Les pales ont sectionné la poutre de queue (rotor décroché à bas régime)';

export { HeliModel, R44_HELI, R44_TAILBOOM_CRASH };
