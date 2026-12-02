import {
	Controls,
	MathUtils,
	Quaternion,
	Vector3
} from 'three';
import { FlightModel } from './FlightModel.js';
import { InputRamp } from './InputRamp.js';

// Commandes de l'avion au clavier (et axes des périphériques, voir setAxisInput) : les touches deviennent des commandes (manche, gaz, trim, volets, freins)
// transmises au modèle de vol (FlightModel.js, la physique) ; fournit aussi les valeurs des instruments.

const _changeEvent = { type: 'change' };
const _resetEvent = { type: 'reset' };

const _EPS = 0.000001;
const _KT = 0.514444;               // m/s par nœud
const _MAX_DELTA = 0.1;            // évite les sauts après un onglet en arrière-plan
// Pas fixe de la simulation (s) : chaque image fait avancer un nombre entier de pas de 1/120 s (le reste est gardé pour
// l'image suivante). Commandes, pilote automatique, rafales et physique avancent donc par les mêmes pas à 60, 30 ou
// 15 images/s : même trajectoire (tests/frame-rate.test.js). 1/120 s : le pas de calcul des modèles d'avion (STEP)
const TICK = 1 / 120;
const _scopePosition = new Vector3(), _scopeDelta = new Vector3(), _scopeQuaternion = new Quaternion();
const _CONTROL_SMOOTHING = 0.5;    // temps (s) pour que les gouvernes suivent les touches : mouvements arrondis
const _TRIM_RATE = MathUtils.degToRad( 8 ); // vitesse du tab de trim, touche enfoncée (d'une butée à l'autre en ~9 s)
const _AP_TRIM = 0.25;             // servo de trim du pilote automatique : quart de la vitesse du trim électrique (non relu)
const _up = new Vector3( 0, 1, 0 );

// Touches gérées (event.code = position physique, Z/Q/S/D en AZERTY)
const _KEYS = {
	KeyS: 'pitchUp', KeyW: 'pitchDown',
	KeyA: 'rollLeft', KeyD: 'rollRight',
	KeyQ: 'yawLeft', KeyE: 'yawRight',
	Space: 'speedup', ControlLeft: 'speeddown', ShiftLeft: 'speeddown',
	KeyB: 'brake',
	KeyZ: 'trimDown', KeyX: 'trimUp',   // W / X en AZERTY : trim à piquer / à cabrer
};

class PlaneControls extends Controls {

	constructor( object, domElement = null ) {

		super( object, domElement );

		this.model = new FlightModel( object );
		this.throttleRate = 1;
		this.parkingBrake = false;   // manette de frein de la cabine : freins serrés tant qu'elle est tirée       // variation de la manette des gaz par seconde (plein gaz en 1 s)
		// Événements du modèle de vol relayés : envol, toucher, crash
		this._relay( this.model );

		// internals
		this._moveState = {
			pitchUp: 0, pitchDown: 0,
			rollLeft: 0, rollRight: 0,
			speedup: 0, speeddown: 0,
			yawLeft: 0, yawRight: 0,
			brake: 0,
			trimDown: 0, trimUp: 0,
		};
		this._held = {};   // touches enfoncées (event.code -> 0 / 1)
		this.accel = 0;
		// Commandes tactiles (tablette, voir TouchControls.js) : manche analogique (-1 -> 1), freins et trim tenus ;
		// elles s'ajoutent au clavier
		this._touch = { pitch: 0, roll: 0, yaw: 0, brake: 0, trim: 0 };
		this._rotationVector = new Vector3( 0, 0, 0 );   // touches enfoncées (-1, 0 ou 1) et manche tactile
		this._smoothed = new Vector3( 0, 0, 0 );         // part du clavier et du tactile, qui suit les touches en douceur
		this._controls = new Vector3( 0, 0, 0 );         // position réelle des gouvernes : clavier et tactile + périphériques
		// Périphériques (manche, yoke, palonnier, manette : Gamepads.js) : axes appliqués directement, sans montée
		// progressive ; null = aucun. Voir setAxisInput
		this._pad = null;
		// Pilote automatique (KAP140.js) : sortie des servos de tangage et de roulis, ajoutée à la main du pilote (embrayages
		// à friction : l'effort du pilote s'y ajoute, il ne déconnecte pas), et servo de trim ; null = désengagé
		this._ap = null;
		this.inputRamp = new InputRamp();                // modèle réaliste : montée progressive des commandes (InputRamp.js)
		this._lastQuaternion = new Quaternion();
		this._lastPosition = new Vector3();
		this._savedPosition = object.position.clone();
		this._savedQuaternion = object.quaternion.clone();
		this._savedThrottle = this.model.throttle;
		this._savedOnGround = false;
		this._roll = 0;
		this._pitch_rate = 0;
		this._heading = 0;
		this._verticalSpeed = 0;
		// Pas fixe (voir TICK) : fraction de pas en attente ; crochets appelés avant et après chaque pas, avec sa durée
		// (simulator.js : vent, masse d'air, pilote automatique avant ; systèmes, enregistreur de vol après)
		this._tickDebt = 0;
		this.beforeTick = null;
		this.afterTick = null;
		// Affichage interpolé (02/12/2026) : voir update et _showInterpolated. Coupé par défaut (bancs d'essai : position
		// lue = état du calcul) ; simulator.js l'active
		this.interpolate = false;
		this._previousPose = { position: new Vector3(), quaternion: new Quaternion(), valid: false };
		this._physicsPose = { position: new Vector3(), quaternion: new Quaternion() };
		this._shownPose = { position: new Vector3(), quaternion: new Quaternion(), valid: false };

		// event listeners
		this._onKeyDown = onKeyDown.bind( this );
		this._onKeyUp = onKeyUp.bind( this );
		this._onBlur = onBlur.bind( this );
		window.addEventListener( 'keydown', this._onKeyDown );
		window.addEventListener( 'keyup', this._onKeyUp );
		window.addEventListener( 'blur', this._onBlur );
	}

