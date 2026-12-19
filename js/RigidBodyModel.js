import { MathUtils, Quaternion, Vector3 } from 'three';
import { FlightModel } from './FlightModel.js';
import { CESSNA_172 } from './Cessna172.js';
import { C172P_AERO } from './data/C172pAero.js';
import { isa, RHO0 } from './Atmosphere.js';

// Modèle de vol « réaliste » du Cessna 172P : corps rigide à 6 degrés de liberté, par forces ET moments.
// - Mêmes commandes, mêmes événements ('liftoff', 'touchdown', 'crash'), mêmes aides, mêmes dégâts, volets, trim, centrage,
//   vent et turbulence que FlightModel (le modèle « simplifié », dont il hérite) : le reste du jeu ne voit pas la différence.
// - Forces : portance, traînée et poussée de FlightModel (polaire et hélice validées contre le manuel de vol, voir
//   tests/perf-c172.test.js), étendues au-delà du décrochage ; force latérale ; poids ; efforts des trois roues.
// - Moments : dérivées de stabilité (données : js/data/C172pAero.js) ; profondeur, ailerons, direction et trim sont des
//   braquages de gouvernes qui créent des moments, plus aucune vitesse de rotation imposée ; effets moteur (couple,
//   souffle hélicoïdal, facteur P, effet gyroscopique) en moments ; tables de décrochage et de vrille (autorotation).
// - Rotation : équations d'Euler avec le tenseur d'inertie, attitude en quaternion, pas fixe de 1/120 s.
// - Train : trois jambes ressort-amortisseur (roulette de nez orientable au palonnier, roues principales freinées
//   séparément : controls.brakeLeft / brakeRight, sinon controls.brake), frottement de roulement, adhérence latérale. Il
//   n'y a pas de « mode sol » : les efforts des roues s'annulent quand elles quittent le sol. onGround, 'liftoff' et
//   'touchdown' se déduisent du contact des roues.
// Repère avion (celui de three.js) : x à droite, y en haut, z vers l'arrière. Vitesse angulaire (_angularVelocity) :
// x tangage (+ = cabrer), y lacet (+ = nez à gauche), z roulis (+ = vers la gauche), comme FlightModel.

const GRAVITY = 9.81;
const STEP = 1 / 120;
const LIFTOFF_TIME = 0.3;          // s sans aucune roue au sol (et roues à plus de LIFTOFF_HEIGHT) : envol
const LIFTOFF_HEIGHT = 0.1;        // m
const AID_LIFTOFF_TIME = 6;        // s : durée des aides « envol en douceur » et « correction de dérive » après l'envol
const AID_CROSSWIND = [ 2, 3 ];     // aide « correction de dérive » : direction par radian de dérapage, et par rad/s de lacet (amortisseur)
const AID_RUDDER = 1;              // aide « palonnier automatique » : direction par unité d'ailerons (Cnδa / Cnδr ~ 0,8, plus le lacet dû au roulis)
const MAX_RATE = 8;                // rad/s : borne de sécurité des vitesses de rotation (vrille comprise)

// Décrochage (26/11/2026). Sources : POH 172P (édition 1980 lue par l'OCR de ManualsLib ; scan D1251-13 non relu)
// p. 4-17 « The stall characteristics are conventional and aural warning
// is provided by a stall warning horn which sounds between 5 and 10 knots above the stall in all configurations » ; fig.
// 5-3 note 1 « Altitude loss during a stall recovery may be as much as 230 feet » ; FAA Airplane Flying Handbook
// FAA-H-8083-3C ch. 5 (AFH) : p. 5-12 « an uncommanded nose down pitch », p. 5-14 l'emplanture décroche d'abord (vrillage),
// p. 5-15 indices plus faibles moteur réduit, p. 5-18 décrochage secondaire, p. 5-19 aile qui tombe en vol décoordonné ;
// 14 CFR 23.201(d) (texte ancien) : roulis et lacet tenus à 15° au plus aux commandes ; JSBSim c172p (forme du sommet de
// CLwbh, hystérésis). Aucune source chiffrée trouvée pour le buffet, l'abattée en degrés ou l'hystérésis de l'avion
// complet : ces valeurs sont des choix du jeu, marqués « non relu ».
const STALL = {
	// Sommet de la courbe de portance arrondi (forme de CLwbh du c172p : 1,44 à 0,26 rad, 1,47 à 0,28, 1,43 à 0,30) : la
	// pente passe de clAlpha à 0 sur 1,5°, CLmax 0,2° au-dessus de l'incidence de décrochage du modèle simplifié, 3 % plus
	// bas que sa pointe (vitesses de décrochage du POH toujours dans leur tolérance, tests/perf-c172.test.js)
	round: MathUtils.degToRad( 1.5 ),
	peakShift: MathUtils.degToRad( 0.2 ),
	attachedSlope: - 2,            // au-delà du sommet, aile encore attachée : CL qui baisse (c172p : 1,47 -> 1,43 en 0,02 rad)
	// Aile décollée : portance ramenée à stallLift (80 %) du CLmax, puis -1 par radian (avant : -2,5, chute plus brutale ;
	// le c172p garde ~0,9 entre 0,26 et 0,30 rad) ; non relu
	separatedSlope: - 1,
	// Écoulement de chaque demi-aile (incidence locale) : décollement de 0 à 100 % de 1° sous le CLmax à 0,5° au-dessus ;
	// recollement complet seulement 3,5° sous le CLmax (commence 2° sous). Hystérésis ~3° à mi-course, entre la soufflerie
	// (NACA 0021 à Re 5,9×10⁶ : 1,75°, Brunner et al., Exp. Fluids 62:178, 2021, §5.5) et le c172p (17° -> 8,6° :
	// 8,4°) ; valeur non relue pour le 172
	separate: [ MathUtils.degToRad( - 1 ), MathUtils.degToRad( 0.5 ) ],
	reattach: [ MathUtils.degToRad( - 3.5 ), MathUtils.degToRad( - 2 ) ],
	separateTime: 0.15,            // s : établissement du décollement (non relu)
	reattachTime: 0.3,             // s : recollement, plus lent (non relu)
	// Alarme : CL au-delà de CLmax / 1,315, soit 1,15 fois la vitesse de décrochage de la configuration. Mesuré à 1 kt/s
	// (tests/decrochage-realiste.test.js) : 7,3 à 8,6 kt avant le décrochage moteur réduit, 5,8 à 9,4 kt avec puissance,
	// volets 0 à 30°, dans la plage du POH p. 4-17 ; la palette du vrai avion suit l'incidence locale, le seuil dépend
	// donc des volets. (Avant : 4° sous le décrochage, 4,2 kt seulement volets 30°)
	warnLift: 1.315,
	// Buffet (vibrations avant le décrochage, AFH p. 5-12) : de 0, 3° sous le CLmax, à 1 au CLmax et aile décollée ;
	// moins fort moteur réduit (AFH p. 5-15 : sens seul ; valeurs non sourcées)
	buffetStart: MathUtils.degToRad( 3 ),
	buffetIdle: 0.6,
	// Abattée : moment piqueur de l'aile décollée (moins de déflexion sur l'empennage, centre de poussée qui recule),
	// × part décollée. Sans lui, la profondeur à fond (28°, sans limite d'effort à cette vitesse) emmenait l'incidence
	// à 36°, nez à +27°, puis le nez tombait de 47° à la sortie. Ordre de grandeur estimé (non relu) ; s'efface quand
	// l'avion lace vite (r de 0,3 à 1 rad/s : vrille, gouvernée par les tables du c172p)
	breakMoment: 0.25,
	breakFade: [ 0.3, 1 ],
	autorotation: 1,
	clrStall: false,
	strips: 6,
	washout: MathUtils.degToRad( 3 ),
	elliptic: true,
	aileronSpan: [ 0.45, 0.95 ],
	yawFade: 1,
	stripBeta: true,
	stripYaw: 0.15,
	// (Pas de roulis propre aux demi-ailes inégalement décollées : essayé le 26/11/2026, il amplifiait la moindre vitesse de
	// roulis au décrochage moteur réduit, ailerons au neutre : 10°/s à la rupture -> 84° d'inclinaison en 3,5 s, contre
	// 8° avant. Le roulis de l'aile décrochée vient des tables c172p, ClbStall et ClrStall, comme dans JSBSim ;
	// tests/decrochage-realiste.test.js, « petite vitesse de roulis à la rupture »)
};

