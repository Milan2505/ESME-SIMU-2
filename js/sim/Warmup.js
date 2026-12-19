// Préparation hors de l'image : shaders, ombres, textures, couverture du menu, préchauffage (lot 9, point 3 : section de simulator.js déplacée par tools/extraire-module.mjs, même comportement).
// S : variables de simulator.js lues à la demande (getters, setters pour celles que la section écrit) ; rend ce que le
// reste du jeu utilise (dans simulator.js : warmup.<nom>).
import * as THREE from 'three';
import { decodedImage } from '../Loading.js';
import { frameBudget } from '../FrameBudget.js';

export function installWarmup(S) {
    // Shaders compilés en arrière-plan (compileAsync, KHR_parallel_shader_compile) quand de nouveaux objets arrivent dans la
    // scène : sinon, la première image qui les montre fige la page le temps de les compiler (plusieurs secondes sur un
    // portable). Pendant les phases de chargement (lancement, départ, autre aérodrome, réglages), une fois par seconde :
    // nombre d'objets changé -> compilation ; l'image n'est pas redessinée tant qu'elle dure (8 s au plus)
    // Objets dessinés de la scène, sans les objets passagers (missiles, fumées, explosions, leurres, avions des autres
    // joueurs : marqués userData.transient, leurs shaders sont prêts d'avance ou compilés à part, voir prepareForDisplay).
    // Avant, ils étaient comptés : en combat, leur nombre changeait sans cesse, et pendant les 30 s qui suivent chaque
    // apparition (départ, touche R, retour après avoir été abattu) toute la scène était recompilée chaque seconde, le
    // dessin suspendu pendant ce temps : le jeu se figeait par à-coups, plusieurs secondes d'affilée
    // Objets déjà comptés (donc compilés, ou retenus jusqu'à l'être dans le menu) : fresh reçoit ceux qui ne l'étaient pas
    const knownObjects = new WeakSet();
    function countSceneObjects(fresh = null) {
        let objects = 0;
        const visit = (o) => {
            if (o.userData.transient) return;
            if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
                objects++;
                if (!knownObjects.has(o)) {
                    knownObjects.add(o);
                    fresh?.push(o);
                }
            }
            for (const child of o.children) visit(child);
        };
        visit(S.scene);
        return objects;
    }
    const MAX_RENDER_PAUSE = 250;
    const MENU_FPS = 30;            // images/s au plus derrière le menu principal   // ms : le dessin n'attend jamais plus longtemps une compilation en arrière-plan
    let shaderWarmupStart = 0;
    function checkNewShaders(now) {
        if (S.shaderWarmup || now > S.warmCheckUntil || now < S.nextWarmCheck) return;
        S.nextWarmCheck = now + 1000;
        const fresh = [];
        const objects = countSceneObjects(fresh);
        // (déclenchée par un nombre d'objets changé seulement, comme avant : en vol, des objets sont remplacés par
        // d'autres de mêmes matières (dalles du relief...) ; les compiler suspendrait le dessin pour rien, voir drawFrame)
        if (objects === S.sceneObjects) return;
        S.sceneObjects = objects;
        if (!fresh.length) return;   // (objets retirés seulement : rien à compiler)
        // (menu principal : ce qui arrive est retenu jusqu'à ce que ses shaders soient prêts, sans suspendre le dessin, voir
        // holdUncompiled)
        if (S.game.inMenu) return;
        const timeout = new Promise((resolve) => setTimeout(resolve, 8000));
        // Compilés pour la cible où la scène est vraiment dessinée (post-traitement, voir Graphics) : sinon, autre variante
        // des shaders (espace de couleur, tone mapping), recompilée quand même à la première image
        const previous = S.renderer.getRenderTarget();
        S.renderer.setRenderTarget(S.graphics.composer.renderTarget1);
        // Seulement les objets arrivés, avec les lumières de la scène. Avant : toute la scène (compile : paramètres et clé
        // de programme de chaque matière, ~120 ms sur le fil principal au profil iPhone) à chaque arrivée d'objets, au
        // départ par exemple : image de 117 à 200 ms à +0,1 s de vol (F-15 sur Provence, profil iPhone ;
        // docs/images-premier-vol.md, cause J)
        const batch = { traverse: (visit) => { for (const object of fresh) visit(object); }, traverseVisible: () => {} };
        const compiling = S.renderer.compileAsync(batch, S.camera, S.scene);
        S.renderer.setRenderTarget(previous);
        shaderWarmupStart = now;
        S.shaderWarmup = Promise.race([compiling, timeout]).catch(() => {}).finally(() => { S.shaderWarmup = null; });
    }
    S.watchNewShaders(120);

    // Menu principal : rien n'est dessiné avant d'être prêt. Pendant le menu, tout se charge derrière lui et entre dans la
    // scène au fil de l'eau (aérodromes, avions garés, maisons, rochers, fleurs, arbres...). Dessiné tout de suite, un objet
    // neuf figeait la page (relevé du 26/11/2026, RTX 5070 Ti, qualité Haut : 180 à 700 ms, dans les 3 s qui suivent
    // l'affichage du menu) : au premier usage d'un programme, three.js lit son état et ses uniformes, et la carte graphique
    // finit d'abord tout ce qu'on lui a demandé avant, dont la compilation des autres programmes arrivés en même temps
    // (même un programme déjà prêt attendait ainsi les autres) ; ses textures étaient décodées et envoyées d'un coup. La
    // compilation de toute la scène (checkNewShaders), elle, suspendait le dessin (image figée jusqu'à 700 ms).
    // Ici, à chaque image : maillages visibles jamais vus -> leurs programmes lancés (compile, en arrière-plan avec
    // KHR_parallel_shader_compile ; beaucoup d'un coup : par tranches). Tant qu'un de leurs programmes n'a pas servi ou
    // qu'une de leurs textures n'est pas envoyée, ils passent sur un calque que la caméra ne voit pas (ni l'image ni la passe
    // d'ombre). Quand les programmes en attente sont compilés (état lu sans attendre), leur premier usage est fait hors du
    // dessin (la carte graphique n'a alors plus rien en cours : rapide), puis les textures sont envoyées, le tout par
    // tranches entre les images (FrameBudget) ; les maillages reviennent alors sur leur calque. L'image une fois tout chargé
    // ne change pas ; un objet qui arrive apparaît seulement quelques images plus tard. Première image du menu : rien n'est
    // dessiné avant que ce qui est déjà dans la scène soit prêt (comme avant : pas de scène à moitié dessinée). Hors du
    // menu : rien n'est retenu (l'écran de chargement prépare tout, voir warmUpWorld)
    const HELD_LAYER = 31;
    const RELEASE_PER_FRAME = 6;          // maillages remis en place au plus par image (après la première image du menu)
    const seenMeshes = new WeakSet();
    const heldMeshes = new Map();         // maillage retenu -> son masque de calques
    const usedPrograms = new WeakSet();   // programmes dont le premier usage est fait
    const toCompile = [];                 // maillages retenus, programmes pas encore lancés
    const warmBatches = [];               // { meshes, programs, textures, started }
    let firstMenuMeshes = null;           // (maillages de la première image du menu, pas encore prêts)
    let firstImageReady = false;          // (première image du menu vérifiée prête : voir firstImageGate)
    let passMaterials = [];               // (matières du post-traitement, voir Graphics.precompilePasses)
    const gateTried = new WeakSet();      // (textures déjà confiées par firstImageGate : une seule fois chacune)
    let warming = false;                  // (warmUp en cours)
    let frameRan = true;                  // (la dernière image a été faite ; faux : sautée par la limite d'images, voir drawFrame)
    // Reprise après une image que la limite d'images a sautée (menu : une sur deux) : l'intervalle qui suit n'a pas de dessin
    // à porter en plus du travail qu'on y met (au plus trois images d'attente)
    // (préparation interrompue hors du menu, l'écran de chargement prépare tout, et sans carte graphique : contexte perdu)
    function menuWarmable() {
        return S.game.inMenu && !S.loadingScreen.active && !S.renderer.getContext().isContextLost();
    }
    async function afterIdleFrame() {
        for (let i = 0; i < 3; i++) {
            await frameBudget.afterFrame();
            if (!frameRan) return;
        }
    }
    const warmLog = [];                   // (lots remis en place : esmeDebug.menuWarm, pour les mesures de tools/mesure-menu.mjs)
    function releaseHeld(meshes) {
        for (const mesh of meshes) {
            firstMenuMeshes?.delete(mesh);
            if (!heldMeshes.has(mesh)) continue;
            mesh.layers.mask = heldMeshes.get(mesh);
            heldMeshes.delete(mesh);
        }
    }
    // (copie d'un maillage retenu faite pendant qu'il l'était : clone() et mergeStatic recopient son calque caché ; le jeu ne
    // range rien ailleurs que sur le calque 0, rendu alors à la copie : sinon, elle resterait cachée pour toujours)
    function holdMesh(mesh) {
        if (heldMeshes.has(mesh)) return;
        heldMeshes.set(mesh, mesh.layers.mask === 1 << HELD_LAYER ? 1 : mesh.layers.mask);
        mesh.layers.set(HELD_LAYER);
    }
    // Programmes d'une matière (toutes ses variantes : faces arrière et avant d'une matière transparente, objets instanciés...)
    function materialPrograms(material) {
        const properties = S.renderer.properties.get(material);
        return properties.programs ? [...properties.programs.values()] : [properties.currentProgram].filter(Boolean);
    }
    // Textures d'une matière pas encore envoyées à la carte graphique (image arrivée)
    // (uniformes du programme aussi, US-149 : ceux qu'ajoute onBeforeCompile, que three.js garde dans les propriétés de la
    // matière : table du relief, uniformes communs de l'atmosphère ; avant, envoyés à la première image du menu)
    function unsentTextures(material, into) {
        const program = S.renderer.properties.get(material).uniforms ?? {};
        for (const value of [...Object.values(material), ...[material.uniforms ?? {}, program].flatMap((u) => Object.values(u).map((v) => v?.value))]) {
            if (!value?.isTexture || value.isRenderTargetTexture || value.version === 0) continue;
            if (S.renderer.properties.get(value).__version !== value.version) into.add(value);
        }
    }
    // Matières de la passe d'ombre de ces maillages, comme three.js les fait à son rendu (WebGLShadowMap.getDepthMaterial :
    // matière d'ombre propre à l'objet, ou profondeur RGBA, copiée avec sa texture quand la matière coupe par alphaTest) ;
    // compilées d'avance sur la cible de l'ombre, le programme de même clé sert ensuite à three.js (même cache). Sans elles,
    // le premier rendu d'un objet arrivé dans le menu faisait encore le premier usage de ces programmes : ~15 ms par
    // programme (arbres, 2,5 s après le menu, relevé du 29/11/2026). Une clé qui ne correspond pas ne change rien à l'image
    // (le programme est alors fait au rendu, comme avant)
    const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
    const shadowDepth = new WeakMap();    // matière -> sa copie pour la passe d'ombre (gardée : son programme reste en cache)
    const SIDE_KEYS = [{}, {}, {}];       // (matière commune de three.js : une copie par face dessinée, la face entre dans la clé)
    function shadowMaterial(mesh, material) {
        const own = (material.alphaMap && material.alphaTest > 0) || (material.map && material.alphaTest > 0)
            || (material.displacementMap && material.displacementScale !== 0);
        const side = material.shadowSide ?? SHADOW_SIDE[material.side];
        const key = own ? material : SIDE_KEYS[side];
        let depth = mesh.customDepthMaterial ?? shadowDepth.get(key);
        if (!depth) {
            depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
            shadowDepth.set(key, depth);
        }
        // (réglages recopiés de la matière comme le fait three.js, matière d'ombre propre à l'objet comprise)
        depth.side = side;
        depth.alphaMap = material.alphaMap;
        depth.alphaTest = material.alphaTest;
        depth.map = material.map;
        depth.displacementMap = material.displacementMap;
        depth.displacementScale = material.displacementScale;
        depth.displacementBias = material.displacementBias;
        return depth;
    }
    function compileShadows(meshes) {
        // (carte d'ombre pas encore faite avant la première image : une autre cible, même variante des programmes : three.js
        // les compile en espace linéaire, sans tone mapping, pour toute cible hors écran)
        const target = S.sunLight.shadow.map ?? S.graphics.composer.renderTarget1;
        if (!S.renderer.shadowMap.enabled) return [];
        const proxies = [];
        for (const mesh of meshes) {
            if (!mesh.isMesh || !mesh.castShadow) continue;
            for (const material of [mesh.material].flat()) {
                if (!material?.visible) continue;
                const proxy = Object.create(mesh);   // (même géométrie, instances, matrices ; seule la matière change)
                proxy.material = shadowMaterial(mesh, material);
                proxies.push(proxy);
            }
        }
        if (!proxies.length) return [];
        // (lumières de la scène comme au rendu ; sans brouillard : la passe d'ombre est dessinée sans scène, donc sans lui)
        const previous = S.renderer.getRenderTarget(), fog = S.scene.fog;
        try {
            S.renderer.setRenderTarget(target);
            S.scene.fog = null;
            const batch = { traverse: (fn) => proxies.forEach(fn), traverseVisible: (fn) => proxies.forEach(fn) };
            return [...S.renderer.compile(batch, S.sunLight.shadow.camera, S.scene)];
        } catch (error) {
            S.freezes.recordError('shaders', error);
            return [];
        } finally {
            S.scene.fog = fog;
            S.renderer.setRenderTarget(previous);
        }
    }
    // Lance les programmes de ces maillages (et ceux de leur passe d'ombre) et range ceux qui ne sont pas prêts dans un lot
    // d'attente (les autres sont rendus tout de suite). extra : programmes à préparer en plus (post-traitement)
    function prepareMeshes(meshes, extra = []) {
        const batch = { traverse: (fn) => { for (const mesh of meshes) fn(mesh); }, traverseVisible: (fn) => { for (const mesh of meshes) fn(mesh); } };
        const previous = S.renderer.getRenderTarget();
        let materials = null;
        try {
            S.renderer.setRenderTarget(S.graphics.composer.renderTarget1);   // (variante des shaders du rendu réel, voir checkNewShaders)
            materials = S.renderer.compile(batch, S.camera, S.scene);   // (compile accepte tout objet qui sait se parcourir)
        } catch (error) {
            S.freezes.recordError('shaders', error);
        } finally {
            S.renderer.setRenderTarget(previous);
        }
        const programs = new Set(), textures = new Set(), held = [], ready = [];
        for (const material of [...extra, ...compileShadows(meshes)]) for (const program of materialPrograms(material)) if (!usedPrograms.has(program)) programs.add(program);
        for (const mesh of meshes) {
            let waits = false;
            for (const material of materials ? [mesh.material].flat() : []) {
                if (!material || !materials.has(material)) continue;
                for (const program of materialPrograms(material)) {
                    if (usedPrograms.has(program)) continue;
                    programs.add(program);
                    waits = true;
                }
                const before = textures.size;
                unsentTextures(material, textures);
                if (textures.size > before) waits = true;
            }
            (waits ? held : ready).push(mesh);
        }
        releaseHeld(ready);
        for (const mesh of held) holdMesh(mesh);
        if (held.length || programs.size) warmBatches.push({ meshes: held, programs, textures, started: performance.now() });
    }
    // Vrai : la première image du menu n'est pas encore prête (on ne la dessine pas)
    function holdUncompiled() {
        if (!S.game.inMenu || S.loadingScreen.active) {
            if (heldMeshes.size) releaseHeld([...heldMeshes.keys()]);
            warmBatches.length = toCompile.length = 0;
            firstMenuMeshes = new Set();
            return false;
        }
        const fresh = [];
        const visit = (o) => {
            if (!o.visible || o.userData.transient) return;
            if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !seenMeshes.has(o)) {
                seenMeshes.add(o);
                fresh.push(o);
            }
            for (const child of o.children) visit(child);
        };
        visit(S.scene);
        if (fresh.length) {
            const first = firstMenuMeshes === null;
            if (first) firstMenuMeshes = new Set(fresh);
            // Peu de maillages : préparés tout de suite (ceux dont tout est prêt sont dessinés dès cette image) ; beaucoup
            // (première image, arrivée d'un aérodrome...) : retenus, préparés par tranches (voir warmUp)
            if (fresh.length <= 24 && !first) prepareMeshes(fresh);
            else {
                for (const mesh of fresh) holdMesh(mesh);
                toCompile.push(...fresh);
            }
            // (première image : programmes du post-traitement aussi, voir Graphics.precompilePasses)
            if (first) {
                try {
                    passMaterials = [...S.graphics.precompilePasses()];
                    prepareMeshes([], passMaterials);
                } catch (error) {
                    S.freezes.recordError('shaders', error);
                }
            }
            if ((toCompile.length || warmBatches.length) && !warming) {
                warming = true;
                setTimeout(warmUp, 0);
            }
        }
        // (première image : aussi le programme de la table du ciel, préparé hors des images ; dessiné avant, il serait
        // compilé et utilisé dans l'image, voir AtmosphereRenderer.prepare ; US-149)
        const holding = Boolean(firstMenuMeshes?.size) || Boolean(S.graphics.atmosphere?.pending) || warmBatches.some((b) => b.gate);
        if (holding) return true;
        if (!firstImageReady && firstImageGate()) return true;
        firstImageReady = true;
        return false;
    }
    // Première image 3D du menu (US-149, 19/12/2026) : juste avant de la dessiner, tout ce qu'elle montre est vérifié
    // prêt. Avant, au profil de l'iPad sous Chromium (joueur qui revient), elle coûtait 105 à 177 ms (4 lancements sur 6) :
    // textures arrivées après la préparation de leur lot (images <img> de 1 024 px décodées et envoyées dans l'image, 52 ms)
    // et premier usage des programmes de la passe d'ombre de maillages remis en place sans les attendre (aérodromes, 36 à
    // 39 ms). Maillages visibles (hors calque caché) : programmes de leurs matières et de leur passe d'ombre pas encore
    // utilisés une fois, textures pas encore envoyées ; matières du post-traitement de même. S'il en reste : un lot de plus
    // pour warmUp (premier usage, envoi d'une texture par image sans dessin), image retenue jusqu'à sa fin ; maillage dont
    // une matière n'a pas de programme : retenu et préparé (prepareMeshes). Chaque texture confiée une fois au plus (un
    // envoi qui échoue ne retient pas l'image pour toujours ; un lot attend au plus 8 s ses programmes, voir warmUp)
    function firstImageGate() {
        const programs = new Set(), textures = new Set(), unprepared = [];
        const shadows = S.renderer.shadowMap.enabled;
        const check = (material) => {
            for (const program of materialPrograms(material)) if (!usedPrograms.has(program)) programs.add(program);
            unsentTextures(material, textures);
        };
        const visit = (o) => {
            if (!o.visible || o.userData.transient) return;
            if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !heldMeshes.has(o) && o.layers.test(S.camera.layers)) {
                for (const material of [o.material].flat()) {
                    if (!material?.visible) continue;
                    if (!materialPrograms(material).length) {
                        unprepared.push(o);
                        continue;
                    }
                    check(material);
                    if (shadows && o.isMesh && o.castShadow) check(shadowMaterial(o, material));
                }
            }
            for (const child of o.children) visit(child);
        };
        visit(S.scene);
        for (const material of passMaterials) check(material);
        // (table du ciel : programme préparé hors des images, AtmosphereRenderer.prepare ; sa transmittance, envoyée ici)
        if (S.graphics.atmosphere && S.graphics.atmosphere.level !== 'coupe') check(S.graphics.atmosphere.material);
        for (const texture of textures) {
            if (gateTried.has(texture)) textures.delete(texture);
            else gateTried.add(texture);
        }
        if (unprepared.length) {
            for (const mesh of new Set(unprepared)) holdMesh(mesh);
            toCompile.push(...new Set(unprepared));
        }
        if (!programs.size && !textures.size && !unprepared.length) return false;
        if (programs.size || textures.size) warmBatches.push({ meshes: [], programs, textures, started: performance.now(), gate: true });
        warmLog.push({ at: Math.round(performance.now()), premiereImage: { programmes: programs.size, textures: textures.size, maillages: unprepared.length } });
        if (!warming) {
            warming = true;
            setTimeout(warmUp, 0);
        }
        return true;
    }
    // Écran de chargement du lancement (voir menuCover) : vérifié à chaque image (time : instant de l'image, comme
    // requestAnimationFrame)
    function watchMenuCover(time) {
        const c = S.menuCover;
        if (S.loadingScreen.active || !S.game.inMenu) {
            endMenuCover(S.loadingScreen.active ? 'partie lancée' : 'menu quitté');
            return;
        }
        const gap = c.last === null ? 0 : time - c.last;
        c.last = time;
        if (c.firstDraw === null) return;
        // (préparation en cours, ou image trop longue : on recommence à compter)
        if (gap > S.MENU_COVER_GAP || toCompile.length || warmBatches.length || firstMenuMeshes?.size) {
            if (c.steadySince !== null) c.resets++;
            c.steadySince = null;
            c.frames = 0;
            return;
        }
        c.steadySince ??= time;
        c.frames++;
        if (c.frames >= S.MENU_COVER_FRAMES && time - c.steadySince >= S.MENU_COVER_STEADY) endMenuCover('prêt');
    }
    function endMenuCover(reason) {
        if (!S.menuCover.active) return;
        S.menuCover.active = false;
        S.menuCover.end = performance.now();
        S.menuCover.reason = reason;
        // (menu prêt une fois : les lancements suivants l'affichent tout de suite, voir MENU_SEEN_KEY)
        if (reason === 'prêt') {
            try { localStorage.setItem(S.MENU_SEEN_KEY, '1'); } catch { /* stockage indisponible : écran à chaque lancement */ }
        }
        const screen = document.getElementById('chargement');
        screen.classList.remove('demarrage');
        S.spawnUi.mainMenu.inert = false;
        // (partie lancée entre-temps : l'écran sert maintenant à son chargement, voir LoadingScreen.open)
        if (!S.loadingScreen.active) screen.hidden = true;
        if (S.game.inMenu && !S.spawnUi.mainMenu.hidden && !document.activeElement?.closest?.('dialog[open]')) document.getElementById('mp-vol-libre').focus();
    }

    // Préparation de ce qui est retenu, par tranches entre les images (voir FrameBudget) : programmes lancés, puis, une fois
    // compilés tous ceux des lots déjà là (les lots arrivés entre-temps attendent le tour suivant ; au plus 8 s : un shader
    // en erreur ne garde rien caché pour toujours), leur premier usage ; textures envoyées (décodées d'abord hors du fil
    // principal) ; maillages remis sur leur calque
    async function warmUp() {
        try {
            while ((toCompile.length || warmBatches.length) && S.game.inMenu) {
                await frameBudget.nextSlice();
                while (toCompile.length && !frameBudget.overBudget()) prepareMeshes(toCompile.splice(0, 12));
                if (toCompile.length) continue;
                const batches = warmBatches.slice();
                if (!batches.length) continue;
                const programs = new Set(batches.flatMap((b) => [...b.programs]));
                const late = performance.now() - batches[0].started > 8000;
                if (!late && [...programs].some((program) => !usedPrograms.has(program) && !program.isReady())) {
                    await new Promise((resolve) => setTimeout(resolve, 10));
                    continue;
                }
                warmLog.push({ at: Math.round(performance.now()), lots: batches.length, maillages: batches.reduce((n, b) => n + b.meshes.length, 0),
                    programmes: programs.size, attente: Math.round(performance.now() - batches[0].started), enRetard: late,
                    pasPrets: late ? [...programs].filter((p) => !usedPrograms.has(p) && !p.isReady()).map((p) => p.name) : [] });
                if (warmLog.length > 200) warmLog.shift();
                // (après la première image du menu : un premier usage par image, au début de l'intervalle : même compilé, il
                // attend que la carte graphique ait fini ce qu'on lui a demandé avant, jusqu'à 25 ms ; ajouté au dessin de
                // l'image dans le même intervalle, une image de 63 ms : relevé du 29/11/2026)
                for (const program of programs) {
                    if (usedPrograms.has(program)) continue;
                    if (!firstMenuMeshes?.size) await afterIdleFrame();
                    if (!menuWarmable()) break;
                    try {
                        program.getUniforms();
                        program.getAttributes();
                    } catch (error) {
                        S.freezes.recordError('shaders', error);
                    }
                    usedPrograms.add(program);
                    await frameBudget.pause();
                }
                for (const texture of new Set(batches.flatMap((b) => [...b.textures]))) {
                    if (S.renderer.properties.get(texture).__version === texture.version) continue;
                    await afterIdleFrame();   // (une texture par image sans dessin : un gros envoi peut attendre la carte graphique)
                    if (!menuWarmable()) break;
                    const decoded = await decodedImage(texture, texture.image);
                    if (decoded !== texture.image) {
                        texture.image = decoded;
                        texture.needsUpdate = true;
                    }
                    await frameBudget.nextSlice();
                    if (!menuWarmable()) break;
                    try { S.renderer.initTexture(texture); } catch { /* envoyée à son premier rendu */ }
                }
                await frameBudget.afterFrame();   // (remis en place au début d'une image : celle-ci a tout son temps)
                for (const batch of batches) {
                    const index = warmBatches.indexOf(batch);
                    if (index >= 0) warmBatches.splice(index, 1);
                }
                // Première image du menu : tout d'un coup (rien n'est dessiné avant). Ensuite, RELEASE_PER_FRAME maillages par
                // image : leur premier rendu fait encore le premier usage des programmes de la passe d'ombre (three.js ne les
                // prépare qu'en la dessinant) ; tout d'un coup, une image de 55 ms (arbres, 2,5 s après le menu : 29/11/2026)
                const meshes = batches.flatMap((batch) => batch.meshes);
                if (firstMenuMeshes?.size) releaseHeld(meshes);
                else {
                    for (let i = 0; i < meshes.length && S.game.inMenu; i += RELEASE_PER_FRAME) {
                        if (i) await frameBudget.afterFrame();
                        releaseHeld(meshes.slice(i, i + RELEASE_PER_FRAME));
                    }
                }
            }
        } finally {
            warming = false;
        }
    }
    return {
        countSceneObjects,
        compileShadows,
        MAX_RENDER_PAUSE,
        MENU_FPS,
        get shaderWarmupStart() { return shaderWarmupStart; },
        checkNewShaders,
        get frameRan() { return frameRan; }, set frameRan(v) { frameRan = v; },
        warmLog,
        holdUncompiled,
        watchMenuCover,
        endMenuCover,
    };
}
