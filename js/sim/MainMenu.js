// Menu principal : version et mises à jour, choix de la carte, modes, photo, solo et multijoueur (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : mainMenuUi.<nom>).
import * as THREE from 'three';
import { RemotePlayers, formatNM } from '../RemotePlayers.js';
import { ATTRIBUTION as PROVENCE_ATTRIBUTION } from '../Provence.js';
import { makeDraggable } from '../Draggable.js';
import { CrashEffect } from '../CrashEffect.js';
import { MapView, PROVENCE_RELIEF_BANDS } from '../MapView.js';
import { isTablet, memoryLimited } from '../Device.js';
import { frameBudget } from '../FrameBudget.js';
import { isLivery } from '../Liveries.js';
import { VERSION, VERSION_DATE } from '../Version.js';

export function installMainMenu(S) {
    // Numéro de version (nombre de commits, voir tools/version.sh) au menu principal ; à chaque ouverture du menu, celui
    // publié en ligne est relu : plus récent (page restée ouverte pendant une mise à jour) -> bouton pour recharger
    const versionLabel = document.getElementById('mp-version');
    const [vy, vm, vd] = VERSION_DATE.split('-');
    versionLabel.textContent = `Version 0.${VERSION} (${vd}/${vm}/${vy})`;
    // Relue à son adresse ordinaire, celle que le rechargement utilisera (revalidée auprès du serveur : no-cache). Avant,
    // avec ?t=… (adresse toujours nouvelle), le serveur de GitHub Pages renvoyait la toute dernière version, alors que le
    // rechargement recevait encore pendant ~10 min sa copie gardée de l'ancien code : la page rechargée se croyait encore
    // en retard et voulait réinstaller la mise à jour en boucle (en partie : quitter et rejoindre à chaque fois)
    function checkVersion() {
        fetch('js/Version.js', { cache: 'no-cache' })
            .then((response) => (response.ok ? response.text() : ''))
            .then((text) => {
                const online = Number(text.match(/VERSION\s*=\s*(\d+)/)?.[1]);
                if (!(online > VERSION) || triedRecently(online)) return;   // (déjà tentée : rien avant UPDATE_RETRY)
                pendingVersion = online;   // (installée au prochain moment calme, voir updateWhenCalm)
                versionLabel.replaceChildren(`Version 0.${VERSION} · `, Object.assign(document.createElement('a'), {
                    href: '#', textContent: `version 0.${online} disponible, recharger`,
                    onclick: (event) => { event.preventDefault(); location.reload(); },
                }));
                versionLabel.querySelector('a').style.color = '#ffcf5a';
            })
            .catch(() => {});   // hors ligne : on garde la version affichée
    }

    // --- Mises à jour en cours de partie, presque sans rien faire -----------------------------------------------------
    // Le code d'une page ouverte ne peut pas être remplacé à chaud : la page se recharge. La version en ligne est relue
    // toutes les minutes ; plus récente, la page se recharge d'elle-même au prochain moment calme (menu ou hangar sans
    // fenêtre ouverte, choix de l'aérodrome, ou juste après avoir été abattu ou s'être écrasé), jamais en plein vol. Un
    // bandeau discret le signale entre-temps (« Installer maintenant » pour ne pas attendre). En partie, on y revient
    // tout seul après le rechargement : même code, même équipe, même score (voir resumeAfterUpdate)
    const UPDATE_CHECK_EVERY = 60000;   // ms
    const UPDATE_KEY = 'esme-mise-a-jour';
    let pendingVersion = 0;
    const updateBanner = document.getElementById('maj');
    setInterval(() => { if (!document.hidden) checkVersion(); }, UPDATE_CHECK_EVERY);
    function calmMoment() {
        if (document.querySelector('dialog[open]')) return false;          // (fenêtre ouverte : saisie en cours, réglages…)
        if (!document.getElementById('troll')?.hidden) return false;       // (Wardog troll : on laisse la musique)
        return S.game.inMenu || S.game.inHangar || S.game.choosingSpawn || S.controls.isCrashed();
    }
    // Rechargement vers la nouvelle version ; false : déjà tenté pour cette version il y a moins de 5 min (ancien code
    // encore servi), pas de boucle de rechargements. force : clic sur « Installer maintenant », on recharge quand même
    const UPDATE_RETRY = 5 * 60000;   // ms
    function triedRecently(version) {
        try {
            const tried = JSON.parse(sessionStorage.getItem(`${UPDATE_KEY}-tentee`) ?? 'null');
            return tried?.v === version && Date.now() - tried.le < UPDATE_RETRY;
        } catch {
            return false;
        }
    }
    function installUpdate(force = false) {
        try {
            if (!force && triedRecently(pendingVersion)) {
                pendingVersion = 0;   // (bandeau retiré ; la version en ligne sera relue après UPDATE_RETRY)
                return false;
            }
            sessionStorage.setItem(`${UPDATE_KEY}-tentee`, JSON.stringify({ v: pendingVersion, le: Date.now() }));
            if (S.multiplayer.code) {
                sessionStorage.setItem(UPDATE_KEY, JSON.stringify({ partie: S.multiplayer.code, hote: S.multiplayer.isHost,
                    mode: S.multiplayer.mode, troll: S.multiplayer.troll, equipe: S.multiplayer.team, score: S.multiplayer.score,
                    listee: S.multiplayer.listed, le: Date.now() }));
            }
        } catch {
            if (!force) return false;   // (stockage indisponible : pas de garde-fou contre la boucle, seulement sur clic)
        }
        location.replace(location.pathname);
        return true;
    }
    function updateWhenCalm() {
        S.setHidden(updateBanner, !pendingVersion);
        if (!pendingVersion) return;
        updateBanner.querySelector('span').textContent = `Mise à jour 0.${pendingVersion} prête : installée à la prochaine pause`;
        if (calmMoment() && !installUpdate()) updateBanner.hidden = true;   // (déjà tentée : on réessaiera plus tard)
    }
    setInterval(updateWhenCalm, 2000);
    updateBanner.querySelector('button').addEventListener('click', () => {
        installUpdate(true);   // (clic : on recharge quoi qu'il arrive)
    });
    function closeMainMenu() {
        if (!S.game.inMenu) return;
        S.game.closeMenu();
        S.mainMenu.hidden = true;
        S.holdUncompiled();   // (plus rien de retenu hors du menu : l'écran de chargement prépare tout, voir warmUpWorld)
        frameBudget.setSpread(false);   // (décodages en attente lancés tout de suite : voir FrameBudget.oneByFrame)
        // Voix réalistes préparées dès la sortie du menu (choix de l'aérodrome, hangar, départ : prêtes au premier message ;
        // rendues au retour au menu, voir openMainMenu ; US-183, V2)
        S.radioVoices.enterGame();
    }
    document.getElementById('mp-vol-libre').addEventListener('click', () => {
        if (S.multiplayer.code) {
            if (!S.freezes.confirmDialog(`Quitter la partie ${S.multiplayer.code} et voler en solo ?`)) return;
            S.multiplayer.leave();
            updateModes();
        }
        openMapChoice('solo');
    });
    // Multijoueur : d'abord la carte de la partie à créer (déjà dans une partie : directement la fenêtre de la partie). Une
    // partie rejointe impose toujours sa carte (voir l'événement 'map' plus haut)
    document.getElementById('mp-multi').addEventListener('click', () => (S.multiplayer.code ? S.openMultiDialog() : openMapChoice('multi')));

    // Choix de la carte (page à part, ouverte par Vol libre et Multijoueur) : Campagne, Ville ou Mer, et en mer les règles
    // des porte-avions. Le menu principal reste derrière (aérodrome survolé). En solo, une autre carte que celle chargée
    // recharge la page puis revient au choix de l'aérodrome (voir resumeAfterUpdate) ; en multijoueur, elle devient la carte
    // de la partie à créer (la page se recharge à la création, voir #multi-creer)
    const mapChoicePanel = document.getElementById('carte-panneau');
    const mapChoiceList = document.getElementById('carte-liste');
    const MAP_CHOICES = {
        campagne: { label: 'Campagne', detail: 'Aérodromes d’ESME et d’AIX, dans les collines' },
        ville: { label: 'Ville', detail: 'ESME et AIX, une grande ville entre les deux' },
        mer: { label: 'Mer · porte-avions', detail: 'Deux porte-avions en pleine mer : catapulte et brins d’arrêt' },
        // (données téléchargées à son premier chargement seulement : ~9,4 Mo)
        provence: { label: 'Provence', detail: `Relief réel autour d’Aix-les-Milles (LFMA), Sainte-Victoire · ${PROVENCE_ATTRIBUTION.relief} · ${PROVENCE_ATTRIBUTION.osm}` },
    };
    // Cartes qui ont leur vidéo de survol (asset/menu/carte-*.mp4) ; les autres : scène 3D derrière le panneau
    const MAP_PREVIEWS = new Set(['campagne', 'ville', 'mer']);
    document.getElementById('mp-credits-provence').hidden = !S.PROVENCE;   // (sources des données de la carte, menu principal)
    let mapChoiceFor = 'solo', mapChoice = S.MAP;
    // Fond : vidéo en boucle du survol de la carte choisie (asset/menu/carte-*.mp4 : 12 s à 24 images/s, enregistrées dans
    // le jeu image par image, temps du jeu avancé de 1/24 s à chaque image, fin fondue dans le début pour une boucle sans
    // saut ; carte-*.jpg : première image), pour les trois cartes, celle chargée comprise. Une vidéo ne coûte
    // presque rien à afficher ; tant qu'elle couvre l'écran, la scène 3D derrière n'est plus dessinée (mapPreviewCovers,
    // voir drawFrame) : le menu est plus fluide qu'avec le survol en direct. Une autre carte que celle chargée ne pourrait de
    // toute façon pas être montrée en direct (il faudrait recharger la page)
    const mapPreview = document.getElementById('carte-apercu');
    let mapPreviewTimer = 0;
    function showMapPreview(name) {
        clearTimeout(mapPreviewTimer);
        if (name === null || !MAP_PREVIEWS.has(name)) {
            // (scène redessinée tout de suite, sous la vidéo qui s'efface ; puis vidéo arrêtée et retirée)
            S.mapPreviewCovers = false;
            mapPreview.classList.remove('visible');
            mapPreviewTimer = setTimeout(() => {
                mapPreview.pause();
                mapPreview.hidden = true;
                // iPhone / iPad : vidéo retirée (décodeur et images rendus), rechargée au prochain affichage
                if (memoryLimited()) {
                    mapPreview.removeAttribute('src');
                    mapPreview.load();
                }
            }, 400);
            return;
        }
        const src = `asset/menu/carte-${name}${isTablet() ? "-720" : ""}.mp4`;   // (1080p ; tablettes et téléphones : 720p)
        mapPreview.hidden = false;
        if (mapPreview.getAttribute('src') !== src) {
            mapPreview.poster = `asset/menu/carte-${name}.jpg`;   // (affichée le temps que la vidéo arrive)
            mapPreview.setAttribute('src', src);
        }
        mapPreview.play().catch(() => { /* lecture refusée (économie d'énergie) : l'image fixe reste */ });
        void mapPreview.offsetWidth;   // (fondu d'entrée depuis 0)
        mapPreview.classList.add('visible');
        mapPreviewTimer = setTimeout(() => { S.mapPreviewCovers = true; }, 400);
    }
    function renderMapChoice() {
        showMapPreview(mapChoicePanel.hidden ? null : mapChoice);
        for (const button of mapChoiceList.children) {
            const on = button.dataset.carte === mapChoice;
            button.classList.toggle('survol', on);
            button.setAttribute('aria-checked', String(on));
        }
        document.getElementById('carte-pa').hidden = mapChoice !== 'mer';
        const rules = mapChoiceFor === 'multi' ? S.createRules : S.soloCarrierRules;
        for (const button of document.getElementById('carte-pa-regles').children) button.classList.toggle('actif', button.dataset.regles === rules);
    }
    for (const [name, { label, detail }] of Object.entries(MAP_CHOICES)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.carte = name;
        button.setAttribute('role', 'radio');
        const number = document.createElement('span');
        number.className = 'depart-numero';
        number.textContent = String(mapChoiceList.children.length + 1);
        const text = document.createElement('span');
        text.textContent = label;
        const small = document.createElement('small');
        small.textContent = detail;
        text.append(small);
        button.append(number, text);
        button.addEventListener('click', () => { mapChoice = name; renderMapChoice(); });
        button.addEventListener('dblclick', () => { mapChoice = name; continueMapChoice(); });
        mapChoiceList.appendChild(button);
    }
    for (const [name, label] of Object.entries({ arcade: 'Arcade', realiste: 'Réaliste' })) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.dataset.regles = name;
        button.title = name === 'arcade' ? 'Catapulte et brins d’arrêt automatiques' : 'Crosse d’appontage à sortir (touche 9), catapulte à lancer en postcombustion (touche 0)';
        button.addEventListener('click', () => {
            button.blur();
            if (mapChoiceFor === 'multi') S.createRules = name;
            else document.querySelector(`#depart-pa-regles [data-regles="${name}"]`)?.click();   // (solo : gardé, comme au choix du départ)
            S.updateCreateChoice();
            renderMapChoice();
        });
        document.getElementById('carte-pa-regles').appendChild(button);
    }
    function openMapChoice(purpose) {
        mapChoiceFor = purpose;
        mapChoice = purpose === 'multi' ? S.createMap : S.MAP;
        document.getElementById('carte-aide').textContent = purpose === 'multi'
            ? 'Carte de la partie que vous allez créer. Une partie rejointe par son code garde sa propre carte.'
            : 'Vous pourrez en changer au choix du départ.';
        S.mainMenu.hidden = true;
        mapChoicePanel.hidden = false;
        renderMapChoice();
        mapChoiceList.querySelector('.survol')?.focus();
    }
    function continueMapChoice() {
        mapChoicePanel.hidden = true;
        showMapPreview(null);
        if (mapChoiceFor === 'multi') {
            S.createMap = mapChoice;
            S.updateCreateChoice();
            S.mainMenu.hidden = false;
            S.openMultiDialog();
            return;
        }
        if (mapChoice !== S.MAP) {
            try {
                localStorage.setItem('carte', mapChoice);
                sessionStorage.setItem('esme-mise-a-jour', JSON.stringify({ volLibre: true, le: Date.now() }));
            } catch { /* stockage indisponible */ }
            location.replace(S.mapAddress(mapChoice));
            return;
        }
        S.newWind(S.TEST_MODE ? 1 : Math.floor(Math.random() * 2 ** 32));   // nouvelle partie solo : nouveau vent (mode test : toujours le même)
        closeMainMenu();
        S.enterGame(S.openAirportChoice);
    }
    document.getElementById('carte-continuer').addEventListener('click', continueMapChoice);
    document.getElementById('carte-menu').addEventListener('click', () => {
        mapChoicePanel.hidden = true;
        showMapPreview(null);
        S.mainMenu.hidden = false;
        document.getElementById('mp-vol-libre').focus();
    });
    // Survol ou toucher du bouton : connexion aux relais commencée tout de suite (liste des parties plus vite à l'ouverture)
    for (const type of ['pointerenter', 'focus', 'pointerdown']) document.getElementById('mp-multi').addEventListener(type, () => S.multiplayer.preconnect());
    // (fermer la fenêtre au menu n'entre plus dans la partie : bouton « Entrer dans la partie » ou choix de l'équipe, voir
    // enterMultiplayerGame ; « Multijoueur » la rouvre)
    document.getElementById('mp-initiation').addEventListener('click', () => S.openInitiation());
    document.getElementById('mp-parametres').addEventListener('click', () => S.openSettings());
    const menuWeather = document.getElementById('mp-meteo');
    for (const [name, w] of Object.entries(S.WEATHERS)) {
        const button = document.createElement('button');
        button.textContent = w.label;
        button.dataset.meteo = name;
        button.classList.toggle('actif', w === S.weather);
        button.addEventListener('click', () => S.setWeather(name));
        menuWeather.appendChild(button);
    }
    // Carte (choix du départ, vol libre en solo) : une autre carte recharge la page, puis revient au choix du départ
    // (voir resumeAfterUpdate). En partie multijoueur, la carte est celle de la partie : pas de choix
    const departMaps = document.getElementById('depart-cartes');
    for (const [name, label] of Object.entries({ campagne: 'Campagne', ville: 'Ville', mer: 'Mer · porte-avions', provence: 'Provence' })) {
        const button = document.createElement('button');
        button.textContent = label;
        button.classList.toggle('actif', name === S.MAP);
        button.setAttribute('role', 'radio');
        button.setAttribute('aria-checked', String(name === S.MAP));
        button.addEventListener('click', () => {
            button.blur();
            if (name === S.MAP || S.multiplayer.code) return;
            try {
                localStorage.setItem('carte', name);
                sessionStorage.setItem('esme-mise-a-jour', JSON.stringify({ volLibre: true, le: Date.now() }));
            } catch { /* stockage indisponible */ }
            location.replace(S.mapAddress(name));
        });
        departMaps.appendChild(button);
    }
    document.getElementById('depart-pa').hidden = !S.SEA;
    const departRules = document.getElementById('depart-pa-regles');
    for (const [name, label] of Object.entries({ arcade: 'Arcade', realiste: 'Réaliste' })) {
        const button = document.createElement('button');
        button.textContent = label;
        button.dataset.regles = name;
        button.setAttribute('role', 'radio');
        button.title = name === 'arcade' ? 'Catapulte et brins d\'arrêt automatiques' : 'Crosse d’appontage à sortir (touche 9), catapulte à lancer en postcombustion (touche 0)';
        button.addEventListener('click', () => {
            button.blur();
            S.soloCarrierRules = S.createRules = name;
            try { localStorage.setItem('pa-regles', name); } catch { /* stockage indisponible */ }
            for (const other of departRules.children) {
                other.classList.toggle('actif', other === button);
                other.setAttribute('aria-checked', String(other === button));
            }
            S.updateCreateChoice();
        });
        button.classList.toggle('actif', name === S.soloCarrierRules);
        button.setAttribute('aria-checked', String(name === S.soloCarrierRules));
        departRules.appendChild(button);
    }
    // Initiation : leçons faites pour l'aérodrome d'ESME (cartes Campagne et Ville)
    if (S.SEA) {
        const lesson = document.getElementById('mp-initiation');
        lesson.disabled = true;
        lesson.querySelector('small').textContent = 'Pas en mer : changez de carte dans Vol libre';
    }
    // Wardog en mer : départ des porte-avions
    if (S.SEA) {
        document.querySelector('.multi-equipes-aide').textContent = 'Bleus : porte-avions bleu · Rouges : porte-avions rouge. Vous arrivez sur le pont de votre navire, en F-15.';
    }
    document.getElementById('hangar-menu').addEventListener('click', S.openMainMenu);
    // Petit clic au survol d'une case du menu (et des boutons de météo) ; muet tant que le navigateur n'a pas autorisé
    // le son (premier clic ou première touche)
    for (const button of S.mainMenu.querySelectorAll('.mp-bouton, .mp-choix button')) {
        button.addEventListener('pointerenter', () => S.sounds.click(0.12, 2600));
        button.addEventListener('focus', () => { if (button.matches(':focus-visible')) S.sounds.click(0.12, 2600); });
        button.addEventListener('click', () => S.sounds.click(0.25, 1800));
    }
    // Barre de menus (Échap) : « Mode photo » masque les infos de vol et les panneaux superposés ; le même bouton les
    // remet. La barre se referme pour dégager la vue (Échap la rouvre pour sortir du mode photo)
    const photoButton = document.getElementById('mode-photo');
    function setPhotoMode(on) {
        S.simulatorElement.classList.toggle('photo', on);
        photoButton.classList.toggle('actif', on);
        // (« mode » caché sur écran étroit, voir .long dans css/)
        photoButton.innerHTML = on ? '<span class="long">Quitter le mode photo</span><span class="court">Quitter photo</span>'
            : '<span class="long">Mode photo</span><span class="court">Photo</span>';
    }
    photoButton.addEventListener('click', (event) => {
        event.currentTarget.blur();
        const on = !S.simulatorElement.classList.contains('photo');
        setPhotoMode(on);
        if (on) S.setMenuBar(false);
    });
    // iPad (pas de barre de menus) : seul bouton à l'écran en mode photo, pour en sortir
    document.getElementById('photo-sortie').addEventListener('click', (event) => {
        event.currentTarget.blur();
        setPhotoMode(false);
    });

    // Barre de menus (Échap) : « Quitter la partie » arrête le vol (et quitte la partie multijoueur en cours), puis
    // revient au menu principal
    document.getElementById('quitter-partie').addEventListener('click', (event) => {
        event.currentTarget.blur();
        const question = S.multiplayer.code
            ? `Quitter la partie ${S.multiplayer.code} et revenir au menu principal ?`
            : 'Quitter le vol et revenir au menu principal ?';
        if (!S.freezes.confirmDialog(question)) return;
        if (S.multiplayer.code) {
            S.multiplayer.leave();
            updateModes();
        }
        S.openMainMenu();
    });
    S.openMainMenu(null, { setPhotoMode, checkVersion });
    // (lancement : menu couvert par l'écran de chargement, ni clic ni touche jusqu'à son affichage, voir menuCover)
    if (S.menuCover.active) S.mainMenu.inert = true;
    S.multiplayer.addEventListener('players', () => {
        const names = S.multiplayer.code ? [`${S.multiplayer.name} (vous)`, ...[...S.multiplayer.players.values()].map((p) => p.name)] : [];
        S.multiJoueurs.replaceChildren(...names.map((name) => {
            const item = document.createElement('li');
            item.textContent = name;
            return item;
        }));
        updateMultiResume();
    });

    function updateMultiResume() {
        const count = S.multiplayer.players.size;
        S.multiResume.textContent = S.multiplayer.code
            ? `Partie ${S.multiplayer.code} · ${count + 1} joueur${count ? 's' : ''}`
            : 'Hors ligne';
        updateModes();
        updateOnlineList();
    }

    // Modes de jeu : Solo (aucune partie) ou Multijoueur (partie en cours ou en connexion). Solo quitte la partie
    const soloCase = document.getElementById('solo');
    const soloResume = document.getElementById('solo-resume');
    function updateModes() {
        const multi = Boolean(S.multiplayer.code);
        const lesson = Boolean(S.initiation?.active);
        soloCase.classList.toggle('actif', !multi && !lesson);
        document.getElementById('multi').classList.toggle('actif', multi);
        document.getElementById('initiation').classList.toggle('actif', lesson);
        document.getElementById('initiation-resume').textContent = lesson ? `Niveau ${S.initiation.level} en cours` : 'Avec un moniteur';
        soloResume.textContent = multi ? 'Quitter la partie' : lesson ? 'Quitter l\'initiation' : 'Mode actuel';
    }
    function playSolo() {
        if (S.multiplayer.code && !S.freezes.confirmDialog(`Quitter la partie ${S.multiplayer.code} et voler en solo ?`)) return;
        if (S.initiation?.active && !S.freezes.confirmDialog('Quitter l\'initiation et voler en solo ?')) return;
        S.initiation?.stop();
        S.multiplayer.leave();
        S.multiDialog.close();
        updateModes();
        S.view.focus();   // clavier rendu au pilotage
    }
    soloCase.addEventListener('click', playSolo);
    soloCase.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') playSolo();
    });
    updateModes();

    // Couleur de l'avion (livrée) : appliquée à notre avion et envoyée aux autres joueurs. Choisie dans le menu Profil
    // (solo et multijoueur) ou dans le panneau Multijoueur : les deux listes restent d'accord
    const liverySelects = ['profil-livree', 'multi-livree', 'hangar-livree'].map((id) => document.getElementById(id)).filter(Boolean);
    // Listes des livrées : celles de l'avion piloté (couleurs du Cessna, ou livrées d'escadrons du F-15)
    function refreshLiveryOptions() {
        const list = S.aircraftLoop().liveries.list;
        for (const select of liverySelects) {
            select.replaceChildren(...Object.entries(list).map(([id, livery]) => new Option(livery.label, id)));
        }
    }
    refreshLiveryOptions();
    function setLivery(id, save = true) {
        const liveries = S.aircraftLoop().liveries;
        S.multiplayer.livery = liveries.valid(id) ? id : liveries.fallback;
        for (const select of liverySelects) select.value = S.multiplayer.livery;
        liveries.paint(S.multiplayer.livery);
        if (save) try { localStorage.setItem(liveries.key, S.multiplayer.livery); } catch { /* stockage indisponible */ }
    }
    let savedLivery = null;
    try { savedLivery = localStorage.getItem('livree'); } catch { /* stockage indisponible */ }
    setLivery(isLivery(savedLivery) ? savedLivery : S.multiplayer.livery, false);
    for (const select of liverySelects) {
        select.addEventListener('change', () => {
            setLivery(select.value);
            select.blur();   // garde le clavier pour le pilotage
        });
    }

    // Liste "En ligne" du bandeau : joueurs de la partie, distance et altitude, qui parle à la radio
    const onlineMenu = document.getElementById('online');
    const onlineNombre = document.getElementById('online-nombre');
    const onlineListe = document.getElementById('online-liste');
    const onlinePartie = document.getElementById('online-partie-nom');
    let onlineTimer = 0;

    function formatAltitude(feet) {
        return `${(Math.round(Math.max(0, feet) / 10) * 10).toLocaleString('fr-FR')} ft`;
    }

    // link : qualité de la liaison avec ce joueur (Multiplayer.linkQuality) : pastille verte, orange ou rouge après son nom,
    // pertes et gigue en bulle d'aide
    const LINK_LABEL = { bonne: 'liaison bonne', moyenne: 'liaison moyenne', mauvaise: 'liaison mauvaise' };
    function playerRow(name, color, info, speaking, link = null) {
        const item = document.createElement('li');
        item.classList.toggle('parle', speaking);
        const dot = document.createElement('span');
        dot.className = 'joueur-pastille';
        dot.style.background = color;
        const label = document.createElement('span');
        label.className = 'joueur-nom';
        label.textContent = name;
        const detail = document.createElement('span');
        detail.className = 'joueur-info';
        detail.textContent = info;
        item.append(dot, label);
        if (link) {
            const quality = document.createElement('span');
            quality.className = `joueur-liaison ${link.level}`;
            quality.textContent = '●';
            quality.title = `${LINK_LABEL[link.level]} : ${Math.round(link.loss * 100)} % de messages perdus, gigue ${Math.round(link.jitter)} ms`;
            quality.setAttribute('aria-label', LINK_LABEL[link.level]);
            item.append(quality);
        }
        item.append(detail);
        return item;
    }

    function updateOnlineList() {
        onlineNombre.textContent = S.multiplayer.code ? String(S.multiplayer.players.size + 1) : '0';
        onlinePartie.textContent = S.multiplayer.code
            ? `Partie ${S.multiplayer.code}`
            : 'Hors ligne : créez ou rejoignez une partie pour voler à plusieurs';
        if (!S.multiplayer.code) {
            onlineListe.replaceChildren();
            return;
        }
        // (score de la partie au bout de la ligne : victoires / fois abattu, voir updateScores)
        const scoreText = (score) => (score && (score.kills || score.deaths) ? ` · ${score.kills} V / ${score.deaths} A` : '');
        const rows = [playerRow(`${S.multiplayer.name} (vous)`, RemotePlayers.color(S.multiplayer.livery),
            formatAltitude((S.aircraft.position.y - S.WHEEL_HEIGHT) / 0.3048) + scoreText(S.multiplayer.score), S.radio.talking)];
        for (const player of S.remotePlayers.list()) {
            const distance = formatNM(player.position.distanceTo(S.aircraft.position));
            const score = scoreText(S.multiplayer.players.get(player.id)?.score);
            rows.push(playerRow(player.name, player.color,
                (player.crashed ? 'crash' : player.offline ? 'hors ligne' : `${distance} NM · ${formatAltitude(player.altitude)}`) + score, player.speaking,
                S.multiplayer.linkQuality(player.id)));
        }
        // Joueurs connus dont l'avion n'est pas encore affiché (modèle 3D en cours de chargement)
        for (const [id, player] of S.multiplayer.players) {
            if (!S.remotePlayers.planes.has(id)) rows.push(playerRow(player.name, RemotePlayers.color(player.livery), '…', false));
        }
        onlineListe.replaceChildren(...rows);
    }

    onlineMenu.querySelector('.menu-titre').addEventListener('click', () => updateOnlineList());
    document.getElementById('online-multi').addEventListener('click', (event) => {
        S.closeMenus();
        S.openMultiDialog();
        event.currentTarget.blur();
    });

    // Radio : maintenir N pour parler ; le bouton du menu "En ligne" autorise le micro à l'avance
    const radioStatut = document.getElementById('radio-statut');
    const radioButton = document.getElementById('radio-activer');
    const radioIndicator = document.getElementById('radio-indicateur');
    let radioMessageTimer = 0;

    radioButton.addEventListener('click', (event) => {
        S.radio.enable();
        event.currentTarget.blur();
    });
    S.radio.addEventListener('state', ({ detail }) => {
        radioStatut.textContent = detail.text;
        radioStatut.classList.toggle('erreur', !detail.ready);
        radioButton.hidden = detail.ready;
        // Aussi à l'écran : le menu est souvent fermé quand on appuie sur N
        if (!detail.ready) showRadioMessage(detail.text);
    });
    S.radio.addEventListener('talk', ({ detail }) => {
        if (detail.id) {
            if (detail.on) S.remotePlayers.speaking.add(detail.id);
            else S.remotePlayers.speaking.delete(detail.id);
        }
        clearTimeout(radioMessageTimer);
        updateRadioIndicator();
        updateOnlineList();
    });

    function showRadioMessage(text) {
        radioIndicator.textContent = text;
        radioIndicator.classList.remove('emission');
        radioIndicator.hidden = false;
        clearTimeout(radioMessageTimer);
        radioMessageTimer = setTimeout(updateRadioIndicator, 3500);
    }

    // Voyant : "ÉMISSION RADIO" quand on parle, sinon le nom de ceux qui parlent
    function updateRadioIndicator() {
        const names = [...S.remotePlayers.speaking].map((id) => S.multiplayer.players.get(id)?.name).filter(Boolean);
        radioIndicator.classList.toggle('emission', S.radio.talking);
        radioIndicator.textContent = S.radio.talking ? 'ÉMISSION RADIO' : names.length ? `RADIO · ${names.join(', ')}` : '';
        radioIndicator.hidden = !S.radio.talking && !names.length;
    }

    // Champ où l'on tape du texte (pseudo, code, transpondeur…) : les touches ne pilotent pas. Une case à cocher, un curseur,
    // une liste ou un bouton restés sélectionnés après un clic ne bloquent pas le clavier (voir ci-dessous)
    const TEXT_INPUTS = new Set(['text', 'search', 'email', 'password', 'tel', 'url', 'number']);
    function isTypingTarget(target) {
        return (target instanceof HTMLInputElement && TEXT_INPUTS.has(target.type)) || target instanceof HTMLTextAreaElement;
    }
    // Touche de pilotage pendant qu'une commande de la page a le focus (bouton, case, curseur, liste) : le focus retourne
    // à la vue, sans que la touche agisse sur la commande (Espace ne re-clique pas un bouton, une lettre ne change pas la
    // liste des voix, les flèches ne bougent pas un curseur)
    window.addEventListener('keydown', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement) || target === S.view || isTypingTarget(target) || target.isContentEditable) return;
        if (!/^(Key|Digit)|^(Space|ControlLeft|ShiftLeft|Arrow|Backquote|Quote)/.test(event.code) || event.altKey || event.metaKey) return;
        if (!target.matches('button, select, input, [tabindex]') || target.closest('dialog[open]')) return;
        if (S.game.inMenu || S.game.inHangar || !S.spawnDialog.hidden || !S.airportPanel.hidden) return;   // écrans sans pilotage : clavier libre
        if (event.code === 'Space' || target instanceof HTMLSelectElement || target instanceof HTMLInputElement) event.preventDefault();
        target.blur();
        S.view.focus();
    }, true);
    window.addEventListener('keydown', (event) => {
        if (event.code === 'KeyN' && !event.repeat && !isTypingTarget(event.target)) {
            S.pressMic();   // (coup d'alternat : balisage allumé par le pilote, lot 15)
            S.radio.setTalking(true);
        }
    });
    window.addEventListener('keyup', (event) => {
        if (event.code === 'KeyN') S.radio.setTalking(false);
    });
    window.addEventListener('blur', () => S.radio.setTalking(false));

    // Crash d'un autre joueur : explosion à l'endroit de l'impact, bruit moins fort et retardé de loin
    // Explosions réutilisées (avant : une nouvelle à chaque fois, jamais libérée : la mémoire graphique grossissait en combat)
    const remoteCrashes = [];
    const spareCrashes = [];
    function startExplosion(position) {
        const effect = spareCrashes.pop() ?? new CrashEffect();
        effect.start(position);
        S.scene.add(effect.group);
        remoteCrashes.push(effect);
        return effect;
    }
    S.remotePlayers.addEventListener('crash', ({ detail }) => {
        const ground = S.terrain.heightAt(detail.position.x, detail.position.z);
        startExplosion(detail.position.clone().setY(Math.max(ground, detail.position.y - S.WHEEL_HEIGHT)));
        const distance = detail.position.distanceTo(S.camera.position);
        S.sounds.play('crash', { volume: THREE.MathUtils.clamp(60 / distance, 0.05, 1), delay: Math.min(3, distance / 343) });
    });

    function updateRemoteCrashes(delta) {
        for (let i = remoteCrashes.length - 1; i >= 0; i--) {
            const effect = remoteCrashes[i];
            effect.update(delta);
            if (!effect.group.visible) {
                S.scene.remove(effect.group);
                remoteCrashes.splice(i, 1);
                if (spareCrashes.length < 12) spareCrashes.push(effect);
                else effect.dispose();
            }
        }
    }

    // Carte : bouton du bandeau ou touche M
    const mapPanel = document.getElementById('carte');
    // Carte : déplaçable n'importe où sur l'écran (glisser sa barre de titre), position gardée
    makeDraggable(mapPanel, mapPanel.querySelector('.carte-entete'), 'esme-fenetre-carte');
    const mapButton = document.getElementById('carte-bouton');
    const mapView = new MapView(document.getElementById('carte-canvas'), {
        heightAt: (x, z) => S.terrain.heightAt(x, z),
        waterAt: (x, z) => { const lake = S.terrain.lakeAt(x, z); return Boolean(lake) && S.terrain.groundAt(x, z, lake) < lake.level; },
        // (zone des deux aérodromes ; le terrain s'étend plus loin, pour la distance de vue ; Provence : emprise du relief réel)
        worldSize: S.PROVENCE ? 60000 : 16000,
        reliefBands: S.PROVENCE ? PROVENCE_RELIEF_BANDS : undefined,   // (collines de Provence pas en neige)
        shapes: S.city ? [{ kind: 'city', label: 'VILLE', x: S.city.center.x, z: S.city.center.z, radius: S.city.radius }, ...S.airport.mapShapes]
            : S.airport.mapShapes,
        runways: S.airport.allRunways,
        ndbs: S.airport.ndbs,
        navaids: S.airport.vors,
    });

    function toggleMap(open = mapPanel.hidden) {
        // iPad : une seule fenêtre flottante à la fois (radio, carte, panneaux SOL / SYSTÈMES)
        if (open && isTablet()) {
            if (!S.atcWindow.atcPanel.hidden) S.atcWindow.toggleAtc(false);
            S.tabletPanels?.closeAll();
        }
        mapPanel.hidden = !open;
        mapButton.setAttribute('aria-pressed', String(open));
        if (open) updateMap(0, true);
    }

    function updateMap(delta, now = false) {
        if (mapPanel.hidden) return;
        const own = { position: S.aircraft.position, heading: S.controls.getHeading(), color: RemotePlayers.color(S.multiplayer.livery) };
        if (now) mapView.draw(own, S.remotePlayers.list());
        else mapView.update(delta, own, S.remotePlayers.list());
    }

    mapButton.addEventListener('click', (event) => {
        toggleMap();
        event.currentTarget.blur();
    });
    document.getElementById('carte-fermer').addEventListener('click', () => toggleMap(false));
    for (const [id, step] of [['carte-plus', 1], ['carte-moins', -1]]) {
        document.getElementById(id).addEventListener('click', (event) => {
            mapView.zoomBy(step);
            updateMap(0, true);
            event.currentTarget.blur();
        });
    }
    document.getElementById('carte-canvas').addEventListener('wheel', (event) => {
        event.preventDefault();
        mapView.zoomBy(event.deltaY < 0 ? 1 : -1);
        updateMap(0, true);
    }, { passive: false });
    window.addEventListener('keydown', (event) => {
        if (event.code === 'KeyM' && !event.repeat && !isTypingTarget(event.target)) toggleMap();
    });

    return {
        checkVersion,
        closeMainMenu,
        mapChoicePanel,
        setPhotoMode,
        updateMultiResume,
        updateModes,
        refreshLiveryOptions,
        setLivery,
        onlineMenu,
        get onlineTimer() { return onlineTimer; }, set onlineTimer(v) { onlineTimer = v; },
        updateOnlineList,
        showRadioMessage,
        isTypingTarget,
        spareCrashes,
        startExplosion,
        updateRemoteCrashes,
        mapPanel,
        mapView,
        toggleMap,
        updateMap,
    };
}
