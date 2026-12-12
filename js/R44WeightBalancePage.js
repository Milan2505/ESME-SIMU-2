// Page « Robinson R44 II » de la fenêtre « Masse et centrage » (lot 14, E7) : sièges, bagages sous les sièges, deux
// réservoirs, enveloppe longitudinale et latérale du POH tracée avec les points « décollage » et « sans carburant »
// (calculs : R44WeightBalance.js, pur, POH p. 6-4, 6-6, 2-3, 2-4). Même fenêtre que le Cessna (WeightBalance.js, inchangé) :
// deux onglets, la page de l'appareil choisi s'ouvre ; le chargement est appliqué à la fermeture, comme pour le Cessna.
// Hors limites : statut en rouge, comme le Cessna, sans refus au départ (décidé par Milan le 12/12/2026, pour les deux
// appareils : docs/lot-14-r44.md, D48).
import {
    R44_LB, R44_FUEL_MAIN, R44_FUEL_AUX, R44_LIMITS, R44_ENVELOPE, R44_LATERAL, R44_DEFAULT_LOAD, r44Check,
} from './R44WeightBalance.js';

const STORAGE_KEY = 'masse-centrage-r44';
const LITRES = 3.785;           // L par gal US
// Consommation affichée pour l'autonomie : ~18 gal/h en croisière, déduit du POH p. 3-9 (LOW FUEL : ~3 gal = 10 min ;
// décision D16), sans réserve
const CRUISE_GPH = 18;
// Bornes des curseurs (kg) : au-delà des limites du POH pour pouvoir les dépasser et voir le statut en rouge (300 lb par siège :
// 136 kg ; 50 lb par soute, deux soutes par rangée : 45 kg)
const KEYS = {
    pilot: { min: 40, max: 150 }, copilot: { min: 0, max: 150 }, rearRight: { min: 0, max: 150 }, rearLeft: { min: 0, max: 150 },
    baggageFront: { min: 0, max: 60 }, baggageRear: { min: 0, max: 60 },
    fuelMain: { min: 0, max: R44_FUEL_MAIN }, fuelAux: { min: 0, max: R44_FUEL_AUX },
};

// Chargement gardé (localStorage) ramené dans les bornes des curseurs
function clampLoad(load) {
    const out = {};
    for (const [key, { min, max }] of Object.entries(KEYS)) {
        const v = Number(load?.[key]);
        out[key] = Math.min(max, Math.max(min, Number.isFinite(v) ? v : R44_DEFAULT_LOAD[key]));
    }
    return out;
}

class R44WeightBalancePage {
    // dialog : la fenêtre « Masse et centrage » ; onApply(load, result) : appelé à la fermeture (chargement en kg et gal)
    constructor(dialog, onApply) {
        this.dialog = dialog;
        this.onApply = onApply;
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { /* stockage indisponible */ }
        this.load = clampLoad({ ...R44_DEFAULT_LOAD, ...saved });
        this.page = dialog.querySelector('.mc-page[data-page="r44"]');
        this.canvas = this.page.querySelector('canvas');
        // Onglets : Cessna 172P / Robinson R44 II
        this.tabs = [...dialog.querySelectorAll('[data-mc-onglet]')];
        for (const tab of this.tabs) tab.addEventListener('click', () => this.show(tab.dataset.mcOnglet));
        this.inputs = {};
        for (const key of Object.keys(KEYS)) {
            const range = this.page.querySelector(`[data-r44="${key}"]`);
            const number = this.page.querySelector(`[data-r44-valeur="${key}"]`);
            this.inputs[key] = { range, number };
            const set = (value) => this.set(key, Number(value));
            range.addEventListener('input', () => set(range.value));
            number.addEventListener('input', () => { if (number.value !== '') set(number.value); });
            number.addEventListener('change', () => this.render());
        }
        this.page.querySelector('#mr-plein').addEventListener('click', () => {
            this.load.fuelMain = R44_FUEL_MAIN;
            this.load.fuelAux = R44_FUEL_AUX;
            this.render();
        });
        this.page.querySelector('#mr-moitie').addEventListener('click', () => {
            this.load.fuelMain = R44_FUEL_MAIN / 2;
            this.load.fuelAux = R44_FUEL_AUX / 2;
            this.render();
        });
        dialog.querySelector('#mr-defaut').addEventListener('click', () => {
            this.load = { ...R44_DEFAULT_LOAD };
            this.render();
        });
        dialog.addEventListener('close', () => this.apply());
        new ResizeObserver(() => this._chart()).observe(this.canvas);
        this.render();
    }