const _right = new Vector3();
const _up = new Vector3();
const _forward = new Vector3();
const _air = new Vector3();
const _liftDir = new Vector3();
const _force = new Vector3();
const _moment = new Vector3();
const _tmp = new Vector3();
const _tmp2 = new Vector3();
const _point = new Vector3();
const _arm = new Vector3();
const _pointVelocity = new Vector3();
const _omegaWorld = new Vector3();
const _normal = new Vector3();
const _wheelForward = new Vector3();
const _wheelSide = new Vector3();
const _wheelForce = new Vector3();
const _inverse = new Quaternion();
const _dq = new Quaternion();
const _h = new Vector3();

// y(x) par morceaux sur une table [[x, y], ...] croissante, bornée aux extrémités
function lerpTable( table, x ) {
	if ( x <= table[ 0 ][ 0 ] ) return table[ 0 ][ 1 ];
	for ( let i = 1; i < table.length; i ++ ) {
		if ( x <= table[ i ][ 0 ] ) {
			const [ x0, y0 ] = table[ i - 1 ], [ x1, y1 ] = table[ i ];
			return y0 + ( y1 - y0 ) * ( x - x0 ) / ( x1 - x0 );
		}
	}
	return table[ table.length - 1 ][ 1 ];
}
// Table à deux entrées : lignes [[x, [valeurs pour chaque colonne]], ...], colonnes croissantes
function lerpTable2( columns, rows, x, column ) {
	const at = ( values ) => lerpTable( columns.map( ( c, i ) => [ c, values[ i ] ] ), column );
	return lerpTable( rows.map( ( [ rx, values ] ) => [ rx, at( values ) ] ), x );
}

class RigidBodyModel extends FlightModel {

	constructor( object, aircraft = CESSNA_172, data = C172P_AERO ) {
		super( object, aircraft );
		this.realistic = true;
		this.data = data;
		// Gouvernes (rad) : profondeur (+ = piqueur), ailerons (+ = roulis à droite), direction (+ = nez à gauche)
		this.surfaces = { elevator: 0, aileron: 0, rudder: 0 };
		this.wheels = data.gear.map( ( g ) => ( { ...g, load: 0, contact: false, compression: 0 } ) );
		this._airborneTime = 0;
		this._alphaPrev = null;
		this._alphaDot = 0;
		this._sinceLiftoff = Infinity;    // s depuis l'envol (aides)
		this._impact = 0;                 // vitesse d'arrivée au sol pendant le contact en cours (m/s)
		this.pitchAttitude = 0;           // assiette (rad), inclinaison (rad, + = à gauche)
		this.bankAngle = 0;
		// Décrochage : part décollée de chaque demi-aile [gauche, droite] (0 attachée -> 1 décrochée), vibrations (buffet,
		// 0 -> 1 : son et tremblement en cabine), avertisseur
		this.separation = [ 0, 0 ];
		this.buffet = 0;
		this.stallWarning = false;
		this._calibrateTrim();
	}

	// Incidence du CLmax (rad) : sommet arrondi, 0,2° au-dessus de celle du modèle simplifié (voir STALL) ; flaps : braquage
	// (0 -> 1), par défaut celui de l'avion (volets dissymétriques : celui d'une demi-aile)
	stallAlpha( flaps = this.flaps ) {
		return super.stallAlpha( flaps ) + STALL.peakShift;
	}

	// Avertisseur (POH p. 4-17) : incidence où CL = CLmax / warnLift (partie droite de la courbe), plus faible volets sortis
	warningAlpha( flaps = this.flaps ) {
		const A = this.aircraft;
		const base = A.cl0 + A.flapLift * flaps;
		return ( this._attachedLift( this.stallAlpha( flaps ), flaps ) / STALL.warnLift - base ) / A.clAlpha;
	}

	// Incidence de l'avertisseur. Volets dissymétriques : même règle que sans panne pour l'avion entier, CL de l'avion
	// au-delà de son CLmax / warnLift (1,15 fois la vitesse de décrochage de la configuration), le CLmax étant celui que
	// l'avion atteint quand sa première demi-aile décroche (volet le plus sorti). (Une règle par demi-aile, CL de la
	// demi-aile au volet sorti au-delà de son propre CLmax / warnLift, faisait sonner l'avertisseur dès 70 KIAS avec un
	// seul volet à 30°, ~20 kt avant le décrochage ; la prise d'air du vrai 172 est au bord d'attaque d'une seule aile :
	// côté et effet des volets sur elle non relus, pas retenus.) Sans panne : warningAlpha()
	_firstWarningAlpha() {
		const sides = this._flapSides();
		if ( ! sides ) return this.warningAlpha();
		const A = this.aircraft, first = this._firstStallAlpha();
		const peak = ( this._attachedLift( first, sides[ 0 ] ) + this._attachedLift( first, sides[ 1 ] ) ) / 2;
		return ( peak / STALL.warnLift - ( A.cl0 + A.flapLift * this.flaps ) ) / A.clAlpha;
	}

	nearStall() {
		return ! this.onGround && ! this.crashed && this.stallWarning;
	}

	// Avertisseur et buffet : incidence de l'avion (avertisseur), plus forte incidence locale des demi-ailes (buffet), part
	// décollée la plus forte (0 -> 1), puissance (0 -> 1). À chaque pas de la physique, et au rejeu du carnet de vols
	// (simulator.js, applySample : incidence et décrochage enregistrés, le modèle ne calcule pas)
	stallCues( alpha, alphaLocal = alpha, separated = this.stalled ? 1 : 0, power = 0 ) {
		const stallAlpha = this.stallAlpha();
		// Avertisseur : de l'incidence de warningAlpha jusqu'au recollement (23.207(c) : « must continue until the stall
		// occurs » ; DOT/FAA/TC-21/12 : jusqu'au retour sous l'incidence de début de l'alarme)
		this.stallWarning = ! this.onGround && ( alpha > this._firstWarningAlpha() || separated > 0.05 );
		// Buffet : monte de buffetStart sous le CLmax jusqu'au CLmax, reste aile décollée ; plus fort avec la puissance
		const level = Math.max( MathUtils.smoothstep( alphaLocal, stallAlpha - STALL.buffetStart, stallAlpha ), separated );
		this.buffet = this.onGround ? 0 : level * ( STALL.buffetIdle + ( 1 - STALL.buffetIdle ) * power );
	}

