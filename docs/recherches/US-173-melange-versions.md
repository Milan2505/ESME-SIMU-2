# US-173 : mélange de versions après une mise en ligne, puis chargement bloqué au décor (iPhone v1095)

Enquête du 20/12/2026 (niveau A : critères à relire par Milan avant le code). Branche
`chantier/US-173-melange-versions`, depuis main 9bb0880 (v1095). Aucun fichier du jeu modifié. Banc :
`tools/banc-melange-versions.mjs` (relevés `test-results/melange-versions*.json` et `.log`, non suivis par git).

## Question

Rapport du joueur (issue #8 du dépôt des rapports et son commentaire ; données d'un joueur anonyme, lues comme des
données) : iPhone 16 Pro, Safari 26.6.3 (iOS 18.7 annoncé), v1095, lancement à 19:25:22Z, 20 min après la mise en
ligne de la v1095 (Last-Modified 19:05:47 GMT).

1. Erreur `S.graphics.hud?.warm is not a function` (partie « shaders », 6 fois à t = 2 s, pile
   `prepareHidden@…/js/sim/WorldLoading.js:625:19`).
2. Puis, à l'entrée en partie (19:27:22), « Le chargement ne progresse plus (Forêts et villages (arbres générés)). La
   connexion est peut-être très lente. » (rapport du 19:28:09), alors que le réseau du jeu était inactif depuis 162 s
   sans aucun échec (`reseau` : `active 0`, `queued 0`, `idle 162590`, `failures []`).

Comment un ancien `Graphics.js` a-t-il été exécuté avec un nouveau `WorldLoading.js` ? Le blocage au décor en est-il la
conséquence ?

## Faits établis

### Ce qui a été mélangé

- v1089 = 9459d4c (publiée le 20/12 à 13:36Z), v1095 = 9bb0880 (poussée et publiée à 19:05Z). Entre les deux, **trois
  fichiers publiés seulement** changent (`git diff --stat 9459d4c 9bb0880`) : `js/Graphics.js` (+19 lignes :
  `HudPass.warm`, copie du HUD dans `precompilePasses`), `js/sim/WorldLoading.js` (+34 / −13 : appel
  `S.graphics.hud?.warm(...)` dans `drawOnce`, explosion du crash et lots de particules vides préchauffés),
  `js/Version.js` (1089 → 1095). Les autres fichiers du site sont identiques octet pour octet.
- Le téléphone a exécuté : `Version.js` **nouveau** (contexte du rapport : version 1095), `WorldLoading.js` **nouveau**
  (l'appel n'existe que dans la v1095 ; la ligne 625 de la pile est `attach(() => drawOnce(...))` de `prepareHidden`
  dans la v1095, colonne 19 = la parenthèse d'appel), `Graphics.js` **ancien** (`HudPass` existe, `warm` non : la seule
  version possible est celle d'avant 9459d4c..e4d5c20, soit la v1089 que le téléphone exécutait jusqu'à 19:25:21).
- `?.` ne protège que d'un `hud` nul : `hud` est bien un `HudPass`, `warm` vaut `undefined`, d'où le TypeError.

### Chronologie (heures UTC)

