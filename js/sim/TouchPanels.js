// Panneaux de l'écran de vol sur tablette et téléphone (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : touchPanels.<nom>).
import { isTablet } from '../Device.js';
import { countHelpFlight } from '../WeaponHelp.js';

export function installTouchPanels(S) {
    // --- Panneaux de l'écran de vol sur tablette et téléphone --------------------------------------------------------------
    // Sur un écran tactile, les jauges remontent au-dessus du manche et des gaz, et la colonne SOL / SYSTÈMES / RADIO occupe
    // le haut à droite : à leurs places fixes, le tableau des scores (Wardog), le tchat et le panneau des dégâts passaient
    // dessus (et dessous les uns des autres sur téléphone). Ils sont posés ici dans une place libre : hors des jauges, de la
    // rose des caps, des commandes tactiles, des boutons de l'iPad, des cartes d'armes et les uns des autres
    const OVERLAY_MARGIN = 8, OVERLAY_STEP = 8;
    const overlaps = (a, b) => a.x < b.x + b.w + OVERLAY_MARGIN && b.x < a.x + a.w + OVERLAY_MARGIN
        && a.y < b.y + b.h + OVERLAY_MARGIN && b.y < a.y + a.h + OVERLAY_MARGIN;
    const rectOf = (node) => {
        if (!node || node.hidden || !node.offsetWidth) return null;
        const r = node.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    // Première place libre de taille w × h dans bounds, de haut en bas ; sur une même hauteur, la plus à gauche (side 'left')
    // ou la plus à droite ('right'). Aucune : null
    function freeSpot(w, h, bounds, obstacles, side) {
        const xMin = bounds.x + OVERLAY_MARGIN, xMax = bounds.x + bounds.w - w - OVERLAY_MARGIN;
        for (let y = bounds.y + OVERLAY_MARGIN; y <= bounds.y + bounds.h - h - OVERLAY_MARGIN; y += OVERLAY_STEP) {
            for (let i = 0; xMin + i * OVERLAY_STEP <= xMax + OVERLAY_STEP - 1; i++) {
                const x = side === 'left' ? Math.min(xMax, xMin + i * OVERLAY_STEP) : Math.max(xMin, xMax - i * OVERLAY_STEP);
                const spot = { x, y, w, h };
                if (!obstacles.some((o) => overlaps(spot, o))) return spot;
            }
        }
        return null;
    }
    function layoutTouchOverlays() {
        if (!S.simulatorElement.classList.contains('jeu')) return;
        const area = S.simulatorElement.getBoundingClientRect(), screen = S.view.getBoundingClientRect();
        const bounds = { x: screen.left, y: screen.top, w: screen.width, h: screen.height };
        const obstacles = [];
        const hud = document.getElementById('hud');
        if (!hud.hidden && S.flightHud.boxes) {
            const r = hud.getBoundingClientRect();
            for (const b of S.flightHud.boxes) obstacles.push({ x: r.left + b.x, y: r.top + b.y, w: b.w, h: b.h });
        }
        const tactile = document.getElementById('tactile');
        if (!tactile.hidden) for (const node of tactile.children) obstacles.push(rectOf(node));
        const column = rectOf(document.querySelector('.tb-colonne'));
        // Jauges de droite du HUD : à gauche de ces boutons s'ils sont à leur hauteur (voir FlightHud.topRightReserve)
        const hudRect = hud.getBoundingClientRect();
        S.flightHud.topRightReserve = column ? { left: column.x - hudRect.left, bottom: column.y + column.h - hudRect.top } : null;
        obstacles.push(column, rectOf(document.getElementById('moniteur')), rectOf(document.getElementById('ils-bouton')),
            rectOf(document.getElementById('alarmes-f15')), ...[...document.getElementById('nav-zone').children].map(rectOf));
        // Cartes d'armes (en haut, au centre) : sous les boutons de l'iPad s'ils sont en ligne au-dessus (téléphone)
        const cardsWidth = Math.min(3 * 180 + 24, screen.width - 24);
        const cardsLeft = screen.left + (screen.width - cardsWidth) / 2;
        const underColumn = column && column.y + column.h - screen.top < 100 && column.x < cardsLeft + cardsWidth && column.x + column.w > cardsLeft;
        S.weaponHud.layout.top = underColumn ? Math.max(0, column.y + column.h - screen.top + 6 - 18) : 0;
        const cards = S.weaponHud.areas.cards;
        if (cards) obstacles.push({ x: screen.left + cards.x, y: screen.top + cards.y, w: cards.w, h: cards.h });
        const place = (node, w, h, side) => {
            const spot = freeSpot(w, h, bounds, obstacles.filter(Boolean), side);
            if (!spot) return null;
            obstacles.push(spot);
            if (node) Object.assign(node.style, { left: `${spot.x - area.left}px`, top: `${spot.y - area.top}px` });
            return spot;
        };
        // Tableau des scores : en haut à droite de préférence (comme sur ordinateur)
        if (!S.teams.scoresPanel.hidden) place(S.teams.scoresPanel, S.teams.scoresPanel.offsetWidth, S.teams.scoresPanel.offsetHeight, 'right');
        // Dégâts (place gardée dès qu'il est affiché) : à gauche, sous la rose des caps de préférence
        if (S.weaponHud.areas.damage || S.damage.damaged) {
            const size = S.weaponHud.damageSize.w ? S.weaponHud.damageSize : { w: 162, h: 138 };
            const spot = place(null, size.w, size.h, 'left');
            S.weaponHud.layout.damage = spot ? { x: spot.x - screen.left, y: spot.y - screen.top } : null;
        }
        // Tchat : place réservée pour quelques messages (sinon il sauterait d'une place à l'autre à chaque message)
        // Faute de place (téléphone), plus étroit et moins haut
        const chatPanel = document.getElementById('tchat');
        if (!chatPanel.hidden) {
            for (const [w, h] of [[320, 90], [240, 64], [180, 64]]) {
                const width = Math.min(w, screen.width * 0.45);
                const spot = place(null, width, h, 'left');
                if (!spot) continue;
                Object.assign(chatPanel.style, { left: `${spot.x - area.left}px`, top: `${spot.y - area.top}px`, width: `${width}px` });
                break;
            }
        }
    }
    if (isTablet()) setInterval(layoutTouchOverlays, 250);
    // Nouveau départ : avion réparé, réarmé
    S.controls.addEventListener('reset', () => {
        S.combat.deathReported = false;
        S.damage.reset();
        S.weapons.rearm();
        S.ownSmoke.jump();
    });

    // Alarmes du F-15 (F15Warnings.js) : voyants du cockpit, voix, HUD ; en vue extérieure, voyants allumés en haut de l'écran
    const f15AlarmPanel = document.getElementById('alarmes-f15');
    let f15AlarmText = '';
    function updateF15Warnings(frameDelta) {
        const delta = Math.min(frameDelta, 0.1);
        // (rejeu : aucune alarme, AlarmGate.js)
        const active = Boolean(S.aircraftLoop().warnings) && !S.game.choosingSpawn && !S.game.inMenu && !S.game.inHangar && !S.replay;
        S.f15Warnings.volume = S.chaseView ? 0.8 : 1;
        S.f15Warnings.update(delta, active ? {
            powered: S.jetSystems.busPowered, airborne: !S.controls.isOnGround(), crashed: S.controls.isCrashed(),
            position: S.aircraft.position, velocity: S.controls.model.velocity, ground: (x, z) => S.terrain.heightAt(x, z),
            wheelHeight: S.WHEEL_HEIGHT, speed: S.controls.getSpeed(), g: S.controls.model.loadFactor, mass: S.controls.model.mass,
            mach: S.controls.model.mach, gear: S.controls.model.gearPosition, speedbrake: S.controls.model.speedbrake,
            canopy: S.jetCanopy, fuelKg: S.jetSystems.fuelKg, engines: S.jetSystems.engines, systemWarnings: S.jetSystems.warnings,
            jfsLow: S.jetSystems.jfsRunning && !S.jetSystems.jfsReady, damage: S.damage,
        } : null);
        const show = active && S.chaseView && !S.controls.isCrashed() && !S.simulatorElement.classList.contains('photo');
        const items = show ? S.f15Warnings.list() : [];
        const text = items.map((i) => `${i.warning ? '!' : ''}${i.label}`).join('|');
        if (text !== f15AlarmText) {
            f15AlarmText = text;
            f15AlarmPanel.replaceChildren(...items.map((item) => {
                const span = document.createElement('span');
                span.textContent = item.label;
                if (item.warning) span.className = 'alarme';
                return span;
            }));
        }
        S.setHidden(f15AlarmPanel, items.length === 0);
    }

    let lastCombatTargets = [];   // (diagnostic : cibles de la dernière image, voir esmeDebug.cibles)
    function updateCombat(frameDelta) {
        const delta = Math.min(frameDelta, 0.1);   // même pas maximal que le modèle de vol (onglet en arrière-plan, à-coup)
        const jet = S.combat.combatAircraft();
        S.combat.updateShield(delta);
        const armed = S.combat.weaponsArmed();
        // (vol où l'aide des armes est à l'écran : compté une fois, voir WeaponHelp.js)
        if (armed && S.weaponHud.helpVisible && S.weaponHelpSpawn !== S.spawnCount) {
            S.weaponHelpSpawn = S.spawnCount;
            S.saveWeaponHelp(countHelpFlight(S.weaponHelp));
        }
        // Cibles : seulement les avions en vol (ceux au sol ne peuvent être ni touchés ni verrouillés : pas de spawn-kill)
        // Cibles : ennemis en vol seulement. Wardog : les équipiers n'apparaissent pas dans le viseur (ni triangle, ni cadre, ni
        // verrouillage de l'AIM-9) et nos obus ne peuvent pas les toucher (coups au but calculés sur ces cibles seulement ; chez
        // eux, un coup venu d'un équipier est de toute façon ignoré)
        const planes = S.multiplayer.code ? S.remotePlayers.combatList() : [];
        const targets = planes.filter((t) => {
            const p = t.group.position;
            t.agl = p.y - (S.AIRCRAFT_PROFILES[t.type]?.wheelHeight ?? 0) - S.terrain.heightAt(p.x, p.z);   // hauteur sol (m), pour le radar
            return t.agl > 4 && S.teams.isEnemy(t.id);
        });
        lastCombatTargets = targets;
        // Alerte radar : un autre joueur nous accroche ou nous a verrouillés
        let threat = { state: 'off', name: '' };
        // (sous bouclier : personne ne peut nous accrocher, pas d'alerte même si un joueur d'une ancienne version le fait)
        if (S.multiplayer.code && !S.controls.isCrashed() && !S.game.choosingSpawn && S.combat.shieldLeft() === 0) {
            for (const player of S.multiplayer.players.values()) {
                if (player.lockOn !== S.multiplayer.id || player.crashed) continue;
                if (player.lockOnLocked) threat = { state: 'lock', name: player.name };
                else if (threat.state === 'off') threat = { state: 'search', name: player.name };
            }
        }
        // (alerte radar et conseil « ← : LEURRES » seulement sur le F-15, le seul équipé : avant le 01/12/2026, le Cessna et le
        // R44 l'entendaient sans rien afficher)
        S.weapons.threat = S.combat.combatAircraft() ? threat.state : 'off';
        S.weapons.threatName = threat.name;   // (RWR : nouvelle menace, « new guy »)
        S.camera.updateMatrixWorld();
        // Mode missile : la croix rouge suit la souris au sol (au centre de l'écran sans souris)
        if (armed && S.weapons.selected === 'missile') S.weapons.aim(S.camera, S.combat.pointerNdc);
        S.weapons.update(delta, {
            own: { aircraft: S.aircraft, velocity: S.controls.model.velocity, armed, id: S.multiplayer.id, alive: !S.controls.isCrashed() && !S.game.choosingSpawn },
            camera: S.camera, targets, cabin: !S.chaseView,
            // (traçantes du canon de tous les autres joueurs, équipiers compris : purement visuelles, sans dégâts)
            shooters: planes.filter((t) => t.firing && t.type === 'f15').map((t) => ({ id: t.id, matrix: t.group.matrixWorld, velocity: t.velocity })),
        });
        // Fumée et flammes derrière notre avion touché
        const crashed = S.controls.isCrashed();
        if (!S.game.choosingSpawn && !crashed) S.damage.update(delta, S.controls.model, jet);
        S.combat._smokeSource.copy(S.combat.OWN_SMOKE_SOURCE[S.aircraftType] ?? S.combat.OWN_SMOKE_SOURCE.c172).applyQuaternion(S.aircraft.quaternion).add(S.aircraft.position);
        S.ownSmoke.update(delta, S.combat._smokeSource, crashed || S.game.choosingSpawn ? 0 : S.damage.smoke, S.damage.onFire && !crashed && !S.game.choosingSpawn, S.controls.model.velocity);
        const visible = !S.game.inMenu && !S.game.inHangar && !S.game.choosingSpawn && !S.simulatorElement.classList.contains('photo');
        S.weaponHud.update(delta, visible, {
            camera: S.camera, aircraft: S.aircraft, velocity: S.controls.model.velocity, weapons: S.weapons, damage: S.damage, jet, armed, targets, touch: S.touchControls.enabled, threat, cabin: !S.chaseView,
            shield: S.combat.shieldLeft(),
        });
    }

    return {
        layoutTouchOverlays,
        updateF15Warnings,
        get lastCombatTargets() { return lastCombatTargets; },
        updateCombat,
    };
}