	dispose() {
		window.removeEventListener( 'keydown', this._onKeyDown );
		window.removeEventListener( 'keyup', this._onKeyUp );
		window.removeEventListener( 'blur', this._onBlur );
	}

	// --- Réglages transmis au modèle de vol (environnement, aides au pilotage) ---

	_relay( model ) {
		if ( model._relayed ) return;
		model._relayed = true;
		for ( const type of [ 'liftoff', 'touchdown', 'crash' ] ) {
			model.addEventListener( type, ( event ) => { if ( this.model === model ) this.dispatchEvent( { ...event } ); } );
		}
	}

	// Autre modèle de vol (avion <-> hélicoptère, voir HeliModel.js) : il reprend l'environnement (relief, revêtement,
	// obstacles, turbulence, vent, hauteur des roues), la position et l'orientation de l'objet piloté
	useModel( model ) {
		if ( model === this.model ) return;
		const old = this.model;
		this._relay( model );
		model.groundHeight = old.groundHeight;
		model.surfaceAt = old.surfaceAt;
		model.minAltitude = old.minAltitude;
		model.obstacles = old.obstacles;
		model.turbulence = old.turbulence;
		model.thermal = old.thermal ?? 0;
		model.wind.copy( old.wind );
		this.model = model;
	}

	get groundHeight() { return this.model.groundHeight; }
	set groundHeight( value ) { this.model.groundHeight = value; }
	get surfaceAt() { return this.model.surfaceAt; }
	set surfaceAt( value ) { this.model.surfaceAt = value; }
	get minAltitude() { return this.model.minAltitude; }
	set minAltitude( value ) { this.model.minAltitude = value; }
	get obstacles() { return this.model.obstacles; }
	set obstacles( value ) { this.model.obstacles = value; }
	get turbulence() { return this.model.turbulence; }
	set turbulence( value ) { this.model.turbulence = value; }
	get assists() { return this.model.assists; }
	get rotateSpeed() { return this.model.rotateSpeed; }
	get throttle() { return this.model.throttle; }
	set throttle( value ) { this.model.throttle = value; }
	get trim() { return this.model.trim; }
	set trim( value ) { this.model.trim = value; }
	get velocity() { return this.model.velocity; }

	// Pose l'avion sur le sol à sa position actuelle (cap conservé), moteur au ralenti
	placeOnGround() {
		this.model.placeOnGround();
	}

	// Mémorise la position actuelle comme point de départ (touche R)
	saveState() {
		this._savedPosition.copy( this.object.position );
		this._savedQuaternion.copy( this.object.quaternion );
		this._savedThrottle = this.model.throttle;
		this._savedOnGround = this.model.onGround;
	}

