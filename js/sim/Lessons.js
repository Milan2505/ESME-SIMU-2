// Leçons du registre (lot 6) : départ, masse, vent, panne, liste et fenêtre de l'initiation (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : lessons.<nom>).
import * as THREE from 'three';
import { casToTas } from '../Atmosphere.js';
import { LESSONS, lessonById } from '../lessons/index.js';
import { loadProgress } from '../LessonGrade.js';
import { computeLoad } from '../WeightBalance.js';
import { parseFrequency } from '../Avionics.js';
import { R44_DEFAULT_LOAD } from '../R44WeightBalance.js';

export function installLessons(S) {
    // --- Leçons du registre (lot 6) : départ par rapport à une piste d'ESME (voir js/lessons/index.js, format de setup) ------
    const LESSON_FT = 0.3048, LESSON_KT = 0.514444;
    let lessonSaved = null;            // chargement et vent d'avant la leçon, rendus à la fin
    // (panne moteur de la leçon : panne totale « engine » du module des pannes, S.failures, depuis le lot 11 ; moteur arrêté,
    // démarreur sans effet ; gardée jusqu'à la fin de la leçon, remise au départ comprise (S.lessonFailure, Failures.js
    // lessonEngineFailure) ; toutes les pannes remises en état à la fin de la leçon)
    // Chargement utilitaire (POH 172P p. 2-8 et fig. 6-5 : 2 100 lb au plus, banquette arrière et soute vides) : moniteur et
    // élève à l'avant, carburant réduit jusqu'à tenir dans le domaine utilitaire (WeightBalance.js, computeLoad().utility)
    function utilityLoad() {
        for (let fuel = 70; fuel >= 20; fuel -= 5) {
            const load = { ...S.currentLoad, pilot: 80, copilot: 80, rear: 0, baggage: 0, fuelLeft: fuel, fuelRight: fuel };
            if (computeLoad(load).utility) return load;
        }
        return { ...S.currentLoad, pilot: 80, copilot: 80, rear: 0, baggage: 0, fuelLeft: 20, fuelRight: 20 };
    }
    function startLessonSetup(setup = {}) {
        S.lessonFailure.forgetLessonFailure();   // (nouvelle leçon : aucune panne voulue avant la sienne)
        S.multiplayer.leave();
        S.logbook.endFlight('leçon', { propose: false });
        lessonSaved ??= { load: { ...S.currentLoad }, wind: S.wind.local };
        // Leçon du R44 (lot 14, E8 ; setup.aircraft 'r44') : chargement du R44 et aide au stationnaire d'avant la leçon, rendus à
        // la fin ; aide imposée pendant la leçon (la démonstration et ses critères supposent le cyclique qui commande l'assiette)
        const heli = setup.aircraft === 'r44';
        if (heli) {
            lessonSaved.r44Load ??= { ...S.currentR44Load };
            S.heliModel.assists.heliStability = true;
        }
        S.lessonRealistic = true;
        S.newWind(S.TEST_MODE ? 1 : Math.floor(Math.random() * 2 ** 32));
        if (setup.wind === 'calm') S.wind.set({ wind: 360, knots: 0, variation: 0, gust: 0, real: true });
        S.atc.clearLog();
        S.spawnUi.selectAirport(S.airport.main);
        S.spawnUi.airportPanel.hidden = true;
        S.mainMenuUi.closeMainMenu();
        S.spawnUi.leaveHangar();
        if (S.game.choosingSpawn) S.spawnUi.closeSpawnDialog();
        const runways = S.atc.airport.runways;
        const named = setup.runway && setup.runway !== 'active' ? runways.find((r) => r.name === String(setup.runway)) : null;
        const rw = named ?? S.atc.departureRunway;
        // Vent forcé par rapport à l'axe (+ = venant de la droite) : réglé une fois la piste fixée (elle reste celle de la leçon)
        if (setup.wind && typeof setup.wind === 'object') {
            const { fromRunway = 90, knots = 10, gust = 0 } = setup.wind;
            S.wind.set({ wind: ((rw.heading + fromRunway) % 360 + 360) % 360, knots, gust, variation: 0, real: true });
        }
        if (setup.load === 'utility') {
            lessonSaved.loadChanged = true;
            S.applyLoad(utilityLoad(), { refuel: true });
        }
        // (R44 : chargement par défaut de R44WeightBalance.js, 930 kg, centrage du POH : arrondi de la démonstration jugé à ce
        // chargement, décisions D36 et D46 de docs/lot-14-r44.md)
        if (heli && setup.load === 'default') {
            lessonSaved.r44LoadChanged = true;
            S.applyR44Load({ ...R44_DEFAULT_LOAD }, { refuel: true });
        }
        const place = setup.place ?? 'air';
        const spawn = place === 'stand' ? S.airport.spawns.find((sp) => sp.id === 'stand4') ?? S.airport.spawns.find((sp) => sp.cold)
            : S.airport.spawns.find((sp) => sp.id === `rwy${rw.name}`) ?? S.airport.spawns.find((sp) => !sp.cold) ?? S.airport.spawns[0];
        S.spawnUi.spawnAt(spawn);
        // (après le départ, qui remet les pannes à zéro : moteur en panne dès le début de la leçon)
        if (setup.engine === false) S.lessonFailure.setEngineFailure(true);
        if (place === 'air') {
            // Position : le long de l'axe (along, m, > 0 vers le bout de piste), à gauche (lateral, m) ; ou finale (distanceNm,
            // plan de 3° qui passe à 50 ft au seuil : OACI annexe 14, hauteur du repère ILS ~15 m), vent arrière (travers du seuil,
            // 1 000 m côté circuit, 1 000 ft : voir CIRCUIT d'Initiation.js)
            let along = setup.along ?? -10000, lateral = setup.lateral ?? 0, ft = setup.altitudeFt, heading = rw.heading;
            if (setup.at === 'final') {
                along = -(setup.distanceNm ?? 3) * 1852;
                ft ??= 50 + Math.tan(3 * Math.PI / 180) * -along / LESSON_FT;
            } else if (setup.at === 'downwind') {
                along = setup.along ?? 0;
                lateral = (rw.circuit === 'left' ? 1 : -1) * 1000;
                ft ??= 1000;
                heading = rw.heading + 180;
            }
            ft ??= 3000;
            if (setup.heading === 'runway') heading = rw.heading;
            else if (setup.heading === 'runway+180') heading = rw.heading + 180;
            else if (typeof setup.heading === 'number') heading = setup.heading;
            const x = rw.threshold.x + rw.direction.x * along + rw.left.x * lateral;
            const z = rw.threshold.z + rw.direction.z * along + rw.left.z * lateral;
            const field = S.terrain.heightAt(rw.threshold.x, rw.threshold.z);
            // (aboveGround : hauteur au-dessus du sol sous l'appareil, pas au-dessus du seuil ; leçon du R44)
            const base = setup.aboveGround ? S.terrain.heightAt(x, z) : field;
            S.aircraft.position.set(x, Math.max(base + ft * LESSON_FT, S.terrain.heightAt(x, z) + 150 * LESSON_FT) + S.WHEEL_HEIGHT, z);
            S.aircraft.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -heading * Math.PI / 180);
            const model = S.controls.model, forward = new THREE.Vector3(0, 0, -1).applyQuaternion(S.aircraft.quaternion);
            const tas = casToTas((setup.speedKt ?? 95) * LESSON_KT, S.aircraft.position.y);
            model.restart(false);
            model.velocity.copy(forward).multiplyScalar(tas);
            model.airspeed = tas;
            if (heli) {
                // R44 : rotor lancé à son régime (HeliModel.restart), collectif de croisière ; ni volets ni trim
                model.throttle = setup.collective ?? 0.45;
                S.controls.saveState();
                return finishLessonSetup(setup, rw);
            }
            model.throttle = setup.throttle ?? 0.68;
            const levels = model.aircraft.flapLevels ?? [0], level = Math.max(0, Math.min(levels.length - 1, setup.flaps ?? 0));
            model.setFlapLevel(level);
            model.flaps = levels[levels.length - 1] ? levels[level] / levels[levels.length - 1] : 0;
            model.trim = THREE.MathUtils.degToRad(setup.trimDeg ?? 14);
            S.controls.saveState();
        }
        return finishLessonSetup(setup, rw);
    }
    function finishLessonSetup(setup, rw) {
        if (setup.nav1) S.avionics.nav1.active = parseFrequency(String(setup.nav1));
        if (setup.obs !== undefined) S.nav.vor.setCourse(setup.obs);
        S.avionics.baro = Math.round(S.wind.qnh);
        S.setCabinViewPreset(1);
        S.spawnUi.setMenuBar(true);
        return { runway: rw };
    }
    // Fin d'une leçon du registre : modèle de vol du réglage (au prochain départ), chargement et vent d'avant, moteur rendu
    function endLessonSetup() {
        S.lessonRealistic = false;
        S.lessonFailure.forgetLessonFailure();
        S.failures.repairAll('lecon');
        // Aide « protection décrochage » coupée par les leçons décrochages et vrille : rendue telle que dans les réglages,
        // même si l'élève quitte la leçon avant sa fin
        for (const model of [S.planeModel, S.realisticModel]) model.assists.stallProtection = Boolean(S.settings.values.stallProtection);
        // (aide au stationnaire du R44, imposée par la leçon d'autorotation : rendue telle que dans les réglages)
        S.heliModel.assists.heliStability = S.settings.values.heliStability ?? true;
        if (!lessonSaved) return;
        if (lessonSaved.loadChanged) S.applyLoad(lessonSaved.load, { refuel: true });
        if (lessonSaved.r44LoadChanged) S.applyR44Load(lessonSaved.r44Load, { refuel: true });
        S.wind.set(lessonSaved.wind ?? {});
        lessonSaved = null;
    }
    // Geste de la démonstration du moniteur (lot 11, étape 4 : demo(c).gestures, Initiation._gestures) : interrupteur
    // mis dans la position voulue comme par un clic dans la cabine (js/sim/CabinPointer.js : systems.toggle, son et
    // animation par l'événement de changement des systèmes) ; rien si déjà en place
    function setSwitch(name, value) {
        const sys = S.systems;
        if (!(name in sys.switches) || Boolean(sys.switches[name]) === Boolean(value)) return;
        sys.toggle(name);
    }
    // Panneau d'initiation : les leçons du registre, leurs objectifs et la meilleure note (progression)
    function lessonProgress() {
        return S.initiation?.progress ?? loadProgress();   // (mode test : la progression en mémoire d'Initiation)
    }
    function renderLessonList() {
        const box = S.$('initiation-lecons');
        if (!box) return;
        const progress = lessonProgress();
        box.replaceChildren(...LESSONS.map((lesson, i) => {
            const button = document.createElement('button');
            button.dataset.niveau = lesson.id;
            const title = document.createElement('strong');
            title.textContent = `${i + 1}. ${lesson.title?.fr ?? lesson.id}`;
            const summary = document.createElement('span');
            summary.textContent = lesson.summary?.fr ?? '';
            const goals = document.createElement('ul');
            for (const objective of lesson.objectives ?? []) {
                const li = document.createElement('li');
                li.textContent = objective.fr ?? objective;
                goals.append(li);
            }
            const best = document.createElement('em');
            const p = progress[lesson.id];
            best.className = p?.passed ? 'lecon-reussie' : '';
            best.textContent = p ? `Meilleure note : ${p.best}/100${p.passed ? ' · réussie' : ''} · ${p.attempts} essai${p.attempts > 1 ? 's' : ''}` : 'Pas encore faite';
            // Carte « Provence » : les leçons du registre restent sur la carte Campagne (départs, champs, VOR et ILS d'ESME ;
            // LFMA n'a ni VOR ni ILS) ; le tour de piste (niveaux 1 et 2) et le pilote automatique se font à LFMA
            if (S.PROVENCE) {
                button.disabled = true;
                best.textContent = 'Sur la carte Campagne (aérodrome d’ESME, VOR et ILS)';
            }
            // Leçon limitée à certaines cartes (setup.maps ; lot 14, E8 : autorotation du R44, carte Campagne seulement : axe de
            // la piste 18 d'ESME et bande plate qui la prolonge)
            const maps = lesson.setup?.maps;
            if (maps && !maps.includes(S.MAP)) {
                button.disabled = true;
                best.textContent = `Sur la carte ${maps.map((m) => S.MAP_LABELS?.[m] ?? m).join(' ou ')}`;
            }
            button.append(title, summary, goals, best);
            return button;
        }));
        box.hidden = LESSONS.length === 0;
        for (const el of initiationDialog.querySelectorAll('.lecons-bloc')) el.hidden = LESSONS.length === 0;
    }
    const initiationDialog = S.$('initiation-dialog');
    function openInitiation() {
        renderLessonList();
        initiationDialog.showModal();
    }
    S.$('initiation').addEventListener('click', openInitiation);
    S.$('initiation').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') openInitiation();
    });
    // (boutons des niveaux et des leçons du registre, ajoutés à l'ouverture : un seul écouteur sur la fenêtre)
    initiationDialog.addEventListener('click', (event) => {
        const button = event.target.closest?.('[data-niveau]');
        if (!button || !initiationDialog.contains(button)) return;
        {   // (bloc d'origine : une leçon choisie)
            if (S.multiplayer.code && !S.freezes.confirmDialog(`Quitter la partie ${S.multiplayer.code} pour l'initiation ?`)) return;
            initiationDialog.close();
            S.sounds.unlock();
            S.radioVoices.preload();
            const lang = initiationDialog.querySelector('[data-langue-lecon].actif')?.dataset.langueLecon ?? 'fr';
            try { localStorage.setItem('initiation-langue', lang); } catch { /* stockage indisponible */ }
            const id = button.dataset.niveau;
            const level = /^\d+$/.test(id) ? Number(id) : id, cameraGuide = S.$('initiation-camera').checked;
            // La leçon se fait sur le Cessna, même si un autre appareil est encore en chargement (voir setAircraftType) ; leçon
            // d'un autre appareil (setup.aircraft, lot 14, E8 : R44) : sur lui, une fois chargé (dernier appareil demandé)
            const type = (typeof level === 'string' ? lessonById(level)?.setup?.aircraft : null) ?? 'c172';
            const ready = S.setAircraftType(type);
            // (départ en vol sans hangar : variantes de nuit de l'appareil faites avant, s'il en manque ; voir enterGame)
            const begin = () => S.enterGame(() => {
                S.initiation.start(level, cameraGuide, lang);
                S.view.focus();
            }, { flight: true });
            if (type === 'c172') begin();
            else {
                Promise.resolve(ready).then(() => { if (S.aircraftType === type) begin(); })
                    .catch(() => S.mainMenuUi.showRadioMessage('R44 : chargement impossible (vérifiez la connexion), réessayez'));
            }
        }
    });
    S.$('initiation-annuler').addEventListener('click', () => initiationDialog.close());
    // Langue de la leçon : boutons Français / English (retenue d'une visite à l'autre)
    const lessonLanguages = [...initiationDialog.querySelectorAll('[data-langue-lecon]')];
    function setLessonLanguage(lang) {
        for (const button of lessonLanguages) button.classList.toggle('actif', button.dataset.langueLecon === lang);
    }
    for (const button of lessonLanguages) button.addEventListener('click', () => setLessonLanguage(button.dataset.langueLecon));
    {
        let lang = 'fr';
        try { lang = localStorage.getItem('initiation-langue') ?? 'fr'; } catch { /* stockage indisponible */ }
        setLessonLanguage(lang === 'en' ? 'en' : 'fr');
    }
    return {
        startLessonSetup,
        endLessonSetup,
        lessonProgress,
        openInitiation,
        setSwitch,
    };
}