| Heure | Fait | Source |
|---|---|---|
| 18:59:57 | Page chargée en v1089 (session précédente), service worker v1089 en place | journal du rapport |
| 19:04:46 | Poussée de 9bb0880 ; `pages-build-deployment` : construction 19:05:04-19:05:22, déploiement 19:05:39-19:05:57 | `gh run list` |
| 19:05:47 | Last-Modified de tous les fichiers de la v1095 (vérifié sur index.html, Graphics.js, Version.js, WorldLoading.js ; ETag `"6b28270b-<taille>"`) | `curl -I` du site |
| 19:07:01 | Test de fumée n° 1 : le site sert la v1095 | journal de la CI |
| 19:07:29 | Test de fumée n° 2 : **503** sur `js/FrameBudget.js`, « démarrage raté » | journal de la CI (run 50667278045) |
| ~19:06-19:26 | La page v1089 relit `js/Version.js` chaque minute (`checkVersion`), voit 1095, bandeau « Mise à jour 0.1095 prête » ; joueur en vol, pas de moment calme | `MainMenu.js:25-92` |
| 19:25:21 | Dernière écriture du journal v1089 en « vol (r44) », session fermée proprement | journal |
| 19:25:22 | Nouvelle session v1095 (rechargement de mise à jour : `installUpdate`, `location.replace(location.pathname)`, sans doute « Installer maintenant ») | journal |
| 19:25:23.2 | TypeError `warm` (t = 2,3 s, phase menu, 6 fois à t = 2 s) | rapport |
| 19:25:24 | Étape « carte » ; 19:25:27 : Turnstile injoignable, rapport du panneau P envoyé (reçu 19:25:50) | journal, issue #8 |
| ~19:25:26,5 | Dernier octet reçu par Net.js (`idle` 162 590 ms au rapport de 19:28:09,1) | rapport |
| 19:27:22 | Entrée en partie, écran de chargement, étape « décor » | journal |
| 19:28:09 | Rapport avec le message « ne progresse plus (Forêts et villages…) » | commentaire de l'issue #8 |

Fenêtre de 402 × 812 sur un écran de 402 × 874 : 874 − 812 = 62 pt, la hauteur de la barre d'état d'un iPhone 16 Pro ;
probablement l'application de l'écran d'accueil (barre d'état « black », pas de barre de Safari). Non prouvé, et sans
effet sur ce qui suit (même moteur WebKit, même service worker).

## 1. D'où vient l'ancien Graphics.js

### Chemins examinés

- **Service worker** (`sw.js`, en entier) : les modules de `js/` ne sont **jamais rangés** dans un cache du service
  worker ; chaque demande qui lui arrive part au réseau par `robust(() => fetch(request, { cache: 'no-cache' }))`
  (revalidation obligatoire auprès du serveur). Seuls `lib/`, le CDN, `asset/` et les fichiers à empreinte `?h=` ont
  un cache. Le service worker ne peut donc pas avoir **servi** une copie de l'ancien `Graphics.js`. Au rechargement, la
  page enregistre `sw.js?v=1095` : nouvelle installation, `skipWaiting`, `clients.claim()` pendant le chargement ; sans
  effet sur les fichiers servis (mêmes règles dans les deux versions de `sw.js`, identiques).
- **Cache HTTP (max-age=600)** : à 19:25:22, la copie de `Graphics.js` rangée à 18:59:57 a 1 525 s, bien au-delà des
  600 s : une demande qui passe par le cache HTTP est revalidée, et l'ETag a changé (`6b28270b-…` pour la v1095) : 200
  et nouvelle version. Le cache HTTP seul n'explique pas un fichier ancien 20 min après.
- **CDN de GitHub Pages (Fastly)** : objets gardés au plus 600 s (`Age` toujours ≤ 600 relevé, `Expires` = date + 600 s) ;
  publication au 19:05:57, donc plus aucun objet de la v1089 en bordure après ~19:16. Des 503 ont été servis juste
  après la publication (19:07:29). Un service de copies périmées sur erreur de l'origine (« stale-if-error ») n'est pas
  observable de l'extérieur : non vérifié. Mais rien ne l'exige (voir le banc).
- **Cache mémoire du moteur** (copies des ressources de la page précédente, gardées par le processus de la page quand
  on recharge dans le même onglet) : seul chemin qui ne passe ni par le service worker ni par le serveur. **Reproduit au
  banc, voir ci-dessous** ; c'est la cause.

### Banc (`tools/banc-melange-versions.mjs`)