	reset() {
		this.object.position.copy( this._savedPosition );
		this.object.quaternion.copy( this._savedQuaternion );
		this.model.throttle = this._savedThrottle;
		this.model.restart( this._savedOnGround );
		this._controls.set( 0, 0, 0 );
		this._smoothed.set( 0, 0, 0 );
		this.inputRamp.reset();
		this.dispatchEvent( _resetEvent );
	}

	// Fait avancer la simulation de delta secondes (une image) par pas fixes de TICK ; rend le nombre de pas faits (0 si
	// l'image est plus courte que le pas restant : au-dessus de 120 images/s, certaines images n'en ont pas)
	update( delta ) {

		if ( this.enabled === false ) return 0;

		delta = Math.min( delta, _MAX_DELTA );
		if ( ! ( delta > 0 ) ) return 0;

		const object = this.object;
		if ( this.model.crashed ) {
			this._verticalSpeed = 0;
			return 0;
		}
		// (avion montré entre deux pas à l'image précédente : retour à l'état du calcul avant les pas de cette image)
		this._restorePhysics();
		// (1e-6 : 1/15 s vaut 8 pas à l'arrondi des flottants près ; le reste, positif ou négatif d'autant, est gardé)
		this._tickDebt += delta / TICK;
		let ticks = Math.floor( this._tickDebt + 1e-6 );
		this._tickDebt -= ticks;
		let done = 0;
		const previous = this._previousPose;
		while ( ticks -- > 0 && ! this.model.crashed ) {
			previous.position.copy( object.position );
			previous.quaternion.copy( object.quaternion );
			previous.valid = true;
			this.beforeTick?.( TICK );
			this._tick( TICK );
			this.afterTick?.( TICK );
			done ++;
		}
		if ( this.model.crashed ) this._verticalSpeed = 0;
		else this._showInterpolated();

		if (
			this._lastPosition.distanceToSquared( object.position ) > _EPS ||
			8 * ( 1 - this._lastQuaternion.dot( object.quaternion ) ) > _EPS
		) {
			this.dispatchEvent( _changeEvent );
			this._lastQuaternion.copy( object.quaternion );
			this._lastPosition.copy( object.position );
		}
		return done;
	}

	// Affichage interpolé (02/12/2026) : la physique avance par pas fixes de 1/120 s, l'écran à son propre rythme
	// (60 à 240 i/s, irrégulier) ; montré tel quel, l'avion (et la caméra qui le suit) avançait de 0, 1, 2, 3 pas ou plus
	// d'une image à l'autre (relevé à ~112 i/s : 1, 2, 6, 1, 2, 1, 1… pas) : à-coups de 0 à 40 cm à 100 kt, décor et
	// nuages saccadés en montée. L'avion est montré entre l'état d'avant le dernier pas et l'état actuel, selon la
	// fraction de pas en attente (un pas de retard au plus, 8 ms) ; l'état du calcul est remis en place au début de
	// l'image suivante, avant les pas : même trajectoire qu'avant (tests/frame-rate.test.js)
	_showInterpolated() {
		const object = this.object, previous = this._previousPose, shown = this._shownPose;
		this._physicsPose.position.copy( object.position );
		this._physicsPose.quaternion.copy( object.quaternion );
		if ( ! this.interpolate || ! previous.valid ) {
			shown.valid = false;
			return;
		}
		const alpha = Math.min( 1, Math.max( 0, this._tickDebt ) );
		object.position.lerpVectors( previous.position, this._physicsPose.position, alpha );
		object.quaternion.slerpQuaternions( previous.quaternion, this._physicsPose.quaternion, alpha );
		shown.position.copy( object.position );
		shown.quaternion.copy( object.quaternion );
		shown.valid = true;
	}

	// fn() exécutée avec l'avion à l'état du calcul (pas la pose montrée) : contrôles faits une fois par image hors des pas
	// (collisions avec les autres avions et le porte-avions, eau, catapulte, état envoyé aux autres joueurs). Ce que fn
	// écrit devient l'état du calcul (catapulte qui tient x et z) ; l'avion est ensuite remontré entre deux pas, le point de
	// départ de l'interpolation décalé d'autant (pas de glissement). Après un crash dans fn : laissé à l'état du calcul.
	// Rend ce que rend fn
	physicsScope( fn ) {
		const shown = this._shownPose;
		if ( ! shown.valid ) return fn();
		this._restorePhysics();
		const object = this.object, before = _scopePosition.copy( object.position ), turned = _scopeQuaternion.copy( object.quaternion );
		try {
			return fn();
		} finally {
			if ( ! this.model.crashed && this._previousPose.valid ) {
				const previous = this._previousPose;
				previous.position.add( _scopeDelta.subVectors( object.position, before ) );
				if ( ! object.quaternion.equals( turned ) ) previous.quaternion.copy( object.quaternion );
				this._showInterpolated();
			} else {
				this._physicsPose.position.copy( object.position );
				this._physicsPose.quaternion.copy( object.quaternion );
			}
		}
	}

