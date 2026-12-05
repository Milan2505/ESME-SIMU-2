// Combat (F-15) : bouclier, armes, missiles, leurres, dégâts, victoires, mode troll (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : combat.<nom>).
import * as THREE from 'three';
import { Shield } from '../Shield.js';

export function installCombat(S) {
    const OWN_SMOKE_SOURCE = { f15: new THREE.Vector3(0, 0.4, 8.5), c172: new THREE.Vector3(0, 0.3, -4), r44: new THREE.Vector3(0, 0.2, 0) };
    const _smokeSource = new THREE.Vector3();
    let pointerNdc = null;   // souris sur la vue (coordonnées -1 -> 1) : la croix rouge la suit

    // Bouclier après le décollage (multijoueur, convention de la partie) : pendant SHIELD_TIME s après avoir quitté le sol,
    // l'avion ne peut être ni touché ni verrouillé, et ne peut pas tirer. Bulle bleue visible de tous (Shield.js).
    // Il faut être resté SHIELD_GROUND s au sol (rebond à l'atterrissage, touch-and-go : pas de nouveau bouclier) ; un
    // départ, même en vol, et l'arrivée dans une partie en vol en donnent un.
    const SHIELD_TIME = 10, SHIELD_GROUND = 3;   // s
    let shieldUntil = 0, shieldGroundTime = SHIELD_GROUND;
    const ownShield = new Shield(S.aircraftType);
    S.aircraft.add(ownShield.mesh);
    S.controls.addEventListener('reset', () => {
        shieldUntil = 0;
        shieldGroundTime = SHIELD_GROUND;
    });
    const shieldLeft = () => Math.max(0, (shieldUntil - performance.now()) / 1000);
    function updateShield(delta) {
        if (!S.multiplayer.code || S.controls.isCrashed() || S.game.choosingSpawn || S.game.inHangar) {
            shieldUntil = 0;
            shieldGroundTime = SHIELD_GROUND;
        } else if (S.controls.isOnGround()) {
            shieldGroundTime += delta;
        } else {
            if (shieldGroundTime >= SHIELD_GROUND) shieldUntil = performance.now() + SHIELD_TIME * 1000;
            shieldGroundTime = 0;
        }
        ownShield.setType(S.aircraftType);
        ownShield.update(shieldLeft(), S.clock.elapsedTime, S.chaseView);   // (en cabine : seulement le bandeau du HUD)
    }

    // En vol, prêt au combat (leurres) ; armes : en plus, hors bouclier. Jamais pendant un rejeu (avant le 01/12/2026, le F-15
    // tirait pendant le rejeu, et les flèches du rejeu affichaient « Armes : seulement sur le F-15 » en Cessna)
    // Appareil armé (canon, missiles, leurres, alerte radar) : AIRCRAFT_LOOP, combat ; les autres sont fragiles (dégâts)
    const combatAircraft = () => Boolean(S.aircraftLoop().combat);
    const combatReady = () => combatAircraft() && !S.replay && !S.game.choosingSpawn && !S.game.inHangar && !S.game.inMenu && !S.controls.isCrashed()
        && !S.controls.isOnGround();
    const weaponsArmed = () => combatReady() && shieldLeft() === 0;
    function weaponsBlocked() {
        if (S.controls.isOnGround()) return "Armes : seulement en vol (décollez d'abord)";
        const left = shieldLeft();
        return left > 0 ? `Armes bloquées encore ${Math.ceil(left)} s après le décollage (bouclier)` : 'Armes indisponibles';
    }
    const inFlightScreen = () => !S.replay && !S.game.choosingSpawn && !S.game.inHangar && !S.game.inMenu && !document.querySelector('dialog[open]');
    function screenNdc(event) {
        const r = S.view.getBoundingClientRect();
        return { x: (event.clientX - r.left) / r.width * 2 - 1, y: -((event.clientY - r.top) / r.height) * 2 + 1 };
    }
    // Commandes de tir (F-15, en vol) : deux armes, on en choisit une (cartes en haut de l'écran, voir WeaponHud.js)
    // - clic droit (ou ↓) : changer d'arme (CANON <-> MISSILE) ;
    // - clic gauche (ou → ou ↑) : tirer avec l'arme choisie. Canon : tant qu'on tient (il chauffe : lâcher pour le refroidir) ;
    //   missile : la croix rouge suit la souris au sol, le clic tire le missile exactement là (point d'impact marqué,
    //   compte à rebours), puis le pylône suivant se recharge (1,5 s).
    // Le clic droit glissé tourne toujours la caméra. Tablette : boutons ARME et FEU (missile : ou toucher le sol).
    let mouseFiring = false;
    S.view.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'mouse') pointerNdc = screenNdc(event);
    });
    S.view.addEventListener('pointerleave', () => { pointerNdc = null; });
    S.view.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !weaponsArmed() || S.controlAt(event)) return;
        if (event.pointerType === 'mouse') {
            S.drag = null;   // (le clic gauche tire : pas de rotation de la caméra)
            if (S.weapons.selected === 'gun') {
                mouseFiring = true;
                setTrigger(true);
            } else if (S.weapons.selected === 'aa') {
                fireAA();
            } else {
                S.camera.updateMatrixWorld();
                fireMissile(screenNdc(event));
            }
        }
    });
    S.view.addEventListener('pointerup', (event) => {
        if (event.button === 0 && mouseFiring) {
            mouseFiring = false;
            setTrigger(false);
            return;
        }
        if (!weaponsArmed() || S.dragDistance > 6) return;
        if (event.pointerType === 'mouse' && event.button === 2) switchWeapon();   // clic droit (sans glisser)
        else if (event.pointerType !== 'mouse' && S.weapons.selected === 'missile' && !S.controlAt(event)) {
            // Doigt sur le sol, en mode missile : missile sur ce point
            S.camera.updateMatrixWorld();
            fireMissile(screenNdc(event));
        }
    });

    function switchWeapon() {
        if (!combatAircraft()) return S.weaponHud.message('Armes : seulement sur le F-15');
        mouseFiring = false;
        S.weapons.select();
    }
    S.weapons.addEventListener('select', ({ detail }) => {
        // Petit « clac » du sélecteur d'arme
        S.sounds.click(0.6, detail.weapon === 'gun' ? 1800 : 1100);
        setTimeout(() => S.sounds.click(0.45, detail.weapon === 'gun' ? 1300 : 800), 70);
    });
    S.weapons.addEventListener('overheat', () => {
        S.weaponHud.message('Canon en surchauffe : lâchez la détente', true);
        S.sounds.click(0.5, 500);
    });
    function setTrigger(on) {
        S.weapons.trigger = on;
        if (on && combatAircraft() && !weaponsArmed() && inFlightScreen()) {
            S.weaponHud.message(weaponsBlocked());
        }
    }
    // Missile sur le point visé à l'écran (ndc ; null : là où est la croix, sous la souris ou au centre)
    function fireMissile(ndc = null) {
        if (!combatAircraft()) return S.weaponHud.message('Armes : seulement sur le F-15');
        if (!weaponsArmed()) return S.weaponHud.message(weaponsBlocked());
        if (S.weapons.selected !== 'missile') S.weapons.select('missile');
        S.camera.updateMatrixWorld();
        S.weapons.fireMissileAt(S.camera, ndc ?? pointerNdc, S.aircraft, S.controls.model.velocity, S.multiplayer.id, S.multiplayer.name);
    }
    // Missile air-air sur l'avion verrouillé
    function fireAA() {
        if (!weaponsArmed()) return S.weaponHud.message(weaponsBlocked());
        S.weapons.fireAA(S.aircraft, S.controls.model.velocity, S.multiplayer.id, S.multiplayer.name);
    }
    // Tir avec l'arme choisie (clavier ↑, bouton FEU)
    function pullTrigger(on) {
        if (S.weapons.selected === 'gun') setTrigger(on);
        else if (!on) return;
        else if (S.weapons.selected === 'aa') fireAA();
        else fireMissile();
    }
    // Autodirecteur verrouillé : « LOCK, LOCK » (voix d'alarme du F-15)
    S.weapons.addEventListener('lock', ({ detail }) => {
        S.f15Warnings.announce('lock');
        S.weaponHud.message(`LOCK : ${detail.name} — tirez !`, true);
    });
    // Notre missile air-air part : refait chez les autres joueurs (et la cible est prévenue)
    S.weapons.addEventListener('aamissile', ({ detail }) => {
        S.multiplayer.sendAAMissile(detail);
        S.weaponHud.message('FOX 2 !', true);
        S.f15Warnings.announce('fox2');
    });
    // Leurres (←) : envoyés aux autres (ils les voient, et les missiles leurrés le sont chez tous)
    function dropFlares() {
        if (!combatAircraft()) return S.weaponHud.message('Leurres : seulement sur le F-15');
        if (!combatReady()) return S.weaponHud.message("Leurres : seulement en vol (décollez d'abord)");
        S.weapons.dropFlares(S.aircraft, S.controls.model.velocity, S.multiplayer.id, { afterburner: S.jetSystems.afterburner });
    }
    S.weapons.addEventListener('flares', ({ detail }) => {
        S.multiplayer.sendFlares(detail);
        S.sounds.click(0.5, 600);
        setTimeout(() => S.sounds.click(0.4, 500), 90);
        if (detail.decoyed.length) S.weaponHud.message(`Missile leurré ! (${detail.decoyed.length})`);
    });
    S.multiplayer.addEventListener('flares', ({ detail }) => {
        S.weapons.addRemoteFlares(new THREE.Vector3().fromArray(detail.position), new THREE.Vector3().fromArray(detail.velocity), detail.decoyed);
    });
    S.multiplayer.addEventListener('aamissile', ({ detail }) => {
        S.weapons.addRemoteAA({ from: new THREE.Vector3().fromArray(detail.from), velocity: new THREE.Vector3().fromArray(detail.velocity),
            targetId: detail.targetId, missileId: detail.missileId }, detail.id, detail.name, S.camera.position);
        if (detail.atMe && !S.controls.isCrashed() && shieldLeft() === 0) {
            // (alerte de tir : tonalité du détecteur radar du vrai F-15, voir WeaponSounds.rwr ; plus de voix « Missile »)
            S.weaponHud.message(`MISSILE EN APPROCHE ! (${detail.name}) ← : LEURRES`, true);
        }
    });
    window.addEventListener('keydown', (event) => {
        if (S.isTypingTarget(event.target) || event.altKey || event.ctrlKey || event.metaKey) return;
        if (!['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'].includes(event.code)) return;
        if (!inFlightScreen()) return;
        event.preventDefault();
        if (event.repeat) return;
        if (!combatAircraft()) return S.weaponHud.message('Armes : seulement sur le F-15');
        // → (ou ↑) : tire avec l'arme choisie, comme le clic gauche (canon : tant qu'on la tient ; AIM-9 : sur l'avion
        // verrouillé ; AGM-65 : sur la croix rouge). Avant, → tirait toujours au canon, quelle que soit l'arme choisie
        if (event.code === 'ArrowUp' || event.code === 'ArrowRight') pullTrigger(true);
        else if (event.code === 'ArrowLeft') dropFlares();
        else switchWeapon();
    });
    window.addEventListener('keyup', (event) => {
        if (event.code === 'ArrowUp' || event.code === 'ArrowRight') setTrigger(false);
    });
    window.addEventListener('blur', () => {
        setTrigger(false);
        S.weapons.gunKey = false;
    });

    // Nos obus touchent un joueur : envoyé au joueur touché ; nos missiles : refaits chez les autres
    // Le message porte de quoi vérifier le coup chez la victime (HitCheck.js) : l'instant où nous la voyions, dans son horloge
    // (tampon de son avion, SnapshotBuffer.renderTime, au premier coup), notre position, vitesse et orientation
    S.weapons.addEventListener('hits', ({ detail }) => {
        const buffer = S.remotePlayers.planes.get(detail.id)?.buffer;
        const t = buffer?.offset !== null && buffer?.offset !== undefined ? buffer.renderTime(detail.at ?? performance.now()) * 1000 : null;
        S.multiplayer.sendHit(detail.id, detail.zones, { kind: detail.kind, t, p: S.aircraft.position, v: S.controls.model.velocity, q: S.aircraft.quaternion });
    });
    // Coup reçu invraisemblable (HitCheck.js) : ignoré, compté et noté au journal
    S.multiplayer.addEventListener('suspect', ({ detail }) => {
        if (detail.count === 1 || detail.count % 50 === 0) S.journal.event('coup-refuse', `${detail.name} : ${detail.reason} (${detail.count})`);
    });
    S.weapons.addEventListener('missile', ({ detail }) => S.multiplayer.sendMissile(detail));
    S.weapons.addEventListener('message', ({ detail }) => S.weaponHud.message(detail.text));
    // Missile qui explose (le nôtre ou celui d'un autre joueur) : boule de feu, bruit (retardé de loin), souffle sur notre avion
    S.weapons.addEventListener('explosion', ({ detail }) => {
        S.startExplosion(detail.position);
        const distance = detail.position.distanceTo(S.camera.position);
        // Explosion de missile enregistrée (F-15 de FlightGear) ; pas encore chargée : bruit d'explosion du jeu
        const blastVolume = THREE.MathUtils.clamp(150 / distance, 0.08, 1), blastDelay = Math.min(4, distance / 343);
        if (!S.weapons.sounds.explosion(blastVolume, blastDelay)) S.sounds.play('crash', { volume: blastVolume, delay: blastDelay });
        if (distance < 400) S.shake = Math.max(S.shake, 0.8 * (1 - distance / 400));
        if (S.controls.isCrashed() || S.game.choosingSpawn || S.game.inHangar) return;
        if (detail.kind === 'aa') return;   // (missile air-air : les dégâts viennent du tireur, voir Weapons.js)
        if (S.controls.isOnGround() || shieldLeft() > 0) return;   // au sol ou sous bouclier : intouchable (anti spawn-kill)
        if (!detail.own && !S.isEnemy(detail.ownerId)) return;   // (Wardog : missile d'un équipier, sans effet sur nous)
        const attacker = detail.own ? { id: null, name: 'votre propre missile' } : { id: detail.ownerId, name: detail.ownerName };
        S.damage.applyBlast(S.aircraft.position.distanceTo(detail.position), attacker, !combatAircraft());
    });
    S.multiplayer.addEventListener('missile', ({ detail }) => {
        S.weapons.addRemoteMissile({
            from: new THREE.Vector3().fromArray(detail.from), velocity: new THREE.Vector3().fromArray(detail.velocity),
            target: new THREE.Vector3().fromArray(detail.target),
        }, detail.id, detail.name, S.camera.position);
    });
    // Obus d'un autre joueur sur notre avion
    S.multiplayer.addEventListener('hit', ({ detail }) => {
        // Au sol : intouchable (pas d'avion abattu au départ, au parking ou en roulant) ; Wardog : pas de tir ami
        if (S.controls.isCrashed() || S.game.choosingSpawn || S.game.inHangar || S.controls.isOnGround() || shieldLeft() > 0 || !S.isEnemy(detail.id)) return;
        S.damage.applyHits(detail.zones, { id: detail.id, name: detail.name }, !combatAircraft());
    });
    S.damage.addEventListener('hit', () => {
        S.weaponHud.flash = 1;
        S.shake = Math.max(S.shake, 0.3);
        S.weapons.sounds.strike();   // obus qui frappent le fuselage (enregistrement du F-15)
    });
    // Abattu : annoncé une seule fois par vie (le tireur s'ajoute la victoire, voir l'événement 'kill'), compté dans notre
    // score. Avant, seule la destruction par les dégâts comptait : un avion touché qui finissait au sol (réacteurs coupés,
    // commandes molles) ne rapportait rien à personne, et c'était le cas le plus fréquent
    let deathReported = false;
    const KILL_CREDIT_TIME = 30000;   // ms : crash dans les 30 s après un coup reçu -> victoire au dernier tireur
    function reportDeath(attackerId, reason) {
        if (deathReported) return;
        deathReported = true;
        S.multiplayer.sendKill(attackerId, reason);
        if (S.multiplayer.code) {
            S.multiplayer.score.deaths++;   // (score : voir updateScores)
            S.flashScore(attackerId);
        }
        // Wardog troll : abattu par un joueur (pas un simple crash) ; console : pourquoi l'écran n'apparaît pas, le cas échéant
        console.info('[troll] abattu', { tireur: attackerId, mode: S.multiplayer.mode, troll: S.multiplayer.troll });
        if (attackerId && S.wardog() && S.multiplayer.troll) showTroll();
    }

    // Wardog troll : abattu -> image en grand et refrain de « What is Love » (TROLL_SONGS, extrait à fournir, voir
    // asset/troll/LISEZMOI.txt), de TROLL_START à TROLL_START + TROLL_TIME ; un clic ferme plus tôt
    const TROLL_SONGS = ['mp3', 'm4a', 'ogg', 'wav'].map((ext) => `asset/troll/what-is-love.${ext}`);   // (le premier présent)
    const TROLL_START = 15;     // s : début du refrain dans le fichier (15 : entrée du lead synthé de la boucle générée)
    const TROLL_TIME = 12000;   // ms
    const trollPanel = document.getElementById('troll');
    const trollMissing = document.createElement('small');   // (musique introuvable : dit quel fichier ajouter)
    trollPanel.append(trollMissing);
    let trollAudio = null, trollTimer = 0;
    function hideTroll() {
        clearTimeout(trollTimer);
        trollPanel.hidden = true;
        trollAudio?.pause();
    }
    // Premier fichier de la liste qui se lit (null : aucun)
    async function trollSong() {
        for (const src of TROLL_SONGS) {
            const audio = new Audio(src);
            const ok = await new Promise((resolve) => {
                audio.addEventListener('canplay', () => resolve(true), { once: true });
                audio.addEventListener('error', () => resolve(false), { once: true });
                audio.load();
            });
            if (ok) return audio;
        }
        return null;
    }
    let trollLoading = null;
    async function showTroll() {
        trollPanel.hidden = false;
        trollMissing.textContent = '';
        clearTimeout(trollTimer);
        trollTimer = setTimeout(hideTroll, TROLL_TIME);
        if (S.TEST_MODE) return;   // (mode test : l'image sans la musique)
        trollAudio ??= await (trollLoading ??= trollSong());
        if (!trollAudio) {
            trollLoading = null;   // (fichier ajouté entre-temps : retrouvé la fois suivante)
            trollMissing.textContent = 'Musique introuvable : ajoutez asset/troll/what-is-love.mp3';
            return;
        }
        if (trollPanel.hidden) return;   // (fermé pendant le chargement)
        trollAudio.volume = 0.9;
        trollAudio.currentTime = TROLL_START;
        trollAudio.play().catch((error) => { trollMissing.textContent = `Musique bloquée par le navigateur (${error.name})`; });
    }
    trollPanel.addEventListener('click', hideTroll);
    S.damage.addEventListener('destroyed', ({ detail }) => {
        if (S.controls.isCrashed()) return;
        reportDeath(detail.attackerId, detail.reason);
        S.controls.collide(detail.reason);
    });
    S.controls.addEventListener('crash', ({ reason }) => {
        if (deathReported || !S.damage.attackerId || performance.now() - S.damage.lastHit > KILL_CREDIT_TIME) return;
        reportDeath(S.damage.attackerId, `Abattu par ${S.damage.attacker} (${reason.toLowerCase()})`);
    });
    S.multiplayer.addEventListener('kill', ({ detail }) => {
        S.chat.add(null, detail.byName ? `💥 ${detail.byName} a abattu ${detail.name}` : `💥 ${detail.name} : ${detail.reason}`);
        if (detail.mine) {
            S.multiplayer.score.kills++;   // la victime nous désigne comme tireur : victoire pour nous
            S.weaponHud.message(`${detail.name} abattu ! +${S.POINTS_PER_KILL} points`, true);
        }
        S.flashScore(detail.mine ? S.multiplayer.id : detail.by);
    });
    return {
        OWN_SMOKE_SOURCE,
        _smokeSource,
        get pointerNdc() { return pointerNdc; },
        shieldLeft,
        updateShield,
        shieldMesh: ownShield.mesh,   // (dessiné une fois au choix de l'appareil : voir prepareCurrentAircraft)
        combatAircraft,
        weaponsArmed,
        get mouseFiring() { return mouseFiring; }, set mouseFiring(v) { mouseFiring = v; },
        switchWeapon,
        pullTrigger,
        dropFlares,
        get deathReported() { return deathReported; }, set deathReported(v) { deathReported = v; },
    };
}