	// Portance de l'aile attachée : droite, sommet arrondi sur STALL.round (pente de clAlpha à 0), puis légère baisse ;
	// flaps : braquage (par défaut celui de l'avion ; volets dissymétriques : celui d'une demi-aile)
	_attachedLift( alpha, flaps = this.flaps ) {
		const A = this.aircraft;
		const base = A.cl0 + A.flapLift * flaps;
		const peakAlpha = this.stallAlpha( flaps ), start = peakAlpha - STALL.round;
		if ( alpha <= start ) return Math.max( - 1, base + A.clAlpha * alpha );
		const x = Math.min( alpha, peakAlpha ) - start;
		const top = base + A.clAlpha * ( start + x - x * x / ( 2 * STALL.round ) );
		return alpha <= peakAlpha ? top : top + STALL.attachedSlope * ( alpha - peakAlpha );
	}

	// Coefficient de portance selon l'incidence et la part décollée (0 -> 1 ; true : décrochée) : mélange de la branche
	// attachée et de la branche décrochée (portance ramenée à stallLift du maximum, puis qui baisse : celle du modèle
	// simplifié). La branche décrochée est sous la branche attachée à toute incidence : c'est l'hystérésis. flaps : braquage
	// (par défaut celui de l'avion ; volets dissymétriques : celui d'une demi-aile, portance des volets moitié par demi-aile)
	_liftCoefficient( alpha, stalled = false, flaps = this.flaps ) {
		const A = this.aircraft;
		const attached = this._attachedLift( alpha, flaps );
		const share = stalled === true ? 1 : ( stalled || 0 );
		if ( share <= 0 ) return attached;
		const peakAlpha = this.stallAlpha( flaps ), peak = this._attachedLift( peakAlpha, flaps );
		const separated = Math.min( attached, Math.max( peak * 0.45, peak * A.stallLift + STALL.separatedSlope * Math.max( 0, alpha - peakAlpha ) ) );
		return attached + ( separated - attached ) * share;
	}

	// Part décollée d'une demi-aile au pas suivant : opérateur à hystérésis (bornée entre ce qu'impose le décollement à
	// cette incidence et ce que permet le recollement ; entre les deux, elle ne change pas), puis établissement en
	// separateTime / reattachTime. Au pas fixe de la physique : même résultat à toute cadence d'images
	_separationStep( share, alpha, peakAlpha, dt ) {
		const low = MathUtils.smoothstep( alpha, peakAlpha + STALL.separate[ 0 ], peakAlpha + STALL.separate[ 1 ] );
		const high = MathUtils.smoothstep( alpha, peakAlpha + STALL.reattach[ 0 ], peakAlpha + STALL.reattach[ 1 ] );
		const target = MathUtils.clamp( share, low, high );
		const time = target > share ? STALL.separateTime : STALL.reattachTime;
		const next = share + ( target - share ) * Math.min( 1, dt / time );
		return next < 1e-4 ? 0 : next;   // (recollée : exactement 0, buffet nul en vol normal)
	}

	// Roulis de l aile décrochée, bande par bande (théorie des bandes) : chaque demi-aile en STALL.strips bandes, chacune à
	// son incidence locale (roulis, lacet, vrillage) et à sa pression dynamique locale, sur la courbe de portance sans
	// hystérésis ; moment de l écart de portance à la droite de portance (celle que supposent Clp et Clr), réduit pour que la
	// même somme, portance linéaire, redonne exactement Clp. Nul aile attachée
	_stripRoll( u, w, p, r, da, beta, sides, attached = 1 ) {
		const A = this.aircraft, D = this.data, b = D.span, n = STALL.strips;
		const key = `${n} ${STALL.washout} ${STALL.elliptic} ${STALL.aileronSpan}`;
		if ( this._strips?.key !== key ) {
			const y = [], e = [], twist = [], aileron = [];
			let sum = 0, mean = 0, second = 0, first = 0, lever = 0, total = 0;
			for ( let j = 0; j < n; j ++ ) {
				const eta = ( j + 0.5 ) / n;
				y.push( eta * b / 2 );
				e.push( STALL.elliptic ? Math.sqrt( 1 - eta * eta ) : 1 );
				twist.push( STALL.washout * ( 0.5 - eta ) );
				aileron.push( eta >= STALL.aileronSpan[ 0 ] && eta <= STALL.aileronSpan[ 1 ] ? 1 : 0 );
				sum += e[ j ]; mean += e[ j ] * twist[ j ]; second += e[ j ] * y[ j ] * y[ j ]; first += aileron[ j ] * e[ j ] * y[ j ]; lever += e[ j ] * y[ j ]; total += e[ j ];
			}
			for ( let j = 0; j < n; j ++ ) twist[ j ] -= mean / sum;
			const gain = - D.Clp * b / ( 4 * A.clAlpha * second );
			this._strips = { key, y, e, twist, aileron, gain, aileronLift: D.Clda / ( 2 * gain * first ), slip: - D.Clb / ( 2 * gain * A.clAlpha * lever ), dragArm: 1 / ( 2 * b * total ) };
		}
		const { y, e, twist, aileron, gain, aileronLift, slip, dragArm } = this._strips;
		const normal2 = Math.max( u * u + w * w, 1 );
		let moment = 0, yaw = 0;
		for ( let side = 0; side < 2; side ++ ) {
			const sign = side === 0 ? - 1 : 1;   // gauche : -1
			const flaps = sides ? sides[ side ] : this.flaps;
			const peak = this.stallAlpha( flaps ), base = A.cl0 + A.flapLift * flaps;
			for ( let j = 0; j < n; j ++ ) {
				const uj = u - sign * r * y[ j ], wj = w + sign * p * y[ j ];
				if ( uj <= 1 ) continue;
				const a = Math.atan2( wj, uj ) + twist[ j ] + sign * slip * beta;
				const share = MathUtils.smoothstep( a, peak + STALL.separate[ 0 ], peak + STALL.separate[ 1 ] );
				let cl = this._liftCoefficient( a, share, flaps );
				if ( share > 0 ) yaw += sign * share * lerpTable( D.CDpost, Math.min( Math.abs( a ), Math.PI - Math.abs( a ) ) ) * e[ j ] * y[ j ] * ( uj * uj + wj * wj ) / normal2;
				// Aileron (bandes de l'aileron) : portance en plus ou en moins, efficacité selon le décollement de la bande
				// (table ClDaStall du c172p à l'incidence locale)
				if ( aileron[ j ] ) {
					const aJ = a + D.stallJ - peak;
					const k = lerpTable( D.ClDaStall.map( ( [ x, free, stalled ] ) => [ x, free + ( stalled - free ) * share ] ), aJ );
					cl -= sign * aileronLift * da * k;
				}
				moment -= sign * cl * e[ j ] * y[ j ] * ( uj * uj + wj * wj ) / normal2;
				// (moins la part du lacet sur l'aile attachée, déjà dans Clr)
				const a0 = Math.atan2( w, uj ) + twist[ j ];
				moment += attached * sign * Math.max( - 1, base + A.clAlpha * a0 ) * e[ j ] * y[ j ] * ( uj * uj + w * w ) / normal2;
			}
		}
		this._stripYaw = STALL.stripYaw * yaw * dragArm;
		return gain * moment;
	}