	// Avant les pas d'une image : position et attitude remises à l'état du calcul, axe par axe. Ce que le jeu a écrit
	// entre-temps (départ, téléportation, catapulte qui tient x et z, leçon, rejeu) diffère de ce qui était montré : gardé
	// tel quel, et l'interpolation repart de là (pas de glissement à travers un saut)
	_restorePhysics() {
		const shown = this._shownPose;
		if ( ! shown.valid ) return;
		shown.valid = false;
		const object = this.object, physics = this._physicsPose, previous = this._previousPose;
		let moved = false;
		for ( const axis of [ 'x', 'y', 'z' ] ) {
			if ( object.position[ axis ] === shown.position[ axis ] ) object.position[ axis ] = physics.position[ axis ];
			else moved = true;
		}
		if ( object.quaternion.equals( shown.quaternion ) ) object.quaternion.copy( physics.quaternion );
		else moved = true;
		if ( moved ) previous.valid = false;
	}

	// Un pas de durée fixe : main du pilote (rampe, lissage), périphériques, pilote automatique, gaz, trim, physique, puis
	// valeurs des instruments (lues par le pilote automatique au pas suivant)
	_tick( delta ) {
		const object = this.object;
		const model = this.model;
		const previousY = object.position.y;

		// Gouvernes : suivent les touches progressivement (une touche n'est qu'un "tout ou rien"). Modèle réaliste : montée
		// et retour à vitesse limitée (InputRamp), une touche ne braque pas à fond d'un coup ; simplifié : lissage d'origine
		if ( model.realistic ) {
			const v = this.inputRamp.update( { pitch: this._rotationVector.x, yaw: this._rotationVector.y, roll: this._rotationVector.z }, delta, model.indicatedSpeed / _KT );
			this._smoothed.set( v.pitch, v.yaw, v.roll );
		} else {
			this._smoothed.lerp( this._rotationVector, 1 - Math.exp( - delta / _CONTROL_SMOOTHING * 3 ) );
		}
		// Axes des périphériques : la position du manche est celle de la gouverne, tout de suite (ni rampe ni lissage)
		const pad = this._pad;
		this._controls.set(
			MathUtils.clamp( this._smoothed.x + ( pad?.pitch ?? 0 ), - 1, 1 ),
			MathUtils.clamp( this._smoothed.y + ( pad?.yaw ?? 0 ), - 1, 1 ),
			MathUtils.clamp( this._smoothed.z + ( pad?.roll ?? 0 ), - 1, 1 ) );
		const ap = this._ap;
		if ( ap ) {
			this._controls.x = MathUtils.clamp( this._controls.x + ( ap.pitch ?? 0 ), - 1, 1 );
			this._controls.z = MathUtils.clamp( this._controls.z + ( ap.roll ?? 0 ), - 1, 1 );
			// (lacet : pilote du moniteur des leçons, InstructorPilot.js ; le KAP 140 n'en a pas)
			this._controls.y = MathUtils.clamp( this._controls.y + ( ap.yaw ?? 0 ), - 1, 1 );
		}
		// Freins : clavier, tactile, frein de parc sur les deux roues ; périphériques roue par roue (seul le modèle réaliste
		// freine chaque roue à part : les autres reçoivent le plus fort des deux)
		const brakeLeft = pad?.brakeLeft ?? 0, brakeRight = pad?.brakeRight ?? 0;
		const brake = Math.max( this._moveState.brake, this._touch.brake, this.parkingBrake ? 1 : 0 );
		Object.assign( model.controls, {
			pitch: this._controls.x,
			yaw: this._controls.y,
			roll: this._controls.z,
			brake: model.realistic ? brake : Math.max( brake, brakeLeft, brakeRight ),
			brakeLeft, brakeRight,
		} );
		model.throttle = Math.min( 1, Math.max( 0, model.throttle + ( this.accel + ( pad?.accel ?? 0 ) ) * this.throttleRate * delta ) );
		const trim = MathUtils.clamp( this._moveState.trimUp - this._moveState.trimDown + this._touch.trim + ( pad?.trim ?? 0 ) + ( ap?.trim ?? 0 ) * _AP_TRIM, - 1, 1 );
		model.trim = MathUtils.clamp( model.trim + trim * _TRIM_RATE * delta,
			model.aircraft.trimTabMin, model.aircraft.trimTabMax );

		model.step( delta );

		// Valeurs pour les instruments
		const front = new Vector3( 0, 0, - 1 ).applyQuaternion( object.quaternion );
		const cam_up = _up.clone().applyQuaternion( object.quaternion );
		const cam_right = front.clone().cross( cam_up );

		this._pitch_rate = front.y / Math.max( _EPS, Math.sqrt( front.x * front.x + front.z * front.z ) );
		this._roll = Math.atan2( cam_right.dot( _up ), cam_up.dot( _up ) );
		this._heading = ( Math.atan2( front.x, - front.z ) * 180 / Math.PI + 360 ) % 360;
		this._verticalSpeed = ( object.position.y - previousY ) / delta;
	}

