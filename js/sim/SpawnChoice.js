// Choix du point de départ, de l'aérodrome et de l'avion (hangar), barre de menus (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : spawnUi.<nom>).
import * as THREE from 'three';
import { casToTas } from '../Atmosphere.js';
import { parseFrequency } from '../Avionics.js';

export function installSpawnChoice(S) {
    // --- Choix du point de départ ---------------------------------------------------------------
    // Au lancement (et bouton "Changer de départ") : carte de l'aérodrome, seuils de piste (prêt à décoller) et places
    // de parking libres (avion éteint)
    let currentSpawn = S.airport.spawns[0];
    const spawnDialog = document.getElementById('depart-dialog');
    const spawnList = document.getElementById('depart-liste');
    let spawnHover = null;

    // Cases jaunes virtuelles posées sur les points de départ (visibles seulement pendant le choix) : contour au sol,
    // volume translucide, flèche du cap de départ et numéro au-dessus. Cliquables dans la vue 3D
    const spawnMarkers = new THREE.Group();
    spawnMarkers.visible = false;
    S.scene.add(spawnMarkers);
    // caption : mot écrit à droite du numéro, dans une pastille allongée (porte-avions : « CATAPULTE »)
    function numberSprite(text, caption = '') {
        const canvas = document.createElement('canvas');
        canvas.height = 128;
        canvas.width = caption ? 512 : 128;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffd400';
        ctx.beginPath();
        if (caption) ctx.roundRect(8, 8, canvas.width - 16, 112, 56);
        else ctx.arc(64, 64, 56, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#1a1a1a';
        ctx.stroke();
        ctx.fillStyle = '#1a1a1a';
        ctx.font = 'bold 72px DejaVu Sans, Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 64, 70);
        if (caption) {
            ctx.font = 'bold 50px DejaVu Sans, Arial, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(caption, 116, 68, canvas.width - 140);
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, toneMapped: false, sizeAttenuation: false }));
        sprite.scale.set(0.055 * canvas.width / 128, 0.055, 1);
        sprite.center.set(0.5, -0.35);   // numéro au-dessus de la case (ne la cache pas)
        sprite.renderOrder = 12;
        return sprite;
    }
    // Une case par départ de chaque aérodrome ; seules celles de l'aérodrome choisi sont montrées (voir openSpawnDialog)
    for (const field of S.airport.list) field.spawns.forEach((spawn, i) => {
        const size = 24, height = 8;
        const marker = new THREE.Group();
        marker.position.set(spawn.x, S.terrain.heightAt(spawn.x, spawn.z) + 0.1, spawn.z);   // (porte-avions : sur le pont)
        marker.rotation.y = spawn.heading;
        const fill = new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false });
        const box = new THREE.Mesh(new THREE.BoxGeometry(size, height, size), fill);
        box.position.y = height / 2;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color: 0xffe14d, toneMapped: false }));
        edges.position.copy(box.position);
        // Flèche au sol : direction dans laquelle l'avion sera tourné
        const arrowShape = new THREE.Shape([new THREE.Vector2(0, 10), new THREE.Vector2(5, 3), new THREE.Vector2(1.6, 3), new THREE.Vector2(1.6, -8),
            new THREE.Vector2(-1.6, -8), new THREE.Vector2(-1.6, 3), new THREE.Vector2(-5, 3)]);
        const arrow = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), new THREE.MeshBasicMaterial({ color: 0xffd400, toneMapped: false, depthWrite: false, side: THREE.DoubleSide }));
        arrow.rotation.x = -Math.PI / 2;   // plan (x, y) -> sol ; pointe vers -z (nord local = cap de l'avion)
        arrow.position.y = 0.15;
        // (catapulte d'un porte-avions : « CATAPULTE » à côté du numéro)
        const label = numberSprite(String(i + 1), /^Catapulte/.test(spawn.name) ? 'CATAPULTE' : '');
        label.position.y = height + 10;
        marker.add(box, edges, arrow, label);
        marker.userData = { spawn, fill, edges };
        box.userData.spawn = spawn;
        spawnMarkers.add(marker);
    });
    // (carte « Provence » : cases reposées sur le relief réel une fois chargé ; départ en vol : case à son altitude)
    S.provenceReady.then(() => {
        for (const marker of spawnMarkers.children) {
            const { spawn } = marker.userData;
            marker.position.y = spawn.air ? spawn.air.altitudeFt * 0.3048 : S.terrain.heightAt(spawn.x, spawn.z) + 0.1;
        }
    });

    // Case survolée : plus lumineuse ; les autres pulsent doucement
    const SPAWN_EDGE_HOVER = new THREE.Color(0xffffff), SPAWN_EDGE = new THREE.Color(0xffe14d);   // (pas d'allocation par image)
    function updateSpawnMarkers() {
        if (!spawnMarkers.visible) return;
        const pulse = 0.5 + 0.5 * Math.sin(S.clock.elapsedTime * 3);
        for (const marker of spawnMarkers.children) {
            const hover = marker.userData.spawn === spawnHover;
            marker.userData.fill.opacity = hover ? 0.55 : 0.16 + 0.12 * pulse;
            marker.userData.edges.material.color.setScalar(1).multiply(hover ? SPAWN_EDGE_HOVER : SPAWN_EDGE);
            marker.scale.setScalar(hover ? 1.15 : 1);
        }
        for (const button of spawnList.children) button.classList.toggle('survol', button.dataset.spawn === spawnHover?.id);
    }

    // Case jaune sous le pointeur, dans la vue 3D
    const spawnRaycaster = new THREE.Raycaster();
    function spawnUnderPointer(event) {
        if (!S.game.choosingSpawn || S.game.inHangar) return null;
        const rect = S.view.getBoundingClientRect();
        const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
        spawnRaycaster.setFromCamera(ndc, S.camera);
        const shown = spawnMarkers.children.filter((marker) => marker.visible);   // (cases de l'aérodrome choisi)
        const boxes = shown.map((marker) => marker.children[0]);
        const hit = spawnRaycaster.intersectObjects(boxes, false)[0];
        if (hit) return hit.object.userData.spawn;
        // Au loin, les cases sont petites à l'écran : tolérance autour de leur centre
        let best = null, bestDistance = 40;
        for (const marker of shown) {
            const p = marker.position.clone().project(S.camera);
            const d = Math.hypot((p.x - ndc.x) * rect.width / 2, (p.y - ndc.y) * rect.height / 2);
            if (d < bestDistance) [best, bestDistance] = [marker.userData.spawn, d];
        }
        return best;
    }

    // Régime du gyroscope de l'indicateur de virage (0 -> 1) et état de la pompe, pour les bruits (voir updateSounds)
    let gyroSpin = 0, lastGyroTime = performance.now(), fuelPumpOn = false, beaconWasOn = false;
    let spawnFade = 0;   // montée du son du moteur après un départ (0 -> 1)

    let spawnGroundY = 0;   // altitude (m) du sol au point de départ (pannes : déclencheurs « altitude », voir startFailures)
    // État de l'avion au point de départ : prêt à voler sur la piste, éteint au parking (frein serré, gaz réduits)
    function applySpawnState() {
        S.systems.reset();
        S.startFailures(spawnGroundY);   // (nouveau vol : aucune panne, aucun déclencheur)
        // Toupie déjà lancée sur la piste, arrêtée au parking (pas de ralentissement entendu au départ)
        gyroSpin = currentSpawn.cold ? 0 : 1;
        // (toupies de l'horizon et du conservateur, Gyros.js, lot 11 : de même, lancées ou arrêtées)
        S.gyros.reset(currentSpawn.cold ? 0 : 1);
        spawnFade = 0;
        S.atc.reset(currentSpawn);
        S.avionics.reset(Boolean(currentSpawn.cold));
        // Avion prêt à partir : altimètre déjà calé au QNH du jour ; éteint au parking : calage d'origine (1013), à régler
        if (!currentSpawn.cold) S.avionics.baro = Math.round(S.wind.qnh);
        S.gloveboxOpen = false;
        S.avionics.com1.active = parseFrequency(S.airport.aerodrome.frequencies[S.atc.freq]);
        // Radios réglées sur l'aérodrome de départ : COM 2 sur son Info, NAV 1 et 2 sur son VOR, ILS en attente sur la NAV 1
        S.avionics.com2.active = parseFrequency(S.airport.aerodrome.frequencies.info);
        S.avionics.nav1.active = S.avionics.nav2.active = parseFrequency(S.airport.vor.frequency);
        // (aérodrome sans ILS, LFMA : attente laissée telle quelle ; avant le 01/12/2026, réglée à 0,00)
        if (S.airport.current.ilsFrequency) S.avionics.nav1.standby = parseFrequency(S.airport.current.ilsFrequency);
        S.radioSync.freq = S.atc.freq;
        S.radioSync.code = S.avionics.xpdr.code = S.atc.transponder;
        if (currentSpawn.cold) {
            S.systems.coldAndDark();
            S.controls.throttle = 0;
            // (R44 : pas de frein de parc sur des patins ; le frein rotor se serre à la touche B, voir updateHeli)
            S.controls.parkingBrake = S.systems.brake = !S.aircraftLoop().skids;
        } else {
            // Sur la piste, prêt au décollage : phare d'atterrissage et de roulage (pas sur le R44), strobes, anticollision
            // et feux de navigation allumés (volets : voir runwayFlaps)
            S.controls.parkingBrake = S.systems.brake = false;
            Object.assign(S.systems.switches, S.aircraftLoop().skids ? { land: true, strobe: true, beacon: true, nav: true }
                : { land: true, taxi: true, strobe: true, beacon: true, nav: true });
        }
        S.applyLights();
    }
    // R44 : après chaque remise au départ, le rotor tourne à son régime si le moteur tourne et qu'il est embrayé (prêt à
    // décoller), il est arrêté sinon ; collectif en bas
    function heliReset() {
        if (S.heliSystems.running && S.heliSystems.clutch >= 1) S.heliModel.spinUp();
        else if (S.heliModel.onGround) S.heliModel.rotorSpeed = 0;
        if (S.heliModel.onGround) S.controls.throttle = 0;
    }
    S.controls.addEventListener('reset', () => S.aircraftLoop().reset?.());

    // Départ de piste : volets au 1er cran (10°), déjà sortis. Après chaque remise au point de départ (choix du départ,
    // touche R, après un crash) : la remise à zéro du modèle rentre les volets
    const RUNWAY_FLAP_LEVEL = 1;
    function runwayFlaps() {
        if (currentSpawn.cold || !S.controls.model.onGround) return;
        const model = S.controls.model, levels = model.aircraft.flapLevels;
        S.controls.setFlapLevel(RUNWAY_FLAP_LEVEL);
        model.flaps = levels[RUNWAY_FLAP_LEVEL] / levels[levels.length - 1];
    }
    S.controls.addEventListener('reset', runwayFlaps);

    // Départ : relief proche construit en entier, shaders compilés, cabine affichée : pic de mémoire. Page fermée pendant ces
    // secondes (téléphone) : qualité réduite d'un cran à la réouverture (voir LOAD_MARK). Avant, seuls l'écran de chargement
    // et le chargement du F-15 étaient couverts
    let spawnMarkTimer = 0;
    function spawnAt(spawn) {
        S.markHeavyLoad('depart', true);
        clearTimeout(spawnMarkTimer);
        spawnMarkTimer = setTimeout(() => S.markHeavyLoad('depart', false), 15000);   // (F-15 : sa propre raison, voir setupJet)
        S.watchNewShaders();
        currentSpawn = spawn;
        S.aircraft.position.set(spawn.x, 0, spawn.z);
        S.aircraft.rotation.set(0, spawn.heading, 0);
        if (spawn.catapult) {   // (porte-avions : roulette de nez sur la navette)
            const held = S.onCatapult(spawn.catapult, 0);
            S.aircraft.position.set(held.x, 0, held.z);
        }
        S.syncPlaneModel();
        S.controls.placeOnGround();
        spawnGroundY = S.aircraft.position.y - S.WHEEL_HEIGHT;
        applySpawnState();
        if (spawn.air) placeInFlight(spawn.air);
        S.controls.saveState();
        S.controls.reset();   // repart de là (même chemin que la touche R : caméra, effets, bandeau de crash)
    }

    // Départ en vol (carte « Provence » : au-dessus de la Sainte-Victoire) : { altitudeFt (altitude, ft), speedKt (vitesse
    // indiquée), headingDeg } ; moteur en marche, volets rentrés, trim de croisière, altimètre au QNH (comme startAirborne)
    function placeInFlight({ altitudeFt, speedKt = 100, headingDeg = 0 }) {
        const model = S.controls.model;
        const ground = S.terrain.heightAt(S.aircraft.position.x, S.aircraft.position.z);
        S.aircraft.position.y = Math.max(altitudeFt * 0.3048, ground + 150);
        S.aircraft.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -headingDeg * Math.PI / 180);
        model.restart(false);
        model.throttle = 0.7;
        cruiseState({ speedKt });
        S.avionics.baro = Math.round(S.wind.qnh);
    }
    // Vitesse, volets et trim de croisière du départ en vol, repris après chaque remise au départ (controls.reset : choix du
    // départ, touche R, après un crash), qui remet le modèle à zéro ; avant le 01/12/2026, ils étaient aussitôt écrasés
    // (vitesse de départ en vol du modèle, trim nul). F-15 : jamais sous sa vitesse de départ en vol (100 kt : décroché)
    function cruiseState({ speedKt = 100 }) {
        const model = S.controls.model;
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(S.aircraft.quaternion);
        const tas = Math.max(casToTas(speedKt * 0.514444, S.aircraft.position.y), S.aircraftLoop().airStartFloor ? model.aircraft.airStartSpeed ?? 0 : 0);
        model.velocity.copy(forward).multiplyScalar(tas);
        model.airspeed = tas;
        if (!S.aircraftLoop().planeAircraft) return;   // (R44 : ni volets ni trim)
        model.setFlapLevel(0);
        model.flaps = 0;
        model.trim = THREE.MathUtils.degToRad(14);
    }
    S.controls.addEventListener('reset', () => {
        if (currentSpawn?.air && !S.controls.model.onGround && !S.replay) cruiseState(currentSpawn.air);
    });

    function openSpawnDialog() {
        S.logbook.endFlight('changement de départ');
        spawnList.replaceChildren(...S.airport.spawns.map((spawn, i) => {
            const button = document.createElement('button');
            button.dataset.spawn = spawn.id;
            const number = document.createElement('span');
            number.className = 'depart-numero';
            number.textContent = String(i + 1);
            const text = document.createElement('span');
            text.textContent = spawn.name;
            const detail = document.createElement('small');
            detail.textContent = spawn.detail;
            text.append(detail);
            button.append(number, text);
            button.addEventListener('click', () => chooseSpawn(spawn));
            button.addEventListener('pointerenter', () => { spawnHover = spawn; });
            button.addEventListener('pointerleave', () => { spawnHover = null; });
            return button;
        }));
        spawnDialog.hidden = false;
        // L'avion disparaît du monde (ni visible, ni physique, ni son, ni envoyé aux autres joueurs) jusqu'au choix ;
        // vue en temps réel au-dessus de l'aérodrome, cases jaunes sur les départs possibles
        S.game.spawnChoice();
        S.aircraft.visible = false;
        spawnMarkers.visible = true;
        for (const marker of spawnMarkers.children) marker.visible = marker.userData.spawn.airport === S.airport.current;
        renderAirportTabs();
        S.setSpawnView('ensemble', true);
    }
    // Onglets des aérodromes, en haut du choix du départ : changer d'aérodrome refait la liste et la vue
    const airportTabs = document.getElementById('depart-aerodromes');
    function renderAirportTabs() {
        // Vues préréglées : numéros des pistes de l'aérodrome choisi
        const [first, second] = S.airport.current.runways;
        document.getElementById('depart-carte').hidden = Boolean(S.multiplayer.code);   // (partie : carte de la partie)
        for (const button of spawnViewButtons.children) {
            if (S.airport.current.spawnViews) break;   // (porte-avions : ses propres vues, voir labelSpawnViews)
            if (button.dataset.vue === 'rwy36') button.textContent = `Piste ${first.name}`;
            if (button.dataset.vue === 'rwy18') button.textContent = `Piste ${second.name}`;
        }
        airportTabs.replaceChildren(...S.teams.allowedFields().map((field) => {
            const button = document.createElement('button');
            button.textContent = `${field.label} · ${field.runways.map((rw) => rw.name).join('/')}`;
            button.title = field.description;
            button.classList.toggle('actif', field === S.airport.current);
            button.addEventListener('click', () => {
                selectAirport(field);
                openSpawnDialog();
                button.blur();
            });
            return button;
        }));
    }
    // Boutons des vues préréglées (au-dessus de la liste des départs) ; survoler un départ de la liste n'y bouge pas
    const spawnViewButtons = document.getElementById('depart-vues');
    for (const [name, v] of Object.entries(S.SPAWN_VIEWS)) {
        const button = document.createElement('button');
        button.textContent = v.label;
        button.dataset.vue = name;
        button.addEventListener('click', () => { S.setSpawnView(name); button.blur(); });
        spawnViewButtons.append(button);
    }
    // Noms des vues selon le terrain choisi (porte-avions : catapultes, piste oblique, pont arrière)
    function labelSpawnViews() {
        for (const button of spawnViewButtons.children) {
            button.textContent = (S.airport.current.spawnViews ?? S.SPAWN_VIEWS)[button.dataset.vue]?.label ?? button.textContent;
        }
    }
    S.airport.addEventListener('change', labelSpawnViews);
    labelSpawnViews();

    function closeSpawnDialog() {
        leaveHangar();
        spawnDialog.hidden = true;
        S.game.fly();
        spawnHover = null;
        spawnMarkers.visible = false;
        S.aircraft.visible = true;
        S.view.style.cursor = '';
    }

    function chooseSpawn(spawn) {
        closeSpawnDialog();
        spawnAt(spawn);
        S.view.focus();
        setMenuBar(true);
    }

    // Barre de menus (Commandes, Météo, Carte, Tour, En ligne, Profil, Paramètres) : affichée en début de partie, Échap la
    // cache ou la réaffiche. Pas pendant le menu principal, au hangar, au choix du départ, ni quand une fenêtre est ouverte (Échap
    // la ferme) ; un menu déroulé est d'abord refermé (voir closeMenus)
    const escapeHint = document.getElementById('astuce-echap');
    let escapeHintTimer = 0;
    function showEscapeHint() {
        if (S.simulatorElement.classList.contains('barre')) return;
        escapeHint.classList.remove('cache');
        clearTimeout(escapeHintTimer);
        escapeHintTimer = setTimeout(() => escapeHint.classList.add('cache'), 5000);
    }
    function setMenuBar(visible) {
        S.simulatorElement.classList.toggle('barre', visible);
        if (!visible) S.closeMenus();
        else {
            escapeHint.classList.add('cache');
            fitMenuBar();
        }
    }
    // Barre du haut : la même que sur ordinateur (mêmes cases, libellés et couleurs). Si elle dépasse la largeur de
    // l'écran, texte et marges de toutes les cases sont réduits d'un même facteur jusqu'à ce qu'elle tienne (voir
    // css/). Si le texte devenait trop petit pour être lu (tablette en portrait), la barre passe sur deux lignes
    // (rien n'est masqué ni regroupé). Refait au redimensionnement, au changement d'orientation et quand un libellé change
    // (fréquence, nombre de joueurs, météo)
    const MENU_BAR_READABLE = 0.7;   // en dessous (texte < ~10 px), deux lignes plutôt qu'une
    const MENU_BAR_MIN_SCALE = 0.45;
    const menuBarCells = ['commandes', 'météo', 'carte-case', 'atc-case', 'online', 'profil', 'paramètre', 'masse-bouton',
        'mode-photo', 'barre-plein-ecran', 'quitter-partie'].map((id) => document.getElementById(id));
    // Facteur de réduction pour que la barre tienne dans la largeur (dans sa disposition actuelle)
    function shrinkMenuBar() {
        const style = S.simulatorElement.style;
        const box = S.simulatorElement.getBoundingClientRect();
        const limit = box.right - (parseFloat(getComputedStyle(S.simulatorElement).paddingRight) || 0);
        const span = () => {
            const cells = menuBarCells.filter((cell) => cell.offsetWidth > 0).map((cell) => cell.getBoundingClientRect());
            return { left: Math.min(...cells.map((r) => r.left)), right: Math.max(...cells.map((r) => r.right)) };
        };
        let scale = 1;
        style.setProperty('--barre-echelle', '1');
        for (let i = 0; i < 6; i++) {
            const { left, right } = span();
            if (right <= limit + 0.5) break;
            // Les bordures ne rétrécissent pas : on vise un peu plus bas que la simple règle de trois
            scale = Math.max(MENU_BAR_MIN_SCALE, scale * ((limit - left) / (right - left)) * 0.98);
            style.setProperty('--barre-echelle', scale.toFixed(3));
            if (scale === MENU_BAR_MIN_SCALE) break;
        }
        return scale;
    }
    function fitMenuBar() {
        if (!S.simulatorElement.classList.contains('barre')) return;
        S.simulatorElement.classList.remove('barre-2-lignes');
        if (shrinkMenuBar() >= MENU_BAR_READABLE) return;
        S.simulatorElement.classList.add('barre-2-lignes');
        shrinkMenuBar();
    }
    let menuBarFitQueued = false;
    function queueFitMenuBar() {
        if (menuBarFitQueued) return;
        menuBarFitQueued = true;
        requestAnimationFrame(() => { menuBarFitQueued = false; fitMenuBar(); });
    }
    window.addEventListener('resize', queueFitMenuBar);
    window.addEventListener('orientationchange', queueFitMenuBar);
    document.fonts?.ready.then(queueFitMenuBar);
    const menuBarObserver = new MutationObserver(queueFitMenuBar);
    for (const cell of menuBarCells) menuBarObserver.observe(cell, { childList: true, characterData: true, subtree: true });
    window.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || event.repeat) return;
        if (event.target?.id === 'tchat-saisie') return;   // Échap ferme le champ du tchat (voir Chat.js)
        if (S.replay && !document.querySelector('dialog[open]')) { S.logbook.stopReplay(); return; }
        if (document.querySelector('dialog[open]')) return;
        if (S.menus.some((menu) => menu.contains(S.menuContent.get(menu)) && !S.menuContent.get(menu).hidden)) return;   // Échap referme d'abord le menu
        // … puis le panneau P (fluidité, journal, anomalies), avant de cacher la barre ; à chaque écran, menus compris (il ne
        // se refermait pas par Échap aux écrans cartes, aérodrome et hangar : Milan, 11/12/2026)
        if (!S.perfPanel.hidden) { S.settings.set('perf', false); event.stopPropagation(); return; }   // (pas aussi l'Échap d'un écran)
        if (S.game.inMenu || S.game.inHangar || !spawnDialog.hidden || !airportPanel.hidden) return;
        const visible = !S.simulatorElement.classList.contains('barre');
        setMenuBar(visible);
        if (!visible) showEscapeHint();   // barre cachée : rappel pour la retrouver
    }, true);

    S.view.addEventListener('pointermove', (event) => {
        if (!S.game.choosingSpawn) return;
        spawnHover = spawnUnderPointer(event);
        S.view.style.cursor = spawnHover ? 'pointer' : '';
    });
    S.view.addEventListener('click', (event) => {
        if (S.dragDistance > 6) return;   // fin d'un glisser de la caméra, pas un clic
        const spawn = spawnUnderPointer(event);
        if (spawn) chooseSpawn(spawn);
    });
    // Échap : on garde le départ en cours
    window.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !spawnDialog.hidden) {
            closeSpawnDialog();
            S.updateCamera(0, true);
            S.view.focus();
        }
    });
    document.getElementById('depart').addEventListener('click', (event) => {
        S.closeMenus();
        openSpawnDialog();
        event.currentTarget.blur();
    });
    // Retours en arrière depuis le vol (menu Commandes, panneau SOL de la tablette), le choix du départ ou le hangar : au
    // hangar (changer d'avion, de livrée) ou au choix de l'aérodrome. Avant, une fois en vol, seul le départ se changeait :
    // pour prendre un autre avion, il fallait repasser par le menu principal (et quitter la partie multijoueur)
    function leaveFlightScreens() {
        S.logbook.endFlight('retour au hangar ou à l\'aérodrome', { propose: false });
        S.cancelCrashReturn();
        if (S.initiation?.active) S.initiation.stop();   // (la leçon se fait sur le Cessna, au départ prévu)
        S.closeMenus();
        setMenuBar(false);
        S.tabletPanels?.closeAll();
        spawnDialog.hidden = true;
        spawnHover = null;
        spawnMarkers.visible = false;
        S.view.style.cursor = '';
    }
    function backToHangar() {
        if (S.teams.wardog() && S.multiplayer.team) return S.openTeamHangar();   // (en F-15, au terrain de l'équipe)
        leaveFlightScreens();
        openHangar();
    }
    function backToAirportChoice() {
        leaveFlightScreens();
        leaveHangar();
        openAirportChoice();
    }
    for (const [id, action] of [['retour-hangar', backToHangar], ['depart-hangar', backToHangar], ['retour-aerodrome', backToAirportChoice],
        ['hangar-aerodromes', backToAirportChoice]]) {
        document.getElementById(id).addEventListener('click', (event) => {
            action();
            event.currentTarget.blur();
        });
    }
    // Hangar : au lancement, l'avion est présenté dans le hangar de l'aéro-club, éteint, portes ouvertes et plafonniers
    // allumés (l'avion est tout près des portes, voir Airport.updateHangars). À côté : livrée et immatriculation ; le
    // bouton passe au choix du départ. Comme pendant le choix du départ, rien ne bouge (ni physique, ni son, ni réseau)
    // Aérodrome choisi : départs, hangar, tour de contrôle, radios ; le départ par défaut devient sa première piste
    function selectAirport(field) {
        S.airport.setCurrent(field);
        if (currentSpawn.airport !== S.airport.current) currentSpawn = S.airport.current.spawns[0];
    }

    // Choix de l'aérodrome (après Vol libre / Multijoueur, avant le hangar) : une case par terrain (pistes, fréquences,
    // balises) ; la survoler y amène la caméra, la cliquer ouvre son hangar
    const airportPanel = document.getElementById('aerodrome-panneau');
    const airportList = document.getElementById('aerodrome-liste');
    function openAirportChoice() {
        S.cancelCrashReturn();
        S.game.leaveHangar();
        hangarPanel.hidden = true;
        spawnDialog.hidden = true;
        S.game.airportChoice();
        S.aircraft.visible = false;
        spawnMarkers.visible = false;
        airportPanel.hidden = false;
        S.setSpawnView('ensemble', true);
        // (Wardog : seulement les terrains tenus par notre équipe)
        const allowed = S.teams.allowedFields();
        if (!allowed.includes(S.airport.current)) selectAirport(allowed[0]);
        airportList.replaceChildren(...S.airport.list.filter((field) => allowed.includes(field)).map((field, i) => {
            const button = document.createElement('button');
            const number = document.createElement('span');
            number.className = 'depart-numero';
            number.textContent = String(i + 1);
            const text = document.createElement('span');
            text.textContent = `${field.aerodrome.name} (${field.aerodrome.icao})`;
            const detail = document.createElement('small');
            detail.textContent = `${field.description} · pistes ${field.runways.map((rw) => rw.name).join(' / ')} · `
                + `Tour ${field.aerodrome.frequencies.tower} · VOR ${field.vor.ident} ${field.vor.frequency}${field.ilsFrequency ? ` · ILS ${field.ilsFrequency}` : " · pas d'ILS"}`;
            text.append(detail);
            button.append(number, text);
            button.classList.toggle('survol', field === S.airport.current);
            button.addEventListener('pointerenter', () => {
                // Saut direct (sans survol de la carte entre les deux : le relief n'aurait pas le temps d'être construit)
                S.spawnCam.goal = S.spawnViewState(S.SPAWN_VIEWS.ensemble, field);
                Object.assign(S.spawnCam, S.spawnViewState(S.SPAWN_VIEWS.ensemble, field));
                S.markSpawnView(null);
            });
            button.addEventListener('click', () => {
                selectAirport(field);
                openHangar();
            });
            return button;
        }));
    }
    document.getElementById('aerodrome-menu').addEventListener('click', () => {
        airportPanel.hidden = true;
        openMainMenu();
    });

    const hangarPanel = document.getElementById('hangar-panneau');
    let viewBeforeHangar = null;
    let hangarCanopyTimer = 0;
    // Appareil au milieu du hangar de l'aérodrome choisi, nez vers les portes, roues (patins) sur le sol du hangar : hauteur
    // des roues de l'appareil du moment (WHEEL_HEIGHT, minAltitude : placeOnGround)
    function placeInHangar() {
        const hangar = S.airport.hangars[0];   // (aérodrome choisi)
        S.aircraft.position.set(hangar.spot.x, 0, hangar.spot.z);
        S.aircraft.rotation.set(0, hangar.spot.heading, 0);
        S.controls.placeOnGround();
        S.aircraft.position.y += 0.05;   // sol du hangar, un peu au-dessus du terrain
    }
    function openHangar() {
        const entering = !S.game.inHangar;   // (changement d'avion au hangar : rouvert sans en sortir)
        S.game.hangar();
        airportPanel.hidden = true;
        hangarPanel.hidden = false;
        S.systems.reset();
        S.systems.coldAndDark();
        S.controls.throttle = 0;
        S.applyLights();
        placeInHangar();
        S.aircraft.visible = true;
        // F-15 : verrière d'abord ouverte, puis elle se ferme sous les yeux du joueur (animation, sans bruit au hangar)
        clearTimeout(hangarCanopyTimer);
        if (S.aircraftLoop().canopy) {
            S.jetCanopy = 1;
            hangarCanopyTimer = setTimeout(() => {
                if (S.game.inHangar && S.aircraftLoop().canopy) S.jetSystems.switches.canopy = false;
            }, 1200);
        }
        // Vue extérieure (en vue cabine, la carrosserie est masquée)
        // (vue d'avant le hangar gardée quand on change d'avion au hangar ; avant le 01/12/2026, oubliée)
        if (entering) viewBeforeHangar = S.chaseView;
        if (!S.chaseView) {
            S.chaseView = true;
            S.updateView();
        }
        // Variantes de nuit de l'appareil en tâche de fond, s'il en manque (voir nightLightsInBackground ; Partir les attend)
        S.nightLightsInBackground();
    }
    function leaveHangar() {
        if (!S.game.inHangar) return;
        S.game.leaveHangar();
        hangarPanel.hidden = true;
        if (viewBeforeHangar === false) {
            S.chaseView = false;
            S.updateView();
        }
    }
    // Choix de l'avion au hangar : Cessna 172 ou F-15C (chargé à la première demande, ~11 Mo)
    const aircraftButtons = [...document.querySelectorAll('#hangar-avions [data-avion]')];
    const HANGAR_DESCRIPTIONS = {
        c172: "Cessna 172 de l'aéro-club, au hangar. Personnalisez-le avant de partir.",
        f15: 'F-15C Eagle, au hangar, éteint. Mise en route : BATT, JFS, ENG MASTER, puis lancement de '
            + 'chaque réacteur (voir le manuel). Train : touche Y, aérofrein : U, postcombustion : gaz au-delà de 85 %.',
        r44: 'Robinson R44 Raven II, au hangar, éteint. Mise en route : MASTER BATT, gaz fermés, clé sur START ; '
            + 'moteur parti : CLUTCH (touche T), puis gaz (U) vers 80 % et GOVERNOR (touche G). Collectif : Espace / Ctrl, '
            + 'cyclique : Z Q S D, palonniers : A / E. Aide au stationnaire : menu Paramètres.',
    };
    let aircraftChanging = false;   // (appareil en chargement ou en préparation : boutons du choix grisés, voir plus bas)
    function updateAircraftChoice() {
        // Wardog : F-15 seulement (le Cessna n'est pas fait pour le combat) : la case du Cessna est retirée du hangar
        const jetOnly = Boolean(S.multiplayer.code) && S.multiplayer.mode === 'wardog';   // (pas wardog() : appelé dès le chargement)
        for (const button of aircraftButtons) {
            button.classList.toggle('actif', button.dataset.avion === S.aircraftType);
            button.hidden = jetOnly && button.dataset.avion !== 'f15';
            button.disabled = button.hidden || aircraftChanging;
        }
        // Wardog : le terrain est celui de l'équipe, pas de choix de l'aérodrome
        for (const id of ['hangar-aerodromes', 'retour-aerodrome']) document.getElementById(id).hidden = jetOnly;
        document.getElementById('hangar-description').textContent = HANGAR_DESCRIPTIONS[S.aircraftType];
        // Immatriculation : peinte sur le Cessna ; sur le F-15, le numéro est celui de la livrée (indicatif radio seulement)
        for (const input of S.atcWindow.registrationInputs) input.title = S.aircraftLoop().registrationTitle ?? '';
    }
    for (const button of aircraftButtons) {
        button.addEventListener('click', async () => {
            const type = button.dataset.avion;
            if (type === S.aircraftType) return;
            const label = button.textContent;
            // (boutons du hangar, Partir compris, grisés pendant le chargement : avant le 01/12/2026, partir pendant le
            // chargement du F-15 ou du R44 faisait changer l'appareil en plein vol à la fin du chargement)
            const hangarButtons = [...hangarPanel.querySelectorAll('button:not([disabled])')];
            for (const b of hangarButtons) b.disabled = true;
            aircraftChanging = true;
            if ((type === 'f15' && !S.jetModel) || (type === 'r44' && !S.heliCockpit.ready)) button.textContent = 'Chargement…';
            try {
                await S.setAircraftType(type);
                // Nouvel appareil posé sur le sol du hangar dès qu'il est montré : setAircraftType le rend visible et change la
                // hauteur de ses roues sans le déplacer ; avant le 12/12/2026, il restait à la hauteur de l'ancien pendant toute
                // sa préparation, jusqu'à openHangar (F-15 enfoncé de 1,23 m pendant 3 s au premier choix, Cessna 1,18 m en
                // l'air en venant du F-15 : docs/hangar-enquete.md, cause 1). Posé avant toute image : setAircraftType a fini
                // sans rendre la main au navigateur depuis qu'il l'a montré (suite de l'await : microtâche, avant l'image
                // suivante). Aussi quand la préparation échoue (cause 2 : openHangar sauté)
                if (S.game.inHangar) placeInHangar();
                // Programmes, ombres et textures de l'appareil prêts avant de pouvoir partir (voir prepareAircraft) : tous les
                // boutons du hangar grisés pendant ce temps (openHangar, après, remet ceux du choix de l'appareil). Variantes
                // de nuit : après, en tâche de fond (openHangar), attendues au départ (bouton Partir)
                if (type === S.aircraftType) await S.prepareAircraft({ night: false });
                if (S.game.inHangar) openHangar();   // l'avion choisi, éteint, au milieu du hangar
            } catch (error) {
                console.error(error);
                S.mainMenuUi.showRadioMessage(`${type === 'r44' ? 'R44' : 'F-15'} : chargement impossible (vérifiez la connexion), réessayez`);
            } finally {
                button.textContent = label;
                aircraftChanging = false;
                for (const b of hangarButtons) b.disabled = false;
                updateAircraftChoice();   // (Wardog : Cessna toujours grisé)
                button.blur();
            }
        });
    }

    // Partir : variantes de nuit de l'appareil finies d'abord (tâche de fond lancée par openHangar, le plus souvent déjà
    // finie pendant que le joueur regardait l'appareil) : rien de ce travail ne passe en vol (cause A bis de
    // docs/images-premier-vol.md). Boutons du hangar grisés pendant l'attente, comme pendant un changement d'appareil
    const departButton = document.getElementById('hangar-partir');
    departButton.addEventListener('click', async () => {
        const pending = S.nightLightsPending();
        if (pending) {
            const hangarButtons = [...hangarPanel.querySelectorAll('button:not([disabled])')];
            for (const b of hangarButtons) b.disabled = true;
            aircraftChanging = true;
            const label = departButton.textContent;
            departButton.textContent = 'Préparation…';
            try {
                await pending;
            } finally {
                departButton.textContent = label;
                aircraftChanging = false;
                for (const b of hangarButtons) b.disabled = false;
                updateAircraftChoice();
            }
            if (!S.game.inHangar) return;
        }
        leaveHangar();
        openSpawnDialog();
    });

    // Menu principal : au lancement (et depuis le menu Commandes), par-dessus la page ; derrière, l'aérodrome en direct,
    // survolé lentement. Vol libre et Multijoueur mènent au hangar, puis au choix du départ ; Initiation part directement
    const mainMenu = document.getElementById('menu-principal');
    // (menuUi : setPhotoMode et checkVersion ; au lancement, passés par installMainMenu avant que mainMenuUi existe ;
    // premier paramètre : l'événement quand c'est un écouteur)
    function openMainMenu(_event, menuUi = S.mainMenuUi) {
        // (lancement : appelé par installMainMenu, carnet pas encore installé ; rien n'est alors enregistré et endFlight
        // ne ferait rien)
        if (S.recorder.recording) S.logbook.endFlight('retour au menu', { propose: false });
        S.cancelCrashReturn();
        if (S.initiation?.active) S.initiation.stop();
        // Le menu ne garde rien du vol : fenêtre radio fermée, contrôleurs remis à zéro (émission coupée), journal vidé
        S.atc.reset();
        S.atc.clearLog();
        document.getElementById('atc').hidden = true;
        document.getElementById('atc-bouton').setAttribute('aria-pressed', 'false');
        document.getElementById('atc-sous-titre').hidden = true;
        S.game.leaveHangar();
        hangarPanel.hidden = true;
        airportPanel.hidden = true;
        document.getElementById('carte-panneau').hidden = true;
        // (vidéo du choix de la carte : retirée, et la scène de nouveau dessinée)
        S.mapPreviewCovers = false;
        const preview = document.getElementById('carte-apercu');
        preview.classList.remove('visible');
        preview.pause();
        preview.hidden = true;
        spawnDialog.hidden = true;
        spawnMarkers.visible = false;
        S.game.menu();
        // Voix réalistes rendues : fil de calcul et modèles (~530 Mo réels) arrêtés au menu, où rien n'est dit ; préparées de
        // nouveau à la sortie du menu (RadioVoices.enterGame, closeMainMenu ; US-183, V2)
        S.radioVoices.leaveGame();
        S.aircraft.visible = false;
        mainMenu.hidden = false;
        S.showFullscreenGuideOnce();
        setMenuBar(false);
        menuUi.setPhotoMode(false);
        document.getElementById('mp-multi-detail').textContent = S.multiplayer.code
            ? `Partie ${S.multiplayer.code} en cours` : 'Partie privée entre amis';
        document.getElementById('mp-vol-libre').focus();
        menuUi.checkVersion();
    }
    return {
        get currentSpawn() { return currentSpawn; },
        spawnDialog,
        spawnMarkers,
        updateSpawnMarkers,
        get gyroSpin() { return gyroSpin; }, set gyroSpin(v) { gyroSpin = v; },
        get lastGyroTime() { return lastGyroTime; }, set lastGyroTime(v) { lastGyroTime = v; },
        get fuelPumpOn() { return fuelPumpOn; }, set fuelPumpOn(v) { fuelPumpOn = v; },
        get beaconWasOn() { return beaconWasOn; }, set beaconWasOn(v) { beaconWasOn = v; },
        get spawnFade() { return spawnFade; }, set spawnFade(v) { spawnFade = v; },
        applySpawnState,
        heliReset,
        spawnAt,
        placeInFlight,
        closeSpawnDialog,
        escapeHint,
        setMenuBar,
        leaveFlightScreens,
        selectAirport,
        airportPanel,
        openAirportChoice,
        openHangar,
        leaveHangar,
        updateAircraftChoice,
        mainMenu,
        openMainMenu,
    };
}