	_resetStall() {
		this.stalled = false;
		this._stallBreak = 0;
		this.separation[ 0 ] = this.separation[ 1 ] = 0;
		this.buffet = 0;
		this.stallWarning = false;
	}

	// Trim : braquage de profondeur équivalent au tab, réglé pour que, manche lâché, l'avion tienne les mêmes vitesses que
	// le modèle simplifié (tab à 0 : ~110 kt ; repère décollage : ~86 kt), et coefficient de moment à incidence nulle Cm0
	// qui équilibre l'avion profondeur au neutre. (Réglage du jeu, pas une donnée du manuel)
	_calibrateTrim() {
		const A = this.aircraft, D = this.data;
		const KT = 0.514444;
		const lift = ( v ) => this.mass * GRAVITY / ( 0.5 * RHO0 * v * v * A.wingArea );
		const alpha = ( cl ) => ( cl - A.cl0 ) / A.clAlpha;
		this.cm0 = - D.Cma * alpha( lift( 110 * KT ) );
		const need = lift( 86 * KT );
		const de = - ( this.cm0 + D.Cma * ( need - A.cl0 ) / A.clAlpha ) / ( D.Cmde - D.Cma * D.CLde / A.clAlpha );
		this.trimElevatorPerTab = - de / A.takeoffTrim;   // rad de profondeur par rad de tab (+ : tab à cabrer, profondeur vers le haut)
	}

	_trimElevator() {
		return - this.trim * this.trimElevatorPerTab;
	}

	// Vitesse (m/s) tenue manche lâché, en palier, avec le trim, les volets et le centrage actuels : moment de tangage nul
	trimSpeed() {
		const A = this.aircraft, D = this.data;
		const rho = this.airDensity(), de = this._trimElevator();
		const flapsDeg = this.flaps * A.flapLevels[ A.flapLevels.length - 1 ];
		const residual = ( v ) => {
			const cl = this.mass * GRAVITY / ( 0.5 * rho * v * v * A.wingArea ) - D.CLde * de;
			const alpha = ( cl - A.cl0 - A.flapLift * this.flaps ) / A.clAlpha;
			return this.cm0 + D.Cma * alpha + D.Cmde * de + lerpTable( D.Cmdf, flapsDeg ) + cl * this.cgOffset / D.chord;
		};
		let low = 15, high = 120;
		if ( residual( low ) > 0 ) return low;
		if ( residual( high ) < 0 ) return high;
		for ( let i = 0; i < 40; i ++ ) {
			const mid = ( low + high ) / 2;
			if ( residual( mid ) < 0 ) low = mid; else high = mid;
		}
		return ( low + high ) / 2;
	}

	// Incidence tenue manche lâché (rotation automatique, instruments) : celle du vol en palier à la vitesse du trim
	trimAlpha() {
		const A = this.aircraft, v = this.trimSpeed();
		const cl = this.mass * GRAVITY / ( 0.5 * this.airDensity() * v * v * A.wingArea );
		return ( cl - A.cl0 - A.flapLift * this.flaps ) / A.clAlpha;
	}

	restart( onGround ) {
		super.restart( onGround );
		this._angularVelocity.set( 0, 0, 0 );
		this._alphaPrev = null;
		this._alphaDot = 0;
		this._airborneTime = onGround ? 0 : LIFTOFF_TIME;
		this._sinceLiftoff = onGround ? Infinity : 0;   // départ en vol : comme après un envol (aides)
		this._impact = 0;
		for ( const w of this.wheels ) Object.assign( w, { load: 0, contact: false, compression: 0 } );
		this._resetStall();
	}

	placeOnGround() {
		super.placeOnGround();
		this._resetStall();
		this._angularVelocity.set( 0, 0, 0 );
		this._airborneTime = 0;
		this._sinceLiftoff = Infinity;
	}

	step( delta ) {
		if ( this.crashed ) return;
		const A = this.aircraft;
		this._moveFlaps( delta );
		if ( A.gearTime ) {
			this.gearPosition = MathUtils.clamp( this.gearPosition + ( this.gearDown ? 1 : - 1 ) * delta / A.gearTime, 0, 1 );
			this.speedbrake = MathUtils.clamp( this.speedbrake + ( this.speedbrakeOut ? 1 : - 1 ) * delta / A.speedbrakeTime, 0, 1 );
		}
		this._updateGusts( delta );
		const steps = Math.ceil( delta / STEP - 1e-9 );
		for ( let i = 0; i < steps && ! this.crashed; i ++ ) this._physics( delta / steps );
		if ( ! this.crashed ) this._checkObstacles();
	}

	// --- Commandes et aides (petites boucles de commande au-dessus du modèle) ---

	_commands( alpha, q, beta, r, qbar ) {
		const A = this.aircraft, D = this.data, c = this.controls, damage = this.damage.control;
		let pitch = c.pitch, yaw = c.yaw, roll = c.roll;
		const handsOff = Math.abs( c.pitch ) < 0.05;
		// Rotation automatique : au sol, manche au neutre, au-delà de la vitesse de rotation, le nez monte à l'assiette du trim
		if ( this.assists.rotation && this.onGround && handsOff && this.indicatedSpeed > this.rotateSpeed ) {
			const target = MathUtils.clamp( this.trimAlpha(), 0, A.maxGroundPitch );
			pitch = MathUtils.clamp( 3 * ( target - this.pitchAttitude ) - 1.5 * q, 0, 0.8 );
		}
		// Envol en douceur : manche lâché après l'envol, un amortisseur de tangage rend le nez progressivement
		if ( this.assists.smoothLiftoff && handsOff && this._sinceLiftoff < AID_LIFTOFF_TIME ) {
			pitch += - 1.2 * q * ( 1 - this._sinceLiftoff / AID_LIFTOFF_TIME );
		}
		// Protection décrochage : le manche tiré ne peut pas amener l'incidence au-delà de la limite
		if ( this.assists.stallProtection && ! this.onGround && pitch > 0 ) {
			const limit = this.stallAlpha() + A.elevatorLimitProtected;
			pitch = Math.min( pitch, MathUtils.clamp( 0.15 + 8 * ( limit - alpha ) - 0.6 * q, - 1, 1 ) );
		}
		// Correction de dérive : après l'envol, la direction annule le dérapage : le nez se met face au vent et la
		// trajectoire reste dans l'axe ; manche lâché en roulis, les ailerons gardent les ailes à plat (le vent de travers
		// incline l'avion à l'envol, et le virage qui suit ramenait le nez sous le vent)
		if ( this.assists.crosswindCorrection && ! this.onGround && this._sinceLiftoff < AID_LIFTOFF_TIME * 2 ) {
			const [ kBeta, kRate ] = this._aidGains ?? AID_CROSSWIND;
			yaw = MathUtils.clamp( yaw - kBeta * beta + kRate * r, - 1, 1 );
			if ( Math.abs( c.roll ) < 0.05 ) roll = MathUtils.clamp( roll - 2 * this.bankAngle - 0.6 * this._angularVelocity.z, - 1, 1 );
		}
		// Palonnier automatique : en vol, pieds lâchés (clavier, tactile, manche sans palonnier), la direction suit les
		// ailerons comme le pied d'un pilote qui coordonne : le lacet inverse des ailerons (Cnδa) est compensé. Sans elle, au
		// clavier, une touche d'ailerons tenue 0,5 s à 100 kt donnait 15° de dérapage et un roulis hollandais qui faisait
		// osciller l'inclinaison de 14° crête à crête après le relâchement (mesures du 25/11/2026)
		if ( this.assists.autoRudder && ! this.onGround && Math.abs( c.yaw ) < 0.05 ) {
			yaw = MathUtils.clamp( yaw + AID_RUDDER * roll, - 1, 1 );
		}
		// Commandes en effort (commandes non assistées) : au-delà d'une pression dynamique, un même effort au manche braque de
		// moins en moins la gouverne (le moment de charnière croît comme q) ; gains du fichier c172p (option « stick force
		// per g ») : profondeur 15 psf / q dans les deux sens, ailerons et direction 30 psf / q. (Du 22 au 25/11/2026, la
		// profondeur à piquer braquait à fond à toute vitesse : une touche tenue 0,5 s à 100 kt piquait le nez à 64°/s et à
		// -2,2 g, contre 23°/s et -0,2 g au modèle simplifié ; au joueur, le nez « oscillait dans tous les sens ». Avec
		// l'effort : 15°/s et +0,27 g à la douceur « Vive », tests/keyboard-feel.test.js)
		const elevatorGain = Math.min( 1, D.forceElevator / Math.max( qbar, 1 ) );
		const lateralGain = Math.min( 1, D.forceLateral / Math.max( qbar, 1 ) );
		pitch = MathUtils.clamp( pitch, - 1, 1 ) * damage * elevatorGain;
		const stick = pitch >= 0 ? - pitch * D.elevatorUp : - pitch * D.elevatorDown;
		this.surfaces.elevator = MathUtils.clamp( stick + this._trimElevator(), - D.elevatorUp, D.elevatorDown );
		this.surfaces.aileron = - MathUtils.clamp( roll, - 1, 1 ) * D.aileronMax * damage * lateralGain;
		this.surfaces.rudder = MathUtils.clamp( yaw, - 1, 1 ) * D.rudderMax * damage * ( this.onGround ? 1 : lateralGain );
		return { yaw };
	}