Serveur local qui sert la v1089 puis la v1095 comme GitHub Pages : `Cache-Control: max-age`, `Last-Modified` et ETag
(date de mise en ligne et taille, en hexadécimal) communs à toute la mise en ligne, 304 sur `If-None-Match` ; les
fichiers qui diffèrent sont lus dans git (`git show <commit>:<fichier>`). Mise à l'échelle du cas du rapport sur
max-age = 60 s : partie d'avant chargée à 0 (après une première visite qui installe le service worker), mise en ligne
à 0,58 max-age (350 s sur 600), rechargement de mise à jour à 2,54 max-age (1 525 s sur 600) par
`location.replace`. Partie d'avant « pas calme » (mise à jour marquée déjà tentée, `MainMenu.triedRecently`) : la page
relit `js/Version.js` chaque minute sans se recharger d'elle-même, comme en vol. Relevé : ce que la page rechargée
exécute vraiment (`import()` rend l'instance déjà chargée : `HudPass.prototype.warm`, texte de
`installWorldLoading`, `VERSION`), contrôleur du service worker, demandes reçues par le serveur. WebKit de Playwright
sous Windows (profil iPhone 13, `tests/e2e/webkit-iphone.js`) et Chromium de Playwright, un navigateur à la fois sous
le verrou GPU.

| Tour | Navigateur | Service worker | Cas | Page rechargée | Mélange |
|---|---|---|---|---|---|
| 1 | Chromium | oui | rechargement à 0,35 max-age (dans les 10 min) | Version 1095, Graphics ancien, WorldLoading ancien | **oui** |
| 1 | Chromium | non | rechargement à 0,35 max-age | tout v1089 (cohérent, mise à jour proposée ensuite) | non |
| 1, 2 | Chromium | oui / non | rechargement à 2,54 max-age (cas du rapport) | tout v1095 (tour 2, pas calme : 2 sur 2 ; tour 1 : 2 sur 2, page déjà rechargée par le jeu) | non |
| 1 | WebKit | oui | rechargement à 0,35 max-age | tout v1089 | non |
| 1 | WebKit | (contrôleur absent) | rechargement à 0,35 max-age | Version 1095, Graphics ancien, WorldLoading ancien | **oui** |
| 2 | WebKit | oui | mise à jour installée par le jeu lui-même à 1,03 max-age (marque « pas calme » de ce tour sans effet sous WebKit) | **Version 1095, Graphics ancien, WorldLoading nouveau** | **oui** (1 essai valide ; le 2e interrompu par le banc, même cause) |
| 3 | WebKit | oui | rechargement à 2,54 max-age (cas du rapport) | **Version 1095, Graphics ancien, WorldLoading nouveau** | **oui** (2 essais valides sur 2 ; un 3e essai interrompu par le banc : navigation pendant la lecture de l'état) |

(Tour 1 : la page d'avant restait au menu, « calme » : le jeu installait lui-même la mise à jour dès la première relecture
de la version après la mise en ligne, vers `location.pathname`, sans `?test=1` ; les cas « 2,54 max-age » du tour 1 sont
donc des pages déjà rechargées une fois. Tours 2 et 3 : partie d'avant « pas calme ».)

Demandes reçues par le serveur au rechargement de mise à jour, WebKit, tour 3 (cas du rapport) : `index.html` redemandé ;
**des 73 modules préchargés par `<link rel="modulepreload">` dans index.html (55 de `js/`, `simulator.js`, `lib/`),
aucun n'est redemandé ; des 152 autres modules chargés par la partie d'avant, les 152 sont redemandés** et reçus dans
leur nouvelle version. Même partage au tour 2 (0 préchargé redemandé, 153 autres sur 153). `js/Graphics.js` est
préchargé (`index.html:94`) ; `js/sim/WorldLoading.js` et `js/Version.js` ne le sont pas : c'est exactement le mélange
du rapport.

### Cause

**Au rechargement dans le même onglet (ou la même application de l'écran d'accueil), WebKit réutilise la copie en
mémoire de chaque module préchargé par `<link rel="modulepreload">` (index.html, 56 fichiers du jeu dont
`simulator.js` et `Graphics.js`), sans la demander au service worker ni au serveur, même expirée (mesuré à 1,03 et 2,54 fois max-age),
alors qu'il redemande tous les autres modules.** Après une mise en ligne, la page rechargée exécute donc l'ancienne version des
56 modules préchargés et la nouvelle des ~150 autres. Mesuré au banc à 1,03 et 2,54 fois max-age (WebKit de Windows,
service worker actif, 2 tours) ; le cas de l'iPhone (Safari 26, rechargement de mise à jour à 1 525 s pour un
max-age de 600 s) donne le même mélange (`Version.js` et `WorldLoading.js` nouveaux, `Graphics.js` ancien).

Pourquoi WebKit garde ces copies : non établi dans le code de WebKit (`CachedResourceLoader::determineRevalidationPolicy`
relu : « Always use preloads » et la règle des préchargements en cours ; une copie gardée par le chargeur de la page
précédente le serait par là), et non vérifié sur l'iPhone lui-même (pas d'iPhone au banc). Ce qui est mesuré : le
partage préchargé / non préchargé, 0 sur 73 contre 152 sur 152.

