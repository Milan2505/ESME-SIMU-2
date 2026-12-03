// Porte-avions (carte « Mer ») : catapulte, brins d'arrêt, crosse (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : carrier.<nom>).
import * as THREE from 'three';

export function installCarrierOps(S) {
    // --- Porte-avions (carte « Mer ») -------------------------------------------------------------------------------
    // Deux règles, choisies à la création de la partie (en solo : au menu principal) :
    // - Arcade : sur une catapulte, postcombustion allumée (Cessna : gaz ≥ 80 %) -> lancé en ~2 s ; au toucher de la piste
    //   oblique, train sorti, un brin d'arrêt est toujours accroché (crosse automatique)
    // - Réaliste : crosse d'appontage à sortir (touche 9), toucher entre le premier et le dernier brin, sinon « bolter » :
    //   remettre les gaz et refaire un tour ; catapulte : arrêté dessus, postcombustion allumée (Cessna : gaz ≥ 95 %),
    //   puis touche 0
    // Catapulte : l'avion est tenu dans l'axe et poussé jusqu'à LAUNCH_SPEED au bout de la course, nez relevé (il s'envole).
    // Brins : décélération pour s'arrêter en ~ARREST_DISTANCE m, l'avion reste tenu tant que les gaz ne sont pas réduits
    const LAUNCH_SPEED = 78;        // m/s en bout de catapulte (~150 kt)
    const LAUNCH_SPEED_C172 = 35;   // (Cessna : ~70 kt, il s'envole bien avant)
    const ARREST_DISTANCE = 85;     // m
    const carrierOps = { launch: null, arrest: null, hook: false, armed: false, hintAt: 0, onCat: null };
    // Puissance de lancement atteinte : F-15, postcombustion allumée (manette au-delà du plein gaz sec, flammes visibles),
    // comme sur un vrai porte-avions ; Cessna (sans postcombustion) : gaz à 80 % (95 % en réaliste)
    // (AIRCRAFT_LOOP, carrier : puissance, vitesse de lancement, messages, roulette de nez ; R44 : ni catapulte ni brins)
    const carrierAircraft = () => S.aircraftLoop().carrier ?? null;
    function launchPower(realistic) {
        return Boolean(carrierAircraft()?.launchPower(realistic));
    }
    function carrierMessage(text, red = false) {
        if (S.combat.combatAircraft()) S.weaponHud.message(text, red);   // (aussi sur le HUD de l'avion armé)
        S.mainMenuUi.showRadioMessage(text);
    }
    // Roulette de nez : distance (m) devant l'origine de l'avion, le long de son axe. Sur une catapulte, c'est elle qui est
    // posée sur la navette (avant : l'origine de l'avion, la roulette du F-15 restait ~3 m derrière la navette)
    const noseWheelPoint = new THREE.Vector3();
    function noseWheelAhead() {
        const wheel = carrierAircraft()?.noseWheel() ?? null;
        if (!wheel) return 0;
        wheel.updateWorldMatrix(true, false);
        return -S.aircraft.worldToLocal(wheel.getWorldPosition(noseWheelPoint)).z;
    }
    // Origine de l'avion, roulette de nez à `along` m de la navette au départ de la catapulte (repère monde, x et z)
    function onCatapult(cat, along) {
        const d = along - noseWheelAhead();
        return { x: cat.start.x + cat.direction.x * d, z: cat.start.z + cat.direction.z * d };
    }
    // Catapulte sous l'avion (presque arrêté au départ de la course, à peu près dans l'axe), sinon null. Tolérances
    // larges : une fois dessus, l'avion est accroché et remis exactement dans l'axe (voir updateCarrier)
    function catapultUnder() {
        const p = S.aircraft.position;
        for (const field of S.airport.list) {
            for (const cat of field.catapults ?? []) {
                const dx = p.x - cat.start.x, dz = p.z - cat.start.z;
                const along = dx * cat.direction.x + dz * cat.direction.z + noseWheelAhead();
                const lateral = Math.abs(dx * cat.direction.z - dz * cat.direction.x);
                const yaw = Math.atan2(-cat.direction.x, -cat.direction.z);
                const misaligned = Math.abs(Math.atan2(Math.sin(S.controls.model._groundYaw - yaw), Math.cos(S.controls.model._groundYaw - yaw)));
                if (along > -14 && along < 14 && lateral < 6 && misaligned < THREE.MathUtils.degToRad(20)) return { cat, yaw };
            }
        }
        return null;
    }
    // Fin du lancement (bout de course, envol, crash, remise au départ) : la navette lâche l'avion et revient à son départ
    function releaseShuttle() {
        const cat = carrierOps.launch?.cat;
        carrierOps.launch = null;
        cat?.carrier.releaseShuttle(cat.index);
    }
    function carrierTouchdown() {
        if (!S.SEA || !carrierAircraft()) return;   // (R44 : il se pose où il veut sur le pont, sans brin)
        // Déjà accroché (rebond, puis nouveau toucher) : le brin tient toujours. Avant, ce second toucher, au-delà des brins,
        // comptait comme un « bolter » et libérait l'avion, qui roulait jusqu'au bout du pont et tombait à l'eau
        if (carrierOps.arrest) return;
        const field = S.airport.carrierAt(S.aircraft.position.x, S.aircraft.position.z);
        if (!field) return;
        const { along, lateral } = field.landingAreaAt(S.aircraft.position.x, S.aircraft.position.z);
        if (lateral > 14 || along < -10 || along > 140) return;   // (hors de la piste oblique : simple roulage)
        const realistic = S.carrierRules() === 'realiste';
        const wires = field.wires;
        const caught = realistic ? carrierOps.hook && along > wires[0] - 8 && along < wires.at(-1) + 6 : along < 120;
        if (!caught) {
            carrierMessage(realistic && !carrierOps.hook ? 'BOLTER : crosse rentrée (touche 9), remettez les gaz !' : 'BOLTER : brins manqués, remettez les gaz !', true);
            return;
        }
        const wire = wires.reduce((best, w, i) => (Math.abs(w - along) < Math.abs(wires[best] - along) ? i : best), 0) + 1;
        carrierOps.arrest = { speed: S.controls.getSpeed(), x: S.aircraft.position.x, z: S.aircraft.position.z, stopped: false, wire };
        carrierMessage(`Brin n° ${wire} accroché !`);
    }
    // Fin de catapulte : l'avion passe en vol, dans l'axe, à la vitesse donnée (m/s), un peu montant et nez levé (même
    // passage que FlightModel quand l'aile porte le poids, voir _updateGround)
    let launchGhostUntil = 0;   // (autres joueurs traversables jusque-là après un catapultage, voir checkPlaneCollisions)
    function launchOffDeck(model, cat, speed) {
        launchGhostUntil = performance.now() + 3000;
        model.onGround = false;
        model._settleRoll = model._settlePitch = model._gear = model._gearSpeed = 0;
        model.velocity.set(cat.direction.x, 0, cat.direction.z).normalize().multiplyScalar(speed);
        model.velocity.y = 2;
        model.airspeed = speed;
        model._liftoffBlend = model.assists.smoothLiftoff ? 1 : 0;
        model._liftoffEase = 0;   // (nez et trajectoire arrondis : voir FlightModel, LIFTOFF_EASE_TIME)
        model._weathervaneBlend = 1;
        model._angularVelocity.set(0, 0, 0);
        model._pathAngle = null;
        model._alphaCommand = null;
        model._release = 0;
        // Assiette refaite proprement : dans l'axe de la catapulte, ailes à plat, à l'assiette qu'il avait sur le pont (sans
        // la pente du sol vue au bord du pont, voir FlightModel._groundNormal). Le nez se lève ensuite en vol, en douceur.
        // (Avant : assiette forcée à 8° au lâcher, et 10° deux mètres avant : le nez cabrait d'un coup sec)
        const pitch = model._groundPitch + model._settlePitch;
        model.alpha = model._liftoffAlpha = pitch;
        S.aircraft.quaternion.setFromEuler(new THREE.Euler(pitch, Math.atan2(-cat.direction.x, -cat.direction.z), 0, 'YXZ'));
        S.aircraft.position.y += 0.05;
        model.dispatchEvent({ type: 'liftoff' });
    }
    function updateCarrier(delta) {
        const model = S.controls.model;
        if (S.controls.isCrashed()) {
            releaseShuttle();
            carrierOps.arrest = null;
            return;
        }
        // Coque : sous le niveau du pont, au-dessus du navire (voir controls.groundHeight) -> percutée
        const deck = S.airport.platformAt(S.aircraft.position.x, S.aircraft.position.z);
        if (!S.controls.isOnGround() && deck !== null && S.aircraft.position.y < deck - 3 && S.aircraft.position.y > -3) {
            S.controls.collide('Collision avec le porte-avions');
            return;
        }
        // R44 : ni catapulte ni brins d'arrêt (il décolle et se pose à la verticale)
        if (!carrierAircraft()) {
            releaseShuttle();
            carrierOps.arrest = carrierOps.onCat = null;
            return;
        }
        const realistic = S.carrierRules() === 'realiste';
        if (!realistic) carrierOps.hook = model.gearDown;   // (arcade : crosse sortie avec le train)

        // Brin accroché : l'avion est arrêté en ARREST_DISTANCE m, quels que soient les gaz (pleins gaz au toucher, comme
        // les vrais pilotes, pour repartir en cas de « bolter »), puis tenu (gaz à réduire). Vitesse permise selon le chemin
        // parcouru depuis le brin (décélération constante : v = v0 √(1 - d / D)). Avant, une décélération fixe était retirée
        // à chaque image, mais la poussée du F-15 en postcombustion (~10 m/s²) la compensait en partie : accroché au brin 4,
        // l'avion arrivait au bout du pont et tombait à l'eau. Rebond : le brin tient toujours (avant : il lâchait l'avion)
        const arrest = carrierOps.arrest;
        if (arrest) {
            if (!arrest.stopped) {
                const run = Math.hypot(S.aircraft.position.x - arrest.x, S.aircraft.position.z - arrest.z);
                const allowed = arrest.speed * Math.sqrt(Math.max(0, 1 - run / ARREST_DISTANCE));
                if (S.controls.isOnGround()) model.airspeed = Math.min(model.airspeed, allowed);
                else {
                    const horizontal = Math.hypot(model.velocity.x, model.velocity.z);
                    if (horizontal > allowed) model.velocity.multiply(new THREE.Vector3(allowed / horizontal, 1, allowed / horizontal));
                }
                if (allowed < 1 && S.controls.isOnGround()) {
                    model.airspeed = 0;
                    arrest.stopped = true;
                    if (!realistic) S.controls.throttle = 0;
                    carrierMessage(`Appontage réussi (brin n° ${arrest.wire}) ! Réduisez les gaz pour libérer le brin`);
                }
            } else if (S.controls.isOnGround()) {
                model.airspeed = 0;
                if (S.controls.throttle < 0.25) carrierOps.arrest = null;   // brin libéré
            }
        }

        // Catapulte : lancement en cours
        const launch = carrierOps.launch;
        if (launch) {
            const { cat, yaw } = launch;
            // Vitesse visée : par rapport à l'air (vent de face ou arrière compté). Avant, par rapport au pont : avec du vent
            // arrière (en multijoueur, le vent vient du code de la partie et de la météo du créateur), l'avion arrivait en
            // bout de rampe trop lent pour l'air, ne s'envolait pas et tombait du pont
            const headwind = -(S.wind.vector.x * cat.direction.x + S.wind.vector.z * cat.direction.z);
            const target = Math.max(10, carrierAircraft().launchSpeed() - headwind);
            model._groundYaw = yaw;
            const dx = S.aircraft.position.x - cat.start.x, dz = S.aircraft.position.z - cat.start.z;
            const along = dx * cat.direction.x + dz * cat.direction.z + noseWheelAhead();   // (course de la navette)
            // Bout de course : la navette lâche l'avion, qui quitte le pont lancé (comme une vraie catapulte), même si l'aile
            // ne porte pas encore tout son poids
            if (S.controls.isOnGround() && along >= cat.stroke) {
                launchOffDeck(model, cat, Math.max(model.airspeed, target));
                cat.carrier.moveShuttle(cat.index, cat.stroke);
                releaseShuttle();
                return;
            }
            if (S.controls.isOnGround()) {
                // Tenu dans l'axe de la catapulte, accéléré pour atteindre la vitesse visée en bout de course. Freins
                // (frein de parc, touche tenue) sans effet : la navette tire l'avion. Navette dessinée sous la roulette de
                // nez, au même point (même vitesse, même accélération que l'avion)
                const held = onCatapult(cat, along);
                S.aircraft.position.x = held.x;
                S.aircraft.position.z = held.z;
                cat.carrier.moveShuttle(cat.index, along);
                const remaining = Math.max(1, cat.stroke - along);
                const accel = Math.max(0, target * target - model.airspeed * model.airspeed) / (2 * remaining);
                model.airspeed += (Math.max(accel, 5) + (model.controls?.brake ?? 0) * (model.aircraft?.brakes ?? 0)) * delta;
                if (along >= cat.stroke - 2) model.airspeed = Math.max(model.airspeed, target);
            }
            if (!S.controls.isOnGround() || along > cat.stroke + 5) {
                releaseShuttle();
                launchGhostUntil = performance.now() + 3000;   // (envolé avant le bout de course : de même)
            }
            return;
        }

        // Sur une catapulte : accroché à la navette, l'avion est tenu immobile dans l'axe (barre de retenue) le temps de
        // mettre les gaz, puis lancé. Avant, il n'était que « repéré » arrêté sur la catapulte : en poussant les gaz
        // progressivement (clavier, manette tactile), il roulait avant d'atteindre 80 % et sortait de la catapulte sans
        // être lancé (« catapulte inopérante » pour un joueur, alors qu'elle marchait pour qui mettait plein gaz d'un coup)
        if (!carrierOps.onCat) {
            const found = S.controls.isOnGround() && S.controls.getSpeed() < 6 && !carrierOps.arrest ? catapultUnder() : null;
            if (!found) {
                carrierOps.armed = false;
                return;
            }
            carrierOps.onCat = found;
            carrierOps.armed = false;
            const power = carrierAircraft().power(realistic);
            carrierMessage(realistic ? `Catapulte ${found.cat.index} accrochée : ${power}, puis touche 0 pour le lancement`
                : `Catapulte ${found.cat.index} accrochée : ${power} pour être lancé`);
        }
        const under = carrierOps.onCat;
        if (!S.controls.isOnGround()) {
            carrierOps.onCat = null;
            return;
        }
        const held = onCatapult(under.cat, 0);   // (roulette de nez sur la navette)
        S.aircraft.position.x = held.x;
        S.aircraft.position.z = held.z;
        model._groundYaw = under.yaw;
        model.airspeed = 0;
        const ready = launchPower(realistic) && (!realistic || carrierOps.armed);
        if (!ready) return;
        carrierOps.launch = { cat: under.cat, yaw: under.yaw };
        carrierOps.onCat = null;
        carrierOps.armed = false;
        model._groundYaw = under.yaw;
        S.shake = Math.max(S.shake, 0.6);
        carrierMessage(`Catapulte ${under.cat.index} : lancement !`);
    }
    S.controls.addEventListener('reset', () => {
        releaseShuttle();
        carrierOps.arrest = carrierOps.onCat = null;
    });
    // Avion (pas le R44) sur la carte Mer : touche 9 la crosse d'appontage, touche 0 le lancement de la catapulte (règles
    // réalistes ; en arcade, un message rappelle qu'elles sont automatiques). Ces deux touches ne changent alors plus de
    // caméra, quelles que soient les règles : avant, en arcade, 0 pour lancer la catapulte tournait la vue cabine à gauche
    // (caméra « Côté gauche »)
    function carrierKeys() {
        return S.SEA && Boolean(carrierAircraft());
    }
    window.addEventListener('keydown', (event) => {
        if (!carrierKeys() || event.repeat || S.mainMenuUi.isTypingTarget(event.target) || S.game.choosingSpawn || S.game.inMenu) return;
        const nine = event.code === 'Digit9' || event.code === 'Numpad9', zero = event.code === 'Digit0' || event.code === 'Numpad0';
        if (S.carrierRules() !== 'realiste') {
            if (nine) carrierMessage('Arcade : la crosse sort toute seule avec le train');
            if (zero) carrierMessage(carrierAircraft().arcadeLaunch);
            return;
        }
        if (nine) {
            carrierOps.hook = !carrierOps.hook;
            carrierMessage(carrierOps.hook ? 'Crosse d\'appontage sortie' : 'Crosse d\'appontage rentrée');
        }
        if (zero && carrierOps.onCat) {
            if (!launchPower(true)) {
                carrierMessage(carrierAircraft().powerFirst, true);
            } else carrierOps.armed = true;
        }
    });

    return {
        LAUNCH_SPEED,
        LAUNCH_SPEED_C172,
        carrierOps,
        onCatapult,
        carrierTouchdown,
        get launchGhostUntil() { return launchGhostUntil; },
        updateCarrier,
        carrierKeys,
    };
}