    // Page montrée : 'c172' ou 'r44' (boutons « Chargement par défaut » de la page)
    show(name) {
        for (const page of this.dialog.querySelectorAll('.mc-page')) page.hidden = page.dataset.page !== name;
        for (const tab of this.tabs) tab.setAttribute('aria-selected', String(tab.dataset.mcOnglet === name));
        this.dialog.querySelector('#mc-defaut').hidden = name !== 'c172';
        this.dialog.querySelector('#mr-defaut').hidden = name !== 'r44';
        this.render();
    }

    set(key, value) {
        if (!Number.isFinite(value)) return;
        this.load[key] = value;
        this.load = clampLoad(this.load);
        this.render(key);
    }

    result() {
        return r44Check(this.load);
    }

    apply() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.load)); } catch { /* stockage indisponible */ }
        this.onApply?.({ ...this.load }, this.result());
    }

    render(editing = null) {
        const l = this.load, p = this.page;
        for (const [key, { range, number }] of Object.entries(this.inputs)) {
            range.value = l[key];
            const fuel = key === 'fuelMain' || key === 'fuelAux';
            if (key !== editing || document.activeElement !== number) number.value = fuel ? l[key].toFixed(1) : Math.round(l[key]);
        }
        const set = (id, text) => { p.querySelector(id).textContent = text; };
        set('#mr-litres-principal', `${(l.fuelMain * LITRES).toFixed(0)} L`);
        set('#mr-litres-aux', `${(l.fuelAux * LITRES).toFixed(0)} L`);
        const r = this.result(), t = r.takeoff;
        const maxKg = R44_LIMITS.maxLb * R44_LB;
        set('#mr-masse', `${Math.round(t.kg)} kg · ${Math.round(t.lb)} lb`);
        set('#mr-marge', `${Math.round(maxKg - t.kg)} kg`);
        p.querySelector('#mr-marge').classList.toggle('erreur', t.lb > R44_LIMITS.maxLb + 0.05);
        set('#mr-centrage', `${t.arm.toFixed(1)} in · ${t.lateral >= 0 ? '+' : '−'}${Math.abs(t.lateral).toFixed(1)} in`);
        const gal = l.fuelMain + l.fuelAux;
        set('#mr-carburant', `${gal.toFixed(1)} gal · ${Math.round(gal * LITRES)} L`);
        const minutes = Math.round(gal / CRUISE_GPH * 60);
        set('#mr-autonomie', `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} (sans réserve)`);
        const status = p.querySelector('#mr-statut');
        status.classList.toggle('erreur', r.problems.length > 0);
        status.textContent = r.problems.length ? r.problems.join(' · ') : 'Dans les limites (POH p. 2-3 et 2-4)';
        this._chart();
    }

    // Graphique : enveloppe longitudinale (masse en fonction de la station) et latérale (bras latéral en fonction de la
    // station), points « décollage » et « sans carburant » reliés par la droite du carburant brûlé
    _chart() {
        const canvas = this.canvas;
        if (!canvas || !this.dialog.open || this.page.hidden) return;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const cw = canvas.clientWidth, ch = canvas.clientHeight;
        if (!cw || !ch) return;
        canvas.width = Math.round(cw * ratio);
        canvas.height = Math.round(ch * ratio);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, cw, ch);
        const font = (size, weight = '') => `${weight} ${size}px "Noto Sans", Arial, sans-serif`;
        const r = this.result(), ok = r.problems.length === 0;
        const X0 = 88, X1 = 106;
        const left = 58, right = 18, split = Math.round(ch * 0.64);
        const px = (x) => left + (Math.min(X1, Math.max(X0, x)) - X0) / (X1 - X0) * (cw - left - right);
        // Deux cadres : longitudinal (lb) en haut, latéral (in) en bas
        const frames = [
            { top: 18, bottom: split - 30, y0: 1500, y1: 2600, step: 100, label: 'MASSE (lb)', value: (pt) => pt.lb,
                envelope: R44_ENVELOPE, text: (y) => String(y), major: (y) => y % 500 === 0 || y === 2500 },
            { top: split + 6, bottom: ch - 40, y0: -4, y1: 4, step: 1, label: 'LATÉRAL (in)', value: (pt) => pt.lateral,
                envelope: [[92, -R44_LATERAL.full], [92, R44_LATERAL.full], [R44_LATERAL.until, R44_LATERAL.full],
                    [R44_LATERAL.aftStation, R44_LATERAL.aft], [R44_LATERAL.aftStation, -R44_LATERAL.aft], [R44_LATERAL.until, -R44_LATERAL.full]],
                text: (y) => (y > 0 ? `+${y}` : String(y)), major: (y) => y % 2 === 0 },
        ];
        for (const f of frames) {
            const py = (y) => f.bottom - (Math.min(f.y1, Math.max(f.y0, y)) - f.y0) / (f.y1 - f.y0) * (f.bottom - f.top);
            ctx.lineWidth = 1;
            ctx.font = font(11);
            ctx.fillStyle = '#9fb2c4';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            for (let y = f.y0; y <= f.y1 + 1e-9; y += f.step) {
                ctx.strokeStyle = f.major(y) ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)';
                ctx.beginPath();
                ctx.moveTo(left, py(y));
                ctx.lineTo(cw - right, py(y));
                ctx.stroke();
                if (f.major(y)) ctx.fillText(f.text(y), left - 8, py(y));
            }
            for (let x = X0; x <= X1; x++) {
                ctx.strokeStyle = x % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.04)';
                ctx.beginPath();
                ctx.moveTo(px(x), f.top);
                ctx.lineTo(px(x), f.bottom);
                ctx.stroke();
            }
            ctx.save();
            ctx.translate(14, (f.top + f.bottom) / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.textAlign = 'center';
            ctx.fillStyle = '#8fd3ff';
            ctx.font = font(10, 'bold');
            ctx.fillText(f.label, 0, 0);
            ctx.restore();
            // Enveloppe (p. 2-4)
            ctx.beginPath();
            f.envelope.forEach(([x, y], i) => (i ? ctx.lineTo(px(x), py(y)) : ctx.moveTo(px(x), py(y))));
            ctx.closePath();
            ctx.fillStyle = 'rgba(61, 143, 214, 0.18)';
            ctx.fill();
            ctx.strokeStyle = '#3d8fd6';
            ctx.lineWidth = 2;
            ctx.stroke();
            // Points : décollage (plein), sans carburant (creux)
            ctx.strokeStyle = ok ? '#ffffff' : '#ff8a80';
            ctx.beginPath();
            ctx.moveTo(px(r.takeoff.arm), py(f.value(r.takeoff)));
            ctx.lineTo(px(r.zeroFuel.arm), py(f.value(r.zeroFuel)));
            ctx.stroke();
            const point = (pt, label, filled) => {
                const x = px(pt.arm), y = py(f.value(pt));
                ctx.beginPath();
                ctx.arc(x, y, filled ? 7 : 5, 0, Math.PI * 2);
                ctx.fillStyle = filled ? (ok ? '#ffd23c' : '#e8443a') : '#0a1626';
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.font = font(11, 'bold');
                ctx.fillStyle = '#ffffff';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, x + 11, y);
            };
            point(r.zeroFuel, 'Sans carburant', false);
            point(r.takeoff, 'Décollage', true);
        }
        // Graduations des stations, sous le cadre du bas
        ctx.font = font(11);
        ctx.fillStyle = '#9fb2c4';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let x = X0; x <= X1; x += 2) ctx.fillText(String(x), px(x), ch - 36);
        ctx.fillStyle = '#8fd3ff';
        ctx.font = font(11, 'bold');
        ctx.fillText('STATION (in en arrière de la référence)', left + (cw - left - right) / 2, ch - 18);
    }
}

export { R44WeightBalancePage, CRUISE_GPH as R44_CRUISE_GPH };