Chromium se comporte autrement : il redemande tout ce qui a dépassé max-age (aucun mélange à 2,54 max-age, 4 sur 4) ;
dans les 10 min (0,35 max-age) il réutilise ses copies en mémoire de la page précédente, même avec le service worker,
sauf `Version.js` (lu aussi par `fetch` dans `checkVersion` à l'ouverture du menu : autre type de ressource, redemandé ; explication probable, non vérifiée dans le code de Chromium) : Version 1095
avec tous les autres modules anciens. C'est le cas « pendant ~10 min » déjà noté dans `MainMenu.js:21-24`, en plus
large : la page rechargée affiche la nouvelle version en exécutant l'ancienne.

Conséquences :

- toute modification qui change l'interface entre un module préchargé et un module non préchargé peut casser le jeu sur
  iPhone et iPad après chaque mise à jour (ici, sans gravité : erreur rattrapée, voir § 2) ; une erreur au chargement
  d'un module (export manquant) donnerait « Le simulateur n'a pas pu démarrer », et les 3 relances automatiques
  (`index.html:1029-1064`, `location.reload()` dans le même onglet) retomberaient sur les mêmes copies ;
- le commentaire d'`index.html:1022-1024` (« GitHub Pages sert parfois pendant quelques minutes un mélange de
  fichiers ») attribue au serveur ce qui peut venir du navigateur ;
- `?h=` (empreinte du contenu) protège déjà `asset/` et `data/` (Net.js) ; rien ne protège `js/`.

## 2. Blocage au décor (« Forêts et villages (arbres générés) »)

### Le mélange n'y est pour rien (prouvé par le code)

Les seuls fichiers mélangés sont les trois ci-dessus (les autres sont identiques). Effets possibles du mélange :
- `WorldLoading.drawOnce` (v1095) : `S.renderer.render(...)` fait, puis `S.graphics.hud?.warm(...)` lève le TypeError,
  rattrapé (`catch` → `S.freezes.recordError('shaders', error)`), puis le même `finally` que la v1089 (cible, couches,
  visibilité, ombres rendues). Effet net : celui de la v1089, plus une erreur notée. Sur iPhone (`memoryLimited`), le
  lissage temporel est coupé (`temporalAA: false`, simulator.js) et `HudPass.warm` de la v1095 ne fait rien
  (`if (!this.taa?.enabled) return`) : même dessin dans les deux cas ;
- `Graphics.precompilePasses` (ancien) : sans la tâche de la copie du HUD, ajoutée seulement avec le lissage temporel ;
  sans effet sur iPhone ;
- `Scenery.js`, `Nature.js`, `Loading.js`, `FrameBudget.js`, `simulator.js` : identiques dans les deux versions.

Aucune promesse attendue par le décor ne dépend de `drawOnce` ni de `HudPass` : le blocage ne vient pas du mélange.

### Ce que le décor attendait

`buildScenery` (simulator.js:2094-2102) inscrit « Forêts et villages (arbres générés) » au menu, dès l'ouverture de la
page ; `Scenery._build` (js/Scenery.js:257-334) enchaîne : occupation du sol (`provenceReady`), générateur d'arbres
EZ-Tree (`import()` de cdn.jsdelivr.net puis unpkg.com) en parallèle des 21 maisons (`GLTFLoader.loadAsync`), maisons,
rochers et fleurs (`Nature.build`), placement des arbres, puis pour chacune des 5 espèces : génération, textures
(`_texturesLoaded`, 15 s au plus), envoi à la carte graphique, imposteur (`_impostor` : cible 256 × 512, compilation
attendue 8 s au plus).