	// private
	_onKeyEvent( event, value ) {
		if ( this.enabled === false ) return;

		if ( event.code === 'KeyR' ) {
			// (en vol seulement : canReset donné par le jeu ; avant le 01/12/2026, R au menu, au hangar ou au choix du départ
			// remettait l'avion sur la piste, feux allumés, derrière le menu)
			if ( value && this.canReset?.() !== false ) this.reset();
			return;
		}
		// Volets : G sort un cran, T rentre un cran
		if ( event.code === 'KeyG' || event.code === 'KeyT' ) {
			if ( value && ! event.repeat ) this.setFlapLevel( this.model.flapLevel + ( event.code === 'KeyG' ? 1 : - 1 ) );
			return;
		}

		const action = _KEYS[ event.code ];
		if ( action === undefined ) return;
		event.preventDefault(); // évite le défilement de la page avec Espace
		// (une action peut avoir deux touches, Maj et Ctrl gauches : tenue tant que l'une l'est ; avant le 01/12/2026,
		// relâcher l'une coupait la réduction des gaz)
		this._held[ event.code ] = value;
		this._moveState[ action ] = Object.keys( _KEYS ).some( ( code ) => _KEYS[ code ] === action && this._held[ code ] ) ? 1 : 0;
		this._updateVectors();
	}

	_updateVectors() {
		const t = this._touch;
		this.accel = - this._moveState.speeddown + this._moveState.speedup;
		this._rotationVector.x = MathUtils.clamp( - this._moveState.pitchDown + this._moveState.pitchUp + t.pitch, - 1, 1 );
		this._rotationVector.y = MathUtils.clamp( - this._moveState.yawRight + this._moveState.yawLeft + t.yaw, - 1, 1 );
		this._rotationVector.z = MathUtils.clamp( - this._moveState.rollRight + this._moveState.rollLeft + t.roll, - 1, 1 );
	}

	// Commandes tactiles : { pitch (+ = cabrer), roll (+ = à gauche), yaw (+ = à gauche), brake (0 / 1), trim (+ = cabrer) }
	setTouchInput( input ) {
		Object.assign( this._touch, input );
		this._updateVectors();
	}

	// Périphériques (voir Gamepads.js, simulator.js) : { pitch (+ = cabrer), roll (+ = à gauche), yaw (+ = à gauche),
	// brakeLeft, brakeRight (0 -> 1), trim (+ = cabrer, tenu), accel (gaz : + = plus, tenu) }, champs absents = 0 ;
	// null : aucun périphérique. Contrairement au tactile, rien n'est réécrit par ailleurs : la valeur reste jusqu'au
	// prochain appel
	setAxisInput( input ) {
		this._pad = input;
	}

	// Pilote automatique : { pitch (+ = cabrer), roll (+ = à gauche), yaw (+ = à gauche, facultatif), trim (-1, 0, 1) } ou
	// null (désengagé)
	setAutopilotOutput( output ) {
		this._ap = output;
	}
	// Trim manuel actionné (touches, tactile, périphérique) : il désengage le pilote automatique (KAP 140, S15-5)
	get manualTrim() {
		return Boolean( this._moveState.trimUp || this._moveState.trimDown || this._touch.trim || this._pad?.trim );
	}