	// --- Un pas de calcul ---

	_physics( dt ) {
		const A = this.aircraft, D = this.data, object = this.object;
		const quaternion = object.quaternion, position = object.position;
		_right.set( 1, 0, 0 ).applyQuaternion( quaternion );
		_up.set( 0, 1, 0 ).applyQuaternion( quaternion );
		_forward.set( 0, 0, - 1 ).applyQuaternion( quaternion );
		const w = this._angularVelocity;
		this.pitchAttitude = Math.asin( MathUtils.clamp( _forward.y, - 1, 1 ) );
		this.bankAngle = Math.atan2( _right.y, _up.y );

		// Air : atmosphère, vent relatif, incidence, dérapage
		const atmosphere = isa( position.y, this.temperatureOffset );
		const rho = atmosphere.density;
		_air.copy( this.velocity ).sub( this._wind ).sub( this.wind );
		const speed = _air.length();
		const V = Math.max( speed, 0.1 );
		const u = _air.dot( _forward );
		// Incidence et dérapage pris en compte progressivement, à mesure que l'air arrive par l'avant (u de 1 à 6 m/s) :
		// au sol par vent arrière, quand l'avion rattrape le vent, l'air relatif passait de l'arrière à l'avant et
		// l'incidence sautait de ~180° en un pas : moment de tangage et dérivée de l'incidence d'un coup, l'avion « sautait »
		// après quelques mètres (22/11/2026 : jusqu'à 27°/s de tangage par 12 kt de vent arrière). En vol, u > 6 m/s : inchangé
		const flow = MathUtils.smoothstep( u, 1, 6 );
		const alpha = speed > 1 ? Math.atan2( - _air.dot( _up ), u ) * flow : 0;
		const beta = speed > 1 ? Math.asin( MathUtils.clamp( _air.dot( _right ) / V, - 1, 1 ) ) * MathUtils.smoothstep( speed, 1, 3 ) : 0;
		this.alpha = alpha;
		this.beta = beta;
		if ( this._alphaPrev !== null ) this._alphaDot += ( ( alpha - this._alphaPrev ) / dt - this._alphaDot ) * Math.min( 1, dt * 20 );
		this._alphaPrev = alpha;
		this.mach = speed / atmosphere.speedOfSound;
		// Vitesses des instruments : en vol la vitesse vraie ; au sol, l'air dans l'axe (roulage + vent de face)
		this._setIndicatedSpeeds( this.onGround ? Math.max( 0, u ) : speed );
		const groundSpeed = Math.max( 0, this.velocity.dot( _tmp.set( _forward.x, 0, _forward.z ).normalize() ) );
		this.airspeed = this.onGround ? groundSpeed : speed;

		// Moteur et hélice (Propulsion.js) : poussée dans l'axe, souffle sur l'empennage
		this._propulsion( dt, Math.max( 0, u ) );
		const thrust = this._thrust();
		const diskArea = A.propeller ? Math.PI * ( A.propeller.diameter / 2 ) ** 2 : 1;
		const uAxial = Math.max( 0, u );
		const inducedVelocity = A.propeller && thrust > 0 ? 0.5 * ( - uAxial + Math.sqrt( uAxial * uAxial + 2 * thrust / ( rho * diskArea ) ) ) : 0;
		const qbar = 0.5 * rho * V * V;
		const qbarTail = 0.5 * rho * ( uAxial + inducedVelocity ) ** 2;   // empennage dans le souffle de l'hélice
		const power = A.propeller ? MathUtils.clamp( thrust / this._staticThrust(), 0, 1 ) : 0;

		// Vitesses de rotation, conventions des dérivées : p roulis (+ à droite), q tangage, r lacet (+ nez à droite)
		const p = - w.z, q = w.x, r = - w.y;
		const b = D.span, c = D.chord, S = A.wingArea;
		const half = V > 1 ? 1 / ( 2 * V ) : 0;
		const pHat = p * b * half, qHat = q * c * half, rHat = r * b * half;
		const { yaw } = this._commands( alpha, q, beta, r, 0.5 * rho * V * V );
		const { elevator: de, aileron: da, rudder: dr } = this.surfaces;

		// Décrochage, demi-aile par demi-aile (voir STALL) : incidence locale (l'aile qui descend en roulis voit plus
		// d'incidence ; bras de levier yWing tel que la différence de portance des deux demi-ailes attachées redonne
		// l'amortissement en roulis Clp), part décollée à hystérésis. Plus d'aile qui tombe au hasard (avant le 26/11/2026 :
		// côté tiré à chaque décrochage, jusqu'à 20° d'inclinaison en vol coordonné) : une aile ne tombe que si l'avion
		// roule, dérape ou lace (tables c172p ClbStall, ClrStall ci-dessous ; AFH p. 5-19). Tables du fichier JSBSim
		// indexées sur une incidence alignée sur le CLmax (αJ)
		const stallAlpha = this.stallAlpha();
		// Volets dissymétriques (panne flapsSplit) : braquage de chaque demi-aile, sinon null (calcul d'avant le lot 11).
		// Chaque demi-aile décolle à l'incidence de son volet (le volet le plus sorti décroche le premier : flapStallAlpha)
		const sides = this._flapSides();
		const yWing = b * Math.sqrt( - D.Clp / ( 2 * A.clAlpha ) );
		// Vitesse locale de chaque demi-aile (repère avion, au bras yWing) : le roulis change sa composante normale (l'aile
		// qui descend voit plus d'incidence), le lacet sa composante vers l'avant (l'aile extérieure avance plus vite : plus
		// de pression dynamique, moins d'incidence)
		const wAxial = - _air.dot( _up );
		const uL = u + r * yWing, uR = u - r * yWing, wL = wAxial - p * yWing, wR = wAxial + p * yWing;
		const flowL = MathUtils.smoothstep( uL, 1, 6 ), flowR = MathUtils.smoothstep( uR, 1, 6 );
		const alphaL = speed > 1 ? Math.atan2( wL, uL ) * flowL : 0, alphaR = speed > 1 ? Math.atan2( wR, uR ) * flowR : 0;
		const sep = this.separation;
		if ( this.onGround ) {
			sep[ 0 ] = sep[ 1 ] = 0;
		} else {
			sep[ 0 ] = this._separationStep( sep[ 0 ], alphaL, sides ? this.stallAlpha( sides[ 0 ] ) : stallAlpha, dt );
			sep[ 1 ] = this._separationStep( sep[ 1 ], alphaR, sides ? this.stallAlpha( sides[ 1 ] ) : stallAlpha, dt );
		}
		const sepMax = Math.max( sep[ 0 ], sep[ 1 ] ), sepMean = ( sep[ 0 ] + sep[ 1 ] ) / 2;
		// Aile décrochée : une demi-aile décollée à 30 % ; elle ne l'est plus qu'une fois les deux recollées à 80 %
		if ( ! this.stalled && sepMax > 0.3 && ! this.onGround ) this.stalled = true;
		else if ( this.stalled && ( sepMax < 0.2 || this.onGround ) ) this.stalled = false;
		// (buffet, volets dissymétriques : demi-aile la plus proche de son CLmax, ramenée à l'incidence du CLmax de l'avion)
		this.stallCues( alpha, sides ? stallAlpha + Math.max( alphaL - this.stallAlpha( sides[ 0 ] ), alphaR - this.stallAlpha( sides[ 1 ] ) )
			: Math.max( alphaL, alphaR ), sepMax, power );
		const alphaJ = alpha + D.stallJ - stallAlpha;
		const alphaDeg = MathUtils.radToDeg( alpha + D.stallJ - this.aircraft.alphaStall );

		// Effet de sol (formule de FlightModel)
		const wingHeight = Math.max( 0, position.y - this.groundHeight( position.x, position.z ) - this.minAltitude ) + A.wingHeight;
		const kGround = ( 16 * wingHeight / A.wingspan ) ** 2;
		const groundEffect = kGround / ( 1 + kGround );
		this.groundEffect = 1 - groundEffect;

		// Portance et traînée de l'aile : polaire de FlightModel, puis tables de l'aile décrochée aux grandes incidences
		// (chaque demi-aile à son incidence et à sa part décollée ; traînée de l'aile décrochée selon la part décollée)
		const clL = this._liftCoefficient( alphaL, sep[ 0 ], sides?.[ 0 ] ), clR = this._liftCoefficient( alphaR, sep[ 1 ], sides?.[ 1 ] );
		let clWing = ( clL + clR ) / 2;
		// Traînée : forme, volets, etc. (polaire de FlightModel sans induite ni décrochage), plus, demi-aile par demi-aile,
		// l'induite, l'aile décollée et, aux grandes incidences locales, la traînée de l'aile décrochée (CDpost) : en
		// vrille, l'aile intérieure, très cabrée, freine (sans elle, la vrille accélérait jusqu'à 120 KIAS en 4 tours)
		const cdBase = this._dragCoefficient( 0, groundEffect ) - ( this.stalled ? A.stallDrag : 0 );
		const halfDrag = ( cl, share, a ) => {
			const cd = A.inducedDrag * cl * cl * groundEffect + share * A.stallDrag;
			const local = Math.min( Math.abs( a ), Math.PI - Math.abs( a ) );
			return local > 0.3 ? Math.max( cd, lerpTable( D.CDpost, local ) ) : cd;
		};
		let cdWing = cdBase + ( halfDrag( clL, sep[ 0 ], alphaL ) + halfDrag( clR, sep[ 1 ], alphaR ) ) / 2;
		const absAlpha = Math.abs( alpha );
		if ( absAlpha > 0.3 ) {
			const blend = MathUtils.smoothstep( absAlpha, 0.3, 0.42 );
			const post = absAlpha <= Math.PI / 2 ? lerpTable( D.CLpost, absAlpha ) : 1.1 * Math.sin( 2 * ( Math.PI - absAlpha ) );
			clWing = MathUtils.lerp( clWing, Math.sign( alpha ) * post, blend );
			cdWing = Math.max( cdWing, A.cd0 + lerpTable( D.CDpost, Math.min( absAlpha, Math.PI - absAlpha ) ) );
		}
		const wingLift = this.damage.wingLift;
		const liftScale = ( 1 + A.groundEffectLift * this.groundEffect ) * ( wingLift[ 0 ] + wingLift[ 1 ] ) / 2;
		// Portance de la profondeur : seulement l'écart au braquage d'équilibre (la polaire de l'avion complet, réglée sur les
		// vitesses du manuel, comprend déjà la déportance de l'empennage en vol équilibré)
		const deTrim = - ( this.cm0 + D.Cma * alpha ) / D.Cmde;
		const CL = clWing * liftScale + D.CLq * qHat + D.CLadot * this._alphaDot * c * half + D.CLde * ( de - deTrim );
		const CD = cdWing + D.CDb * Math.abs( beta );
		const CY = D.CYb * beta + D.CYp * pHat + D.CYr * rHat + D.CYdr * dr;
		const postShift = clWing - ( clL + clR ) / 2;   // (mélange des grandes incidences, le même pour les deux demi-ailes)
		this.wingLift[ 0 ] = ( clL + postShift ) * wingLift[ 0 ] * qbar * S / 2;
		this.wingLift[ 1 ] = ( clR + postShift ) * wingLift[ 1 ] * qbar * S / 2;

		// Roulis
		const stalledN = sepMean;
		const clbK = lerpTable( D.ClbStall, alphaJ );
		const clrK = STALL.clrStall && ( this.stalled || alphaJ > D.stallJ ) ? lerpTable2( D.ClrStall.r, D.ClrStall.rows, alphaJ, r ) : 1;
		const clr = alphaJ > D.stallJ ? lerpTable( D.ClrBase, 0.09 ) : D.Clr;
		const daK = lerpTable( D.ClDaStall.map( ( [ x, free, stalled ] ) => [ x, free + ( stalled - free ) * stalledN ] ), alphaJ );
		const strips = STALL.autorotation > 0 && ! this.onGround;
		let Cl = ( strips && STALL.stripBeta ? 0 : D.Clb * beta * clbK ) + ( strips ? 0 : D.Clp * pHat ) + clr * rHat * clrK * ( strips ? 1 - STALL.yawFade * sepMean : 1 ) + ( strips ? 0 : D.Clda * da * daK ) + D.Cldr * dr;
		// Autorotation : écart de portance de chaque demi-aile à celle de l'aile attachée (droite de portance, celle que
		// supposent Clp et Clr), à sa pression dynamique locale, au bras yWing. Nul aile attachée ; aile décrochée, la
		// demi-aile qui descend (plus d'incidence) ou qui recule (lacet) porte moins que l'autre : le roulis s'entretient
		const stripCl = strips ? this._stripRoll( u, wAxial, p, r, da, STALL.stripBeta ? beta : 0, sides, 1 - STALL.yawFade * sepMean ) : 0;
		Cl += stripCl;
		this._dbg = { clb: D.Clb * beta * clbK, strip: stripCl, clr: clr * rHat * clrK * ( strips ? 1 - STALL.yawFade * sepMean : 1 ), dr: D.Cldr * dr };
		Cl += ( wingLift[ 1 ] - wingLift[ 0 ] ) * clWing / 8;   // aile endommagée : elle porte moins
		if ( sides ) {
			// Volets dissymétriques : différence de portance des deux demi-ailes due à leur volet et au décollement qu'il
			// avance, à l'incidence de l'avion (le roulis lui-même est déjà dans Clp), au centre de poussée des volets
			// (flapSplitArm : non relu) ; roulis vers l'aile qui a le moins de volet (AFH p. 18-11, relu, sens). Effacée aux
			// grandes incidences avec le mélange des tables de l'aile décrochée (CLpost, plus bas)
			const split = this._liftCoefficient( alpha, sep[ 0 ], sides[ 0 ] ) - this._liftCoefficient( alpha, sep[ 1 ], sides[ 1 ] );
			Cl += split * A.flapSplitArm / ( 2 * b ) * ( 1 - MathUtils.smoothstep( Math.abs( alpha ), 0.3, 0.42 ) );
		}
		// (Couple de l'hélice, souffle hélicoïdal, facteur P et effet gyroscopique supprimés le 22/11/2026 : au clavier,
		// sans palonnier, l'avion « ne faisait que virer à gauche ». Le souffle de l'hélice agit encore sur la profondeur)
		// Rafales en roulis : moment qui donnerait seul la vitesse de roulis de la rafale (turbulence)
		Cl += D.Clp * this._gustRoll * b * half;

		// Tangage
		const flapsDeg = this.flaps * A.flapLevels[ A.flapLevels.length - 1 ];
		const tail = lerpTable( D.CmaStall, alphaDeg );
		const elevatorK = lerpTable2( D.CmdeStall.alpha, D.CmdeStall.rows, de, alphaDeg );
		let Cm = this.cm0 + D.Cma * alpha * tail + D.Cmq * qHat + D.Cmadot * this._alphaDot * c * half
			+ lerpTable( D.Cmdf, flapsDeg ) + CL * this.cgOffset / c
			// Abattée de l'aile décollée (STALL.breakMoment)
			- STALL.breakMoment * sepMean * ( 1 - MathUtils.smoothstep( Math.abs( r ), STALL.breakFade[ 0 ], STALL.breakFade[ 1 ] ) )
			// Effet de sol sur l'empennage : moins de déflexion, le nez pique un peu (FlightModel : groundEffectPitch)
			+ D.Cma * A.groundEffectPitch * this.groundEffect;
		const elevatorMoment = D.Cmde * de * elevatorK * qbarTail * S * c;

		// Lacet : dérivées, vrille à plat
		let Cn = D.Cnb * beta + D.Cnp * pHat + D.Cnr * rHat + D.Cnda * da;
		// Volets dissymétriques : traînée du volet sorti (flapDrag, moitié par demi-aile) au centre de poussée des volets :
		// le nez part du côté du volet sorti (AFH p. 18-11, relu, sens ; valeur non relue)
		if ( sides ) Cn += A.flapDrag * ( sides[ 1 ] - sides[ 0 ] ) * A.flapSplitArm / ( 2 * b );
		if ( alphaJ > D.stallJ ) Cn += lerpTable2( D.CnSpin.alphaJ, D.CnSpin.rows, r, alphaJ ) * b * half;
		if ( strips ) Cn += this._stripYaw;
		const rudderMoment = D.Cndr * dr * qbarTail * S * b;

		// --- Forces (repère monde) ---
		_force.set( 0, 0, 0 );
		_moment.set( 0, 0, 0 );   // repère avion : x tangage, y lacet (+ à gauche), z roulis (+ à gauche)
		if ( speed > 0.5 ) {
			const airHat = _tmp.copy( _air ).divideScalar( speed );
			_liftDir.crossVectors( _right, airHat );
			if ( _liftDir.lengthSq() > 1e-8 ) _liftDir.normalize();
			_force.addScaledVector( _liftDir, CL * qbar * S )
				.addScaledVector( airHat, - CD * qbar * S )
				.addScaledVector( _right, CY * qbar * S );
			_moment.x += Cm * qbar * S * c;
			_moment.y += - Cn * qbar * S * b;
			_moment.z += - Cl * qbar * S * b;
		}
		_moment.x += elevatorMoment;
		_moment.y += - rudderMoment;
		_force.addScaledVector( _forward, thrust );
		this.loadFactor = _force.dot( _up ) / ( this.mass * GRAVITY );

		// --- Train ---
		this._gearForces( dt, _force, _moment, yaw );
		this.sideAcceleration = _force.dot( _right ) / this.mass;
		_force.y -= this.mass * GRAVITY;

		// --- Intégration : translation, puis rotation (équations d'Euler, inertie diagonale) ---
		this.velocity.addScaledVector( _force, dt / this.mass );
		position.addScaledVector( this.velocity, dt );
		const I = D.inertia, massScale = this.mass / this.aircraft.mass;
		const Ix = I.pitch * massScale, Iy = I.yaw * massScale, Iz = I.roll * massScale;
		_h.set( Ix * w.x, Iy * w.y, Iz * w.z );
		_tmp2.crossVectors( w, _h );
		w.x += ( _moment.x - _tmp2.x ) / Ix * dt;
		w.y += ( _moment.y - _tmp2.y ) / Iy * dt;
		w.z += ( _moment.z - _tmp2.z ) / Iz * dt;
		if ( w.length() > MAX_RATE ) w.setLength( MAX_RATE );
		_dq.set( w.x * dt / 2, w.y * dt / 2, w.z * dt / 2, 1 ).normalize();
		quaternion.multiply( _dq ).normalize();
		this._groundYaw = Math.atan2( - _forward.x, - _forward.z );
		this._groundPitch = Math.max( 0, this.pitchAttitude );

		this._contacts( dt );
	}