Attentes **sans borne** : l'`import()` d'EZ-Tree (CDN tiers ; par le service worker, `cdnCached` → `robust` →
`fetch` sans délai, ou au réseau si la copie manque), et `GLTFLoader.loadAsync` des maisons au-delà de Net.js (images
des GLB décodées par blob:, hors de Net.js). Bornées : textures des arbres (15 s), compilation de l'imposteur (8 s),
tranches de `FrameBudget` (repli à 100 ms), fichiers de Net.js (20 s sans octet, 3 essais).

Indices sur l'étape bloquée (mémoire du journal, à comparer à la session v980 du 19/12 au menu, décor fini) :
cibles de rendu 55 Mo à 19:25:24 (décor pas commencé) **et 55 Mo à 19:28:07** ; v980, décor fini : 61 Mo. Les 5
imposteurs (256 × 512 RGBA avec mipmaps et tampon de profondeur, ~1,2 Mo chacun, ~6 Mo en tout : calcul, non mesuré)
n'ont donc pas été créés : le décor s'est arrêté **avant le premier imposteur**. Textures 120 Mo contre 130 Mo
(v980), géométrie 97 contre 110 : arbres absents aussi. « Routes et rivières » (même étape, attend aussi
`provenceReady`) n'est pas dans le message : l'occupation du sol était là. Reste, dans l'ordre : `import()` d'EZ-Tree
et maisons, `Nature.build`, placement, génération de la première espèce. Le rapport ne dit pas lequel (avancement de
l'élément et sous-étape non relevés) : **cause du blocage non établie**.

Indice de réseau : Turnstile (challenges.cloudflare.com) « injoignable (réseau ou bloqueur) » dans les sessions de
18:50 et de 19:25 ; un hôte tiers inaccessible ou très lent est plausible sur cet appareil, et l'`import()` d'EZ-Tree
est la seule attente réseau sans borne et hors de Net.js du décor (le décor s'était pourtant fait à 18:50 et 18:59 :
copie d'EZ-Tree sans doute dans le cache du CDN du service worker). Non prouvé.

### Message trompeur

`Loading._render` (js/Loading.js:296-305) dit « La connexion est peut-être très lente » pour tout élément sans
avancement ni octet reçu depuis 45 s. Ici : aucun téléchargement en cours ni en file depuis 162 s (Net.js), aucun
échec : la connexion n'y était pour rien (ou, pour l'`import()` du CDN, Net.js ne le voit pas). Le joueur ne peut rien
en faire ; « Réessayer » ne relance pas un élément « bloqué » (`retryFailed` : plus de temps seulement).

## 3. Remèdes proposés (chiffrés)

| Remède | Ce qu'il corrige | Coût |
|---|---|---|
| **A. Adresses des modules marquées de leur empreinte** : carte d'import générée (`"./js/Graphics.js": "./js/Graphics.js?h=<sha1-10>"` pour chaque module de `js/` et `simulator.js` ; les clés de la carte d'import qui ressemblent à des adresses remappent aussi les imports relatifs) et mêmes adresses dans les `modulepreload` ; écrite par `tools/asset-hashes.mjs` depuis `tools/version.sh`, comme les préchargements du Cessna | Le mélange par le cache mémoire (WebKit et Chromium) : une nouvelle version a une nouvelle adresse, la copie en mémoire n'a plus la même clé. Aussi le CDN (adresse jamais vue : demandée à l'origine) | index.html : +12,8 ko (+3,8 ko compressé, +17 % de ses 21,8 ko compressés ; 210 modules, mesuré sur cette copie). Aucun octet de plus par mise à jour (un module inchangé garde son adresse). Travailleurs (`new Worker(...)`) hors carte d'import : à traiter à part |
| **B. Service worker : modules à empreinte servis depuis son cache, empreinte vérifiée** (SHA-1 du corps comparé à `?h=`, comme `Net.checkBody` ; ancienne copie retirée, comme `hashedCached`) | Une page qui démarre sans redemander ~210 modules (aucune revalidation, 0 aller-retour au lieu de ~210 réponses 304 aujourd'hui) ; démarrage hors ligne possible (aujourd'hui impossible : `js/` toujours au réseau) ; un index.html périmé qui demande une ancienne empreinte et reçoit la nouvelle version est détecté (refus, nouvel essai, puis relance) | +4,2 Mo dans le stockage du site (corps des modules, 1,36 Mo compressés au transfert) ; SHA-1 de 4,2 Mo à la première visite et seulement des modules changés ensuite (non mesuré sur iPhone ; Chromium : 6 ms pour 1,8 Mo, `Net.js:131`). Gain de temps du démarrage à mesurer (non mesuré) |
| **C. Contrôle de cohérence au démarrage** : version écrite aussi dans index.html (`<meta name="esme-version">`) et dans un module préchargé ; comparée à `Version.js` (non préchargé) au démarrage | Détecte tout mélange restant (index.html périmé, autre moteur, cas non prévu) ; anomalie dédiée `melange-versions` dans le rapport (liste des versions vues) au lieu d'une erreur JavaScript quelconque | Quelques octets. Seul, il ne corrige rien : un rechargement retombe sur les mêmes copies en mémoire (banc) ; avec A, rechargement propre possible (adresses neuves) ; sans A, seul message honnête : « fermez et rouvrez le simulateur » |
| **D. Retirer les `modulepreload`** | Le mélange par WebKit (seuls les préchargés sont gardés) | Modules découverts en cascade, un aller-retour par niveau d'import (`index.html:48`) : temps du premier affichage à mesurer (non mesuré) ; ne protège pas du cas Chromium dans les 10 min. Moins bon que A |
| **E. Rechargement de mise à jour vers une adresse neuve** (`?maj=<version>`, puis `history.replaceState`) | index.html jamais pris dans un cache (navigateur, CDN) au moment de la mise à jour | Nul (un défaut de cache du CDN par mise à jour). Ne règle pas les modules (la clé du cache mémoire est l'adresse du module) : complément de A |

Recommandation : A + B (+ C pour le diagnostic), E en complément. D seulement si A est refusé.

Décor : borner l'`import()` d'EZ-Tree (délai sans réponse, puis source suivante, puis décor sans arbres comme
aujourd'hui en cas d'échec) et le chargement des maisons ; relever la sous-étape du décor (libellé et avancement) dans
le journal et le rapport ; message de blocage qui distingue « aucun téléchargement en cours » de « connexion lente ».

## 4. Tests existants et limites

- `tests/service-worker.test.js` (règles de `sw.js`), `tests/preload-empreintes.test.js` (empreintes des préchargements
  d'index.html), `tests/e2e/chargement-robuste.spec.js` (mise en ligne simulée : fichiers en 404 / 503, **sans**
  changement de version du code) : aucun ne charge deux versions du code. Le banc `tools/banc-melange-versions.mjs` est
  la première mesure du mélange ; à transformer en test de bout en bout (projet `webkit-iphone`) pour les critères.
- WebKit de Playwright sous Windows n'est pas Safari sur iPhone ; il reproduit pourtant le mélange exact du rapport.
  Non vérifié sur un iPhone.

## 5. Correction et mesures (branche, 21-22/12/2026)

Remède retenu par Milan le 21/12/2026 : A + B + C (voir plus haut), décor bloqué traité dans le même récit.

- A : `tools/asset-hashes.mjs` (`moduleHashes`, `withModuleHashes`, lancé par `tools/version.sh`) écrit l'adresse à
  empreinte (`?h=` + 10 chiffres du SHA-1) des 211 modules de `js/` et de `simulator.js` dans la carte d'import, les
  `modulepreload` et le module d'entrée, et `<meta name="esme-version">`. `--resoudre` : conflit de rebase sur ces seules
  lignes résolu et refait (le train le fait seul, `tools/train.mjs`).
- B : `sw.js` (`hashedModule`) : module à empreinte servi depuis le cache `esme-modules-v1` ; sinon téléchargé (essais
  du chargement robuste), SHA-1 comparé à l'adresse ; faux : ni rangé ni servi, nouveaux essais hors du cache du
  navigateur après 1, 3, 6, 10 et 10 s (30 s par chargement), puis 503 ; avec les 3 relances d'index.html (gardées,
  réserve du relecteur) : 132 s. Fenêtre mesurée (`tools/mesure-fenetre-mise-en-ligne.mjs`, tâche « deploy » des 25
  publications GitHub Pages du 16 au 20/12/2026) : 9 à 103 s, médiane 17 s : couverte. Le délai de propagation du CDN
  de GitHub Pages après la tâche n'est pas mesuré (non relu). Ancienne empreinte d'un module retirée du cache
  (`evictOthers`, entrées de la même adresse seulement).
