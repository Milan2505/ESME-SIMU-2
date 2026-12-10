// Caméra : choix du départ, poursuite, cabine, crash (updateCamera) (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : cameraRig.<nom>).
import * as THREE from 'three';
import { towerEye, thresholdEye, flybyEye, trackingFov, aboveGround, followedPlayer, CinemaDirector, NEAR_FIELD } from '../CameraShots.js';

export function installCamera(S) {
    // Sol du jeu en (x, z) : relief, ou pont d'un porte-avions (caméras posées, lot 16)
    const groundAt = (x, z) => Math.max(S.terrain.heightAt(x, z), S.airport.platformAt?.(x, z) ?? -Infinity);
    const _velocity = new THREE.Vector3();
    const _forward = new THREE.Vector3();
    const _toTarget = new THREE.Vector3();

    // Caméra posée (tour, spectateur au seuil, caméra fixe, plans posés du rejeu cinéma) : à spot, regard sur l'appareil,
    // champ de vision qui le garde cadré (molette : zoom)
    function posedCamera(spot, target, zoom) {
        S.camera.position.copy(spot);
        S.camera.up.set(0, 1, 0);
        S.camera.lookAt(target);
        const fov = trackingFov(spot.distanceTo(target), S.CAM_FOV, zoom);
        if (Math.abs(S.camera.fov - fov) > 1e-3) {
            S.camera.fov = fov;
            S.camera.updateProjectionMatrix();
        }
    }
    const normalFov = () => {
        if (S.camera.fov !== S.CAM_FOV) {
            S.camera.fov = S.CAM_FOV;
            S.camera.updateProjectionMatrix();
        }
    };
    // Saut de caméra : historiques du lissage temporel et des nuages repris de zéro (pas de traînée de l'image d'avant)
    const cut = () => S.graphics.resetTemporal();

    // Appareil regardé : le sien, ou celui d'un autre joueur suivi (groupe affiché par RemotePlayers) ; null : parti
    function viewTarget() {
        const id = followedPlayer(S.exterior.mode);
        if (id === null || !S.chaseView) return S.aircraft;
        const plane = S.remotePlayers.planes.get(id);
        return plane?.group ?? null;
    }

    // Caméras extérieures autres que la poursuite (lot 16) : rend false pour la poursuite autour de l'appareil regardé
    function exteriorCamera(snap) {
        const ext = S.exterior;
        const mode = ext.mode;
        if (mode === 'tour') {
            // Tour de l'aérodrome le plus proche de l'appareil (le changement d'aérodrome est une coupe)
            const field = S.airport.nearest(S.aircraft.position.x, S.aircraft.position.z);
            if (!towerEye(field, groundAt, ext.spot)) return false;
            if (ext.field !== field && ext.field !== null && !snap) cut();
            ext.field = field;
        } else if (mode === 'seuil') {
            if (!ext.spotSet) {
                const field = S.airport.nearest(S.aircraft.position.x, S.aircraft.position.z);
                if (!thresholdEye(field, S.aircraft.position, groundAt, ext.spot)) return false;
                ext.spotSet = true;
            }
        } else if (mode === 'fixe') {
            if (!ext.spotSet) {
                ext.spot.copy(S.camera.position);
                ext.spotSet = true;
            }
            aboveGround(ext.spot, groundAt);
        } else return false;
        posedCamera(ext.spot, S.aircraft.position, ext.zoom);
        return true;
    }

    // Poursuite autour d'un appareil (le sien, ou celui d'un joueur suivi) : voir plus bas
    function chaseCamera(target, delta, snap) {
        S._offset.set(0, 0, -1).applyQuaternion(target.quaternion);
        if (snap) S.chaseForward.copy(S._offset);
        else S.chaseForward.lerp(S._offset, 1 - Math.exp(-S.CHASE_STIFFNESS * 0.6 * delta)).normalize();
        const horizontal = Math.hypot(S.chaseForward.x, S.chaseForward.z);
        if (horizontal > 0.2) S.chaseHeading = Math.atan2(-S.chaseForward.x, -S.chaseForward.z);   // (à la verticale : cap gardé)
        const climb = THREE.MathUtils.clamp(Math.atan2(S.chaseForward.y, horizontal), -1.2, 1.2) * 0.5;
        const pitch = THREE.MathUtils.clamp(S.orbit.pitch - climb, -0.6, 1.45);
        S._offset.set(0, 0, S.orbit.distance).applyAxisAngle(S._xAxis, -pitch).applyAxisAngle(S._yAxis, S.chaseHeading + S.orbit.yaw);
        S.camera.position.copy(target.position).add(S._offset);
        S.camera.position.y = Math.max(S.camera.position.y, S.terrain.heightAt(S.camera.position.x, S.camera.position.z) + 2);
        S.camera.up.set(0, 1, 0);
        // Point visé : un peu devant l'avion (dans l'axe lissé), l'avion lui-même quand on tourne autour
        S._lookAt.copy(S.chaseForward).multiplyScalar(-S.CHASE_TARGET.z * Math.max(0, Math.cos(S.orbit.yaw)) * 0.5)
            .add(target.position);
        S._lookAt.y += S.CHASE_TARGET.y;
        S.camera.lookAt(S._lookAt);
    }

    // Rejeu, caméra « Cinéma » (lot 16) : suite de plans choisis par CinemaDirector (poursuites sous plusieurs angles,
    // passage devant une caméra posée sur la trajectoire, tour et spectateur au seuil près d'un aérodrome) ; chaque plan
    // commence par une coupe (historiques temporels repris de zéro)
    const director = new CinemaDirector();
    const cinema = { spot: new THREE.Vector3(), heading: 0, side: 1 };
    function cinemaCamera(delta, snap) {
        const p = S.aircraft.position;
        _velocity.copy(S.controls.model.velocity ?? _velocity.set(0, 0, 0));
        const field = S.airport.nearest(p.x, p.z);
        const nearField = Math.hypot(p.x - field.center.x, p.z - field.center.z) < NEAR_FIELD;
        let passed = false;
        if (director.shot?.kind === 'passage') {
            // Passage fini : appareil à plus de 150 m derrière la caméra (dans le sens de son vol)
            _toTarget.copy(p).sub(cinema.spot);
            const speed = Math.hypot(_velocity.x, _velocity.z);
            passed = speed > 1 && (_toTarget.x * _velocity.x + _toTarget.z * _velocity.z) / speed > 150;
        }
        if (snap) director.reset();
        // (rejeu en pause : le plan en cours reste ; durée des plans en temps de l'écran, quelle que soit la vitesse du rejeu)
        if (director.update(S.replay.player.paused ? 0 : delta, { nearField, hasTower: Boolean(field.towerView), passed })) {
            const shot = director.shot;
            if (shot.kind === 'passage') {
                cinema.side = -cinema.side;
                flybyEye(p, _velocity, groundAt, cinema.spot, cinema.side);
            } else if (shot.kind === 'tour') towerEye(field, groundAt, cinema.spot);
            else if (shot.kind === 'seuil') thresholdEye(field, p, groundAt, cinema.spot);
            snap = true;
            cut();
        }
        const shot = director.shot;
        if (shot.kind !== 'poursuite') {
            posedCamera(cinema.spot, p, 1);
            return;
        }
        // Poursuite du rejeu : angle fixe autour du cap lissé de l'appareil (l'horizon reste droit)
        _forward.set(0, 0, -1).applyQuaternion(S.aircraft.quaternion);
        if (Math.hypot(_forward.x, _forward.z) > 0.2) {
            const heading = Math.atan2(-_forward.x, -_forward.z);
            let diff = heading - cinema.heading;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            cinema.heading += snap ? diff : diff * (1 - Math.exp(-2 * delta));
        }
        _toTarget.set(0, 0, shot.distance).applyAxisAngle(S._xAxis, -shot.pitch).applyAxisAngle(S._yAxis, cinema.heading + shot.yaw);
        S.camera.position.copy(p).add(_toTarget);
        aboveGround(S.camera.position, groundAt, 2);
        S.camera.up.set(0, 1, 0);
        S.camera.lookAt(p);
        normalFov();
    }
    // Caméra du choix du départ : point visé, cap (0 : caméra au sud, regard vers le nord), hauteur angulaire, distance.
    // goal : vers où elle glisse (vues préréglées, souris)
    const SPAWN_VIEWS = {
        ensemble: { label: 'Vue d\'ensemble', target: [250, 0, 20], yaw: 0.35, pitch: 1.05, distance: 720 },
        rwy36:    { label: 'Piste 36 (sud)', target: [220, 0, 300], yaw: 0.5, pitch: 0.42, distance: 170 },
        rwy18:    { label: 'Piste 18 (nord)', target: [220, 0, -300], yaw: Math.PI - 0.5, pitch: 0.42, distance: 170 },
        parking:  { label: 'Parking et hangars', target: [360, 0, 35], yaw: -Math.PI / 2 - 0.4, pitch: 0.55, distance: 190 },
    };
    // Vues données dans le repère de l'aérodrome (piste nord-sud) : placées et tournées comme l'aérodrome choisi
    const spawnViewState = (view, field = S.airport.current) => {
        // (porte-avions : ses propres vues, sous les mêmes noms)
        const key = Object.keys(SPAWN_VIEWS).find((name) => SPAWN_VIEWS[name] === view);
        view = field.spawnViews?.[key] ?? view;
        const p = field.toWorld(view.target[0], view.target[2]);
        // (cible au niveau du terrain : altitude réelle de LFMA sur la carte « Provence »)
        return { target: new THREE.Vector3(p.x, view.target[1] + (field.spawnViews ? 0 : field.elevation ?? 0), p.z), yaw: view.yaw + field.rotation, pitch: view.pitch, distance: view.distance };
    };
    const spawnCam = { ...spawnViewState(SPAWN_VIEWS.ensemble), goal: spawnViewState(SPAWN_VIEWS.ensemble) };
    // Vue préréglée choisie (null : caméra déplacée à la souris) ; snap : sans glissement
    function setSpawnView(name, snap = false) {
        spawnCam.goal = spawnViewState(SPAWN_VIEWS[name]);
        if (snap) Object.assign(spawnCam, spawnViewState(SPAWN_VIEWS[name]));
        markSpawnView(name);
    }
    function markSpawnView(name) {
        for (const button of document.querySelectorAll('#depart-vues button')) button.classList.toggle('actif', button.dataset.vue === name);
    }

    function updateCamera(delta, snap = false) {
        if (S.replay?.camera === 'libre') {
            // Rejeu, caméra libre : orbite autour de l'avion rejoué (souris : tourner, molette : distance, comme au choix du départ)
            const k = snap ? 1 : 1 - Math.exp(-4 * delta);
            const c = spawnCam, goal = spawnCam.goal;
            goal.target.copy(S.aircraft.position);
            c.target.lerp(goal.target, Math.max(k, 0.5));
            c.yaw += (goal.yaw - c.yaw) * k;
            c.pitch += (goal.pitch - c.pitch) * k;
            c.distance += (goal.distance - c.distance) * k;
            S.camera.position.set(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch))
                .multiplyScalar(c.distance).add(c.target);
            S.camera.up.set(0, 1, 0);
            S.camera.lookAt(c.target);
            if (S.camera.fov !== S.CAM_FOV) {
                S.camera.fov = S.CAM_FOV;
                S.camera.updateProjectionMatrix();
            }
            return;
        }
        if (S.replay?.camera === 'cinema') {
            cinemaCamera(delta, snap);
            return;
        }
        if (S.game.inHangar) {
            // Hangar : la caméra tourne lentement autour de l'avion, à hauteur d'homme (cercle de 11 m, dans les murs)
            // (F-15, 19,5 m de long : cercle de 13 m, plus haut, champ plus large)
            const view = S.aircraftLoop().hangarView ?? {};   // (AIRCRAFT_LOOP : F-15)
            const angle = 2.2 + S.clock.elapsedTime * 0.06, radius = view.radius ?? 11;
            const p = S.aircraft.position;
            S.camera.position.set(p.x + Math.cos(angle) * radius, p.y + (view.height ?? 3), p.z + Math.sin(angle) * radius);
            S.camera.up.set(0, 1, 0);
            S.camera.lookAt(p.x, p.y + (view.target ?? 1), p.z);
            const fov = view.fov ?? S.CAM_FOV;
            if (S.camera.fov !== fov) {
                S.camera.fov = fov;
                S.camera.updateProjectionMatrix();
            }
            return;
        }
        if (S.game.inMenu) {
            // Menu principal : survol lent autour de l'aérodrome (un tour en ~4 min)
            const a = S.clock.elapsedTime * 0.026;
            // (porte-avions : autour du navire ; ville : au-dessus des tours)
            const around = S.airport.main.menuView ?? (S.city && { radius: 950, height: 300, target: [0, 90, 0] });
            if (around) {
                const c = S.airport.main.menuView ? S.airport.main.center : S.city.center;
                S.camera.position.set(c.x + Math.cos(a) * around.radius, around.height, c.z + Math.sin(a) * around.radius);
                S.camera.lookAt(c.x, around.target[1], c.z);
            } else {
                S.camera.position.set(215 + Math.cos(a) * 520, 140, 20 + Math.sin(a) * 520);
                S.camera.lookAt(260, 10, 20);
            }
            S.camera.up.set(0, 1, 0);
            if (S.camera.fov !== S.CAM_FOV) {
                S.camera.fov = S.CAM_FOV;
                S.camera.updateProjectionMatrix();
            }
            return;
        }
        if (S.game.choosingSpawn && !S.game.inHangar) {
            // Choix du départ : caméra libre autour d'un point de l'aérodrome (vues préréglées, souris), glisse vers sa cible
            const k = snap ? 1 : 1 - Math.exp(-4 * delta);
            const c = spawnCam, goal = spawnCam.goal;
            c.target.lerp(goal.target, k);
            c.yaw += (goal.yaw - c.yaw) * k;
            c.pitch += (goal.pitch - c.pitch) * k;
            c.distance += (goal.distance - c.distance) * k;
            S.camera.position.set(Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch))
                .multiplyScalar(c.distance).add(c.target);
            S.camera.up.set(0, 1, 0);
            S.camera.lookAt(c.target);
            if (S.camera.fov !== S.CAM_FOV) {
                S.camera.fov = S.CAM_FOV;
                S.camera.updateProjectionMatrix();
            }
            return;
        }
        // (joueur suivi : son appareil, pas l'épave du sien ; parti : retour à la poursuite, voir CameraControls)
        const target = viewTarget();
        if (!target) S.setExteriorCamera('poursuite');
        if (S.controls.isCrashed() && !(S.chaseView && target && target !== S.aircraft)) {
            // Crash : vue extérieure en retrait sur l'épave, quelle que soit la vue choisie
            S.camera.position.lerp(S.crashCamera.position, snap ? 1 : 1 - Math.exp(-2 * delta));
            S.camera.up.set(0, 1, 0);
            S.camera.lookAt(S.crashCamera.target);
        } else if (!S.chaseView) {
            // Œil du pilote dans la cabine, la tête peut tourner
            S.camera.position.copy(S.cockpit.eye).multiplyScalar(S.CABIN_SCALE).add(S.COCKPIT_POSITION).applyMatrix4(S.aircraft.matrixWorld);
            S._headQuaternion.setFromEuler(S._euler.set(S.head.pitch + S.COCKPIT_TILT, S.head.yaw, 0));
            S.camera.quaternion.copy(S.aircraft.quaternion).multiply(S._headQuaternion);
        } else if (!exteriorCamera(snap)) {
            // Caméra de poursuite en orbite autour de l'avion, reste au-dessus du sol. Elle suit exactement la position
            // de l'avion ; seule sa direction autour de lui suit avec un peu de retard (virages, tangage). Lisser la position
            // elle-même la laissait traîner derrière l'avion d'autant plus qu'il allait vite (zoomée à 7 m : ~20 m en vol),
            // puis revenir d'un coup quand il ralentissait ou tournait
            // Stable : elle suit le cap de l'avion (et un peu sa montée), lissés, mais jamais son inclinaison : l'horizon
            // reste droit, l'avion s'incline devant elle. Avant, l'écart caméra-avion tournait avec toute l'orientation de
            // l'avion (roulis compris) : en virage serré ou en boucle, la caméra balançait et se retournait
            // (lot 16 : autour de l'appareil d'un autre joueur quand on le suit ; tour, seuil, fixe : exteriorCamera)
            chaseCamera(target ?? S.aircraft, delta, snap);
        }
        // Secousses (atterrissage, roulage, crash)
        // Vibration continue (sinusoïdes de fréquences non multiples) plutôt qu'un tirage au hasard à chaque image,
        // qui faisait sauter la caméra d'autant plus que les i/s étaient élevées
        if (S.shake > 0.001) {
            // En cabine, le tableau de bord est à 50 cm de l'œil : quelques millimètres le font vibrer nettement
            const amount = S.chaseView ? S.shake : S.shake * 0.3;
            const t = S.clock.elapsedTime;
            S.camera.position.x += amount * 0.5 * (Math.sin(t * 31) + Math.sin(t * 17.3 + 1.1)) * 0.5;
            S.camera.position.y += amount * 0.5 * (Math.sin(t * 37.7 + 2.3) + Math.sin(t * 13.1)) * 0.5;
            S.camera.position.z += amount * 0.5 * (Math.sin(t * 23.9 + 4.2) + Math.sin(t * 19.7 + 0.7)) * 0.5;
        }
    }
    return {
        SPAWN_VIEWS,
        spawnViewState,
        spawnCam,
        setSpawnView,
        markSpawnView,
        updateCamera,
        viewTarget,
        groundAt,
        director,
    };
}