	// Efforts des trois roues (repère monde) et leurs moments (repère avion), ajoutés à force et moment
	_gearForces( dt, force, moment, yaw ) {
		const A = this.aircraft, D = this.data, object = this.object, position = object.position;
		const quaternion = object.quaternion;
		_inverse.copy( quaternion ).invert();
		_omegaWorld.copy( this._angularVelocity ).applyQuaternion( quaternion );
		// Charge statique de chaque roue (masse et centrage actuels) : la longueur des jambes au repos en tient compte,
		// l'origine de l'avion reste à minAltitude du sol à l'arrêt
		const cg = D.cgReference + this.cgOffset;
		const [ nose, ...mains ] = this.wheels;
		const noseArm = cg - nose.station, mainArm = mains[ 0 ].station - cg;
		const weight = this.mass * GRAVITY;
		const noseShare = weight * mainArm / ( noseArm + mainArm );
		const surface = this.surface = this.surfaceAt( position.x, position.z );
		const onWater = surface === 'water';
		const rolling = ( A.rolling[ surface ] ?? A.rolling.grass ) / GRAVITY;
		const grip = onWater ? D.gearGrip * A.waterSteering : surface === 'grass' ? 0.6 : D.gearGrip;
		const c = this.controls;
		const steer = MathUtils.clamp( yaw + c.roll * 0.5 * ( 1 - MathUtils.smoothstep( this.airspeed, 5, 12 ) ), - 1, 1 );
		let any = false;
		for ( const wheel of this.wheels ) {
			wheel.contact = false;
			wheel.load = 0;
			if ( ! this.gearDown && A.gearTime ) continue;
			const share = wheel === nose ? noseShare : ( weight - noseShare ) / 2;
			const rest = share / wheel.spring;
			_arm.set( wheel.lateral, - this.minAltitude - rest, wheel.station - cg ).applyQuaternion( quaternion );
			_point.copy( position ).add( _arm );
			const ground = this.groundHeight( _point.x, _point.z );
			const depth = ground - _point.y;
			if ( depth <= 0 ) { wheel.compression = 0; continue; }
			this._groundNormal( _point.x, _point.z, _normal );
			const penetration = depth * _normal.y;
			_pointVelocity.crossVectors( _omegaWorld, _arm ).add( this.velocity );
			const approach = - _pointVelocity.dot( _normal );
			if ( ! this.onGround ) this._impact = Math.max( this._impact, approach );
			const load = Math.max( 0, wheel.spring * penetration + wheel.damper * approach );
			wheel.compression = penetration;
			if ( load <= 0 ) continue;
			wheel.contact = true;
			wheel.load = load;
			any = true;
			// Axe de la roue (roulette de nez braquée au palonnier), projeté sur le sol
			const angle = wheel.steer * steer;
			_wheelForward.set( - Math.sin( angle ), 0, - Math.cos( angle ) ).applyQuaternion( quaternion );
			_wheelForward.addScaledVector( _normal, - _wheelForward.dot( _normal ) ).normalize();
			_wheelSide.crossVectors( _wheelForward, _normal ).normalize();   // vers la droite de la roue
			const vLong = _pointVelocity.dot( _wheelForward ), vSide = _pointVelocity.dot( _wheelSide );
			const brake = wheel.brake ? Math.max( c.brake ?? 0, ( wheel.brake === 'left' ? c.brakeLeft : c.brakeRight ) ?? 0 ) : 0;
			const brakeGrip = onWater ? 0 : A.brakes / GRAVITY * brake;
			let longitudinal = - load * ( rolling * Math.tanh( vLong / 0.5 ) + brakeGrip * Math.tanh( vLong / 0.05 ) );
			if ( onWater ) longitudinal -= A.waterDrag * vLong * Math.abs( vLong ) * this.mass * load / weight;
			const lateral = - load * grip * MathUtils.clamp( vSide / 0.4, - 1, 1 );
			_wheelForce.copy( _normal ).multiplyScalar( load ).addScaledVector( _wheelForward, longitudinal ).addScaledVector( _wheelSide, lateral );
			force.add( _wheelForce );
			moment.add( _tmp.crossVectors( _arm, _wheelForce ).applyQuaternion( _inverse ) );
		}
		// Patin de queue : il touche quand le nez est trop levé au sol (frotte, n'empêche pas de rouler)
		const skid = D.tailSkid;
		if ( skid ) {
			_arm.set( 0, - this.minAltitude + skid.height, skid.station - cg ).applyQuaternion( quaternion );
			_point.copy( position ).add( _arm );
			const depth = this.groundHeight( _point.x, _point.z ) - _point.y;
			if ( depth > 0 ) {
				this._groundNormal( _point.x, _point.z, _normal );
				_pointVelocity.crossVectors( _omegaWorld, _arm ).add( this.velocity );
				const approach = - _pointVelocity.dot( _normal );
				if ( ! this.onGround ) this._impact = Math.max( this._impact, approach );
				const load = Math.max( 0, skid.spring * depth * _normal.y + skid.damper * approach );
				if ( load > 0 ) {
					_tmp.copy( _pointVelocity ).addScaledVector( _normal, - _pointVelocity.dot( _normal ) );
					const slide = _tmp.length();
					_wheelForce.copy( _normal ).multiplyScalar( load );
					if ( slide > 1e-4 ) _wheelForce.addScaledVector( _tmp, - load * skid.friction * Math.min( 1, slide / 0.3 ) / slide );
					force.add( _wheelForce );
					moment.add( _tmp.crossVectors( _arm, _wheelForce ).applyQuaternion( _inverse ) );
					any = true;
				}
			}
		}
		this._anyWheel = any;
	}

