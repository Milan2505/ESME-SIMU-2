// Collisions avec les autres avions : garés et autres joueurs (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : planeCollisions.<nom>).
import * as THREE from 'three';
import { planesCollide } from '../PlaneCollision.js';

export function installPlaneCollisions(S) {
    // Collision avec les autres avions : garés (aérodromes) et ceux des autres joueurs, à leur forme (voir PlaneCollision.js)
    const _unitScale = new THREE.Vector3(1, 1, 1);
    const otherPlanes = [], remoteMatrices = [];   // (matrices des autres joueurs réutilisées d'une image à l'autre)
    // Deux joueurs qui apparaissent l'un sur l'autre (même départ choisi, touche R, retour au départ après un crash) :
    // avant, ils s'écrasaient tous les deux à l'instant même. Un joueur qui apparaît en touchant déjà l'autre devient
    // traversable pour lui ; la collision revient dès qu'ils ne se touchent plus. Même règle des deux côtés :
    // - nous apparaissons : remise au départ (événement reset) ;
    // - un autre joueur apparaît : son compteur d'apparitions change (envoyé avec sa position, voir Multiplayer.js). Son
    //   avion peut glisser quelques images jusqu'à sa nouvelle place (RemotePlayers ne le replace d'un coup qu'au-delà de
    //   60 m) : l'apparition compte pendant APPEAR_WINDOW. Joueur d'une ancienne version (sans compteur) : un saut de plus
    //   de PLAYER_JUMP d'une image à l'autre compte comme une apparition
    // Un avion qui nous rattrape ou nous percute en vol n'est jamais concerné : il n'apparaît pas, il arrive
    const APPEAR_WINDOW = 1500;                 // ms
    const PLAYER_JUMP = 30;                     // m (en vol : ~1 m par image au plus)
    const ghostPlayers = new Set();             // joueurs traversables tant qu'ils nous touchent (identifiants)
    const playerTrack = new Map();              // identifiant -> { position, spawns, appearUntil } au dernier contrôle
    const _oneMatrix = [];
    let spawnCount = 0, ownAppearUntil = 0;
    S.controls.addEventListener('reset', () => {
        spawnCount++;
        ownAppearUntil = performance.now() + APPEAR_WINDOW;
    });
    function checkPlaneCollisions() {
        if (S.game.choosingSpawn || S.controls.isCrashed()) return;
        otherPlanes.length = 0;
        otherPlanes.push(...S.airport.parkedPlanes);
        if (S.multiplayer.code) {
            const now = performance.now();
            let i = 0;
            for (const player of S.remotePlayers.list()) {
                if (player.offline || player.crashed || !player.quaternion) {
                    playerTrack.delete(player.id);   // (son retour sera une apparition)
                    ghostPlayers.delete(player.id);
                    continue;
                }
                const matrix = remoteMatrices[i++] ??= new THREE.Matrix4();
                matrix.compose(player.position, player.quaternion, _unitScale);
                _oneMatrix[0] = matrix;
                matrix.planeType = player.type;
                const touching = planesCollide(S.aircraft, _oneMatrix, S.aircraftType);
                const spawns = S.multiplayer.players.get(player.id)?.spawns ?? null;
                let seen = playerTrack.get(player.id);
                if (!seen) {
                    seen = { position: player.position.clone(), spawns, appearUntil: now + APPEAR_WINDOW };
                    playerTrack.set(player.id, seen);
                } else if (spawns !== seen.spawns || seen.position.distanceTo(player.position) > PLAYER_JUMP) {
                    seen.appearUntil = now + APPEAR_WINDOW;
                }
                seen.spawns = spawns;
                seen.position.copy(player.position);
                // (catapulte : accroché, lancé, et 3 s après : un autre joueur sur le pont, sur la même catapulte ou juste
                // devant, se traverse ; avant, l'avion lancé explosait contre lui au bout de la rampe)
                const catapulting = S.carrier.carrierOps.launch || S.carrier.carrierOps.onCat || now < S.carrier.launchGhostUntil;
                if (touching && (now < seen.appearUntil || now < ownAppearUntil || catapulting)) ghostPlayers.add(player.id);
                else if (!touching) ghostPlayers.delete(player.id);
                if (!ghostPlayers.has(player.id)) otherPlanes.push(matrix);
            }
        } else {
            ghostPlayers.clear();
            playerTrack.clear();
        }
        if (planesCollide(S.aircraft, otherPlanes, S.aircraftType)) S.controls.collide('Collision avec un autre avion');
    }
    return {
        playerTrack,
        get spawnCount() { return spawnCount; },
        checkPlaneCollisions,
    };
}
