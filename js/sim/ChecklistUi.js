// Check-list interactive du Cessna 172P (lot 12) : panneau discret en surimpression (touche F2, tuile CHECK-LIST de la
// tablette, fonction assignable aux périphériques), listes et détection dans js/Checklists.js (pur).
// - au pas de la physique (controls.afterTick, un pas sur 4 comme la leçon) : cochage automatique, urgences ouvertes
//   d'elles-mêmes (le panneau s'affiche), défi chronométré ;
// - voix du moniteur en option (réglage checklistVoice) : lit l'élément suivant quand un élément se coche, et le titre
//   d'une liste d'urgence qui s'ouvre ; jamais pendant une leçon (le moniteur y parle déjà) ;
// - défi : temps rangé dans le vol enregistré (meta.checklistChallenge, carnet et débriefing) ;
// - Cessna seulement (F-15 et R44 : panneau masqué, rien n'est calculé) ; tout recommence à chaque départ.
// S : variables de simulator.js (getters ; panne moteur totale du module des pannes, lot 11 : celle des leçons et celle de la fenêtre Pannes, S.failures).
import { CHECKLISTS, ChecklistBook, checklistById, formatChallenge } from '../Checklists.js';

const KT = 1.94384;
const TICKS = 4;   // (comme lessonTick : 30 fois par seconde de vol)

