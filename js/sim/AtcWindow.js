// Contrôle aérien : fenêtre de la tour, fréquences, messages au choix (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : atcWindow.<nom>).
import * as THREE from 'three';
import { cleanRegistration } from '../Multiplayer.js';
import { makeDraggable } from '../Draggable.js';
import { parseFrequency } from '../Avionics.js';
import { isTablet, memoryLimited, memorySaving, deviceMemoryFor, saveDataFor } from '../Device.js';
import { voiceStartup } from '../RadioVoices.js';
import { setRegistration } from '../C172Model.js';

export function installAtcWindow(S) {
    // --- Contrôle aérien : fenêtre (bouton "Tour" du bandeau), fréquences Sol / Tour / Approche, messages au choix
    // selon la phase du vol, personnes à bord, transpondeur ------------------------------------------------------
    const atcPanel = document.getElementById('atc');
    // Fenêtre radio : déplaçable n'importe où sur l'écran (glisser sa barre de titre), position gardée
    makeDraggable(atcPanel, atcPanel.querySelector('.carte-entete'), 'esme-fenetre-radio');
    const atcButton = document.getElementById('atc-bouton');
    let atcButtonLabel = null;   // libellé écrit dans la case de la barre (voir setAtcButtonLabel)
    const atcJournal = document.getElementById('atc-journal');
    const atcChoices = document.getElementById('atc-choix');
    const atcSubtitle = document.getElementById('atc-sous-titre');
    const atcVoiceButton = document.getElementById('atc-voix');
    const atcAtisButton = document.getElementById('atc-atis');
    const atcCom = document.getElementById('atc-com');
    const atcPersons = document.getElementById('atc-bord');
    const atcTransponder = document.getElementById('atc-xpdr');
    const atcSquawk = document.getElementById('atc-code-demande');
    const ATC_SHORT = { ground: 'SOL', tower: 'TOUR', approach: 'APP', info: 'INFO' };
    document.getElementById('atc-indicatif').textContent = S.atc.registration;
    setAtcButtonLabel('Tour', S.airport.aerodrome.frequencies.tower);
    window.speechSynthesis?.getVoices();   // charge la liste des voix à l'avance

    function toggleAtc(open = atcPanel.hidden) {
        // iPad : une seule fenêtre flottante à la fois (radio, carte, panneaux SOL / SYSTÈMES)
        if (open && isTablet()) {
            if (!S.mapPanel.hidden) S.toggleMap(false);
            S.tabletPanels?.closeAll();
        }
        atcPanel.hidden = !open;
        atcButton.setAttribute('aria-pressed', String(open));
        if (open) {
            S.radioVoices.preload();
            renderAtc();
        }
        S.view.focus();
    }
    atcButton.addEventListener('click', () => toggleAtc());
    document.getElementById('atc-fermer').addEventListener('click', () => toggleAtc(false));

    function setAtcLanguage(lang) {
        S.atc.setLanguage(lang);
        for (const button of document.querySelectorAll('[data-langue]')) button.classList.toggle('actif', button.dataset.langue === S.atc.lang);
        try { localStorage.setItem('atc-langue', S.atc.lang); } catch { /* stockage indisponible */ }
    }
    for (const button of document.querySelectorAll('[data-langue]')) {
        button.addEventListener('click', () => { setAtcLanguage(button.dataset.langue); S.view.focus(); });
    }
    function setAtcVoice(on) {
        S.atc.setVoice(on);
        atcVoiceButton.setAttribute('aria-pressed', String(on));
        atcVoiceButton.textContent = on ? 'Voix ✓' : 'Voix ✗';
        try { localStorage.setItem('atc-voix', on ? '1' : '0'); } catch { /* stockage indisponible */ }
    }
    atcVoiceButton.addEventListener('click', () => { setAtcVoice(!S.atc.voice); S.view.focus(); });
    atcAtisButton.addEventListener('click', () => { S.sounds.unlock(); S.atc.playAtis(); S.view.focus(); });
    const atcLeaveButton = document.getElementById('atc-quitter');
    atcLeaveButton.addEventListener('click', () => { S.sounds.unlock(); S.atc.leaveFrequency(); S.view.focus(); });

    // Type de voix : réalistes (neuronales) ou de l'ordinateur ; état du téléchargement
    const atcVoiceType = document.getElementById('atc-voix-type');
    const atcVoiceStatus = document.getElementById('atc-voix-etat');
    atcVoiceType.addEventListener('change', () => {
        S.radioVoices.setMode(atcVoiceType.value);
        try { localStorage.setItem('atc-voix-type', S.radioVoices.mode); } catch { /* stockage indisponible */ }
        S.view.focus();
    });
    function renderVoiceStatus() {
        const { state, progress } = S.radioVoices.status;
        atcVoiceStatus.textContent = S.radioVoices.mode === 'system' ? ''
            : state === 'loading' ? `Téléchargement des voix réalistes : ${Math.round(progress * 100)} % (une seule fois)`
            : state === 'error' ? "Voix réalistes indisponibles : voix de l'ordinateur"
            : '';
        atcVoiceStatus.hidden = !atcVoiceStatus.textContent;
        // Aussi dans l'écran de choix du départ (les voix se téléchargent pendant ce temps)
        const departVoice = document.getElementById('depart-voix');
        departVoice.textContent = S.radioVoices.mode === 'neural' && state === 'loading'
            ? `Voix radio réalistes : téléchargement ${Math.round(progress * 100)} % (une seule fois, continue en vol)`
            : S.radioVoices.mode === 'neural' && state === 'ready' ? 'Voix radio réalistes prêtes ✓' : '';
        departVoice.hidden = !departVoice.textContent;
    }
    S.radioVoices.addEventListener('status', renderVoiceStatus);

    // Radio COM : une case par fréquence ; on écoute et on parle sur celle qui est affichée (refaites quand on change
    // d'aérodrome : fréquences différentes)
    function renderAtcStations() {
    atcCom.replaceChildren(...S.atc.stations.map(({ id, name, label: word, frequency }) => {
        const button = document.createElement('button');
        button.dataset.station = id;
        button.title = `Afficher ${name} sur la radio`;
        const label = document.createElement('strong');
        label.textContent = word;   // « Sol », « Tour »… (le nom de l'aérodrome est dans le titre de la fenêtre)
        const value = document.createElement('span');
        value.textContent = frequency;
        button.append(label, value);
        button.addEventListener('click', () => { S.atc.setFrequency(id); S.view.focus(); });
        return button;
    }));
    }
    // Aérodrome contacté (fenêtre Tour) : ses fréquences remplacent celles de l'autre, et la même station (Sol, Tour…)
    // s'affiche sur la COM au micro
    const atcFields = document.getElementById('atc-aerodromes');
    atcFields.replaceChildren(...S.airport.list.map((field) => {
        const button = document.createElement('button');
        button.textContent = `${field.aerodrome.name} (${field.aerodrome.icao})`;
        button.title = `Contacter ${field.aerodrome.name}`;
        button.addEventListener('click', () => {
            S.airport.setCurrent(field);
            S.avionics.showOnCom(S.avionics.audio.mic, parseFrequency(field.aerodrome.frequencies[S.atc.freq]));
            S.view.focus();
        });
        return button;
    }));
    const renderAtcFields = () => S.airport.list.forEach((field, i) => atcFields.children[i].classList.toggle('actif', field === S.airport.current));
    renderAtcStations();
    S.airport.addEventListener('change', () => { S.watchNewShaders(); S.atc.cutAtis(); renderAtcStations(); renderAtcFields(); renderAtc(); });
    renderAtcFields();

    // Personnes à bord (annoncées au premier contact)
    atcPersons.addEventListener('change', () => {
        S.atc.setPersons(Number(atcPersons.value));
        try { localStorage.setItem('atc-bord', String(S.atc.persons)); } catch { /* stockage indisponible */ }
        S.view.focus();
    });

    // Transpondeur : 4 chiffres de 0 à 7, validés par Entrée ou en quittant la case
    function applyTransponder() {
        const ok = S.atc.setTransponder(atcTransponder.value.trim());
        atcTransponder.classList.toggle('erreur', !ok);
        if (!ok) atcTransponder.value = S.atc.transponder;
    }
    atcTransponder.addEventListener('change', applyTransponder);
    atcTransponder.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            applyTransponder();
            S.view.focus();
        }
    });

    {
        let lang = 'fr', voice = true, persons = 2;
        // (voir voiceStartup : ordinateur bien doté comme avant ; iPhone / iPad comme avant ; appareils de 4 Go ou moins
        // et économiseur de données : rien de préparé d'avance ; 2 Go ou moins : un seul modèle, comme sur iPhone)
        const startup = voiceStartup({
            memoryLimited: memoryLimited(), memorySaving: memorySaving(),
            memoryGB: deviceMemoryFor(navigator), saveData: saveDataFor(navigator),
        });
        try {
            lang = localStorage.getItem('atc-langue') ?? 'fr';
            voice = localStorage.getItem('atc-voix') !== '0';
            persons = Number(localStorage.getItem('atc-bord') ?? 2);
            // (mode test : rien à télécharger, et aucune voix : chaque message dure son temps de lecture, accéléré avec le temps)
            // iPhone / iPad : voix de l'ordinateur par défaut (aucune mémoire) ; voix réalistes seulement si le joueur les a
            // choisies, alors un seul modèle, chargé au premier message (voir RadioVoices.setLowMemory)
            const saved = localStorage.getItem('atc-voix-type');
            S.radioVoices.mode = S.TEST_MODE ? 'silent' : saved === 'system' || (startup.systemDefault && saved !== 'neural') ? 'system' : 'neural';
        } catch { /* stockage indisponible */ }
        S.radioVoices.setLowMemory(startup.lowMemory);
        atcVoiceType.value = S.radioVoices.mode;
        // Voix réalistes téléchargées et préparées à la sortie du menu principal (RadioVoices.enterGame, appelé par
        // closeMainMenu ; fil séparé : rien ne se fige), pour être prêtes au premier message radio, et rendues au retour au
        // menu (leaveGame, openMainMenu) : US-183, V2, 22/12/2026 (avant : dès l'ouverture de la page, ~530 Mo réels gardés
        // au menu, où aucune phrase n'est dite). Pas d'avance sur iPhone / iPad ni sur les appareils de 4 Go ou moins
        // (memorySaving : chargées à l'ouverture de la fenêtre radio ou au premier message), ni avec l'économiseur de
        // données (~200 Mo de modèles)
        S.radioVoices.preloadInGame = startup.preload;
        setAtcLanguage(lang);
        setAtcVoice(voice);
        S.atc.setPersons(persons);
        atcPersons.value = String(S.atc.persons);
    }

    // Case de la barre : « Tour · 118.300 » (fréquence cachée sur écran étroit, voir .long)
    // (écrit seulement quand il change : renderAtc passe ici à chaque événement de la radio, et toute écriture dans une
    // case de la barre du haut la fait remesurer en entier, fitMenuBar dans SpawnChoice.js : mise en page forcée de 6 à
    // 9 ms, relevée 22 fois dans la première minute de vol le 10/12/2026 alors que le libellé ne changeait pas)
    function setAtcButtonLabel(station, frequency) {
        const label = `${station} · ${frequency}`;
        if (label === atcButtonLabel) return;
        atcButtonLabel = label;
        const long = document.createElement('span');
        long.className = 'long';
        long.textContent = ` · ${frequency}`;
        atcButton.replaceChildren(station, long);
    }

    function renderAtc() {
        const { icao, frequencies } = S.airport.aerodrome;
        const station = S.atc.stations.find((st) => st.id === S.atc.freq);
        setAtcButtonLabel(station.label, frequencies[S.atc.freq]);
        if (atcPanel.hidden) return;
        document.getElementById('atc-titre').textContent = `${icao} · ${station.name}`;
        document.getElementById('atc-frequence').textContent = frequencies[S.atc.freq];
        for (const button of atcCom.children) button.classList.toggle('actif', button.dataset.station === S.atc.freq);
        if (document.activeElement !== atcTransponder) atcTransponder.value = S.atc.transponder;
        atcSquawk.textContent = S.atc.squawk && S.atc.squawk !== S.atc.transponder ? `demandé : ${S.atc.squawk}` : '';
        document.getElementById('atc-etat').textContent = S.atc.status;
        atcAtisButton.textContent = `Écouter l'ATIS · ${S.atc.atisLetter}`;
        atcAtisButton.disabled = S.atc.busy;
        atcLeaveButton.disabled = !S.atc.canLeaveFrequency;
        atcJournal.replaceChildren(...S.atc.log.slice(-8).map(({ from, text, station: who }) => {
            const item = document.createElement('li');
            item.className = `atc-${from}`;
            const label = document.createElement('b');
            label.textContent = from === 'pilot' ? who ?? 'VOUS' : from === 'atis' ? 'ATIS' : from === 'info' ? 'COM' : who;
            item.append(label, ' ', text);
            return item;
        }));
        atcJournal.scrollTop = atcJournal.scrollHeight;
        const note = (text) => {
            const p = document.createElement('p');
            p.className = 'atc-attente';
            p.textContent = text;
            return p;
        };
        if (S.atc.blockedBy && !S.atc.busy) atcChoices.replaceChildren(note(`Fréquence occupée : ${S.atc.blockedBy} est en communication. Attendez la fin de l'échange.`));
        else if (S.atc.busy) atcChoices.replaceChildren(note(S.atc.blockedBy ? `Fréquence occupée : ${S.atc.blockedBy} est en communication…` : 'Émission en cours…'));
        else {
            const children = S.atc.options.map((option) => {
                const button = document.createElement('button');
                button.dataset.option = option.id;
                if (option.id === 'readback') button.className = 'atc-collationner';
                if (option.id === 'sayAgain') button.className = 'atc-repetez';
                const label = document.createElement('strong');
                label.textContent = option.label;
                const phrase = document.createElement('span');
                phrase.textContent = option.message.text;
                button.append(label, phrase);
                button.addEventListener('click', () => {
                    S.sounds.unlock();
                    S.atc.choose(option.id);
                    S.view.focus();
                });
                return button;
            });
            // Rien à dire sur cette fréquence : celle qui gère l'avion à cet endroit
            if (S.atc.suggestion) {
                const target = S.atc.stations.find((st) => st.id === S.atc.suggestion);
                const button = document.createElement('button');
                button.className = 'atc-frequence-conseil';
                const label = document.createElement('strong');
                label.textContent = 'Changer de fréquence';
                const phrase = document.createElement('span');
                phrase.textContent = `Ici, c'est ${target.name} qui vous gère : afficher ${target.frequency}`;
                button.append(label, phrase);
                button.addEventListener('click', () => { S.atc.setFrequency(target.id); S.view.focus(); });
                children.unshift(button);
            }
            if (!children.length) children.push(note(S.game.choosingSpawn ? 'Choisissez un point de départ.'
                : 'Rien à transmettre pour le moment : les messages proposés suivent la phase du vol.'));
            atcChoices.replaceChildren(...children);
        }
        S.initiation?.refreshHtml();
    }
    S.atc.addEventListener('change', renderAtc);

    // Multijoueur : radio partagée (on entend l'échange des autres sur la même fréquence) ; une immatriculation par
    // joueur (F-H + 3 lettres tirées de son identifiant), F-HESM en solo
    S.atc.addEventListener('broadcast', ({ message }) => S.multiplayer.sendAtc(message));
    S.multiplayer.addEventListener('atc', ({ detail }) => {
        S.atc.receiveRemote({ ...detail, name: S.multiplayer.players.get(detail.id)?.name ?? 'Pilote' });
    });
    const registrationInputs = ['hangar-immat', 'profil-immat'].map((id) => document.getElementById(id)).filter(Boolean);
    // Immatriculation choisie par le joueur (hangar, menu Profil), sinon celle tirée de son identifiant
    function registrationFor(id) {
        const chosen = S.multiplayer.players.get(id)?.registration;
        if (chosen) return chosen;
        let h = 7;
        for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
        return `F-H${letters[h % 26]}${letters[(h >>> 5) % 26]}${letters[(h >>> 10) % 26]}`;
    }
    function updateRegistration() {
        // Voix de pilote attitrée : celle que les autres joueurs entendent (calculée d'après l'identifiant), la même toute la partie
        S.radioVoices.setPlayerId(S.multiplayer.code ? S.multiplayer.id : '');
        const fallback = S.multiplayer.code ? registrationFor(S.multiplayer.id) : 'F-HESM';
        S.atc.setRegistration(S.multiplayer.registration || fallback);
        for (const input of registrationInputs) input.placeholder = fallback;
        if (S.aircraftModel) setRegistration(S.aircraftModel, S.atc.registration);   // peinte sur le fuselage
        S.heliCockpit.setRegistration(S.atc.registration);                       // (R44 : sur la poutre et le tableau)
        document.getElementById('atc-indicatif').textContent = S.atc.registration;
    }
    S.multiplayer.addEventListener('status', updateRegistration);
    // Champs d'immatriculation (hangar, menu Profil) : gardés d'accord, enregistrée dans le navigateur. Vide : celle par
    // défaut (F-HESM en solo, tirée de l'identifiant en multijoueur) ; invalide : refusée (champ en rouge)
    function setCustomRegistration(text, save = true) {
        S.multiplayer.registration = cleanRegistration(text);
        for (const input of registrationInputs) {
            input.value = S.multiplayer.registration;
            input.classList.remove('invalide');
        }
        updateRegistration();
        if (save) try { localStorage.setItem('immatriculation', S.multiplayer.registration); } catch { /* stockage indisponible */ }
    }
    for (const input of registrationInputs) {
        input.addEventListener('input', () => {
            const text = input.value.toUpperCase();
            if (input.value !== text) input.value = text;
            input.classList.toggle('invalide', text !== '' && !cleanRegistration(text));
        });
        input.addEventListener('change', () => {
            if (input.value.trim() === '' || cleanRegistration(input.value)) setCustomRegistration(input.value);
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') input.blur();
        });
    }
    let savedRegistration = '';
    try { savedRegistration = localStorage.getItem('immatriculation') ?? ''; } catch { /* stockage indisponible */ }
    setCustomRegistration(savedRegistration, false);

    // Sous-titre de l'émission en cours ; la fenêtre s'ouvre d'elle-même quand un contrôleur attend un collationnement
    let atcSubtitleTimer = 0;
    S.atc.addEventListener('transmit', ({ from, text, station, label, on }) => {
        clearTimeout(atcSubtitleTimer);
        if (on) {
            const who = from === 'pilot' ? label ?? 'VOUS' : from === 'atis' ? 'ATIS' : from === 'remote' ? label : ATC_SHORT[station];
            atcSubtitle.textContent = `${who} : ${text}`;
            atcSubtitle.className = `atc-${from}`;
            atcSubtitle.hidden = false;
        } else {
            atcSubtitleTimer = setTimeout(() => { atcSubtitle.hidden = true; }, 1500);
            if (from === 'atc' && atcPanel.hidden && S.atc.pending && !S.game.inMenu) toggleAtc(true);
        }
    });

    const _atcForward = new THREE.Vector3();
    // Radio de bord <-> contrôle aérien : la COM choisie au micro (boîte audio) règle la station écoutée ; un changement
    // fait dans la fenêtre Tour (ou par le contrôleur) s'affiche sur cette COM. Transpondeur : même code des deux côtés
    // (deux stations sur la même fréquence, LFMA : PROVENCE Approche et PROVENCE Information sur 124.355 -> celle où l'on est
    // reste choisie)
    const stationOn = (khz) => {
        const frequencies = S.airport.aerodrome.frequencies;
        if (frequencies[S.atc.freq] && parseFrequency(frequencies[S.atc.freq]) === khz) return S.atc.freq;
        return Object.keys(frequencies).find((id) => parseFrequency(frequencies[id]) === khz) ?? null;
    };
    // Fréquence d'un autre aérodrome affichée sur la COM (en route vers lui) : c'est désormais lui qui répond (tour,
    // ILS conseillé, places de parking) ; le point de départ (touche R) ne change pas
    function followTunedAirport(khz) {
        if (stationOn(khz)) return;
        const other = S.airport.list.find((field) => Object.values(field.aerodrome.frequencies).some((f) => parseFrequency(f) === khz));
        if (other) S.airport.setCurrent(other);
    }
    function syncRadios() {
        const micCom = S.avionics.audio.mic, com = S.avionics[micCom];
        if (S.atc.freq !== S.radioSync.freq) S.avionics.showOnCom(micCom, parseFrequency(S.airport.aerodrome.frequencies[S.atc.freq]));
        if (S.atc.transponder !== S.radioSync.code) S.avionics.xpdr.code = S.atc.transponder;
        else if (S.avionics.xpdr.code !== S.atc.transponder) S.atc.setTransponder(S.avionics.xpdr.code);
        if (!S.game.choosingSpawn) followTunedAirport(com.active);
        const station = stationOn(com.active);
        if (station && station !== S.atc.freq) S.atc.setFrequency(station);
        // (partie COM de la radio choisie au micro : une COM en panne se tait, l'autre au micro rétablit, lot 11)
        S.atc.setRadio(Boolean(S.avionics.powered(S.systems)[micCom]), Boolean(station), (com.active / 1000).toFixed(3));
        // (transpondeur en panne : plus de réponse, le contrôleur le signale une fois en zone)
        S.atc.setTransponderReply(!(S.systems.failures?.failed('transponder') ?? false));
        S.radioSync.freq = S.atc.freq;
        S.radioSync.code = S.atc.transponder;
    }

    function updateAtc(delta) {
        syncRadios();
        _atcForward.set(0, 0, -1).applyQuaternion(S.aircraft.quaternion);
        const ground = S.terrain.heightAt(S.aircraft.position.x, S.aircraft.position.z);
        S.atc.update(delta, {
            position: S.aircraft.position,
            heading: (Math.atan2(_atcForward.x, -_atcForward.z) * 180 / Math.PI + 360) % 360,
            onGround: S.controls.isOnGround(),
            agl: Math.max(0, S.aircraft.position.y - S.WHEEL_HEIGHT - ground) / 0.3048,
            speed: S.controls.getSpeed(),
            engine: S.systems.running,
            active: !S.game.choosingSpawn && !S.controls.isCrashed(),
            traffic: S.multiplayer.code ? S.remotePlayers.list().map((p) => ({ ...p, callsign: registrationFor(p.id) })) : [],
        });
    }

    return {
        atcPanel,
        atcButton,
        toggleAtc,
        setAtcLanguage,
        setAtcVoice,
        registrationInputs,
        registrationFor,
        updateAtc,
    };
}
