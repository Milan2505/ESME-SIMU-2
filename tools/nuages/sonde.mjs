// Sonde du banc des nuages (chantier « nuages zéro défaut », docs/nuages-zero-defaut.md §3.3, §3.4, §3.8) : horloge
// imposée et relevé image par image, sans toucher au jeu. Tout passe par addInitScript, window.esmeDebug, window.__sim et
// les objets du moteur : la même sonde mesure la copie de travail et la copie de référence « avant ».
//
// Côté Node :
//   await installer(page, { cadence })      avant le chargement de la page (rien n'est armé : le chargement n'est pas troublé)
//   await armer(page, cadence) / desarmer(page) / attendreImages(page, n)   horloge imposée hors mesure (placement, attente)
//   await demarrer(page, { stabilisation, mouvement, fixe, cout, scenario })
//   const releve = await arreter(page)      attend la fin de la mesure, rend le relevé du §3.4 (images en Uint8Array)
//   const png = await capture(page)         image finale du jeu (canvas WebGL seul, sans l'interface), Buffer PNG
//   const e = await etat(page)              état de l'instant (phase du jeu, passes actives, taille du rendu, horloge)
//
// Horloge imposée : une fois armée, chaque image (rappel requestAnimationFrame) avance le temps vu par le jeu d'exactement
// 1 / cadence seconde, quelle que soit sa durée réelle : requestAnimationFrame, performance.now (donc THREE.Clock, le
// diagnostic continu, l'exposition automatique, la résolution automatique) et Date.now (nappe : CloudLayer.clock ; vent :
// Wind.now) suivent cette horloge, figée pendant l'image. Les setTimeout restent en temps réel : rien de ce qui compte
// pour l'image ne doit en dépendre pendant une mesure (le pilote compte en images ou en temps simulé).
//
// Tout ce qui dépend des noms internes du moteur est dans la seule fonction moteur() de pageSonde (ils changeront pendant
// le chantier) : chaque pièce absente donne un repli et sa raison dans etat.notes.

export const VERSION = 1;
export const PLEIN_LARGEUR = 320;         // largeur de l'image entière réduite (points)
export const DETAIL = [256, 144];         // cadrage en points natifs de l'image finale
export const CELLULE = 8;                 // cellule de la présence lointaine (points de plein)
export const LOINTAIN = 8000;             // m : au-delà, un nuage est « lointain »
export const MASQUE_TOUS_LES = 6;         // un masque toutes les 6 images (première et dernière comprises)
// Segment de coût : ms de chauffe en temps réel, images mesurées (300 de chaque sorte, voir debutRequete ; 900 et non 300 :
// 04/12/2026, même bruit du rapport, mais 100 images par sorte laissaient la médiane d'un passage à la merci d'une seconde)
export const COUT = { chauffe: 2000, images: 900 };
// Date imposée à la première image de la stabilisation de chaque mesure (ms) : la nappe dérive sur Date.now
// (CloudLayer.clock), le vent tourne dessus (Wind.now) ; sans elle, deux passages du même scénario n'ont ni la même nappe
// ni le même vent. Valeur quelconque, la même pour toutes les séries
export const DATE_MESURE = Date.UTC(2026, 5, 21, 12, 0, 0);
export const TEMPS_JEU = 600;             // s : THREE.Clock.elapsedTime du jeu à la même image (eau, arbres, feux à éclats)
// Silhouette de l'appareil piloté (halo autour de l'avion, 05/12/2026 ; demarrer({ silhouette: true })) : points de la
// profondeur de la scène à moins de `distance` m de la caméra (vue extérieure dans la couche : l'appareil est le seul objet
// à quelques dizaines de mètres ; ni relief ni décor à moins de 60 m en vol), en pleine résolution ; recadrée sur sa boîte
// élargie de `marge` points, avec la luminance de l'image finale du même recadrage ; `parSeconde` relevés par seconde de
// jeu (une image sur 4 à 60 i/s, une sur 2 à 30 i/s : chaque relevé porte la silhouette de SON image ; toutes les images,
// c'était 4 fois la taille d'un relevé ordinaire)
export const SILHOUETTE = Object.freeze({ distance: 60, marge: 56, parSeconde: 15 });

