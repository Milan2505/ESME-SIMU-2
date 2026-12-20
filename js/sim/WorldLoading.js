// Chargement et entrée en partie : préchauffage du monde (shaders, feux de nuit, textures, vues), écran de chargement (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : worldLoading.<nom>).
import * as THREE from 'three';
import { task, LoadingScreen } from '../Loading.js';
import { frameBudget } from '../FrameBudget.js';
import { memoryLimited } from '../Device.js';

export function installWorldLoading(S) {
    const loadingScreen = new LoadingScreen(document.getElementById('chargement'));
    let worldWarm = false;   // préchauffage fait (une fois par visite : les parties suivantes entrent tout de suite)
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

    // Shaders de tout ce qui est dans la scène (même caché), pour la cible où elle est vraiment dessinée (voir
    // checkNewShaders) ; attend leur fin (20 s au plus)
    function compileScene() {
        const previous = S.renderer.getRenderTarget();
        S.renderer.setRenderTarget(S.graphics.composer.renderTarget1);
        const compiling = S.renderer.compileAsync(S.scene, S.camera);
        S.renderer.setRenderTarget(previous);
        return Promise.race([compiling, new Promise((resolve) => setTimeout(resolve, 20000))]);
    }

    // Lumières de nuit de l'avion piloté compilées d'avance, en arrière-plan, pendant un vol de jour. Sinon, la première
    // nuit de la partie (météo Nuit, orage, météo réelle) figeait le jeu 5 à 6 s : tous les matériaux recompilés pour le
    // nouveau nombre de lumières, la première image attendait la fin (mesure du 30/11/2026, RTX, Ultra et Moyen : 6,7 s).
    // Les lumières ne sont montrées que le temps de lancer la compilation (la liste des shaders est faite tout de suite) :
    // l'image continue avec les shaders du jour ; la nuit venue, ceux de la nuit sont prêts. Par petites parts : 2 nouveaux
    // programmes par image au plus (tous d'un coup : ~70 programmes, 0,1 s ici et 0,65 s dans le processus graphique du
    // navigateur, qui les traduit avant de dessiner l'image suivante). Une fois par appareil (autre nombre de lumières) et par
    // visite. (Objet passé à renderer.compile : seulement ses traverse / traverseVisible, ceux d'un maillage à la fois ; les
    // lumières viennent de la scène, three.js 0.174 : WebGLRenderer.compile)
    // Compilation d'une variante qui ne sert pas tout de suite (feux de nuit) sans changer le programme de dessin des
    // matières : three.js 0.174 (WebGLRenderer.getProgram) fait de tout programme compilé le programme courant de la
    // matière. Une matière éclairée reprend le sien à l'image suivante (nombre de lumières changé), pas une matière sans
    // lumières (MeshBasicMaterial, PointsMaterial, ShaderMaterial sans lights : needsLights faux), dont la clé compte
    // pourtant les lumières : l'image suivante dessinait le dôme du ciel, le soleil, les balises... avec le programme de
    // nuit tout juste lancé, et son premier usage attendait la fin de sa compilation (images de 50 à 183 ms à +3,5 s de
    // vol, toutes cartes, tous appareils : docs/images-premier-vol.md, cause A). Ici, l'état de dessin de chaque matière
    // est remis comme avant ; seul le programme neuf reste rangé dans ses variantes (programs), prêt pour la nuit.
    // Matière jamais compilée (objet caché arrivé hors de la surveillance des nouveaux objets) : rien à remettre, l'état
    // laissé par la compilation est gardé entier. Remise à vide sauf programs, elle perdait ses uniformes, et son premier
    // dessin de nuit, qui trouve le programme de nuit dans programs, levait « Cannot set properties of undefined (setting
    // 'clippingPlanes') » à chaque image (three.js 0.174, getProgram ; relecture du 05/12/2026). Pas de risque de dessin
    // avec le programme de nuit de jour : jamais dessinée (__version absent), son premier dessin recalcule la clé
    // Uniformes aussi remis : getProgram écrit en place dans l'objet uniforms de la matière (le même avant et après) les
    // tableaux de lumières et d'ombres de l'état de rendu de la compilation (uniforms.directionalLights.value =
    // lights.state.directional…). Compilée dans la scène dérivée de la nuit (nightScene, son propre état de rendu), chaque
    // matière déjà dessinée gardait de jour les lumières et les ombres figées de la compilation, et lightsStateVersion,
    // remis, empêchait three.js de la relier de nouveau : sol et avions assombris (nuages-rendu.spec.js, dessus.png ;
    // test « lisent les lumières du jeu » de tests/e2e/nuit-apres-prechauffage.spec.js)
    function keepCurrentPrograms(materials, compile) {
        const saved = materials.filter(Boolean).flatMap((material) => {
            const properties = S.renderer.properties.get(material);
            if (!properties.programs) return [];
            const uniforms = properties.uniforms;
            const entries = uniforms ? Object.entries(uniforms).map(([name, entry]) => [name, entry, entry?.value]) : [];
            return [[properties, { ...properties }, uniforms, entries]];
        });
        try {
            return compile();
        } finally {
            for (const [properties, before, uniforms, entries] of saved) {
                const programs = properties.programs;
                for (const key of Object.keys(properties)) if (!(key in before)) delete properties[key];
                Object.assign(properties, before);
                if (programs) properties.programs = programs;   // (variantes gardées, programme de nuit compris)
                if (!uniforms) continue;
                const names = new Set(entries.map(([name]) => name));
                for (const name of Object.keys(uniforms)) if (!names.has(name)) delete uniforms[name];
                for (const [name, entry, value] of entries) {
                    uniforms[name] = entry;
                    if (entry && typeof entry === 'object' && 'value' in entry) entry.value = value;
                }
            }
        }
    }
    const nightLightsCompiled = new Set();
    let nightLightsDue = 0, nightQueue = null;
    const NIGHT_PROGRAMS_PER_FRAME = 2;
    function precompileNightLights(now) {
        if (S.shaderWarmup || (S.weather?.night ?? 0) >= 0.3) return;
        if (nightQueue && nightQueue.type !== S.aircraftType) {
            nightLightsCompiled.delete(nightQueue.type);   // (appareil changé en route : refait plus tard)
            nightQueue = null;
        }
        if (!nightQueue && nightLightsCompiled.has(S.aircraftType)) return;   // (tout fait : rien à chaque image)
        if (!aircraftLightsCount()) return;   // (avion caché : rien de compilé, repris quand il est montré)
        if (!nightQueue) {
            if (!nightLightsDue) nightLightsDue = now + 3000;   // (pas pendant les premières images de la partie)
            if (now < nightLightsDue) return;
            nightLightsDue = 0;
            buildNightQueue();
        }
        nightStep(NIGHT_PROGRAMS_PER_FRAME, 4);
    }
    function nightQueueUnfinished() { return nightQueue?.type === S.aircraftType && nightQueue.length > 0; }
    function buildNightQueue() {
        nightLightsCompiled.add(S.aircraftType);
        // Un maillage par combinaison matériau / sorte d'objet (le reste donne les mêmes programmes)
        const seen = new Set();
        nightQueue = [];
        nightQueue.type = S.aircraftType;
        S.scene.traverse((object) => {
            if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite) || !object.material) return;
            const key = `${[object.material].flat().map((m) => m.uuid).join()}|${object.isInstancedMesh}|${object.isSkinnedMesh}|${object.isBatchedMesh}|${!!object.geometry?.morphAttributes?.position}`;
            if (seen.has(key)) return;
            seen.add(key);
            nightQueue.push(object);
        });
    }
    // Scène de la compilation de nuit : la scène elle-même (mêmes objets, lumières, brouillard, environnement : propriétés
    // héritées) sous une autre identité, pour que three.js lui donne son propre état de rendu (WebGLRenderStates : un par
    // objet scène). Compilée dans l'état de rendu de la scène, la variante de nuit y changeait la liste des lumières
    // (version + 1, puis encore + 1 à l'image suivante, de jour) : chaque matière éclairée remise à son état d'avant
    // (keepCurrentPrograms) gardait une version périmée et recalculait la clé de son programme à son dessin suivant
    // (getParameters, getProgramCacheKey : ~250 matières par image au hangar pendant la compilation, et d'un coup au premier
    // dessin du vol pour celles que le hangar ne montrait pas : docs/images-premier-vol.md, cause G). Ici, l'état de rendu
    // du jeu ne voit jamais les lumières de nuit
    let nightTarget = null;
    function nightScene() {
        if (!nightTarget || Object.getPrototypeOf(nightTarget) !== S.scene) nightTarget = Object.create(S.scene);
        return nightTarget;
    }
    // Feux de nuit de l'appareil (phares, bouts d'aile, anticollision, plafonnier)
    function nightLights() {
        const lights = [S.landingLight, S.taxiLight, ...S.aircraftLights.castLights];
        if (S.cockpit.cabinLight) lights.push(S.cockpit.cabinLight);
        return lights;
    }
    // Feux de l'appareil comptés par la compilation : chacun dans la scène, tous ses parents visibles (sa propre visibilité
    // est forcée par nightStep). WebGLRenderer.compile ne prend que les lumières visibles (traverseVisible de la scène) :
    // avion caché (écran de chargement : openMainMenu le cache, warmUpWorld remet la visibilité d'avant), la file ne
    // compilait que les variantes du jour, et marquait pourtant l'appareil fait ; ses vraies variantes de nuit n'étaient
    // alors jamais compilées, ni au hangar, ni avant une leçon, ni en vol : image figée possible à la première nuit de la
    // partie (relecture du 12/12/2026, docs/hangar-enquete.md ; tests/nuit-depart-sans-hangar.test.js). Rien n'est donc
    // compilé ni marqué tant que l'avion est caché : l'appareil du départ est fait au hangar (tâche de fond, attendue par
    // Partir) ou avant une leçon (nightLightsBeforeFlight, avion montré)
    function aircraftLightsCount() {
        return nightLights().every((light) => {
            let parent = light.parent;
            for (; parent && parent !== S.scene; parent = parent.parent) if (!parent.visible) return false;
            return parent === S.scene;
        });
    }
    // Une part de la file : maxPrograms nouveaux programmes ou maxMs au plus
    function nightStep(maxPrograms, maxMs) {
        const lights = nightLights();
        const shown = lights.filter((light) => !light.visible);
        for (const light of shown) light.visible = true;
        const previous = S.renderer.getRenderTarget();
        S.renderer.setRenderTarget(S.graphics.composer.renderTarget1);   // (variante de la cible du post-traitement, voir compileScene)
        const programs = S.renderer.info.programs.length, start = performance.now();
        try {
            while (nightQueue.length && S.renderer.info.programs.length - programs < maxPrograms && performance.now() - start < maxMs) {
                const object = nightQueue.pop();
                if (object.parent) {
                    keepCurrentPrograms([object.material].flat(),
                        () => S.renderer.compile({ traverse: (visit) => visit(object), traverseVisible: () => {} }, S.camera, nightScene()));
                }
            }
        } catch (error) {
            console.error('Précompilation de nuit :', error);
            nightQueue.length = 0;
        } finally {
            S.renderer.setRenderTarget(previous);
            for (const light of shown) light.visible = false;
        }
        if (!nightQueue.length) nightQueue = null;
    }
    // La même chose tout de suite, hors du vol (appareil montré au hangar, ou avant une leçon), par tranches entre les
    // images, et attendue jusqu'à la fin de la compilation (8 s au plus). Faite en vol, même sans premier usage, la
    // compilation des ~70 programmes de nuit occupait le processus graphique du navigateur (Chromium : traduction ANGLE et
    // compilation Direct3D) : images de 100 à 183 ms sans travail du fil principal à +4 s de vol (mesure du 04/12/2026,
    // docs/images-premier-vol.md, cause A). En vol, precompileNightLights ne fait plus rien pour cet appareil
    // keepGoing : faux -> file abandonnée (appareil de nouveau à faire). File abandonnée aussi quand l'appareil change en
    // route : l'appareil n'est plus marqué fait (avant le 12/12/2026, il le restait, variantes de nuit à moitié faites).
    // Avion caché (feux pas comptés, voir aircraftLightsCount) : rien de fait, appareil pas marqué ; caché en route : file
    // abandonnée
    async function precompileNightLightsNow(maxWait = 8000, keepGoing = () => true) {
        // (file de l'appareil commencée en vol et pas finie : reprise ici au lieu d'être finie en vol)
        const resume = nightQueueUnfinished();
        if ((S.weather?.night ?? 0) >= 0.3 || (!resume && nightLightsCompiled.has(S.aircraftType)) || !aircraftLightsCount()) return;
        const start = performance.now();
        const before = new Set(S.renderer.info.programs);
        nightLightsDue = 0;
        if (!resume) buildNightQueue();
        const queue = nightQueue;
        while (queue.length) {
            await frameBudget.nextSlice();
            // (file remplacée par celle d'un autre appel, appareil changé, ou keepGoing : abandonnée, appareil de nouveau à
            // faire, sauf si la file qui la remplace est celle du même appareil)
            const replaced = nightQueue !== queue;
            if (replaced || queue.type !== S.aircraftType || !keepGoing() || !aircraftLightsCount()) {
                if (!replaced) nightQueue = null;
                if (nightQueue?.type !== queue.type) nightLightsCompiled.delete(queue.type);
                return;
            }
            nightStep(Infinity, 8);
        }
        if (nightQueue === queue) nightQueue = null;
        const programs = S.renderer.info.programs.filter((program) => !before.has(program));
        while (programs.some((program) => !program.isReady()) && performance.now() - start < maxWait) {
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
    }
    // Variantes de nuit de l'appareil choisi au hangar, en tâche de fond (12/12/2026, docs/hangar-enquete.md, S5). Faites
    // avant de rendre les boutons du hangar, elles en étaient la plus grosse part (relevé du 12/12/2026 : F-15 1,7 à 1,9 s
    // sur 2,6 à 3 s, R44 1,4 à 1,6 s sur 1,7 à 2 s, RTX 5070 Ti ; bien plus sur iPhone), alors qu'elles ne servent qu'à la
    // première nuit de la partie. Même travail, aux mêmes tranches entre les images, mais après la remise des boutons
    // (openHangar), pendant que le joueur regarde l'appareil ou choisit sa livrée ; le départ les attend (bouton Partir,
    // SpawnChoice.js) : rien de ce travail ne passe en vol (cause A bis de docs/images-premier-vol.md), et l'appareil est
    // visible au hangar pendant tout ce temps (ses feux comptent dans les variantes : un parent caché les en retirerait,
    // WebGLRenderer.compile ne prend que les lumières visibles). Hors du hangar (retour au choix de l'aérodrome, menu) ou
    // appareil changé : abandonnée, refaite au prochain passage au hangar, ou avant une leçon (nightLightsBeforeFlight). Une
    // seule à la fois ; rend sa promesse
    let nightJob = null;
    function nightLightsInBackground() {
        if (nightJob?.type === S.aircraftType) return nightJob.promise;
        if ((S.weather?.night ?? 0) >= 0.3 || (nightLightsCompiled.has(S.aircraftType) && !nightQueueUnfinished())) return Promise.resolve();
        const job = { type: S.aircraftType };
        nightJob = job;
        job.promise = precompileNightLightsNow(8000, () => S.game.inHangar && S.aircraft.visible && nightJob === job)
            .catch((error) => console.error('Précompilation de nuit :', error))
            .finally(() => { if (nightJob === job) nightJob = null; });
        return job.promise;
    }
    // (tâche de fond en cours : sa promesse ; sinon null)
    const nightLightsPending = () => nightJob?.promise ?? null;
    // Variantes de nuit de l'appareil à faire avant un départ en vol (de jour : de nuit, les feux allumés font compiler les
    // programmes du dessin)
    // (file en cours de l'appareil : marqué dès sa construction, mais pas fini : compté comme manquant)
    const nightLightsMissing = () => (S.weather?.night ?? 0) < 0.3
        && (!nightLightsCompiled.has(S.aircraftType) || nightQueueUnfinished());
    // Départ en vol sans passer par le hangar (leçons, Initiation : enterGame avec flight) : variantes de nuit de l'appareil
    // faites avant, derrière l'écran de chargement (relecture du 12/12/2026, docs/hangar-enquete.md). Sans cela, un appareil
    // choisi au hangar puis quitté avant la fin de sa tâche de fond (retour au choix de l'aérodrome, menu) partait sans
    // elles en leçon : compilées en vol à +3 s (precompileNightLights, cause A bis de docs/images-premier-vol.md) ; avant le
    // 12/12/2026, un appareil choisi au hangar les avait toujours. Comme au hangar : tâche du hangar attendue d'abord
    // (abandonnée hors du hangar, à sa tranche suivante), appareil montré pendant chaque compilation (ses feux comptent :
    // WebGLRenderer.compile ne prend que les lumières visibles, un parent caché les retirerait), physique arrêtée (leçon
    // lancée en vol : état du choix du départ le temps de la compilation), puis visibilité et état du jeu remis
    async function nightLightsBeforeFlight() {
        await nightJob?.promise;
        if (!nightLightsMissing()) return;
        const visible = S.aircraft.visible, saved = S.game.save(), frozen = !S.game.choosingSpawn;
        if (frozen) S.game.spawnChoice();
        S.aircraft.visible = true;
        try {
            await precompileNightLightsNow(8000, () => S.aircraft.visible);   // (caché en route : abandonnée, refaite en vol)
        } finally {
            S.aircraft.visible = visible;
            if (frozen) S.game.restore(saved);
        }
    }
    const nightLightsState = () => ({ compiled: [...nightLightsCompiled], pending: nightQueue?.length ?? 0, running: Boolean(nightJob) });

    // Textures envoyées à la carte graphique maintenant (sinon : à la première image qui les montre, 200 ms d'à-coup)
    function uploadTextures() {
        const seen = new Set();
        const upload = (texture) => {
            if (!texture?.isTexture || seen.has(texture) || texture.isRenderTargetTexture) return;
            seen.add(texture);
            const image = texture.image;
            if (!image || image.complete === false || (image.width ?? 1) === 0) return;
            try { S.renderer.initTexture(texture); } catch { /* texture pas encore prête : envoyée à sa première image */ }
        };
        S.scene.traverse((object) => {
            for (const material of [object.material].flat()) {
                if (!material) continue;
                for (const value of Object.values(material)) upload(value);
                for (const uniform of Object.values(material.uniforms ?? {})) upload(uniform?.value);
            }
        });
    }

    // Objet qui va apparaître en vol (avion d'un autre joueur) : textures envoyées à la carte graphique et shaders compilés
    // en arrière-plan (compileAsync) pendant que le jeu continue de tourner ; avant, la première image qui le montrait
    // figeait le jeu le temps de tout compiler. Résolu au plus tard après 8 s
    // Matériaux transparents visibles des deux côtés : three.js les dessine en deux passes (faces arrière, puis avant) et les
    // marque « modifiés » à chaque passe, ce qui lui fait recalculer leur programme de dessin deux fois par image et par
    // objet (cockpit du F-15 : ~2 500 fois par seconde, ~7 % du temps de calcul en vol). Sur les avions (vitres,
    // instruments, chiffres, HUD, pièces plates), une seule passe donne la même image
    function singlePassTransparents(root) {
        root.traverse((child) => {
            for (const material of [child.material].flat()) {
                if (material?.transparent && material.side === THREE.DoubleSide) material.forceSinglePass = true;
            }
        });
    }

    // Textures d'un objet pas encore envoyées à la carte graphique (image arrivée)
    function unsentTextures(object) {
        const textures = new Set();
        object.traverse((child) => {
            for (const material of [child.material].flat()) {
                if (!material) continue;
                for (const value of [...Object.values(material), ...Object.values(material.uniforms ?? {}).map((u) => u?.value)]) {
                    if (!value?.isTexture || value.isRenderTargetTexture) continue;
                    const image = value.image;
                    if (!image || image.complete === false || (image.width ?? 1) === 0) continue;
                    if (S.renderer.properties.get(value).__version !== value.version) textures.add(value);
                }
            }
        });
        return textures;
    }

    // Shaders lancés (compileAsync) et textures envoyées, par tranches entre les images (FrameBudget) : avant, toutes les
    // textures du F-15 et de son cockpit (~11 Mo) partaient d'un coup, sur une seule image (piste du trou de 11,5 s au
    // hangar sur iPhone, docs/images-premier-vol.md). Lumières : celles de la scène seulement. three.js
    // (WebGLRenderer.compile) compte aussi celles de l'objet, une seconde fois s'il est déjà dans la scène : les phares du
    // F-15 comptés en double donnaient une clé à 4 projecteurs, autre variante que celle du vol (cause C : « fusion (2) »
    // du cockpit compilé au premier dessin du départ, 77 à 112 ms)
    async function prepareForDisplay(object) {
        singlePassTransparents(object);
        const previous = S.renderer.getRenderTarget();
        let compiling;
        try {
            S.renderer.setRenderTarget(S.graphics.composer.renderTarget1);   // (variante des shaders du rendu réel, voir checkNewShaders)
            object.updateMatrixWorld(true);
            compiling = S.renderer.compileAsync({ traverse: (visit) => object.traverse(visit), traverseVisible: () => {} }, S.camera, S.scene);
        } catch (error) {
            compiling = Promise.reject(error);
        } finally {
            S.renderer.setRenderTarget(previous);
        }
        const textures = unsentTextures(object);
        if (textures.size) await frameBudget.nextSlice();
        for (const texture of textures) {
            if (frameBudget.overBudget()) await frameBudget.nextSlice();
            try { S.renderer.initTexture(texture); } catch { /* envoyée à sa première image */ }
        }
        return Promise.race([compiling, new Promise((resolve) => setTimeout(resolve, 8000))]);
    }

    // Premier dessin fait d'avance, hors de l'écran (05/12/2026, docs/images-premier-vol.md, cause I). Un programme compilé
    // et déjà utilisé (getUniforms) n'a pas encore été dessiné : son premier dessin coûte encore (ANGLE : shaders Direct3D
    // ou Metal refaits pour la disposition des sommets et l'état de la cible, la première fois), et il tombait en vol :
    // flammes de la postcombustion du F-15 à l'allumage (+3,6 s), HUD du F-15 au premier passage en cabine (+30 s), kart
    // du décor quand l'avion passe à moins de 600 m, ombre d'un objet à transparence découpée qui entre dans la zone des
    // ombres. Ici : la scène dessinée une fois dans une petite cible de même format que celle du rendu (même variante des
    // programmes : composer.renderTarget1, échantillons du MSAA compris), caméra réglée sur un calque à part (WARM_LAYER)
    // posé le temps du rendu sur les objets choisis et sur les lumières que la caméra voit (mêmes lumières, donc même
    // clé de programme qu'en vol), sans tri par le champ de la caméra (frustumCulled), passe d'ombre comprise (ombres
    // refaites à l'image suivante : shadowMap.autoUpdate). hidden : objets cachés montrés le temps du rendu (pièces cachées
    // de l'appareil : flammes, HUD ; jamais les lumières, dont le nombre change la clé de tous les programmes).
    // Rien n'est vu par le joueur : la cible n'est jamais montrée
    const WARM_LAYER = 30;
    // Décor caché selon la distance, montré le temps du premier dessin : objets très détaillés (kart, à moins de 600 m),
    // aérodromes hors de portée de vue (Airport.setVisibleFrom : l'autre aérodrome, vu pour la première fois en vol ;
    // ombre d'une de ses pièces dessinée pour la première fois à +9,7 s de vol, F-15 sur la Ville)
    // Explosion du crash (CrashEffect, cachée hors d'un crash) montrée aussi : premier crash de la partie sans compilation
    // (US-014 : C172 du banc de test:images écrasé à +34 s, profil iPhone, programme de ses particules dessiné pour la
    // première fois à ce moment-là)
    const hiddenByDistance = () => [...S.detailedObjects, ...(S.airport.list ?? []).map((field) => field.group).filter(Boolean),
        S.crashEffect?.group].filter(Boolean);
    let warmTarget = null;
    // Combinaison qui donne un programme et une disposition des sommets (et une matière de profondeur pour l'ombre)
    function drawKey(object) {
        const geometry = object.geometry;
        const attributes = Object.entries(geometry.attributes ?? {}).map(([name, a]) =>
            `${name}:${a.itemSize}${a.normalized ? 'n' : ''}${a.array?.constructor?.name ?? ''}${a.isInstancedBufferAttribute ? 'i' : ''}`).sort().join(',');
        const morph = Object.keys(geometry.morphAttributes ?? {}).join(',');
        const materials = [object.material].flat().map((material) => material?.uuid).join(',');
        return `${object.type}|${materials}|${attributes}|${geometry.index ? 'i' : ''}|${morph}|${object.castShadow ? 'o' : ''}${object.receiveShadow ? 'r' : ''}`;
    }
    // ancestors : parents cachés des racines montrés le temps du rendu (racines prises au milieu d'un objet caché : maillages
    // d'un avion d'un autre joueur, voir prepareHidden)
    function drawOnce(roots, { hidden = false, extra = [], ancestors = false, sampled = memoryLimited() && !hidden } = {}) {
        const source = S.graphics.composer.renderTarget1;
        if (!warmTarget || warmTarget.samples !== source.samples || warmTarget.texture.type !== source.texture.type
            || warmTarget.texture.colorSpace !== source.texture.colorSpace) {
            warmTarget?.dispose();
            warmTarget = source.clone();
            warmTarget.setSize(8, 8);
        }
        const camera = S.camera, saved = [], shadowHooks = [], hooked = new Set();
        const mark = (object, show) => {
            saved.push([object, object.layers.mask, object.visible, object.frustumCulled]);
            object.layers.enable(WARM_LAYER);
            object.frustumCulled = false;
            if (show) object.visible = true;
            // Passe d'ombre : three.js 0.174 dessine tous les objets sans matière d'ombre propre avec UNE matière de
            // profondeur commune (WebGLShadowMap.getDepthMaterial), dont il change la face et la texture d'un objet à
            // l'autre sans changer sa version : il ne reprend le programme de la combinaison de l'objet (face, texture,
            // découpe) que si autre chose change (instances, os...), d'où des combinaisons dessinées pour la première fois
            // en vol selon l'ordre de dessin (ombre des aérodromes, +9,7 s de vol, F-15 sur la Ville). Ici, chaque objet qui
            // fait ombre fait reprendre le programme de sa combinaison (version de la matière de profondeur changée) : toutes
            // sont dessinées une fois
            if (object.castShadow && !hooked.has(object)) {
                hooked.add(object);
                const own = Object.prototype.hasOwnProperty.call(object, 'onBeforeShadow'), before = object.onBeforeShadow;
                shadowHooks.push([object, own, before]);
                object.onBeforeShadow = function (renderer, o, cam, shadowCamera, geometry, depthMaterial, group) {
                    if (depthMaterial) depthMaterial.needsUpdate = true;
                    return before.call(this, renderer, o, cam, shadowCamera, geometry, depthMaterial, group);
                };
            }
        };
        // (lots de particules vides, fumées et feux : Billboards.js, cachés tant qu'ils n'ont rien à dessiner ; une
        // particule le temps du rendu, de taille et d'opacité nulles)
        const emptied = [];
        const emptyBatch = (object) => object.geometry?.isInstancedBufferGeometry && object.geometry.instanceCount === 0
            && Object.values(object.geometry.attributes).every((a) => !a.isInstancedBufferAttribute || a.count > 0);
        const markDrawn = (object) => {
            const empty = emptyBatch(object);
            if (empty) {
                emptied.push(object.geometry);
                object.geometry.instanceCount = 1;
            }
            mark(object, hidden || empty);
        };
        if (sampled) {
            // iPhone et iPad (memoryLimited) : un seul objet dessiné par combinaison (sorte d'objet, matières, disposition
            // des sommets, ombre), parmi ceux que le rendu montrerait (décor caché à distance montré d'abord) : mêmes
            // programmes dessinés une fois, sans envoyer d'avance à la carte graphique la géométrie de tout le décor, champ
            // de la caméra et zone des ombres compris (carte Provence : 71 -> 243 Mo de géométrie dès le chargement, budget
            // iPhone dépassé au départ du F-15, tests/e2e/iphone.spec.js)
            // (objets visibles, et lots de particules vides cachés comme dans le cas général : avant le 20/12/2026, sautés
            // ici, leur programme était dessiné pour la première fois en vol sur iPhone et iPad, US-014)
            for (const object of extra) mark(object, true);
            const seen = new Set();
            const visit = (object) => {
                if (!object.visible && !emptyBatch(object)) return;
                if (!object.isLight && object.geometry && object.material) {
                    const key = drawKey(object);
                    if (!seen.has(key)) {
                        seen.add(key);
                        markDrawn(object);
                    }
                }
                for (const child of object.children) visit(child);
            };
            for (const root of roots) visit(root);
        } else {
            for (const root of roots) root.traverse((object) => { if (!object.isLight) markDrawn(object); });
            for (const object of extra) mark(object, true);
        }
        if (ancestors) {
            for (const root of roots) {
                for (let parent = root.parent; parent && parent !== S.scene; parent = parent.parent) {
                    if (parent.visible) continue;
                    saved.push([parent, parent.layers.mask, parent.visible, parent.frustumCulled]);
                    parent.visible = true;
                }
            }
        }
        S.scene.traverseVisible((object) => { if (object.isLight && object.layers.test(camera.layers)) mark(object, false); });
        const mask = camera.layers.mask, previous = S.renderer.getRenderTarget();
        // Ombres masquées par la baisse de qualité automatique (Graphics._maskShadows, US-134 : shadowMap.autoUpdate coupé
        // pour le reste de la page) : passe d'ombre dessinée quand même, une fois, dans la carte d'un texel (intensité
        // nulle : rien de visible). Sinon, les programmes de profondeur des objets ajoutés pendant le masquage (autre
        // appareil, autre carte, aérodrome) n'étaient jamais dessinés d'avance, et tombaient tous à la première image du
        // retour des ombres. (three.js remet needsUpdate à faux après la passe)
        if (S.graphics.shadowsMasked === true) S.renderer.shadowMap.needsUpdate = true;
        try {
            camera.layers.set(WARM_LAYER);
            S.renderer.setRenderTarget(warmTarget);
            S.renderer.render(S.scene, camera);
            // (passe dessinée dans certaines vues seulement : copie de HudPass, en cabine du F-15 avec le lissage temporel)
            S.graphics.hud?.warm(S.renderer, warmTarget);
        } catch (error) {
            S.freezes.recordError('shaders', error);
        } finally {
            S.renderer.setRenderTarget(previous);
            camera.layers.mask = mask;
            for (let i = saved.length - 1; i >= 0; i--) {
                const [object, layers, visible, culled] = saved[i];
                object.layers.mask = layers;
                object.visible = visible;
                object.frustumCulled = culled;
            }
            for (const geometry of emptied) geometry.instanceCount = 0;
            for (const [object, own, before] of shadowHooks) {
                if (own) object.onBeforeShadow = before;
                else delete object.onBeforeShadow;
            }
        }
    }

    // Appareil choisi au hangar, prêt pour le vol avant que le joueur puisse partir (boutons du hangar grisés pendant ce
    // temps, voir SpawnChoice.js) : extérieur et cockpit, pièces cachées comprises (flammes, pétales des tuyères), passe
    // d'ombre comprise (compileShadows), textures envoyées ; programmes attendus jusqu'à leur fin de compilation, puis leur
    // premier usage fait ici, par tranches entre les images (comme warmUp au menu). Sinon : premier dessin du départ ou du
    // premier passage en cabine figé le temps de finir chaque programme (cause C de docs/images-premier-vol.md : F-15 200
    // à 483 ms au départ, R44 197 ms). 8 s au plus. Lumières : celles de la scène au hangar, les mêmes qu'en vol de jour
    // (phares et feux réels présents la nuit seulement, voir applyLights)
    // night : variantes de nuit faites ici aussi, si l'avion est montré (voir precompileNightLightsNow) ; au hangar, faites
    // après, en tâche de fond (voir nightLightsInBackground). Sous l'écran de chargement, l'avion est caché : elles sont
    // faites au hangar ou avant une leçon (nightLightsBeforeFlight)
    const usedPrograms = new WeakSet();
    async function prepareAircraft(roots, maxWait = 8000, { night = true } = {}) {
        const start = performance.now();
        await Promise.all(roots.map((root) => prepareForDisplay(root).catch(() => {})));
        const meshes = [];
        for (const root of roots) root.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material) meshes.push(o); });
        const programs = new Set();
        for (const material of [...meshes.flatMap((m) => [m.material].flat()), ...S.warmup.compileShadows(meshes)]) {
            const properties = material && S.renderer.properties.get(material);
            for (const program of properties?.programs?.values() ?? []) if (!usedPrograms.has(program)) programs.add(program);
        }
        while ([...programs].some((program) => !program.isReady()) && performance.now() - start < maxWait) {
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await frameBudget.nextSlice();
        for (const program of programs) {
            if (frameBudget.overBudget()) await frameBudget.nextSlice();
            try {
                program.getUniforms();
                program.getAttributes();
            } catch (error) {
                S.freezes.recordError('shaders', error);
            }
            usedPrograms.add(program);
        }
        // (premier dessin de chaque programme, pièces cachées comprises : voir drawOnce ; puis le décor : des variantes
        // de ses programmes sont compilées au hangar après le changement d'appareil, jamais dessinées tant que le décor
        // n'est pas dans le champ ou dans la zone des ombres : ombre des avions garés du parking, programme créé au
        // hangar, dessiné pour la première fois à +9,7 s de vol, F-15 sur la Ville)
        await frameBudget.nextSlice();
        // (parents cachés montrés le temps du dessin : sous l'écran de chargement, l'avion est caché, et l'appareil du départ
        // n'était pas dessiné du tout, relecture du 12/12/2026, docs/hangar-enquete.md. Même état que l'avion montré au
        // hangar ou en vol : ses lumières visibles comptent, de jour aucune, phares et feux réels présents la nuit seulement)
        drawOnce(roots, { hidden: true, ancestors: true });
        // (combinaisons dessinées ici, toutes, pièces cachées comprises : prepareHidden de l'extérieur, lancé par setupJet /
        // setupHeli au chargement, et celui des avions des autres joueurs, copies de ces modèles, ne les redessinent plus
        // une par image ; avant le 12/12/2026, 13 dessins de plus au premier choix du F-15, docs/hangar-enquete.md, S6)
        for (const mesh of meshes) {
            const key = comboKey(mesh);
            drawnCombos.add(key);
            wholeDrawn.add(key);
        }
        await frameBudget.nextSlice();
        drawOnce([S.scene], { extra: hiddenByDistance() });
        if (night) await precompileNightLightsNow(Math.max(0, maxWait - (performance.now() - start)));
    }

    // Objet caché à préparer pour son affichage pendant que le jeu tourne : avion d'un autre joueur qui arrive en vol
    // (05/12/2026, rapport v590 : image de 203 ms à l'apparition d'un second joueur ; docs/images-premier-vol.md, cause K),
    // caché jusqu'à la fin (voir RemotePlayers._prepare) ; bouclier du joueur (prepareCurrentAircraft). Comme l'appareil
    // choisi au hangar (prepareAircraft), mais sans rien faire d'un coup, le jeu tourne. painted : peinture finie d'abord
    // (Cessna d'un autre joueur : immatriculation et livrée peintes par tranches, voir C172Model.paintingDone), sinon les
    // textures peintes arrivaient après l'envoi et partaient à leur premier dessin ; images des textures chargées (F-15,
    // R44 : livrée, R44 chargé en vol) ; puis shaders et textures (prepareForDisplay), passe d'ombre (compileShadows), fin
    // de compilation attendue, premier usage par tranches, et premier dessin (drawOnce) d'un maillage par combinaison pas
    // encore dessinée (programme, disposition des sommets, ombre), un par image, parents cachés montrés le temps du
    // dessin. attach(fn) : fn appelée avec toutes les pièces de l'avion attachées (version complète et fusionnée du F-15,
    // étiquette), le temps de l'appel. 8 s au plus pour la peinture, les images et la compilation
    const drawnCombos = new Set();
    const wholeDrawn = new Set();   // (combinaisons dessinées par prepareAircraft, avec tout l'appareil)
    function comboKey(mesh) {
        const parts = [];
        for (const material of [mesh.material].flat()) {
            const program = material && S.renderer.properties.get(material).currentProgram;
            parts.push(program?.id ?? '?');
            if (mesh.castShadow && material) parts.push(material.side, material.shadowSide, Boolean(material.alphaMap || (material.alphaTest > 0 && material.map)));
        }
        const geometry = mesh.geometry;
        for (const [name, attribute] of Object.entries(geometry?.attributes ?? {})) parts.push(name, attribute.itemSize, attribute.array?.constructor.name, attribute.normalized);
        parts.push(geometry?.index?.array.constructor.name, mesh.isSkinnedMesh, mesh.isInstancedMesh, mesh.isSprite, Boolean(mesh.morphTargetInfluences));
        return parts.join('|');
    }
    // (images des textures de l'objet chargées, jusqu'à until ; attach : voir prepareHidden)
    async function texturesLoaded(object, until, attach) {
        const pending = () => {
            let waiting = false;
            object.traverse((child) => {
                for (const material of [child.material].flat()) {
                    if (!material) continue;
                    for (const value of Object.values(material)) {
                        if (value?.isTexture && value.image && (value.image.complete === false || value.image.width === 0)) waiting = true;
                    }
                }
            });
            return waiting;
        };
        while (attach(pending) && performance.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    async function prepareHidden(object, attach = (fn) => fn(), { painted = false, maxWait = 8000 } = {}) {
        const until = performance.now() + maxWait;
        if (painted) await Promise.race([S.paintingDone(), new Promise((resolve) => setTimeout(resolve, maxWait))]);
        await texturesLoaded(object, until, attach);
        await attach(() => prepareForDisplay(object)).catch(() => {});
        const meshes = attach(() => {
            const list = [];
            object.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && o.material) list.push(o); });
            return list;
        });
        await frameBudget.nextSlice();
        const programs = new Set();
        for (const material of [...meshes.flatMap((m) => [m.material].flat()), ...S.warmup.compileShadows(meshes)]) {
            const properties = material && S.renderer.properties.get(material);
            for (const program of properties?.programs?.values() ?? []) if (!usedPrograms.has(program)) programs.add(program);
        }
        while ([...programs].some((program) => !program.isReady()) && performance.now() < until) {
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await frameBudget.nextSlice();
        for (const program of programs) {
            if (frameBudget.overBudget()) await frameBudget.nextSlice();
            try {
                program.getUniforms();
                program.getAttributes();
            } catch (error) {
                S.freezes.recordError('shaders', error);
            }
            usedPrograms.add(program);
        }
        // (un maillage par combinaison pas encore dessinée : les autres ne coûtent rien de plus à leur premier dessin)
        const fresh = [], freshKeys = new Map();
        for (const mesh of meshes) {
            const key = comboKey(mesh);
            if (drawnCombos.has(key)) continue;
            drawnCombos.add(key);
            fresh.push(mesh);
            freshKeys.set(mesh, key);
        }
        // (un maillage par image : son premier dessin fait compiler au processus graphique de Chromium la variante Direct3D
        // de ses programmes pour sa disposition des sommets, et tout ce qui suit l'attend, relecture du diagnostic comprise.
        // Par lots de 8 entre deux tranches : 117 ms d'image à l'arrivée d'un F-15, getBufferSubData 88 ms ; voir cause K)
        for (const mesh of fresh) {
            if (wholeDrawn.has(freshKeys.get(mesh))) continue;   // (dessinée entre-temps avec tout l'appareil, prepareAircraft)
            await frameBudget.afterFrame();
            attach(() => drawOnce([mesh], { hidden: true, ancestors: true }));
        }
    }

    // Mise à jour de ce qui dépend de la caméra (sans physique, ni son, ni réseau), comme le fait chaque image du vol
    function updateWarmView() {
        S.aircraft.updateMatrixWorld();
        S.camera.updateMatrixWorld();
        const drawRange = S.updateViewReach();
        S.pilotEyeWorld.copy(S.cockpit.eye).multiplyScalar(S.CABIN_SCALE).add(S.COCKPIT_POSITION).applyMatrix4(S.aircraft.matrixWorld);
        S.terrain.update(S.camera.position, drawRange, true);
        S.roads?.update(S.camera.position, drawRange);
        S.airport.update(0, Math.min(1, S.wind.speed / 20), S.camera, S.wind.direction, S.pilotEyeWorld, drawRange + 1500);
        S.airport.updateHangars(0, S.aircraft.position);
        S.decorShadowCenter.set(S.aircraft.position.x, S.terrain.heightAt(S.aircraft.position.x, S.aircraft.position.z), S.aircraft.position.z);
        S.scenery.update(S.camera.position, S.clock.elapsedTime, S.decorShadowCenter);
        S.clouds.update(S.camera);
        S.cloudLayer.update(0, S.camera, S.weather.wind);
        S.nightSky.update(S.camera);
        for (const object of S.detailedObjects) {
            object.visible = object.boundingSphere.distanceToPoint(S.camera.position) < S.DETAIL_DISTANCE;
        }
        S.aircraftLights.update(S.camera, S.clock.elapsedTime);
        if (S.aircraft.visible) S.cockpit.update(0, S.hudState.cockpitState());
        S.updateFog();
        S.graphics.update(S.aircraft.position, !S.chaseView, S.decorShadowCenter);
    }

    // Place l'avion et la caméra comme à une étape de la partie : vue d'ensemble d'un aérodrome, hangar, piste (vue
    // extérieure), cabine. De nuit, en piste, tous les feux de l'avion allumés (les lumières changent les shaders)
    function placeWarmView(kind, field) {
        const dark = (S.weather?.night ?? 0) >= 0.5;
        S.game.warmView(kind);
        S.chaseView = kind !== 'cabine';
        S.updateView();
        S.aircraft.visible = kind !== 'ensemble';
        if (kind === 'ensemble') {
            Object.assign(S.cameraRig.spawnCam, S.cameraRig.spawnViewState(S.cameraRig.SPAWN_VIEWS.ensemble, field));
            S.cameraRig.spawnCam.goal = S.cameraRig.spawnViewState(S.cameraRig.SPAWN_VIEWS.ensemble, field);
        } else if (kind === 'hangar') {
            const spot = field.hangars[0].spot;
            S.aircraft.position.set(spot.x, 0, spot.z);
            S.aircraft.rotation.set(0, spot.heading, 0);
            S.controls.placeOnGround();
            S.aircraft.position.y += 0.05;
            S.aircraftLights.setSwitches({});
            S.landingLight.visible = S.taxiLight.visible = false;
        } else {
            const spawn = field.spawns[0];
            S.aircraft.position.set(spawn.x, 0, spawn.z);
            S.aircraft.rotation.set(0, spawn.heading, 0);
            S.controls.placeOnGround();
            S.aircraftLights.setSwitches({ land: true, taxi: true, strobe: true, beacon: true, nav: true });
            S.landingLight.visible = S.taxiLight.visible = dark;
        }
        S.aircraft.updateMatrixWorld();
        S.cameraRig.updateCamera(0, true);
    }

    // Pièces de l'avion cachées au départ (flammes de postcombustion du F-15...) compilées elles aussi : three.js ne compile
    // que ce qui est visible. Sinon, compilées à leur première apparition (plein gaz : au lancement par la catapulte), image
    // figée le temps de la compilation. (Lumières exclues : en montrer une de plus ferait compiler toute la scène pour un
    // autre nombre de lumières)
    function compileWithHiddenParts(root) {
        const hidden = [];
        root.traverse((object) => {
            if (object.visible || object.isLight) return;
            hidden.push(object);
            object.visible = true;
        });
        const compiling = compileScene();   // (la liste des shaders est faite tout de suite : visibilité rétablie aussitôt)
        for (const object of hidden) object.visible = false;
        return compiling;
    }

    async function warmUpWorld() {
        const views = S.airport.list.flatMap((field) => ['ensemble', 'hangar', 'piste', 'cabine'].map((kind) => [kind, field]));
        const compiling = task('shaders', 'Shaders', { weight: views.length });
        const warming = task('prechauffage', 'Images de préchauffage', { weight: views.length });
        const saved = { position: S.aircraft.position.clone(), quaternion: S.aircraft.quaternion.clone(), visible: S.aircraft.visible,
            chaseView: S.chaseView, game: S.game.save(), markers: S.spawnUi.spawnMarkers.visible,
            spawnCam: { ...S.cameraRig.spawnCam, target: S.cameraRig.spawnCam.target.clone() } };
        S.spawnUi.spawnMarkers.visible = false;
        try {
            uploadTextures();
            for (const [i, [kind, field]] of views.entries()) {
                placeWarmView(kind, field);
                updateWarmView();
                const body = S.aircraftLoop().body();
                await (kind === 'piste' && i < 4 ? compileWithHiddenParts(body) : compileScene());   // (une fois : premier terrain)
                compiling.progress((i + 1) / views.length);
                // Quelques images dessinées derrière l'écran de chargement : ombres, post-traitement, variantes de shaders
                // que la compilation d'avance ne couvre pas, géométries et textures envoyées à la carte graphique
                for (let frame = 0; frame < 3; frame++) {
                    updateWarmView();
                    S.graphics.render();
                    await nextFrame();
                }
                // Premier dessin de tout le décor montré depuis cet aérodrome (l'autre et ses abords : cachés à distance,
                // voir Airport.update), hors du champ de la caméra compris, objets très détaillés (kart : dessinés
                // seulement à moins de 600 m) compris, passe d'ombre comprise (voir drawOnce) ; une fois par aérodrome
                if (kind === 'cabine') {
                    drawOnce([S.scene], { extra: hiddenByDistance() });
                    await nextFrame();
                }
                warming.progress((i + 1) / views.length);
            }
            compiling.done();
            warming.done();
        } catch (error) {
            // Préchauffage raté : on joue quand même (au pire, quelques à-coups comme avant)
            console.error('Préchauffage :', error);
            compiling.done();
            warming.done();
        } finally {
            S.aircraft.position.copy(saved.position);
            S.aircraft.quaternion.copy(saved.quaternion);
            S.aircraft.visible = saved.visible;
            S.chaseView = saved.chaseView;
            S.game.restore(saved.game);
            S.spawnUi.spawnMarkers.visible = saved.markers;
            Object.assign(S.cameraRig.spawnCam, saved.spawnCam);
            S.updateView();
            S.applyLights();
            S.aircraft.updateMatrixWorld();
            // Objets déjà compilés : pas de nouvelle compilation au prochain contrôle (voir checkNewShaders)
            S.sceneObjects = S.warmup.countSceneObjects();
        }
    }

    // Premières images de la partie, dessinées derrière l'écran de chargement : il ne s'efface qu'ensuite. Avant, la partie
    // commençait à l'effacement de l'écran ; sa première image, suspendue le temps de compiler ce qui venait d'apparaître
    // (voir checkNewShaders), laissait voir une fraction de seconde la dernière image du préchauffage (l'avion, au hangar
    // ou en cabine, sur l'autre aérodrome)
    async function drawStartFrames() {
        try {
            S.aircraft.updateMatrixWorld();
            S.cameraRig.updateCamera(0, true);
            updateWarmView();
            await compileScene();
            for (let frame = 0; frame < 2; frame++) {
                updateWarmView();
                S.graphics.render();
                await nextFrame();
            }
            S.sceneObjects = S.warmup.countSceneObjects();   // (déjà compilé : pas de pause du dessin à la première image visible)
        } catch (error) {
            console.error('Premières images :', error);   // (on entre quand même dans la partie)
        }
    }

    // Entrée en partie : écran de chargement si quelque chose manque (la première fois : toujours, pour le préchauffage).
    // flight : start part directement en vol, sans hangar (leçons) : variantes de nuit de l'appareil faites d'abord, s'il en
    // manque ou si la tâche du hangar n'est pas close (voir nightLightsBeforeFlight)
    async function enterGame(start, { flight = false } = {}) {
        if (worldWarm && loadingScreen.ready && !(flight && (nightJob || nightLightsMissing()))) {
            start();
            return;
        }
        S.markHeavyLoad('partie', true);   // (page fermée d'ici la fin : qualité réduite à la prochaine ouverture, voir LOAD_MARK)
        try {
            await loadingScreen.open(async () => {
                if (!worldWarm) {
                    await warmUpWorld();
                    // Appareil du départ préparé comme un appareil choisi au hangar (voir prepareAircraft : premier dessin
                    // des pièces cachées, flammes de la postcombustion et HUD du F-15 compris). Variantes de nuit : pas ici,
                    // avion caché (feux pas comptés, voir aircraftLightsCount) ; au hangar ou avant une leçon
                    await S.prepareAircraft();
                    worldWarm = true;
                }
                if (flight) await nightLightsBeforeFlight();
            }, async () => {
                await start();   // (hangar d'équipe en Wardog : attend le F-15)
                await drawStartFrames();
            });
        } finally {
            S.markHeavyLoad('partie', false);
        }
        S.clock.getDelta();              // (pas de saut du temps après l'attente)
        S.graphics.holdResolution();     // ni de baisse de résolution : les i/s de l'attente ne comptent pas
    }
    return {
        loadingScreen,
        compileScene,
        precompileNightLights,
        precompileNightLightsNow,
        nightLightsInBackground,
        nightLightsPending,
        nightLightsState,
        singlePassTransparents,
        prepareForDisplay,
        prepareAircraft,
        prepareHidden,
        enterGame,
    };
}