export function installChecklist(S) {
    const book = new ChecklistBook();
    let visible = false, spawn = -1, liftedOff = false, ticks = 0, time = 0, lastResult = null, shownList = null;

    // --- Panneau -----------------------------------------------------------------------------------------------------
    const panel = document.createElement('section');
    panel.id = 'checklist';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Check-list');
    panel.innerHTML = `
        <header>
            <button type="button" class="cl-prec" title="Liste précédente" aria-label="Liste précédente">‹</button>
            <select class="cl-choix" aria-label="Liste"></select>
            <button type="button" class="cl-suiv" title="Liste suivante" aria-label="Liste suivante">›</button>
            <button type="button" class="cl-fermer" title="Masquer (F2)" aria-label="Masquer">×</button>
        </header>
        <p class="cl-source"></p>
        <ol class="cl-items"></ol>
        <footer>
            <button type="button" class="cl-defi">Défi : mise en route → décollage</button>
            <span class="cl-chrono"></span>
        </footer>`;
    (S.simulatorElement ?? document.body).appendChild(panel);   // (dans le simulateur : visible en plein écran)
    const $ = (sel) => panel.querySelector(sel);
    const select = $('.cl-choix'), list = $('.cl-items'), source = $('.cl-source'), chrono = $('.cl-chrono'), challengeButton = $('.cl-defi');
    for (const kind of ['normale', 'urgence']) {
        const group = document.createElement('optgroup');
        group.label = kind === 'normale' ? 'Procédures normales (POH section 4)' : 'Procédures d’urgence (POH section 3)';
        for (const l of CHECKLISTS.filter((x) => x.kind === kind)) group.append(new Option(l.fr, l.id));
        select.append(group);
    }
    const order = CHECKLISTS.map((l) => l.id);
    const keep = (fn) => (event) => { fn(event); S.view?.focus?.(); };
    select.addEventListener('change', keep(() => showList(select.value)));
    $('.cl-prec').addEventListener('click', keep(() => showList(order[(order.indexOf(currentId()) - 1 + order.length) % order.length])));
    $('.cl-suiv').addEventListener('click', keep(() => showList(order[(order.indexOf(currentId()) + 1) % order.length])));
    $('.cl-fermer').addEventListener('click', keep(() => setVisible(false)));
    challengeButton.addEventListener('click', keep(() => startChallenge()));
    list.addEventListener('click', keep((event) => {
        const li = event.target.closest('li[data-index]');
        if (!li) return;
        book.run(currentId())?.toggle(Number(li.dataset.index));
        render();
    }));

    const available = () => S.aircraftType === 'c172' && !S.game.inMenu && !S.game.inHangar;
    const currentId = () => book.open ?? 'avant-mise-en-route';

    function showList(id) {
        book.show(id);
        render();
    }

    function setVisible(on) {
        visible = Boolean(on) && available();
        if (visible && !book.open) book.show(firstUseful());
        panel.hidden = !visible;
        if (visible) render();
        return visible;
    }

    // Liste proposée à l'ouverture : selon la phase du vol
    function firstUseful() {
        const c = situation();
        if (!c.sys.running && c.onGround) return 'avant-mise-en-route';
        if (c.onGround) return liftedOff ? 'apres-atterrissage' : 'avant-decollage';
        return c.aglFt < 1500 && !liftedOff ? 'decollage' : 'croisiere';
    }

    function render() {
        if (!visible) return;
        const id = currentId();
        const l = checklistById(id);
        const run = book.run(id);
        select.value = id;
        panel.classList.toggle('urgence', l.kind === 'urgence');
        source.textContent = `POH 172P p. ${l.page}`;
        const current = run.current;
        // Lignes créées au changement de liste seulement, puis mises à jour sur place : reconstruites à chaque rendu
        // (30 fois par seconde de vol), la ligne sous la souris était remplacée entre l'appui et le relâché, et le clic
        // perdu (tests/e2e/checklist.spec.js)
        if (shownList !== id) {
            shownList = id;
            list.replaceChildren(...l.items.map((it, i) => {
                const li = document.createElement('li');
                li.dataset.index = i;
                li.textContent = it.fr;
                return li;
            }));
        }
        l.items.forEach((it, i) => {
            const st = run.state[i];
            const li = list.children[i];
            const className = [st.status !== 'attente' ? 'fait' : '', st.status === 'auto' ? 'auto' : '', st.skipped ? 'saute' : '',
                i === current ? 'courant' : '', it.check ? '' : 'manuel'].filter(Boolean).join(' ');
            const title = `${it.poh}${it.check ? ' — se coche seul quand c’est fait' : ' — cliquer pour cocher'}${st.skipped ? ' — élément sauté' : ''}`;
            if (li.className !== className) li.className = className;
            if (li.title !== title) li.title = title;
        });
        const ch = book.challenge;
        challengeButton.hidden = Boolean(ch?.running);
        chrono.textContent = ch?.running ? `Défi : ${formatChallenge(book.challengeSeconds)}`
            : lastResult ? `Défi : ${formatChallenge(lastResult.seconds)}${lastResult.skipped ? ` · ${lastResult.skipped} sauté${lastResult.skipped > 1 ? 's' : ''}` : ''}` : '';
    }

    // --- Situation (mêmes grandeurs que Initiation._context) ------------------------------------------------------------
    function situation() {
        const controls = S.controls, p = S.aircraft.position;
        const onGround = controls.isOnGround();
        return {
            sys: S.systems, parkingBrake: controls.parkingBrake, throttle: controls.getThrottle(), flaps: controls.getFlapLevel(),
            rpm: S.systems.rpm, onGround, airborne: liftedOff, speedKt: controls.getIndicatedSpeed() * KT,
            aglFt: (p.y - S.WHEEL_HEIGHT - S.terrain.heightAt(p.x, p.z)) / 0.3048,
            trimTakeoff: Math.abs(controls.getTrim() - controls.getTakeoffTrim()) < 1.5,
            apEngaged: Boolean(S.kap?.engaged), engineFailed: Boolean(S.failures?.failed('engine')),
        };
    }

    // --- Voix du moniteur (réglage) -----------------------------------------------------------------------------------
    function say(text) {
        if (!S.settings.values.checklistVoice || S.initiation?.active || !text) return;
        S.radioVoices.speakInstructor?.(text)?.catch?.(() => {});
    }

    function startChallenge() {
        if (!book.startChallenge(situation())) {
            chrono.textContent = 'Défi : moteur arrêté, au sol (départ « avion froid »)';
            return false;
        }
        lastResult = null;
        S.recorder.event?.(S.flightClock, 'info', 'Défi check-list : départ');
        setVisible(true);
        say(`Défi. ${checklistById(book.open).fr}.`);
        return true;
    }

    // --- Au pas de la physique ----------------------------------------------------------------------------------------
    function tick(dt) {
        if (S.aircraftType !== 'c172') return;
        // Nouveau départ : tout recommence
        if (S.spawnCount !== spawn) {
            spawn = S.spawnCount;
            book.reset();
            liftedOff = false;
            lastResult = null;
            if (visible) book.show(firstUseful());
        }
        time += dt;
        if (++ticks < TICKS) return;
        const step = time;
        ticks = 0;
        time = 0;
        if (S.game.choosingSpawn || S.controls.isCrashed()) return;
        const c = situation();
        if (!c.onGround && c.speedKt > 30) liftedOff = c.airborne = true;
        const before = book.open;
        const events = book.tick(c, step);
        if (events.opened) {
            setVisible(true);
            say(`${checklistById(events.opened).fr}.`);
        }
        if (events.checked.length && !events.opened) {
            const run = book.run(book.open);
            const next = run?.list.items[run.current];
            if (book.open !== before) say(`${checklistById(book.open).fr}.`);
            else if (next) say(next.fr);
            else if (run?.complete) say(`${run.list.fr} : terminé.`);
        }
        if (events.challengeDone) {
            lastResult = events.challengeDone;
            const r = lastResult;
            S.recorder.event?.(S.flightClock, 'info', `Défi check-list : ${formatChallenge(r.seconds)}${r.skipped ? `, ${r.skipped} élément(s) sauté(s)` : ''}`);
            S.recorder.setMeta?.({ checklistChallenge: { seconds: Math.round(r.seconds * 10) / 10, skipped: r.skipped, incomplete: r.incomplete } });
            say(`Défi terminé : ${formatChallenge(r.seconds).replace('min', 'minutes').replace(/ s$/, ' secondes')}.`);
        }
        if (visible) render();
    }

    // F2 : afficher / masquer (Cessna)
    addEventListener('keydown', (event) => {
        if (event.code !== 'F2' || event.repeat || S.mainMenuUi?.isTypingTarget?.(event.target)) return;
        event.preventDefault();
        toggle();
    });

    function toggle() {
        return setVisible(!visible);
    }

    // Avion changé, menu : masqué
    function frame() {
        if (visible && !available()) setVisible(false);
    }

    return {
        book, tick, frame, toggle, setVisible, startChallenge, showList, openFor: (id) => { const r = book.openFor(id); if (r) setVisible(true); return r; },
        get visible() { return visible; },
        get result() { return lastResult; },
        situation,
    };
}