// Code de la page (sérialisé par addInitScript : aucune variable de ce module n'y est visible, tout passe par opt)
function pageSonde(opt) {
    const nzd = window.__nzd ??= {};
    if (nzd.horloge) return;
    const COUCHE = 27;   // calque privé du rendu des bouffées et de la nappe seules (le jeu : 0, 5 et le calque retenu)

    // --- Horloge -------------------------------------------------------------------------------------------------------
    const reel = { now: performance.now.bind(performance), date: Date.now.bind(Date), raf: window.requestAnimationFrame.bind(window) };
    // t : temps vu par le jeu (ms, échelle de performance.now) ; base + n × pas, sans cumul d'arrondis. decalage : écart
    // entre le temps réel et le temps du jeu, gardé au désarmement (le temps du jeu ne saute jamais, ni à l'armement ni après)
    const h = nzd.horloge = { armee: false, cadence: opt.cadence, pas: 1000 / opt.cadence, base: 0, n: 0, t: 0, dateBase: 0,
        decalage: 0, decalageDate: 0, demande: null, images: 0, dessinees: 0, rendu: false, attentes: [] };
    performance.now = () => (h.armee ? h.t : reel.now() - h.decalage);
    Date.now = () => Math.floor(h.armee ? h.dateBase + h.t - h.base : reel.date() - h.decalageDate);
    let dernierReel = null;
    window.requestAnimationFrame = (rappel) => reel.raf((tReel) => {
        // (tous les rappels d'une même image reçoivent la même heure : le premier ouvre l'image)
        if (tReel !== dernierReel) { dernierReel = tReel; debutImage(); }
        rappel(h.armee ? h.t : tReel - h.decalage);
    });
    nzd.erreurs = [];
    window.addEventListener('error', (e) => nzd.erreurs.push(String(e.message ?? e)));
    window.addEventListener('unhandledrejection', (e) => nzd.erreurs.push(`promesse : ${String(e.reason?.message ?? e.reason)}`));

    function debutImage() {
        h.images++;
        const d = h.demande;
        h.demande = null;
        let avancer = h.armee;
        if (d?.armer) {
            const cadence = d.cadence ?? h.cadence;
            if (!h.armee) {
                // Armement sans saut : cette image garde l'heure réelle (arrondie à la ms au-dessus : base exacte en
                // flottants, jamais en arrière), les suivantes avancent d'un pas chacune
                h.base = Math.ceil(reel.now() - h.decalage);
                h.dateBase = reel.date() - h.decalageDate;
                h.armee = true;
                avancer = false;
            } else {
                h.dateBase += h.t - h.base;
                h.base = h.t;
            }
            h.n = 0;
            h.t = h.base;
            h.cadence = cadence;
            h.pas = 1000 / cadence;
        } else if (d && h.armee) {
            // Désarmement : le temps réel reprend là où l'horloge imposée en était (un pas plus loin, comme une image)
            h.armee = avancer = false;
            h.decalage = reel.now() - (h.t + h.pas);
            h.decalageDate = reel.date() - (h.dateBase + h.t + h.pas - h.base);
        }
        if (avancer) { h.n++; h.t = h.base + h.n * h.pas; }
        d?.fait?.();
        accrocher();
        try { s.debutImage(); } catch (e) { s.notes.push(`sonde (début d'image) : ${e.message}`); }
        h.rendu = false;
    }

    // Rendu du jeu enveloppé (propriété de l'instance : le fichier du jeu ne change pas) : le relevé se fait juste après
    // l'image finale, dans le même rappel (le tampon du canvas est encore celui de l'image)
    function accrocher() {
        const g = window.esmeDebug?.graphics;
        if (!g || g.__nzd) return;
        g.__nzd = true;
        const rendu = g.render;
        g.render = function (...a) {
            const requete = s.avantRendu();
            try { return rendu.apply(this, a); } finally {
                try { s.apresRendu(requete); } catch (e) { s.notes.push(`sonde (après le rendu) : ${e.message}`); }
            }
        };
    }

    // --- Moteur : SEULE fonction qui connaît les noms internes du moteur ------------------------------------------------
    // Rend un adaptateur ; chaque pièce absente vaut null, avec sa raison dans notes.
    function moteur() {
        const d = window.esmeDebug, sim = window.__sim, notes = [];
        if (!d?.graphics || !d.renderer || !d.camera || !d.scene) return null;
        const g = d.graphics, composer = g.composer;
        const m = { notes, sim, graphics: g, renderer: d.renderer, camera: d.camera, scene: d.scene, controls: d.controls };
        m.phaseJeu = () => sim?.phase ?? 'inconnue';
        m.tempsSimule = () => (typeof sim?.simTime === 'number' ? sim.simTime : null);
        m.erreursBoucle = () => sim?.errors?.length ?? 0;
        m.anomalies = () => sim?.anomalies?.entries ?? null;
        if (!m.anomalies()) notes.push('anomalies : __sim.anomalies.entries absent, diagnostic continu non relevé');
        // Reste de pas de physique remis à zéro au début de la mesure : mêmes pas à chaque passage (PlaneControls._tickDebt)
        m.calerPhysique = () => { if (d.controls && typeof d.controls._tickDebt === 'number') { d.controls._tickDebt = 0; return true; } return false; };
        // États du rendu qui entrent dans l'image et que rien n'impose (déterminisme, §3.3) : compteur d'images de la marche
        // des nuages (décalage de la marche, modulo 1 024), rang du décalage du lissage temporel. Rend ce qui a été calé
        m.calerRendu = () => {
            const fait = [];
            if (typeof g.clouds3d?._frame === 'number') { g.clouds3d._frame = 0; fait.push('compteur de la marche des nuages'); }
            if (typeof g.taa?._frame === 'number') { g.taa._frame = 0; fait.push('rang du décalage du lissage temporel'); }
            return fait;
        };
        // Exposition automatique : repart de la luminance de l'image (son pas d'adaptation, 1,4 % de l'écart par image,
        // s'arrondit à zéro en demi-flottants sous ± 3,5 % d'écart : l'exposition s'arrête où son histoire l'a menée,
        // 0,2396 ou 0,2553 pour la même image)
        m.calerExposition = () => { const e = g.exposure; if (!e?.enabled || typeof e.reset !== 'function') return false; e.reset(); return true; };
        // Passes du composeur, nommées (segment de coût)
        const noms = new Map([[g.ao, 'ao'], [g.clouds3d, 'nuages'], [g.overlay, 'transparents'], [g.taa, 'taa'], [g.bloom, 'halo'],
            [g.exposure, 'exposition'], [g.probe, 'sondeJeu'], [g.final, 'finale']]);
        m.passes = (composer?.passes ?? []).map((passe, i) => ({ passe, nom: noms.get(passe) ?? (passe.constructor?.name === 'RenderPass' ? 'rendu' : `${passe.constructor?.name ?? 'passe'}${i}`) }));
        if (!m.passes.length) notes.push('passes : graphics.composer.passes absent, coût par passe non mesurable');
        // Nuages volumiques : cible résolue (alpha = transmittance), seconde sortie de la marche (r = profondeur moyenne
        // des nuages en m, -1 sans nuage)
        const p = g.clouds3d;
        m.nuages = null;
        if (p && Array.isArray(p.targets) && typeof p._index === 'number') {
            m.nuages = {
                passe: p,
                actif: () => Boolean(p.enabled && !p._empty && !p.hidden),
                resolue: () => p.targets[p._index]?.texture ?? null,
                profondeur: () => p.current?.textures?.[1] ?? null,
                compteur: () => p._frame,   // (avance à chaque dessin de la passe)
                sansHistorique: () => p.resolve?.material?.uniforms?.uBlend?.value === 1,
                ecouter(rappel) {
                    // onHistoryReset n'a qu'un emplacement, pris par le diagnostic continu : chaîné, jamais volé (le
                    // diagnostic est toujours prévenu, même s'il s'y branche après la sonde)
                    if (Object.getOwnPropertyDescriptor(p, 'onHistoryReset')?.get) return true;
                    let suivant = p.onHistoryReset;
                    const chaine = (raison) => { try { rappel(raison, typeof suivant === 'function'); } finally { suivant?.(raison); } };
                    Object.defineProperty(p, 'onHistoryReset', { configurable: true, get: () => chaine, set: (v) => { suivant = v; } });
                    return true;
                },
            };
            if (!m.nuages.profondeur()) notes.push('lointain : seconde sortie de la marche (clouds3d.current.textures[1]) absente');
        } else notes.push('nuages volumiques : graphics.clouds3d (targets, _index) absent, masque et remises des volumiques non relevés');
        // Lissage temporel : pas de rappel dans le moteur, remise vue à son mélange (1 : image sans historique)
        const t = g.taa;
        m.taa = null;
        if (t && Array.isArray(t.targets) && typeof t._index === 'number') {
            m.taa = {
                passe: t,
                actif: () => Boolean(t.enabled && t.depthTexture),
                compteur: () => t._index,
                sansHistorique: () => t.quad?.material?.uniforms?.uBlend?.value === 1,
            };
        } else notes.push('taa : graphics.taa (targets, _index) absent, remises du lissage temporel non relevées');
        // Exposition automatique : luminance adaptée (texel 1 × 1, logarithme, demi-flottants)
        const e = g.exposure;
        m.exposition = e && Array.isArray(e.adapted) && typeof e._index === 'number' ? { actif: () => Boolean(e.enabled), cible: () => e.adapted[e._index] } : null;
        if (!m.exposition) notes.push('exposition : graphics.exposure.adapted absent, exposition non relevée');
        // Profondeur de la scène (occultation des bouffées et de la nappe par le relief et la cabine)
        m.profondeurScene = () => composer?.renderTarget1?.depthTexture ?? composer?.readBuffer?.depthTexture ?? null;
        // Bouffées « Léger » et nappe : objets de la scène
        const visible = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
        m.objetsNuages = () => [d.clouds?.mesh, d.cloudLayer?.mesh].filter((o) => o?.isObject3D && visible(o));
        if (!d.clouds?.mesh) notes.push('bouffées : esmeDebug.clouds.mesh absent');
        if (!d.cloudLayer?.mesh) notes.push('nappe : esmeDebug.cloudLayer.mesh absent');
        m.tousObjetsNuages = () => [d.clouds?.mesh, d.cloudLayer?.mesh].filter((o) => o?.isObject3D);
        // Coût par passe des nuages (segment de coût) : les trois dessins plein écran de la passe volumique (marche,
        // résolution de l'historique, composition sur l'image de la scène) et les deux objets de la scène, dessinés dans
        // la passe « rendu » (nappe, bouffées) : la somme de ces cinq temps est le coût GPU des nuages
        m.sousPassesNuages = p ? [[p.march, 'marche'], [p.resolve, 'resolution'], [p.composite, 'composition']].filter(([q]) => typeof q?.render === 'function') : [];
        if (p && m.sousPassesNuages.length < 3) notes.push('coût : marche, résolution ou composition de la passe volumique absente (clouds3d.march / resolve / composite)');
        m.piecesNuages = () => [[d.clouds?.mesh, 'bouffees'], [d.cloudLayer?.mesh, 'nappe']].filter(([o]) => o?.isObject3D);
        return m;
    }

    // --- Outils de rendu de la sonde (three.js de la page, pris par sa carte d'import) -----------------------------------
    async function importer(nom) {
        try { return await import(nom); } catch {
            const carte = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports;
            const cle = Object.keys(carte).filter((k) => nom === k || (k.endsWith('/') && nom.startsWith(k))).sort((a, b) => b.length - a.length)[0];
            return import(new URL(carte[cle] + nom.slice(cle.length), document.baseURI).href);
        }
    }
    let outils = null;
    async function preparer() {
        if (outils) return outils;
        const T = await importer('three'), { FullScreenQuad } = await importer('three/addons/postprocessing/Pass.js');
        const sommet = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
        const quad = (fragment, uniforms, extra = {}) => new FullScreenQuad(new T.ShaderMaterial({ vertexShader: sommet, fragmentShader: fragment, uniforms, depthTest: false, depthWrite: false, ...extra }));
        const o = { T, cibles: new Map(), couleur: new T.Color(), quaternion: new T.Quaternion() };
        // (horloge de la boucle du jeu, non exposée : relevée à son getDelta, une fois par image ; three.js de la page,
        // donc la même classe que celle du jeu)
        const delta = T.Clock.prototype.getDelta;
        nzd.horlogesJeu = new Set();
        T.Clock.prototype.getDelta = function () { nzd.horlogesJeu.add(this); return delta.call(this); };
        // Profondeur de la scène recopiée dans la petite cible (cadre : part de l'image), reculée de 2 % en distance : la
        // nappe écrit sa profondeur dans la scène, redessinée à profondeur égale elle serait refusée presque partout
        // (point le plus lointain de 16 prises dans le point de la petite cible : un nuage vu dans une partie du point compte)
        o.profondeur = quad(`uniform sampler2D tDepth; uniform vec4 uCadre; uniform vec2 uPas; varying vec2 vUv;
            void main() {
                float d = 0.0;
                for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) d = max(d, texture2D(tDepth, uCadre.xy + (vUv + (vec2(float(i), float(j)) - 1.5) * uPas) * uCadre.zw).r);
                gl_FragDepth = d + 0.02 * (1.0 - d);
                gl_FragColor = vec4(0.0);
            }`, { tDepth: { value: null }, uCadre: { value: new T.Vector4(0, 0, 1, 1) }, uPas: { value: new T.Vector2() } }, { depthTest: true, depthWrite: true, depthFunc: T.AlwaysDepth, colorWrite: false });
        // Opacité des nuages : 1 − T des volumiques × (1 − opacité des objets), moyenne de 16 prises par point
        o.masque = quad(`uniform sampler2D tNuages, tObjets; uniform float uNuages, uObjets; uniform vec4 uCadre; uniform vec2 uPas; varying vec2 vUv;
            void main() {
                float somme = 0.0;
                for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
                    vec2 p = vUv + (vec2(float(i), float(j)) - 1.5) * uPas;
                    float t = uNuages > 0.5 ? clamp(texture2D(tNuages, uCadre.xy + p * uCadre.zw).a, 0.0, 1.0) : 1.0;
                    float a = uObjets > 0.5 ? texture2D(tObjets, p).a : 0.0;
                    somme += 1.0 - t * (1.0 - a);
                }
                gl_FragColor = vec4(vec3(somme / 16.0), 1.0);
            }`, { tNuages: { value: null }, tObjets: { value: null }, uNuages: { value: 0 }, uObjets: { value: 0 }, uCadre: { value: new T.Vector4(0, 0, 1, 1) }, uPas: { value: new T.Vector2() } });
        // Présence lointaine par cellule : r = opacité moyenne des nuages au-delà du seuil, g = part des prises au-delà du
        // seuil, b = opacité moyenne (36 prises par cellule)
        o.lointain = quad(`uniform sampler2D tNuages, tHit; uniform vec4 uCadre; uniform vec2 uPas; uniform float uSeuil; varying vec2 vUv;
            void main() {
                float loin = 0.0, part = 0.0, opacite = 0.0;
                for (int j = 0; j < 6; j++) for (int i = 0; i < 6; i++) {
                    vec2 p = uCadre.xy + (vUv + (vec2(float(i), float(j)) - 2.5) * uPas) * uCadre.zw;
                    float a = 1.0 - clamp(texture2D(tNuages, p).a, 0.0, 1.0);
                    float f = step(uSeuil, texture2D(tHit, p).r);
                    loin += a * f; part += f; opacite += a;
                }
                gl_FragColor = vec4(loin, part, opacite, 36.0) / 36.0;
            }`, { tNuages: { value: null }, tHit: { value: null }, uCadre: { value: new T.Vector4(0, 0, 1, 1) }, uPas: { value: new T.Vector2() }, uSeuil: { value: opt.lointain } });
        // Décor proche (avion piloté, cabine, sol rasé) : part des prises à moins de uSeuil m, d'après la profondeur de la scène
        o.proche = quad(`uniform sampler2D tDepth; uniform vec2 uPlans, uPas; uniform float uSeuil; varying vec2 vUv;
            void main() {
                float proche = 0.0;
                for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
                    float d = texture2D(tDepth, vUv + (vec2(float(i), float(j)) - 1.5) * uPas).r;
                    proche += step(uPlans.x * uPlans.y / (uPlans.y - d * (uPlans.y - uPlans.x)), uSeuil);
                }
                gl_FragColor = vec4(proche / 16.0);
            }`, { tDepth: { value: null }, uPlans: { value: new T.Vector2(1, 1000) }, uPas: { value: new T.Vector2() }, uSeuil: { value: 150 } });
        // Silhouette de l'appareil piloté : 1 où la profondeur de la scène est à moins de uSeuil m (un point, sans prises :
        // la cible a la taille de l'image, chaque point lit son propre texel de profondeur)
        o.silhouette = quad(`uniform sampler2D tDepth; uniform vec2 uPlans; uniform float uSeuil; varying vec2 vUv;
            void main() {
                float d = texture2D(tDepth, vUv).r;
                float z = uPlans.x * uPlans.y / (uPlans.y - d * (uPlans.y - uPlans.x));
                gl_FragColor = vec4(d < 1.0 && z < uSeuil ? 1.0 : 0.0);
            }`, { tDepth: { value: null }, uPlans: { value: new T.Vector2(1, 1000) }, uSeuil: { value: opt.silhouette?.distance ?? 60 } });
        o.cible = (cle, l, h, profondeur = false) => {
            let c = o.cibles.get(cle);
            if (!c || c.width !== l || c.height !== h) {
                c?.depthTexture?.dispose();
                c?.dispose();
                // (profondeur en texture : relue pour écarter le décor proche quand la scène n'a pas de texture de profondeur)
                c = new T.WebGLRenderTarget(l, h, { depthBuffer: profondeur, minFilter: T.LinearFilter, magFilter: T.LinearFilter, ...(profondeur ? { depthTexture: new T.DepthTexture(l, h) } : {}) });
                o.cibles.set(cle, c);
            }
            return c;
        };
        return (outils = o);
    }

    // Cible 8 bits relue, canal choisi, lignes remises de haut en bas (WebGL lit de bas en haut)
    function relire(m, cible, canal = 0) {
        const l = cible.width, ht = cible.height, brut = new Uint8Array(l * ht * 4), sortie = new Uint8Array(l * ht);
        m.renderer.readRenderTargetPixels(cible, 0, 0, l, ht, brut);
        for (let y = 0; y < ht; y++) {
            const src = (ht - 1 - y) * l * 4 + canal, dst = y * l;
            for (let x = 0; x < l; x++) sortie[dst + x] = brut[src + x * 4];
        }
        return sortie;
    }

    // Bouffées et nappe dessinées seules dans une petite cible -> cible dont le canal alpha est leur opacité cumulée
    // (mélange ordinaire : a = a_s + a_d (1 − a_s), parti de 0), ou null s'il n'y en a pas de visible. Ni l'historique ni
    // les ombres du rendu principal ne sont touchés : calque privé, caméra clonée, ombres figées le temps du dessin.
    // cadre : null (image entière) ou { x, y, l, h } en points natifs de l'image finale
    function rendreObjets(m, cle, l, ht, cadre) {
        const objets = m.objetsNuages();
        if (!objets.length) return null;
        const o = outils, T = o.T, r = m.renderer, scene = m.scene;
        const cible = o.cible(`objets-${cle}`, l, ht, true);
        // Caméra à part, mêmes réglages et même place que celle du jeu (qui n'est jamais touchée : ni son décalage du
        // lissage temporel, ni ses calques)
        const vue = m.camera, cam = o.camera ??= new T.PerspectiveCamera();
        Object.assign(cam, { fov: vue.fov, aspect: vue.aspect, near: vue.near, far: vue.far, zoom: vue.zoom, filmGauge: vue.filmGauge, filmOffset: vue.filmOffset });
        cam.matrixWorldAutoUpdate = false;   // (caméra du jeu parfois enfant d'un objet : sa matrice du monde est reprise telle quelle)
        cam.matrixWorld.copy(vue.matrixWorld);
        cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
        if (cadre) cam.setViewOffset(s.rendu[0], s.rendu[1], cadre.x, cadre.y, cadre.l, cadre.h);
        else {
            cam.clearViewOffset();
            cam.projectionMatrix.copy(vue.projectionMatrix);
            cam.projectionMatrixInverse.copy(vue.projectionMatrixInverse);
        }
        const avant = { cible: r.getRenderTarget(), autoClear: r.autoClear, ombres: r.shadowMap.autoUpdate, ombresDues: r.shadowMap.needsUpdate,
            fond: scene.background, alpha: r.getClearAlpha(), couleur: r.getClearColor(o.couleur).getHex() };
        const calques = [], caches = [];
        try {
            r.shadowMap.autoUpdate = false;
            r.shadowMap.needsUpdate = false;
            scene.background = null;
            r.setRenderTarget(cible);
            r.setClearColor(0x000000, 0);
            r.clear(true, true, false);
            r.autoClear = false;
            const profondeur = m.profondeurScene();
            if (profondeur) {
                const u = o.profondeur.material.uniforms;
                u.tDepth.value = profondeur;
                if (cadre) u.uCadre.value.set(cadre.x / s.rendu[0], 1 - (cadre.y + cadre.h) / s.rendu[1], cadre.l / s.rendu[0], cadre.h / s.rendu[1]);
                else u.uCadre.value.set(0, 0, 1, 1);
                u.uPas.value.set(0.25 / l, 0.25 / ht);
                o.profondeur.render(r);
            } else {
                // Repli (préréglage sans texture de profondeur) : la scène sans les nuages remplit la profondeur, puis la
                // couleur est effacée ; les objets transparents (vitres) n'écrivent pas de profondeur, comme dans le jeu
                s.noter('masque : pas de texture de profondeur de la scène, occultation par un rendu de la scène sans les nuages');
                for (const x of m.tousObjetsNuages()) if (x.visible) { caches.push(x); x.visible = false; }
                cam.layers.mask = m.camera.layers.mask;
                r.render(scene, cam);
                for (const x of caches) x.visible = true;
                caches.length = 0;
                r.clear(true, false, false);
            }
            for (const x of objets) x.traverse((n) => { calques.push([n, n.layers.mask]); n.layers.enable(COUCHE); });
            cam.layers.set(COUCHE);
            r.render(scene, cam);
        } finally {
            for (const x of caches) x.visible = true;
            for (const [n, masque] of calques) n.layers.mask = masque;
            scene.background = avant.fond;
            r.autoClear = avant.autoClear;
            r.shadowMap.autoUpdate = avant.ombres;
            r.shadowMap.needsUpdate = avant.ombresDues;
            r.setClearColor(avant.couleur, avant.alpha);
            r.setRenderTarget(avant.cible);
        }
        return cible;
    }

    // Masque d'opacité des nuages (0-255) : image entière réduite (cadre null) ou cadrage detail. Jamais un seuil de luminance.
    function masque(m, cle, l, ht, cadre) {
        const o = outils, r = m.renderer, u = o.masque.material.uniforms;
        const volumiques = m.nuages?.actif() ? m.nuages.resolue() : null;
        let objets = null;
        try { objets = rendreObjets(m, cle, l, ht, cadre); } catch (e) { s.noter(`masque : bouffées et nappe non dessinées (${e.message})`); }
        if (!volumiques && !objets) return new Uint8Array(l * ht);
        u.tNuages.value = volumiques;
        u.uNuages.value = volumiques ? 1 : 0;
        u.tObjets.value = objets?.texture ?? null;
        u.uObjets.value = objets ? 1 : 0;
        if (cadre) u.uCadre.value.set(cadre.x / s.rendu[0], 1 - (cadre.y + cadre.h) / s.rendu[1], cadre.l / s.rendu[0], cadre.h / s.rendu[1]);
        else u.uCadre.value.set(0, 0, 1, 1);
        u.uPas.value.set(0.25 / l, 0.25 / ht);
        const cible = o.cible(`masque-${cle}`, l, ht), avant = r.getRenderTarget();
        r.setRenderTarget(cible);
        o.masque.render(r);
        r.setRenderTarget(avant);
        u.tNuages.value = u.tObjets.value = null;
        return relire(m, cible);
    }

    // Présence lointaine : { presence, opacite } par cellule, ou null (raison notée une fois)
    function lointain(m) {
        const profondeur = m.nuages?.profondeur();
        if (!m.nuages?.actif() || !profondeur) {
            s.noter(m.nuages?.actif() ? 'lointain : seconde sortie de la marche absente, présence lointaine non mesurable'
                : 'lointain : passe volumique inactive (bouffées ou nappe seules : pas de profondeur des nuages), présence lointaine non mesurable');
            return null;
        }
        const o = outils, r = m.renderer, u = o.lointain.material.uniforms, [colonnes, lignes] = s.cellules;
        u.tNuages.value = m.nuages.resolue();
        u.tHit.value = profondeur;
        // (cellules de CELLULE × CELLULE points de plein, depuis le coin haut gauche : le reste de l'image, en bas, n'est pas couvert)
        const pu = colonnes * opt.cellule / s.plein[0], pv = lignes * opt.cellule / s.plein[1];
        u.uCadre.value.set(0, 1 - pv, pu, pv);
        u.uPas.value.set(1 / (6 * colonnes), 1 / (6 * lignes));
        const cible = o.cible('lointain', colonnes, lignes), avant = r.getRenderTarget();
        r.setRenderTarget(cible);
        o.lointain.render(r);
        r.setRenderTarget(avant);
        u.tNuages.value = u.tHit.value = null;
        // (part : part des prises de la cellule vues au-delà du seuil par la marche de CETTE image, bruitée d'une image à
        // l'autre ; totale : opacité moyenne de la cellule dans la cible résolue, celle que le joueur voit. presence et
        // opacite, tirées de la marche de l'image, bougent avec son bruit : metriques.mjs juge sur part et totale)
        const opacite = relire(m, cible), part = relire(m, cible, 1), totale = relire(m, cible, 2), presence = new Uint8Array(opacite.length), seuil = 0.05 * 255;
        for (let i = 0; i < opacite.length; i++) presence[i] = opacite[i] > seuil ? 1 : 0;
        return { presence, opacite, part, totale };
    }

    // Silhouette de l'appareil piloté (SILHOUETTE) : { image, x, y, largeur, hauteur, luminance, silhouette } en points
    // natifs de l'image finale, lignes de haut en bas (silhouette : 0 ou 255), ou null (aucun point proche). Lue sur la
    // profondeur de la scène de l'image (dessinée avec le décalage du TAA : ±0,25 point, sous la tolérance de la mesure)
    function silhouette(m, i) {
        const profondeur = m.profondeurScene();
        if (!profondeur) { s.noter('silhouette : aucune profondeur de la scène lisible, halo non mesurable'); return null; }
        const [L, H] = s.rendu, o = outils, r = m.renderer, u = o.silhouette.material.uniforms, cible = o.cible('silhouette', L, H), avant = r.getRenderTarget();
        u.tDepth.value = profondeur;
        u.uPlans.value.set(m.camera.near, m.camera.far);
        r.setRenderTarget(cible);
        o.silhouette.render(r);
        r.setRenderTarget(avant);
        u.tDepth.value = null;
        if (!s.brutSilhouette || s.brutSilhouette.length !== L * H * 4) s.brutSilhouette = new Uint8Array(L * H * 4);
        const brut = s.brutSilhouette;
        r.readRenderTargetPixels(cible, 0, 0, L, H, brut);
        let x0 = L, y0 = H, x1 = -1, y1 = -1;
        for (let y = 0; y < H; y++) {
            const k = (H - 1 - y) * L;
            for (let x = 0; x < L; x++) if (brut[(k + x) * 4] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (x1 < 0) { s.noter('silhouette : aucun point à moins de la distance de la silhouette dans une image (appareil hors de l\'image ?)'); return null; }
        const marge = opt.silhouette.marge;
        const x = Math.max(0, x0 - marge), y = Math.max(0, y0 - marge), l = Math.min(L - 1, x1 + marge) - x + 1, ht = Math.min(H - 1, y1 + marge) - y + 1;
        const luminance = new Uint8Array(l * ht), forme = new Uint8Array(l * ht), src = s.tampon;
        for (let j = 0; j < ht; j++) {
            const k = (H - 1 - (y + j)) * L + x;
            for (let a = 0; a < l; a++) {
                const p = (k + a) * 4;
                luminance[j * l + a] = Math.round((2126 * src[p] + 7152 * src[p + 1] + 722 * src[p + 2]) / 10000);
                forme[j * l + a] = brut[p] > 127 ? 255 : 0;
            }
        }
        return { image: i, x, y, largeur: l, hauteur: ht, luminance, silhouette: forme };
    }

    // Image finale du jeu : tampon du canvas (valeurs sRGB 8 bits, après exposition, tone mapping et tramage)
    function lireCanvas(m) {
        const r = m.renderer, gl = r.getContext(), l = gl.drawingBufferWidth, ht = gl.drawingBufferHeight;
        if (!s.tampon || s.tampon.length !== l * ht * 4) s.tampon = new Uint8Array(l * ht * 4);
        r.setRenderTarget(null);
        // (tampon de lecture laissé lié par une lecture asynchrone du jeu : readPixels vers un tableau échouerait)
        const lie = gl.getParameter(gl.PIXEL_PACK_BUFFER_BINDING);
        if (lie) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        gl.readPixels(0, 0, l, ht, gl.RGBA, gl.UNSIGNED_BYTE, s.tampon);
        if (lie) gl.bindBuffer(gl.PIXEL_PACK_BUFFER, lie);
        return [l, ht];
    }
    // Réduction par moyenne (luminance Rec. 709 sur les valeurs sRGB), lignes de haut en bas
    function reduire() {
        const [L, H] = s.rendu, [l, ht] = s.plein, src = s.tampon, sortie = new Uint8Array(l * ht), bx = s.bornesX, by = s.bornesY;
        for (let j = 0; j < ht; j++) {
            const y0 = by[j], y1 = by[j + 1];
            for (let i = 0; i < l; i++) {
                const x0 = bx[i], x1 = bx[i + 1];
                let somme = 0;
                for (let y = y0; y < y1; y++) {
                    let k = ((H - 1 - y) * L + x0) * 4;
                    for (let x = x0; x < x1; x++, k += 4) somme += 2126 * src[k] + 7152 * src[k + 1] + 722 * src[k + 2];
                }
                sortie[j * l + i] = Math.round(somme / (10000 * (x1 - x0) * (y1 - y0)));
            }
        }
        return sortie;
    }
    function decouper() {
        const [L, H] = s.rendu, { x, y, l, h: ht } = s.cadre, src = s.tampon, sortie = new Uint8Array(l * ht);
        for (let j = 0; j < ht; j++) {
            let k = ((H - 1 - (y + j)) * L + x) * 4;
            for (let i = 0; i < l; i++, k += 4) sortie[j * l + i] = Math.round((2126 * src[k] + 7152 * src[k + 1] + 722 * src[k + 2]) / 10000);
        }
        return sortie;
    }
    // Cadrage detail : fenêtre de l'image la plus proche de « moitié nuage, moitié ciel » (bord de nuage), à défaut le
    // centre. Choisi sur le masque de la première image mesurée, fixe ensuite.
    function choisirCadre(m, masquePlein) {
        const [L, H] = s.rendu, [l, ht] = s.plein, dl = Math.min(opt.detail[0], L), dh = Math.min(opt.detail[1], H);
        const borner = (x, y, extra) => { s.cadre = { x: Math.max(0, Math.min(L - dl, Math.round(x))), y: Math.max(0, Math.min(H - dh, Math.round(y))), l: dl, h: dh, ...extra }; };
        // (cadrage imposé par le banc : le même pour deux séries à comparer)
        if (s.cadreImpose) return borner(s.cadreImpose.x, s.cadreImpose.y, { partNuage: null, impose: true });
        const fl = Math.max(1, Math.round(dl * l / L)), fh = Math.max(1, Math.round(dh * ht / H));
        // Décor proche (avion, cabine) : fenêtres à éviter, leurs bords fins ne sont pas des nuages
        let proche = null;
        // (sans texture de profondeur de la scène : celle du rendu des bouffées et de la nappe, fait pour le masque de cette image)
        const profondeur = m.profondeurScene() ?? outils.cibles.get('objets-plein')?.depthTexture ?? null;
        if (profondeur) {
            const o = outils, r = m.renderer, u = o.proche.material.uniforms, cible = o.cible('proche', l, ht), avant = r.getRenderTarget();
            u.tDepth.value = profondeur;
            u.uPlans.value.set(m.camera.near, m.camera.far);
            u.uPas.value.set(0.25 / l, 0.25 / ht);
            r.setRenderTarget(cible);
            o.proche.render(r);
            r.setRenderTarget(avant);
            u.tDepth.value = null;
            proche = relire(m, cible);
        } else s.noter('detail : aucune profondeur de la scène lisible, cadrage choisi sans écarter l\'avion ni la cabine');
        // (images intégrales : masque binaire, opacité ≥ 0,2 comme les métriques ; décor proche)
        const W = l + 1, nuage = new Float64Array(W * (ht + 1)), pres = new Float64Array(W * (ht + 1));
        for (let y = 0; y < ht; y++) for (let x = 0; x < l; x++) {
            const k = (y + 1) * W + x + 1;
            nuage[k] = (masquePlein[y * l + x] >= 51 ? 1 : 0) + nuage[k - W] + nuage[k - 1] - nuage[k - W - 1];
            pres[k] = (proche ? proche[y * l + x] / 255 : 0) + pres[k - W] + pres[k - 1] - pres[k - W - 1];
        }
        const fenetre = (a, x, y) => (a[(y + fh) * W + x + fl] - a[y * W + x + fl] - a[(y + fh) * W + x] + a[y * W + x]) / (fl * fh);
        // Note par classes (0,05) : moitié nuage, moitié ciel (au-delà de 35 % de chaque, toutes les fenêtres se valent),
        // sans décor proche ; à classe égale, la plus près du centre : le choix ne dépend pas du bruit du masque
        // (positions essayées de 8 en 8 points de plein : d'un lancement à l'autre, le même cadrage le plus souvent ; pour
        // deux séries à comparer point par point, le banc impose le cadrage de la première : demarrer({ cadre }))
        let meilleur = null;
        for (let y = 0; y + fh <= ht; y += opt.cellule) for (let x = 0; x + fl <= l; x += opt.cellule) {
            const part = fenetre(nuage, x, y);
            if (part < 0.02) continue;
            const classe = Math.round((Math.min(part, 1 - part, 0.35) - 2 * fenetre(pres, x, y)) * 20);
            const centre = Math.round(Math.hypot((x + fl / 2) / l - 0.5, (y + fh / 2) / ht - 0.5) * 25);
            if (!meilleur || classe > meilleur.classe || (classe === meilleur.classe && centre < meilleur.centre)) meilleur = { classe, centre, x, y, part };
        }
        if (!meilleur) s.noter('detail : aucun nuage à la première image mesurée, cadrage au centre');
        if (meilleur) borner(meilleur.x * L / l, meilleur.y * H / ht, { partNuage: Math.round(meilleur.part * 1000) / 1000 });
        else borner((L - dl) / 2, (H - dh) / 2, { partNuage: 0 });
    }
    function dimensions(L, H) {
        s.rendu = [L, H];
        const l = Math.min(opt.plein, L), ht = Math.max(1, Math.round(l * H / L));
        s.plein = [l, ht];
        s.bornesX = Int32Array.from({ length: l + 1 }, (_, i) => Math.round(i * L / l));
        s.bornesY = Int32Array.from({ length: ht + 1 }, (_, j) => Math.round(j * H / ht));
        s.cellules = [Math.floor(l / opt.cellule), Math.floor(ht / opt.cellule)];
    }

    // --- Temps GPU (EXT_disjoint_timer_query_webgl2) : requêtes jamais imbriquées, résultats lus aux images suivantes ----
    // Trois sortes d'images, à tour de rôle (une requête ne s'imbrique pas dans une autre) : 0 image entière, 1 chaque
    // passe du composeur, 2 chaque passe des nuages (marche, résolution, composition, nappe, bouffées). Les temps sont
    // rangés par image (c.parImage) et mis en séries à l'export (seriesCout)
    function debutRequete(nom) {
        const c = s.cout;
        if (!c?.ext || c.active) return null;
        const q = c.gl.createQuery();
        c.gl.beginQuery(c.ext.TIME_ELAPSED_EXT, q);
        return (c.active = { q, nom, n: c.n });
    }
    function finRequete(requete) {
        const c = s.cout;
        if (!requete || !c) return;
        c.gl.endQuery(c.ext.TIME_ELAPSED_EXT);
        c.active = null;
        c.attente.push(requete);
    }
    function recolter() {
        const c = s.cout;
        if (!c?.ext) return;
        while (c.attente.length && c.gl.getQueryParameter(c.attente[0].q, c.gl.QUERY_RESULT_AVAILABLE)) {
            const { q, nom, n } = c.attente.shift();
            // (mesure « disjoint » : la carte graphique a été interrompue, le temps est faux : l'image entière est écartée)
            if (c.gl.getParameter(c.ext.GPU_DISJOINT_EXT)) { if (!c.disjointes.has(n)) c.ecartees++; c.disjointes.add(n); }
            else {
                const t = c.parImage.get(n) ?? {};
                // (ns -> ms ; un objet dessiné plusieurs fois dans l'image, par groupe de matériaux : temps cumulés)
                t[nom] = (t[nom] ?? 0) + c.gl.getQueryParameter(q, c.gl.QUERY_RESULT) / 1e6;
                c.parImage.set(n, t);
            }
            c.gl.deleteQuery(q);
        }
    }

    // Séries du segment de coût, en ms par image (au µs) : image (images de sorte 0), passes[nom] (sortes 1 et 2 : une
    // valeur par image où la passe a été dessinée), nuages (sorte 2 : somme des passes des nuages de l'image, 0 quand
    // aucune n'a été dessinée ; série vide si aucune ne l'a été de tout le segment)
    function seriesCout(c) {
        const ms = (v) => Math.round(v * 1000) / 1000;
        const image = [], passes = {}, nuages = [];
        let nuagesVus = false;
        for (let n = 0; n < c.n; n++) {
            if (c.disjointes.has(n)) continue;
            const t = c.parImage.get(n) ?? {}, sorte = n % 3;
            if (sorte === 0) { if (t.image !== undefined) image.push(ms(t.image)); continue; }
            for (const [nom, v] of Object.entries(t)) (passes[nom] ??= []).push(ms(v));
            if (sorte === 2) {
                const somme = Object.values(t).reduce((a, v) => a + v, 0);
                if (Object.keys(t).length) nuagesVus = true;
                nuages.push(ms(somme));
            }
        }
        return { image, passes, nuages: nuagesVus ? nuages : [] };
    }

    // Objets des nuages (nappe, bouffées) : temps GPU de leurs dessins dans les images de sorte 2 (onBeforeRender /
    // onAfterRender de chaque maillage, chaînés à ceux du jeu ; posés à chaque mesure : la nappe se reconstruit)
    function envelopperObjets(m) {
        for (const [racine, nom] of m.piecesNuages()) {
            racine.traverse((o) => {
                if (!o.isMesh || o.__nzdCout) return;
                o.__nzdCout = true;
                const avant = o.onBeforeRender, apres = o.onAfterRender;
                let requete = null;
                o.onBeforeRender = function (...a) {
                    requete = s.phase === 'cout' && s.cout?.sorte === 2 ? debutRequete(nom) : null;
                    return avant.apply(this, a);
                };
                o.onAfterRender = function (...a) {
                    try { return apres.apply(this, a); } finally { finRequete(requete); requete = null; }
                };
            });
        }
    }

    // Passes du composeur enveloppées (propriété d'instance) : temps GPU par passe pendant le segment de coût, remises à
    // zéro des historiques vues au mélange de la passe
    function envelopper(m) {
        for (const { passe, nom } of m.passes) {
            if (passe.__nzd) continue;
            passe.__nzd = true;
            const rendu = passe.render;
            passe.render = function (...a) {
                const mesuree = s.phase === 'cout' && s.cout?.sorte === 1 ? debutRequete(nom) : null;
                const avant = nom === 'nuages' ? s.moteur?.nuages?.compteur() : nom === 'taa' ? s.moteur?.taa?.compteur() : null;
                try { return rendu.apply(this, a); } finally {
                    finRequete(mesuree);
                    if (nom === 'nuages' || nom === 'taa') { try { apresPasse(nom, avant); } catch (e) { s.noter(`remises (${nom}) : ${e.message}`); } }
                }
            };
        }
        // Dessins plein écran de la passe volumique (FullScreenQuad : propriété d'instance), images de sorte 2
        for (const [quad, nom] of m.sousPassesNuages) {
            if (quad.__nzdCout) continue;
            quad.__nzdCout = true;
            const rendu = quad.render;
            quad.render = function (...a) {
                const mesuree = s.phase === 'cout' && s.cout?.sorte === 2 ? debutRequete(nom) : null;
                try { return rendu.apply(this, a); } finally { finRequete(mesuree); }
            };
        }
        envelopperObjets(m);
        const t = m.taa?.passe;
        if (t && !t.__nzdRaisons) {
            t.__nzdRaisons = true;
            for (const [methode, raison] of [['reset', 'reset'], ['setSize', 'taille']]) {
                const origine = t[methode];
                if (typeof origine !== 'function') continue;
                t[methode] = function (...a) { s.raisonTaa = raison; return origine.apply(this, a); };
            }
        }
        m.nuages?.ecouter((raison, transmise) => { s.raisonNuages = raison; s.signalees++; if (transmise) s.transmises++; });
    }
    function apresPasse(nom, avant) {
        const piece = nom === 'nuages' ? s.moteur?.nuages : s.moteur?.taa;
        if (!piece || piece.compteur() === avant) return;   // (passe non dessinée : cachée, carte vide, caméra non décalée)
        const dessinee = nom === 'nuages' ? 'nuagesDessines' : 'taaDessine';
        if (s.phase === 'mesure' || s.phase === 'cout' || s.phase === 'chauffe') s[dessinee]++;
        if (piece.sansHistorique()) {
            let raison;
            if (nom === 'nuages') raison = s.raisonNuages ?? 'debut';
            else raison = s.raisonTaa ?? (s.taaValide ? 'coupure' : 'debut');
            s.totalRemises[nom]++;
            if (s.phase === 'mesure' || s.phase === 'cout') s.remises.push({ image: s.phase === 'mesure' ? s.images.length : s.cout.n, cible: nom, raison });
        }
        if (nom === 'nuages') s.raisonNuages = null;
        else { s.raisonTaa = null; s.taaValide = true; }
    }

    // --- Sonde ---------------------------------------------------------------------------------------------------------
    const s = nzd.sonde = {
        phase: 'repos', moteur: null, notes: [], remises: [], images: [], masques: [], presence: [], opaciteLointaine: [], partLointaine: [], opaciteTotale: [], phases: new Set(),
        totalRemises: { nuages: 0, taa: 0 }, signalees: 0, transmises: 0, raisonNuages: null, raisonTaa: null, taaValide: false, nuagesDessines: 0, taaDessine: 0,
        sautees: 0, cout: null, tampon: null, binaire: null,
        noter(texte) { if (!s.notes.includes(texte)) s.notes.push(texte); },
        // (fonctions internes, pour les essais du banc dans la page)
        interne: { moteur, masque, rendreObjets, lointain, relire },

        async demarrer(o) {
            if (s.phase !== 'repos' && s.phase !== 'fini') return { erreur: `sonde occupée (${s.phase})` };
            await preparer();
            const m = moteur();
            if (!m) return { erreur: 'moteur introuvable : window.esmeDebug (graphics, renderer, camera, scene) absent' };
            s.moteur = m;
            accrocher();
            envelopper(m);
            Object.assign(s, { silhouette: Boolean(o.silhouette) && !o.cout, silhouettes: [], silhouetteTousLes: Math.max(1, Math.round(o.cadence / (opt.silhouette?.parSeconde ?? 15))),
                notes: [...m.notes], remises: [], images: [], masques: [], presence: [], opaciteLointaine: [], partLointaine: [], opaciteTotale: [], phases: new Set(), sautees: 0,
                nuagesDessines: 0, taaDessine: 0, redessinees: 0, releveDansImage: false, binaire: null, cadre: null, mouvement: o.mouvement, fixe: o.fixe, total: o.mouvement + o.fixe,
                reste: o.stabilisation, stabilisation: o.stabilisation, calee: false, expositionCalee: false, masqueTousLes: o.masqueTousLes, cadreImpose: o.cadre ?? null, scenario: o.scenario, estCout: Boolean(o.cout), lointainNul: false, cout: null,
                erreursDebut: nzd.erreurs.length, bouclesDebut: m.erreursBoucle(), simDebut: null, simFin: null, anomaliesDebut: null, anomalies: [], reelDebut: null, reelFin: null });
            if (o.cout) {
                const gl = m.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
                if (!ext) s.noter('coût : EXT_disjoint_timer_query_webgl2 absent, temps GPU non mesurés (i/s seulement)');
                s.cout = { gl, ext, active: null, attente: [], parImage: new Map(), disjointes: new Set(), ecartees: 0, n: 0, sorte: 0, total: o.imagesCout, chauffe: o.chauffe };
                // (segment de coût en temps réel : horloge rendue au temps réel, sans saut)
                await new Promise((fait) => { if (h.armee) h.demande = { armer: false, fait }; else fait(); });
                s.debutChauffe = reel.now();
                s.phase = 'chauffe';
            } else {
                if (!(s.total > 0)) return { erreur: 'mouvement + fixe doit être positif' };
                await new Promise((fait) => { if (!h.armee || h.cadence !== o.cadence) h.demande = { armer: true, cadence: o.cadence, fait }; else fait(); });
                s.phase = 'stabilisation';
            }
            return { ok: true };
        },

        // Début d'une image (avant les rappels du jeu, donc avant la physique)
        debutImage() {
            if ((s.phase === 'mesure' || s.phase === 'cout') && !h.rendu && s.commencee) s.sautees++;
            s.releveDansImage = false;
            if (s.phase === 'stabilisation') s.caler();
            const commencer = (s.phase === 'stabilisation' && s.reste <= 0) || (s.phase === 'chauffe' && reel.now() - s.debutChauffe >= s.cout.chauffe);
            if (commencer) {
                const m = s.moteur;
                s.phase = s.phase === 'chauffe' ? 'cout' : 'mesure';
                s.commencee = false;
                if (s.phase === 'mesure' && m.calerPhysique()) s.noter('physique : reste de pas remis à zéro au départ (mêmes pas de 1/120 s à chaque passage)');
                s.simDebut = m.tempsSimule();
                s.reelDebut = reel.now();
                const entrees = m.anomalies();
                s.anomaliesDebut = entrees ? new Map(entrees.map((e) => [e, e.fois ?? 1])) : null;
                try { nzd.depart?.(); } catch (e) { s.noter(`depart : ${e.message}`); }
            }
            if (s.phase === 'mesure' || s.phase === 'cout') s.commencee = true;
        },

        // Déterminisme (§3.3) : ce qui entre dans l'image et dépend de l'histoire de la page est imposé à la première
        // image de la stabilisation (date, temps du jeu, compteurs du rendu, tirages), l'exposition à la moitié de la
        // stabilisation, une fois les historiques refaits avec ces compteurs : la mesure part du même état à chaque passage
        caler() {
            const m = s.moteur;
            if (!s.calee) {
                s.calee = true;
                h.dateBase = opt.date - (h.t - h.base);   // (Date.now() vaut opt.date pendant cette image, puis avance d'un pas par image)
                for (const c of nzd.horlogesJeu ?? []) c.elapsedTime = opt.tempsJeu;
                m.calerPhysique();
                const fait = m.calerRendu();
                try { nzd.stabilisation?.(); } catch (e) { s.noter(`stabilisation : ${e.message}`); }
                s.noter(`déterminisme : date et temps du jeu imposés (${nzd.horlogesJeu?.size ?? 0} horloge(s) du jeu), ${fait.join(', ') || 'aucun compteur du rendu trouvé'}`);
            }
            if (!s.expositionCalee && s.reste <= s.stabilisation / 2) {
                s.expositionCalee = true;
                if (m.calerExposition()) s.noter('déterminisme : exposition automatique repartie de l\'image à la moitié de la stabilisation');
            }
        },

        avantRendu() {
            // Second rendu de la même image (le jeu redessine tout de suite quand le canvas change de taille, dans son
            // ResizeObserver, après le rendu de la boucle) : c'est lui que le joueur voit. Le relevé du premier est défait
            // avant les passes (les remises de ce rendu portent ainsi le rang de l'image) : un relevé par image affichée,
            // sinon le temps simulé par image relevée n'est plus 1 / cadence
            if (s.phase === 'mesure' && h.rendu && s.releveDansImage) s.defaire();
            if (s.phase !== 'cout') return null;
            s.cout.sorte = s.cout.n % 3;   // (0 : image entière ; 1 : passe par passe ; 2 : passes des nuages)
            return s.cout.sorte === 0 ? debutRequete('image') : null;
        },

        apresRendu(requete) {
            finRequete(requete);
            const dejaRendu = h.rendu;
            h.rendu = true;
            h.dessinees++;
            if (s.cout) recolter();
            for (const a of h.attentes) a.reste--;
            for (const a of h.attentes.filter((x) => x.reste <= 0)) a.fait();
            h.attentes = h.attentes.filter((x) => x.reste > 0);
            if (nzd.capture?.demande) {
                nzd.capture = { png: window.esmeDebug.renderer.domElement.toDataURL('image/png') };
            }
            if (s.phase === 'stabilisation') { if (!dejaRendu) s.reste--; } else if (s.phase === 'mesure') s.relever();
            else if (s.phase === 'cout') {
                s.phases.add(s.moteur.phaseJeu());
                if (++s.cout.n >= s.cout.total) s.finir();
            }
        },

        // Défait le relevé de l'image en cours (voir avantRendu). Les remises du premier rendu restent : l'historique a bien
        // été perdu dans cette image. La dernière image, déjà close par finir, n'est pas refaite
        defaire() {
            const i = s.images.length - 1;
            if (i < 0) return;
            s.images.pop();
            if (s.masques.length && s.masques[s.masques.length - 1].image === i) s.masques.pop();
            if (s.silhouettes.length && s.silhouettes[s.silhouettes.length - 1].image === i) s.silhouettes.pop();
            if (s.presence.length > i) { s.presence.pop(); s.opaciteLointaine.pop(); s.partLointaine.pop(); s.opaciteTotale.pop(); }
            s.redessinees++;
            s.releveDansImage = false;
        },

        relever() {
            const m = s.moteur, i = s.images.length, derniere = i === s.total - 1;
            s.releveDansImage = true;
            const [L, H] = lireCanvas(m);
            if (!s.rendu || s.rendu[0] !== L || s.rendu[1] !== H) {
                if (i > 0) s.noter(`rendu : taille de l'image changée pendant la mesure (image ${i} : ${L} × ${H})`);
                dimensions(L, H);
                if (i > 0) s.cadre = { ...s.cadre, x: Math.max(0, Math.min(L - s.cadre.l, s.cadre.x)), y: Math.max(0, Math.min(H - s.cadre.h, s.cadre.y)) };
            }
            const avecMasque = i % s.masqueTousLes === 0 || derniere;
            const masquePlein = avecMasque ? masque(m, 'plein', s.plein[0], s.plein[1], null) : null;
            if (i === 0) choisirCadre(m, masquePlein);
            const image = { phase: i < s.mouvement ? 'mouvement' : 'fixe', t: (i + 1) / h.cadence, plein: reduire(), detail: decouper() };
            if (avecMasque) s.masques.push({ image: i, plein: masquePlein, detail: masque(m, 'detail', s.cadre.l, s.cadre.h, s.cadre) });
            if (s.silhouette && (i % s.silhouetteTousLes === 0 || derniere)) { const forme = silhouette(m, i); if (forme) s.silhouettes.push(forme); }
            if (!s.lointainNul) {
                const loin = lointain(m);
                if (loin) { s.presence.push(loin.presence); s.opaciteLointaine.push(loin.opacite); s.partLointaine.push(loin.part); s.opaciteTotale.push(loin.totale); } else s.lointainNul = true;
            }
            const e = m.camera.matrixWorld.elements, q = outils.quaternion.setFromRotationMatrix(m.camera.matrixWorld);
            image.camera = { position: [e[12], e[13], e[14]], quaternion: [q.x, q.y, q.z, q.w], fov: m.camera.fov, aspect: m.camera.aspect };
            image.exposition = null;
            if (m.exposition?.actif()) {
                // (luminance adaptée, linéaire : l'exposition appliquée par la passe finale en est une fonction décroissante bornée)
                const demi = new Uint16Array(4);
                m.renderer.readRenderTargetPixels(m.exposition.cible(), 0, 0, 1, 1, demi);
                image.exposition = Math.exp(outils.T.DataUtils.fromHalfFloat(demi[0]));
            }
            s.phases.add(m.phaseJeu());
            s.images.push(image);
            if (derniere) s.finir();
        },

        finir() {
            const m = s.moteur;
            s.simFin = m.tempsSimule();
            s.reelFin = reel.now();
            const entrees = m.anomalies();
            s.anomalies = [];
            for (const e of entrees ?? []) {
                const avant = s.anomaliesDebut?.get(e) ?? 0, fois = (e.fois ?? 1) - avant;
                if (fois <= 0) continue;
                try { s.anomalies.push({ ...JSON.parse(JSON.stringify(e)), foisPendant: fois }); } catch { s.anomalies.push({ type: String(e.type), foisPendant: fois }); }
            }
            s.phase = 'fini';
        },

        // État de l'instant (aussi : etat du relevé)
        etat() {
            const m = s.moteur ?? moteur(), r = m?.renderer, gl = r?.getContext();
            return {
                phaseJeu: m?.phaseJeu() ?? 'inconnue', volumiques: Boolean(m?.nuages?.actif()), taa: Boolean(m?.taa?.actif()),
                rendu: gl ? [gl.drawingBufferWidth, gl.drawingBufferHeight] : null, ratio: r?.getPixelRatio() ?? null,
                images: h.dessinees, erreurs: [...nzd.erreurs], notes: [...(s.moteur ? s.notes : m?.notes ?? ['moteur introuvable'])],
                sonde: s.phase, horloge: { armee: h.armee, cadence: h.cadence, n: h.n, t: h.t, images: h.images }, tempsSimule: m?.tempsSimule() ?? null,
                remisesDepuisInstallation: { ...s.totalRemises }, remisesSignaleesParLeMoteur: s.signalees, remisesTransmisesAuDiagnostic: s.transmises,
                bouffees: m ? m.objetsNuages().length > 0 : false, test: Boolean(m?.sim?.test),
            };
        },

        // Relevé sans les octets (JSON) et préparation du tampon binaire, lu ensuite par blocs
        exporter() {
            const m = s.moteur, e = s.etat(), parties = [];
            let taille = 0;
            const ranger = (a) => { const p = [taille, a.length]; parties.push(a); taille += a.length; return p; };
            const phases = [...s.phases];
            const meta = {
                version: opt.version, scenario: s.scenario, cadence: s.estCout ? null : h.cadence,
                plein: s.estCout || !s.plein ? null : { largeur: s.plein[0], hauteur: s.plein[1] },
                detail: s.estCout || !s.cadre ? null : { largeur: s.cadre.l, hauteur: s.cadre.h, x: s.cadre.x, y: s.cadre.y, partNuage: s.cadre.partNuage, impose: Boolean(s.cadre.impose) },
                images: s.images.map((im) => ({ phase: im.phase, t: im.t, plein: ranger(im.plein), detail: ranger(im.detail), camera: im.camera, exposition: im.exposition })),
                masques: s.masques.map((x) => ({ image: x.image, plein: ranger(x.plein), detail: ranger(x.detail) })),
                // (halo autour de l'avion : absent du relevé quand la silhouette n'est pas demandée)
                ...(s.silhouette ? { silhouettes: s.silhouettes.map((x) => ({ image: x.image, x: x.x, y: x.y, largeur: x.largeur, hauteur: x.hauteur, luminance: ranger(x.luminance), silhouette: ranger(x.silhouette) })),
                    silhouetteReglages: { ...opt.silhouette, tousLes: s.silhouetteTousLes } } : {}),
                lointain: s.estCout || s.lointainNul || !s.presence.length ? null : { colonnes: s.cellules[0], lignes: s.cellules[1], seuil: opt.lointain,
                    presence: s.presence.map(ranger), opacite: s.opaciteLointaine.map(ranger), part: s.partLointaine.map(ranger), totale: s.opaciteTotale.map(ranger) },
                remises: s.remises, anomalies: s.anomalies,
                etat: {
                    // ('vol' seulement si le jeu était en vol à chaque image ; sinon la première autre phase vue)
                    phaseJeu: phases.length === 0 ? e.phaseJeu : phases.find((p) => p !== 'vol') ?? 'vol', phases,
                    volumiques: s.estCout ? e.volumiques : s.images.length > 0 && s.nuagesDessines >= s.images.length, taa: s.estCout ? e.taa : s.images.length > 0 && s.taaDessine >= s.images.length,
                    rendu: e.rendu, ratio: e.ratio, images: s.estCout ? s.cout.n : s.images.length,
                    erreurs: [...nzd.erreurs.slice(s.erreursDebut), ...(m.erreursBoucle() > s.bouclesDebut ? [`${m.erreursBoucle() - s.bouclesDebut} erreur(s) dans la boucle du jeu (__sim.errors)`] : [])],
                    notes: [...s.notes], imagesSautees: s.sautees, imagesRedessinees: s.redessinees, nuagesDessines: s.nuagesDessines, taaDessine: s.taaDessine, test: e.test,
                    tempsSimule: s.simDebut === null || s.simFin === null ? null : s.simFin - s.simDebut, tempsReel: (s.reelFin - s.reelDebut) / 1000,
                },
                gpu: null,
            };
            if (s.estCout) {
                const c = s.cout;
                recolter();
                meta.gpu = { ...seriesCout(c), ips:Math.round(c.n / ((s.reelFin - s.reelDebut) / 1000) * 10) / 10, ecartees: c.ecartees, enAttente: c.attente.length,
                    disponible: Boolean(c.ext) };
            }
            s.binaire = new Uint8Array(taille);
            let k = 0;
            for (const a of parties) { s.binaire.set(a, k); k += a.length; }
            return { meta, taille };
        },
        bloc(debut, fin) {
            let texte = '';
            for (let i = debut; i < fin; i += 32768) texte += String.fromCharCode.apply(null, s.binaire.subarray(i, Math.min(fin, i + 32768)));
            return btoa(texte);
        },
    };
}

// --- Côté Node ---------------------------------------------------------------------------------------------------------

const erreursDePage = new WeakMap();   // page -> messages (pageerror), en plus de ceux vus dans la page

// Avant le chargement de la page. cadence : images par seconde de l'horloge imposée (armée seulement par demarrer / armer)
export async function installer(page, { cadence = 60 } = {}) {
    if (!erreursDePage.has(page)) {
        const liste = [];
        erreursDePage.set(page, liste);
        page.on('pageerror', (e) => liste.push(e.message));
    }
    await page.addInitScript(pageSonde, { cadence, plein: PLEIN_LARGEUR, detail: DETAIL, cellule: CELLULE, lointain: LOINTAIN, version: VERSION, date: DATE_MESURE, tempsJeu: TEMPS_JEU, silhouette: SILHOUETTE });
}

// Horloge imposée hors mesure (placement, attente d'une image convergée). Rend quand l'image qui arme est commencée.
export function armer(page, cadence) {
    return page.evaluate((c) => new Promise((fait) => { const h = window.__nzd.horloge; if (h.armee && (!c || c === h.cadence)) fait(); else h.demande = { armer: true, cadence: c ?? h.cadence, fait }; }), cadence ?? null);
}
export function desarmer(page) {
    return page.evaluate(() => new Promise((fait) => { const h = window.__nzd.horloge; if (!h.armee) fait(); else h.demande = { armer: false, fait }; }));
}
// n images dessinées par le jeu (à la cadence imposée si l'horloge est armée)
export function attendreImages(page, n) {
    return page.evaluate((reste) => new Promise((fait) => window.__nzd.horloge.attentes.push({ reste, fait })), n);
}

// Début d'une mesure. Relevé (cout: false) : horloge armée à la cadence, `stabilisation` images non relevées, puis
// window.__nzd.depart?.() avant la physique de la première image mesurée, `mouvement` images puis `fixe` images.
// Segment de coût (cout: true) : temps réel, aucune lecture d'image, COUT.images images après COUT.chauffe ms.
// cadre : { x, y } impose le cadrage detail (points natifs, coin haut gauche) au lieu de le choisir sur un bord de nuage.
// silhouette : relève la silhouette de l'appareil piloté et la luminance autour d'elle (SILHOUETTE ; halo autour de l'avion).
export async function demarrer(page, { stabilisation = 0, mouvement = 0, fixe = 0, cout = false, scenario = null, cadence = null, cadre = null, masqueTousLes = MASQUE_TOUS_LES, imagesCout = COUT.images, chauffe = COUT.chauffe, silhouette = false } = {}) {
    const r = await page.evaluate((o) => {
        if (!window.__nzd?.sonde) return { erreur: 'sonde non installée (installer(page) avant le chargement)' };
        return window.__nzd.sonde.demarrer({ ...o, cadence: o.cadence ?? window.__nzd.horloge.cadence });
    }, { stabilisation, mouvement, fixe, cout, scenario, cadence, cadre, masqueTousLes, imagesCout, chauffe, silhouette });
    if (!r?.ok) throw new Error(`sonde : ${r?.erreur ?? 'démarrage refusé'}`);
}

// Fin de la mesure : attend la dernière image, rend le relevé (§3.4). L'horloge imposée est rendue au temps réel, sauf
// garderHorloge (enchaînement de mesures dans le même vol).
export async function arreter(page, { delai = 180_000, garderHorloge = false } = {}) {
    try {
        await page.waitForFunction(() => window.__nzd.sonde.phase === 'fini', null, { timeout: delai, polling: 50 });
    } catch (e) {
        const e2 = await etat(page).catch(() => null);
        throw new Error(`sonde : mesure non terminée en ${delai} ms (${e.message.split('\n')[0]}) ; état : ${JSON.stringify(e2)}`);
    }
    // (segment de coût : dernières requêtes de temps GPU rendues quelques images plus tard)
    await page.waitForFunction(() => !window.__nzd.sonde.cout || window.__nzd.sonde.cout.attente.length === 0, null, { timeout: 3000, polling: 50 }).catch(() => {});
    const { meta, taille } = await page.evaluate(() => window.__nzd.sonde.exporter());
    const octets = new Uint8Array(taille), BLOC = 3 << 20;
    for (let debut = 0; debut < taille; debut += BLOC) {
        const fin = Math.min(taille, debut + BLOC);
        octets.set(Buffer.from(await page.evaluate(([a, b]) => window.__nzd.sonde.bloc(a, b), [debut, fin]), 'base64'), debut);
    }
    await page.evaluate(() => { window.__nzd.sonde.binaire = null; window.__nzd.sonde.phase = 'repos'; });
    if (!garderHorloge) await desarmer(page);
    const vue = ([debut, longueur]) => octets.subarray(debut, debut + longueur);
    for (const image of meta.images) { image.plein = vue(image.plein); image.detail = vue(image.detail); }
    for (const masque of meta.masques) { masque.plein = vue(masque.plein); masque.detail = vue(masque.detail); }
    for (const forme of meta.silhouettes ?? []) { forme.luminance = vue(forme.luminance); forme.silhouette = vue(forme.silhouette); }
    if (meta.lointain) for (const cle of ['presence', 'opacite', 'part', 'totale']) meta.lointain[cle] = meta.lointain[cle].map(vue);
    meta.etat.erreurs = [...new Set([...meta.etat.erreurs, ...(erreursDePage.get(page) ?? []).splice(0)])];
    return meta;
}

// Image finale du jeu à la prochaine image dessinée : canvas WebGL seul (sans l'interface), Buffer PNG
export async function capture(page, { delai = 30_000 } = {}) {
    await page.evaluate(() => { window.__nzd.capture = { demande: true }; });
    await page.waitForFunction(() => Boolean(window.__nzd.capture?.png), null, { timeout: delai, polling: 50 });
    const url = await page.evaluate(() => { const u = window.__nzd.capture.png; window.__nzd.capture = null; return u; });
    return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

// État de l'instant : { phaseJeu, volumiques, taa, rendu: [l, h], ratio, images, erreurs, notes, sonde, horloge, tempsSimule, … }
export async function etat(page) {
    const e = await page.evaluate(() => window.__nzd?.sonde?.etat() ?? null);
    if (!e) throw new Error('sonde non installée (installer(page) avant le chargement)');
    e.erreurs = [...new Set([...e.erreurs, ...(erreursDePage.get(page) ?? [])])];
    return e;
}
