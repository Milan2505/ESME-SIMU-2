// Mode Wardog (deux équipes, capture des terrains) et tableau des scores (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : teams.<nom>).


export function installWardog(S) {
    // --- Mode Wardog : deux équipes, capture des terrains ---------------------------------------------------------------
    // Équipe bleue au départ d'ESME (premier aérodrome), rouge au départ du second. Un terrain se capture en restant dans sa
    // zone (CAPTURE_RADIUS, sous CAPTURE_HEIGHT au-dessus du sol) sans ennemi : CAPTURE_TIME s pour un pilote, plus vite à
    // plusieurs (3 au plus) ; un défenseur dans la zone la bloque, et sans attaquant elle redescend. Terrain pris :
    // CAPTURE_POINTS points ; une équipe qui tient tous les terrains gagne la manche (WIN_POINTS), puis les terrains
    // reviennent à leur équipe de départ. Un seul joueur, l'arbitre (le créateur, ou un autre s'il part), fait ces calculs
    // et les publie avec son état ; on ne peut partir que d'un terrain tenu par son équipe
    const TEAM_COLORS = { bleu: '#3d8fd6', rouge: '#e0473c' };
    const TEAM_NAMES = { bleu: 'bleue', rouge: 'rouge' };
    const HOME_TEAMS = ['bleu', 'rouge'];   // équipe de départ de chaque aérodrome (ordre de airport.list)
    const CAPTURE_RADIUS = 2000, CAPTURE_HEIGHT = 300, CAPTURE_TIME = 30, CAPTURE_DECAY = 15, CAPTURE_POINTS = 300, WIN_POINTS = 1000;
    const ROUND_PAUSE = 15000;   // ms entre la victoire et la manche suivante
    const wardog = () => Boolean(S.multiplayer.code) && S.multiplayer.mode === 'wardog';
    const teamOf = (id) => (id === S.multiplayer.id ? S.multiplayer.team : S.multiplayer.players.get(id)?.team ?? null);
    // Adversaire (hors Wardog : tout le monde)
    function isEnemy(id) {
        if (!wardog() || !id) return true;
        const team = teamOf(id);
        return !team || !S.multiplayer.team || team !== S.multiplayer.team;
    }
    function initialCapture(round = 1, points = { bleu: 0, rouge: 0 }) {
        return { fields: S.airport.list.map((field, i) => ({ owner: HOME_TEAMS[i] ?? null, progress: 0, attacker: null })),
            points: { ...points }, winner: null, round };
    }
    // Terrains d'où notre équipe peut partir (tous hors Wardog ; aucun tenu : celui de départ de l'équipe)
    function allowedFields() {
        if (!wardog() || !S.multiplayer.team) return S.airport.list;
        const capture = S.multiplayer.captureState ?? initialCapture();
        const owned = S.airport.list.filter((field, i) => capture.fields[i]?.owner === S.multiplayer.team);
        return owned.length ? owned : [S.airport.list[HOME_TEAMS.indexOf(S.multiplayer.team)] ?? S.airport.list[0]];
    }
    // Arbitre : une fois par seconde
    let winnerAt = 0, lastCapture = null;
    function refereeTick() {
        if (!wardog()) {
            S.multiplayer.capture = null;
            return;
        }
        if (S.multiplayer.referee !== S.multiplayer.id) {
            S.multiplayer.capture = null;
            return;
        }
        // (devenu arbitre en cours de partie : on reprend l'état publié par le précédent)
        const capture = S.multiplayer.capture ??= lastCapture ? structuredClone(lastCapture) : initialCapture();
        const now = performance.now();
        if (capture.winner) {
            winnerAt ||= now;
            if (now - winnerAt >= ROUND_PAUSE) {
                S.multiplayer.capture = initialCapture(capture.round + 1, capture.points);
                winnerAt = 0;
            }
            return;
        }
        // Pilotes en vol : nous, et les autres joueurs (position reçue), avec leur équipe
        const pilots = [];
        if (S.multiplayer.team && !S.controls.isCrashed() && !S.game.choosingSpawn && !S.game.inHangar) {
            const p = S.aircraft.position;
            pilots.push({ team: S.multiplayer.team, x: p.x, z: p.z, agl: p.y - S.WHEEL_HEIGHT - S.terrain.heightAt(p.x, p.z) });
        }
        for (const player of S.multiplayer.players.values()) {
            if (!player.team || player.crashed || player.away) continue;
            const [x, y, z] = player.p;
            const wheel = S.AIRCRAFT_PROFILES[player.aircraft]?.wheelHeight ?? 0;
            pilots.push({ team: player.team, x, z, agl: y - wheel - S.terrain.heightAt(x, z) });
        }
        S.airport.list.forEach((field, i) => {
            const f = capture.fields[i];
            if (!f) return;
            const inZone = pilots.filter((pl) => Math.hypot(pl.x - field.center.x, pl.z - field.center.z) < CAPTURE_RADIUS && pl.agl < CAPTURE_HEIGHT);
            const attackers = inZone.filter((pl) => pl.team !== f.owner);
            const defenders = inZone.filter((pl) => pl.team === f.owner);
            if (attackers.length && !defenders.length) {
                const team = attackers[0].team;
                if (f.attacker !== team) {
                    f.attacker = team;
                    f.progress = 0;
                }
                f.progress += Math.min(3, attackers.length) / CAPTURE_TIME;
                if (f.progress >= 1) {
                    f.owner = team;
                    f.progress = 0;
                    f.attacker = null;
                    capture.points[team] += CAPTURE_POINTS;
                }
            } else if (!attackers.length) {
                f.progress = Math.max(0, f.progress - 1 / CAPTURE_DECAY);
                if (f.progress === 0) f.attacker = null;
            }   // (attaquants et défenseurs : capture bloquée)
        });
        const owners = new Set(capture.fields.map((f) => f.owner));
        if (owners.size === 1 && [...owners][0]) {
            capture.winner = [...owners][0];
            capture.points[capture.winner] += WIN_POINTS;
            winnerAt = now;
        }
    }
    setInterval(() => { S.guard('wardog', refereeTick); S.guard('wardog', updateWardog); }, 1000);

    // Bandeau Wardog (en haut au centre) et annonces dans le tchat : terrain pris, manche gagnée, nouvelle manche
    const wardogPanel = document.getElementById('wardog');
    let wardogKey = '', previousCapture = null;
    function teamPoints(capture) {
        const points = { bleu: capture?.points.bleu ?? 0, rouge: capture?.points.rouge ?? 0 };
        if (S.multiplayer.team) points[S.multiplayer.team] += S.multiplayer.score.kills * POINTS_PER_KILL;
        for (const player of S.multiplayer.players.values()) if (player.team) points[player.team] += (player.score?.kills ?? 0) * POINTS_PER_KILL;
        return points;
    }
    function updateWardog() {
        const show = wardog() && !S.game.inMenu && !S.game.inHangar;
        S.setHidden(wardogPanel, !show);
        if (!wardog()) {
            previousCapture = lastCapture = null;
            return;
        }
        const capture = S.multiplayer.captureState;
        if (capture) lastCapture = capture;
        // Annonces (chez tous les joueurs, d'après l'état de l'arbitre)
        if (capture && previousCapture && capture.round === previousCapture.round) {
            capture.fields.forEach((f, i) => {
                const before = previousCapture.fields[i];
                if (before && f.owner !== before.owner && f.owner) {
                    S.chat.add(null, `🚩 L'équipe ${TEAM_NAMES[f.owner]} a capturé ${S.airport.list[i]?.label ?? 'un terrain'} !`);
                    if (f.owner === S.multiplayer.team) S.weaponHud.message(`${S.airport.list[i]?.label} capturé ! +${CAPTURE_POINTS} points`, true);
                    else if (before.owner === S.multiplayer.team) S.weaponHud.message(`${S.airport.list[i]?.label} perdu !`, true);
                }
            });
            if (capture.winner && !previousCapture.winner) {
                S.chat.add(null, `🏆 Victoire de l'équipe ${TEAM_NAMES[capture.winner]} (+${WIN_POINTS} points) : nouvelle manche dans ${ROUND_PAUSE / 1000} s`);
                S.weaponHud.message(capture.winner === S.multiplayer.team ? 'VICTOIRE !' : 'DÉFAITE…', true);
            }
        }
        if (capture && previousCapture && capture.round !== previousCapture.round) {
            S.chat.add(null, `🔄 Manche ${capture.round} : chaque équipe reprend son terrain`);
        }
        previousCapture = capture ? structuredClone(capture) : null;
        if (!show) return;
        const points = teamPoints(capture);
        const fields = (capture ?? initialCapture()).fields.map((f, i) => {
            const name = S.airport.list[i]?.label ?? `Terrain ${i + 1}`;
            const owner = f.owner ? `<span class="${f.owner}">■</span>` : '□';
            const bar = f.attacker && f.progress > 0
                ? `<span class="barre"><span style="width:${Math.round(f.progress * 100)}%;background:${TEAM_COLORS[f.attacker]}"></span></span>` : '';
            return `<span>${owner} ${name}${bar}</span>`;
        }).join('');
        const notice = capture?.winner ? `<div class="annonce">Victoire de l'équipe ${TEAM_NAMES[capture.winner]} !</div>` : '';
        const team = S.multiplayer.team ? `<span class="${S.multiplayer.team}">vous : ${TEAM_NAMES[S.multiplayer.team]}</span> · ` : '';
        const html = `<div class="equipes"><span class="bleu">BLEUS ${points.bleu}</span> · <span class="rouge">ROUGES ${points.rouge}</span></div>`
            + `<div class="terrains">${team}${fields}</div>${notice}`;
        if (html !== wardogKey) {
            wardogKey = html;
            wardogPanel.innerHTML = html;   // (contenu fait ici : noms des terrains et nombres, aucun texte venu du réseau)
        }
    }

    // --- Tableau des scores (multijoueur) --------------------------------------------------------------------------------
    // Chaque joueur compte ses victoires et le nombre de fois où il a été abattu, et les envoie avec son état
    // (Multiplayer.score) : tout le monde voit le même tableau. POINTS_PER_KILL points par avion abattu. En haut à droite
    // pendant une partie à plusieurs ; la ligne du tireur s'éclaire un instant à chaque victoire
    const POINTS_PER_KILL = 100;
    const scoresPanel = document.getElementById('scores');
    const scoresBody = document.getElementById('scores-lignes');
    let scoreFlash = { id: null, until: 0 }, scoresKey = '';
    function flashScore(id) {
        if (id) scoreFlash = { id, until: performance.now() + 3000 };
        updateScores();
    }
    function updateScores() {
        // (en Wardog : toujours, même seul dans la partie, avec les points des équipes et les terrains en tête)
        const show = Boolean(S.multiplayer.code) && (S.multiplayer.players.size > 0 || wardog()) && !S.game.inMenu && !S.game.inHangar;
        S.setHidden(scoresPanel, !show);
        if (!show) return;
        const rows = [{ id: S.multiplayer.id, name: S.multiplayer.name, ...S.multiplayer.score, me: true },
            ...[...S.multiplayer.players].map(([id, p]) => ({ id, name: p.name, ...(p.score ?? { kills: 0, deaths: 0 }), me: false }))];
        const teams = wardog();
        for (const row of rows) row.team = teams ? teamOf(row.id) : null;
        const order = { bleu: 0, rouge: 1, null: 2 };
        rows.sort((a, b) => (teams ? order[a.team] - order[b.team] : 0) || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
        const flashId = performance.now() < scoreFlash.until ? scoreFlash.id : null;
        const key = JSON.stringify([rows, flashId, teams ? teamPoints(S.multiplayer.captureState) : null]);
        if (key === scoresKey) return;   // (rien de changé : pas de reconstruction)
        scoresKey = key;
        const points = teams ? teamPoints(S.multiplayer.captureState) : null;
        let currentTeam;
        scoresBody.replaceChildren(...rows.flatMap((row) => {
            const lines = [];
            if (teams && row.team !== currentTeam) {
                currentTeam = row.team;
                const header = document.createElement('tr');
                header.className = `equipe ${row.team ?? ''}`;
                const td = document.createElement('td');
                td.colSpan = 4;
                td.textContent = row.team ? `Équipe ${TEAM_NAMES[row.team]} · ${points[row.team]} pts` : 'Sans équipe';
                header.append(td);
                lines.push(header);
            }
            const tr = document.createElement('tr');
            tr.classList.toggle('moi', row.me);
            tr.classList.toggle('flash', row.id === flashId);
            for (const value of [row.me ? `${row.name} (vous)` : row.name, row.kills, row.deaths, row.kills * POINTS_PER_KILL]) {
                const td = document.createElement('td');
                td.textContent = String(value);
                tr.append(td);
            }
            if (row.team) tr.firstChild.style.color = TEAM_COLORS[row.team];
            lines.push(tr);
            return lines;
        }));
    }
    setInterval(updateScores, 1000);
    S.multiplayer.addEventListener('players', () => updateScores());
    // Tablette, téléphone : tableau des joueurs replié par défaut, déplié d'un toucher (voir layoutTouchOverlays)
    const scoresToggle = document.getElementById('scores-bascule');
    scoresToggle.addEventListener('click', () => {
        const open = scoresToggle.getAttribute('aria-expanded') !== 'true';
        scoresToggle.setAttribute('aria-expanded', String(open));
        scoresToggle.textContent = open ? 'Joueurs ▴' : 'Joueurs ▾';
        S.layoutTouchOverlays();
    });
    return {
        HOME_TEAMS,
        wardog,
        isEnemy,
        allowedFields,
        POINTS_PER_KILL,
        scoresPanel,
        flashScore,
    };
}