	// --- Valeurs pour les instruments, le son et l'affichage ---

	getRoll() {
		return this._roll;
	}
	getPitchRate() {
		return this._pitch_rate;
	}
	getHeading() {
		return this._heading;
	}
	getVerticalSpeed() {
		return this._verticalSpeed;
	}
	getSpeed() {
		return this.model.airspeed;
	}
	// Vitesse lue à l'anémomètre : au sol, vent de face compris
	getIndicatedSpeed() {
		return this.model.indicatedSpeed;
	}
	getAltitude() {
		return this.object.position.y;
	}
	getThrottle() {
		return this.model.throttle;
	}
	// Commandes du pilote : profondeur (+ = cabrer), ailerons et palonnier (+ = gauche), freins (touche B, frein de parc
	// ou pédales) ; toeBrake : pointes des pieds sur les freins (touche B ou pédales, sans le frein de parc)
	getInputs() {
		const pedals = Math.max( this._pad?.brakeLeft ?? 0, this._pad?.brakeRight ?? 0 );
		return {
			pitch: this._controls.x,
			roll: this._controls.z,
			yaw: this._controls.y,
			brake: Math.max( this._moveState.brake, this._touch.brake, this.parkingBrake ? 1 : 0, pedals ),
			toeBrake: Math.max( this._moveState.brake, this._touch.brake, pedals ),
		};
	}
	// Trim : angle du tab (degrés, + = à cabrer), repère de décollage et butées
	getTrim() {
		return MathUtils.radToDeg( this.model.trim );
	}
	getTakeoffTrim() {
		return MathUtils.radToDeg( this.model.aircraft.takeoffTrim );
	}
	getTrimLimits() {
		return [ MathUtils.radToDeg( this.model.aircraft.trimTabMin ), MathUtils.radToDeg( this.model.aircraft.trimTabMax ) ];
	}
	// Vitesse tenue manche lâché avec ce trim et ces volets (m/s)
	getTrimSpeed() {
		return this.model.trimSpeed();
	}
	isStalled() {
		return this.model.stalled;
	}
	// Vrai un peu avant le décrochage, pour l'avertisseur sonore (pas au sol)
	isNearStall() {
		return this.model.nearStall();
	}
	// Vitesse de décrochage en vol rectiligne (m/s), plus faible volets sortis
	getStallSpeed() {
		return this.model.stallSpeed();
	}
	setFlapLevel( level ) {
		this.model.setFlapLevel( level );
		this.dispatchEvent( { type: 'flaps', degrees: this.getFlapSetting() } );
	}
	getFlapLevel() {
		return this.model.flapLevel;
	}
	// Cran demandé (degrés) et position réelle des volets (0 -> 1)
	getFlapSetting() {
		return this.model.flapSetting();
	}
	getFlaps() {
		return this.model.flaps;
	}
	// Choc avec un autre avion (voir PlaneCollision.js) : comme un crash du modèle de vol
	collide( reason ) {
		this.model.collide( reason );
	}
	isOnGround() {
		return this.model.onGround;
	}
	isCrashed() {
		return this.model.crashed;
	}
	getSurface() {
		return this.model.surface;
	}
}

// Vrai quand le joueur tape dans un champ (pseudo, code de partie…). Une case à cocher, un curseur ou une liste restés
// sélectionnés après un clic ne comptent pas : sinon le clavier ne pilotait plus l'avion
const _TEXT_INPUTS = new Set( [ 'text', 'search', 'email', 'password', 'tel', 'url', 'number' ] );
function isTyping( event ) {
	const target = event.target;
	return ( target instanceof HTMLInputElement && _TEXT_INPUTS.has( target.type ) ) || target instanceof HTMLTextAreaElement;
}

function onKeyDown( event ) {
	if ( event.altKey || isTyping( event ) ) return;
	this._onKeyEvent( event, 1 );
}

function onKeyUp( event ) {
	this._onKeyEvent( event, 0 );
}

// Relâche toutes les touches si la fenêtre perd le focus
function onBlur() {
	for ( const key in this._moveState ) this._moveState[ key ] = 0;
	this._held = {};
	this._updateVectors();
}

export { PlaneControls };