- C : `js/VersionMix.js` : `esme-version` de la page comparée à `js/Version.js` au démarrage ; différentes : anomalie
  `melange-versions` grave (journal, rapport : versions vues), « Une mise à jour est en cours d'installation » puis
  rechargement ; même mélange dans les 5 min : « Fermez puis rouvrez le simulateur pour finir la mise à jour ».
- Décor : `js/Loading.js` (`problemMessage`) : élément sans avancement depuis 45 s et aucun téléchargement de Net.js en
  cours ni en file : « Le chargement de « … » est bloqué dans le jeu (décor : …), sans téléchargement en cours : votre
  connexion n'y est pour rien… », bouton « Recharger » à la place de « Réessayer », événement `lot-bloque` au journal,
  éléments en attente avec sous-étape et avancement dans le rapport (`pendingReport`) ; `js/Scenery.js` : `import()`
  d'EZ-Tree et maisons bornés (source suivante, puis décor sans arbres ou village sans maisons).
- Commentaire d'index.html du démarrage raté (ancien 1022-1024, réserve du relecteur) : il attribuait le mélange au seul
  serveur ; corrigé (le navigateur gardait l'ancien code des modules préchargés ; adresses à empreinte depuis).

Mesures (22/12/2026, `tests/e2e/melange-versions.spec.js` sous le verrou GPU, carte graphique, main = 33d1c3b servi par
`ESME_BANC_RACINE`) :

| Cas | main | branche |
|---|---|---|
| WebKit, rechargement de mise à jour à 1 max-age | `Graphics.js` A, `WorldLoading.js` B, `Version.js` B : rouge | tout B : vert |
| WebKit, à 2,5 max-age (cas du rapport) | même mélange : rouge | tout B : vert |
| WebKit, à 2,5 max-age, préchargements des modules retirés (`ESME_BANC_SANS_PRELOAD=1`) | tout B : vert | — |
| Chromium, à 0,35 max-age | `Graphics.js` A, `WorldLoading.js` A, `Version.js` B : rouge | tout B : vert |
| Chromium, fenêtre de mise en ligne (index.html neuf, modules anciens 17 s) | tout A sous index.html B : rouge | tout B : vert |
| Chromium, filet (mélange forcé) | — | anomalie, rechargement, puis « Fermez puis rouvrez » : vert |

Le rôle de `modulepreload` dans WebKit est donc prouvé par l'essai : mêmes fichiers, seuls les préchargements retirés, plus
de mélange.

Deux démarrages sans mise en ligne (3 passages, un worker ; moyennes, 1er / 2e / 3e démarrage) :

| | modules de `js/` demandés au 3e démarrage | dont à empreinte | temps jusqu'au menu (ms) |
|---|---|---|---|
| WebKit main | 152 | 0 | 10 069 / 9 569 / 9 528 |
| WebKit branche | 1 (`Version.js`, relu par `MainMenu.checkVersion`) | 0 | 10 081 / 9 531 / 9 602 |
| Chromium main | 4 | 0 | 7 417 / 1 117 / 1 048 |
| Chromium branche | 3 | 0 | 7 417 / 1 172 / 1 010 |

Temps inchangé à l'écart entre passages près (jusqu'à 200 ms sur un même cas). index.html : 75 037 → 90 476 octets
(+15,4 ko ; gzip +4,6 ko, brotli +3,6 ko), plus que l'estimation de la section 3 (+12,8 / +3,8 ko) : commentaires,
`esme-version` et bouton « Recharger » compris. Non vérifié sur un vrai iPhone ; test:chargement (réseau simulé, mise en
ligne au milieu) laissé au train.