	// Passages sol / vol déduits du contact des roues : toucher (contrôle de l'arrivée : mêmes limites que FlightModel),
	// envol ; et, roues au sol, ce qui touche le sol en plus des roues (aile, nez, queue)
	_contacts( dt ) {
		const A = this.aircraft, object = this.object, position = object.position;
		const floor = this.groundHeight( position.x, position.z );
		this._groundNormal( position.x, position.z, _normal );
		const upDot = _up.set( 0, 1, 0 ).applyQuaternion( object.quaternion ).dot( _normal );
		const bank = Math.asin( MathUtils.clamp( _right.set( 1, 0, 0 ).applyQuaternion( object.quaternion ).dot( _normal ), - 1, 1 ) );
		const pitch = Math.asin( MathUtils.clamp( _forward.set( 0, 0, - 1 ).applyQuaternion( object.quaternion ).dot( _normal ), - 1, 1 ) );
		const height = position.y - floor;
		// Le fuselage touche le sol sans les roues (atterrissage sur le ventre, train écrasé, avion à l'envers)
		const touching = this._anyWheel || height < this.minAltitude * 0.6;
		if ( touching ) {
			let reason = null;
			if ( upDot < 0 ) reason = 'Avion sur le dos';
			else if ( _normal.y < A.minSlopeNormal ) reason = 'Collision avec le relief';
			else if ( ! this.onGround && this._impact > A.crashSink ) reason = `Impact trop violent (${Math.round( this._impact / 0.3048 * 60 )} ft/min)`;
			else if ( height < this.minAltitude * 0.6 ) reason = A.gearTime && this.gearPosition < 0.95 ? 'Atterrissage train rentré' : 'Impact trop violent';
			else if ( Math.abs( bank ) > A.crashBank ) reason = 'Une aile a touché le sol';
			else if ( pitch < A.crashNose ) reason = 'L\'avion a touché du nez';
			else if ( pitch > A.crashTail ) reason = 'La queue a touché le sol';
			if ( reason ) {
				this._crash( reason );
				return;
			}
		}
		if ( this._anyWheel ) {
			this._airborneTime = 0;
			if ( ! this.onGround ) {
				this.onGround = true;
				this._resetStall();
				this._wind.set( 0, 0, 0 );
				this.dispatchEvent( { type: 'touchdown', impact: this._impact } );
			}
			this._impact = 0;
		} else {
			this._airborneTime += dt;
			this._sinceLiftoff += dt;
			const clearance = height - this.minAltitude;
			if ( this.onGround && this._airborneTime >= LIFTOFF_TIME && clearance > LIFTOFF_HEIGHT ) {
				this.onGround = false;
				this._sinceLiftoff = 0;
				this._impact = 0;
				this.dispatchEvent( { type: 'liftoff' } );
			}
		}
	}

	_crash( reason ) {
		this._angularVelocity.set( 0, 0, 0 );
		this._resetStall();
		super._crash( reason );
	}
}

export { RigidBodyModel, STALL };
