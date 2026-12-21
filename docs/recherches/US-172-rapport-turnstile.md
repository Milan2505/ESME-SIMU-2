# US-172 — Rapports qui ne partent pas depuis l'iPhone (Turnstile) : enquête

Enquête du 20/12/2026, chantier `chantier/US-172-rapport-turnstile` (parti de main 9459d4c, version 0.1089). Aucune
modification du jeu ni du relais : lecture du code, des issues du dépôt des rapports (lecture seule), banc Playwright
sans réseau réel, recherche de sources. Niveau sécurité : les critères de la carte US-172 de `docs/backlog.md` sont des
**propositions à relire par Milan** avant tout code.

## 1. Résumé

- **Aucun rapport envoyé par le bouton « Envoyer le rapport » du panneau P n'est jamais parti directement depuis
  l'iPhone** : les 9 rapports `panneau-p` reçus depuis le 15/12 (issues #1 à #8 et le commentaire de #4) sont tous
  arrivés par la file d'attente, de 25 s à 2 jours après l'appui. Le seul envoi direct réussi sur l'iPhone est celui
  de la boîte d'erreur de l'écran de chargement (commentaire de #8, origine `erreur`, jeton et issue en 1,6 s).
- **Différence entre les deux boutons** : celui du panneau P **télécharge d'abord le fichier du rapport**
  (`downloadJson`, `js/sim/Diagnostic.js:421`, lien `<a download>` sur un blob, `js/Diagnostic.js:429-437`) puis
  demande Turnstile dans la même milliseconde (`Diagnostic.js:424`) ; celui de la boîte d'erreur et le renvoi de la file
  n'en téléchargent aucun (`Diagnostic.js:441-455`, `js/ReportRelay.js:202-223`).
- **Cause la plus probable (PLAUSIBLE, source primaire, pas encore vérifiée sur l'iPhone)** : bogue WebKit 220621
  (iOS, ouvert depuis 2021, InRadar) : *les requêtes lancées pendant qu'une demande de téléchargement est en attente
  sont annulées*. Sur iOS, le téléchargement d'un blob ouvre la feuille « Télécharger ? » ; le `<script>` de Turnstile
  demandé à cet instant échoue tout de suite (onerror : « script Turnstile injoignable », relevé **dans la seconde** de
  l'appui, 5 fois sur 5), et quand le script est déjà chargé, c'est le cadre du défi qui ne se charge pas (« pas de
  jeton en 30 s », aucun code d'erreur, 1 fois sur 1).
- L'hypothèse « défi étouffé par la charge du vol » ne tient pas : le 20/12 à 19:00:17-19:00:26, **en vol R44 sur
  Provence**, la file a obtenu deux jetons sur le même iPhone en moins de 4 s chacun (#5 et #6). Au banc, un défi simulé
  dans un cadre d'une autre origine ne ralentit que de 9 % (WebKit) à 19 % (Chromium) entre le menu et le vol.
- L'hypothèse « script bloqué par Safari, un bloqueur ou le réseau » ne tient pas non plus : le même script, sur la
  même page, se charge 15 à 25 s plus tard pour la file (19:25:27 échec, 19:25:4x succès) ; il se charge aussi quand
  Milan ouvre son adresse directement.
- **Doublon #5 / #6** : deux causes cumulées. Côté jeu, chaque appui raté ajoute une entrée à la file (deux appuis à
  9 s d'écart = deux rapports presque identiques). Côté relais, la recherche de l'issue de même signature
  (`GET /issues?labels=sig:…`, `relais/src/relais.js:162-166`) n'a pas vu l'issue #5 créée environ 3 s plus tôt ; avec
  12 s d'écart (#4, 19/12), le regroupement a marché. Lecture GitHub en retard sur l'écriture : PLAUSIBLE, sans source
  trouvée.
- **« type-inconnu »** : le code du relais lit la liste des types dans `js/AnomalyThresholds.js` (`KINDS`,
  `relais/src/rapport.js:11, 23`) ; le Worker déployé a été assemblé avec la liste du 13/12 (commit d84df10), d'avant
  `gel` (15/12) et `cadence-basse` (16/12, commit 98d8431). Ces deux types sont aujourd'hui inconnus du Worker
  déployé ; aucun autre type envoyé par le jeu n'en est absent. Le relais n'a pas été redéployé depuis.
- Aucune limite de temps sur le chargement du script : sans réponse, le bouton reste sur « Envoi du rapport… »
  indéfiniment (60 s relevées au banc) et la file est bloquée tant qu'il attend.

## 2. Chemin d'un rapport (état du code au commit 9459d4c)

### 2.1 Deux voies d'envoi, une seule vers GitHub

| Voie | Déclenchement | Contenu | Destination |
|---|---|---|---|
| Envoi automatique anonyme (`js/ReportSender.js`) | chaque anomalie notée, **seulement si** le réglage « Rapports d'anomalies automatiques » est coché (défaut : non ; proposé une fois à la première alerte), `simulator.js:3937` | une anomalie, sans journal ni image | relais MQTT publics du multijoueur ; **jamais GitHub** |
| Relais des rapports (`js/ReportRelay.js`, Worker `esme-rapports`) | **seulement au bouton** : « Envoyer le rapport » du panneau P (`Diagnostic.js:413-431`) ou de la boîte d'erreur de l'écran de chargement (`Diagnostic.js:435-455`), plus le renvoi de la file | rapport complet sans images | issue (ou commentaire) du dépôt privé `Milan2505/ESME-SIMU-2-rapports` |

Une anomalie grave **ne crée donc aucune issue toute seule** (décision de Milan respectée) ; elle prend un instantané
et, si le réglage est coché (c'est le cas sur l'iPhone de Milan : `anomalyReports: true` dans les rapports), part par
MQTT. Le renvoi de la file ne renvoie que des rapports que le joueur a déjà choisi d'envoyer.

Envoi au relais permis (`relayAllowed`, `ReportRelay.js:27-30`) : sur `milan2505.github.io` seulement ; mode test avec
`?envoiRapport=1` ; jamais dans un navigateur piloté hors du mode test.

### 2.2 Turnstile (`js/Turnstile.js`)

- Script `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` (`ReportRelay.js:14`), **chargé au
  premier envoi seulement** (`Turnstile.js:1-2, 26-44`) : rien au lancement, rien au menu.
- Chargement : une balise `<script async>` ajoutée à `<head>` ; `onerror` → erreur `chargement`, « script Turnstile
  injoignable (réseau ou bloqueur) » (`Turnstile.js:39`) ; `onload` sans `window.turnstile` → « turnstile absent après
  chargement ». **Aucun délai maximal** sur le chargement, **aucune nouvelle tentative** dans le même envoi (la balise
  est retirée, le prochain envoi recommence) ; ni la durée, ni `navigator.onLine`, ni le mode écran d'accueil ne sont
  notés.
- Jeton : un widget par envoi (`render`, `appearance: 'interaction-only'`, `retry: 'auto'`, `retry-interval: 2000`),
  délai de 30 s (`TOKEN_TIMEOUT`, `Turnstile.js:16`) ; échec au 2e code d'erreur du widget (`MAX_WIDGET_ERRORS`), au
  délai (« pas de jeton en 30 s » + codes reçus), à l'expiration ou au `timeout-callback`. La durée jusqu'au jeton
  n'est pas notée.

### 2.3 Envoi et file (`js/ReportRelay.js`, `js/sim/Diagnostic.js`)

- `RelaySender.post` (`ReportRelay.js:162-190`) : hors ligne (`navigator.onLine === false`) → `hors-ligne` sans rien
  demander ; sinon jeton, puis `POST` au relais (délai 20 s).
- États gardés dans la file (`TEMPORARY`, `ReportRelay.js:147`) : `hors-ligne`, `verification`, `trop`,
  `indisponible`. File dans `localStorage` (`esme-rapports-attente`), **3 rapports au plus** (le plus ancien est retiré
  sans rien dire au-delà), 7 jours (`ReportRelay.js:19-21, 133-138`). **Chaque appui raté ajoute une entrée** : aucune
  fusion des rapports d'une même session.
- Renvoi de la file (`flush`, `ReportRelay.js:202-223`) : du plus ancien au plus récent, un jeton neuf chacun, arrêt au
  premier échec passager. Quand : **20 s après le lancement** si la file n'est pas vide (`Diagnostic.js:349`, quelle que
  soit la phase : le 20/12 à 19:00:17 le joueur était déjà en vol), à l'événement `online` (`:348`), 65 s après un
  « trop de rapports » (`:344-347`), juste après un envoi pendant lequel un autre appui a été mis en file (`:395-398`).
  Pas au retour au menu, pas à l'écran de pause. Nombre de tentatives : une par lancement (plus `online`), sans limite
  sur les 7 jours.
- Deuxième appui pendant un envoi en cours (`Diagnostic.js:365-371`) : rapport mis en file, message « Un autre rapport
  est en train de partir. Le vôtre attend son tour et partira tout seul dans quelques secondes. » — faux quand l'envoi
  en cours est bloqué sur le script (banc, § 3.2).

### 2.4 Ce que voit le joueur quand le rapport ne part pas (panneau P)

- Bouton : « Rapport enregistré ✓ », puis « Envoi du rapport… », puis **« Rapport gardé ✓ (partira tout seul) »**
  (`Diagnostic.js:422-427`) ; la coche peut faire croire à un envoi réussi.
- Message en haut de l'écran (alerte, `S.weaponHud.message(text, true)`) et infobulle du bouton (invisible au doigt),
  texte exact relevé au banc : « La vérification anti-robot de Cloudflare n'a pas abouti (script Turnstile injoignable
  (réseau ou bloqueur)). Votre rapport est gardé sur cet appareil et repartira tout seul au prochain lancement du jeu.
  Rien à faire. » (`ReportRelay.js:245`). Au « vous », dit que le rapport est gardé et qu'il partira au prochain
  lancement ; mais il ne dit pas en clair « votre rapport **n'est pas parti** », il contient un détail technique entre
  parenthèses (contraire à la demande de Milan du 15/12 : « sans technique ») et il accuse le réseau ou un bloqueur, ce
  que les faits démentent.
- À côté du bouton : « 1 rapport en attente d'envoi » (`relayPendingText`).
- Au renvoi réussi : « Un rapport qui n'avait pas pu partir plus tôt vient d'être envoyé (n° 7). Rien à faire. »

### 2.5 Relais (`relais/src/relais.js`, `relais/src/rapport.js`)

- Signature `sig:<type>/<appareil>/v<version>` (`rapport.js:200-211`) ; type hors de `TYPES_CONNUS` → `type-inconnu`
  (`rapport.js:173`) : tous les types inconnus d'une version et d'un appareil tombent dans la même issue.
- Regroupement (`relais.js:161-166, 229-241`) : `GET /issues?labels=<sig>&state=all`, puis commentaire ou nouvelle
  issue. Lecture puis écriture sans verrou : limite connue et acceptée le 13/12 (`relais/LISEZMOI.md`, « Envois
  simultanés » : correction possible par un Durable Object « à décider si des doublons apparaissent ») — c'est
  arrivé (#5 / #6), et sans simultanéité : envois **successifs** à 4 s d'écart.

## 3. Relevés

### 3.1 Issues du dépôt des rapports (lecture seule, 20/12/2026)

| Rapport (`date`, heure UTC) | Origine | Journal du jeu à l'envoi | Arrivé | Voie |
|---|---|---|---|---|
| 15/12 20:17:11, 20:22:20, 20:25:09 (v891) | panneau-p | (événement pas encore noté) | #1 20:25:01, #2 20:25:07, #3 20:40:53 | file |
| 17/12 11:47:15, 11:47:33 (v980, vol F-15) | panneau-p | « chargement : script Turnstile injoignable » à 11:47:15 et 11:47:33 | #4 le 19/12 11:02:25, commentaire 11:02:37 (12 s : regroupé) | file |
| 20/12 18:51:26.281, 18:51:35.272 (v1089, vol F-15) | panneau-p | « injoignable » à 18:51:26 et 18:51:35 | #5 19:00:21.8, #6 19:00:26.0 (4 s : **pas** regroupé, même libellé `sig:type-inconnu/telephone-ios/v1089`) | file, **en vol R44** (vol 19:00:15) |
| 20/12 19:00:30.068 (v1089, vol R44) | panneau-p | « verification : pas de jeton en 30 s » à 19:01:00, script déjà chargé par la file à 19:00:17 | #7 19:25:47 | file |
| 20/12 19:25:27.374 (v1095, étape « carte », 5 s après le lancement) | panneau-p | « injoignable » à 19:25:27 | #8 19:25:50.9 | file, **même session**, 23 s plus tard |
| 20/12 19:28:09.115 (v1095, écran de chargement bloqué) | erreur | — | commentaire de #8 à 19:28:10.7 (**1,6 s**) | **direct** |

Lecture : chaque échec « injoignable » est noté dans la seconde de l'appui (durée < 1 s : ce n'est pas un délai
dépassé, c'est une annulation) ; chaque échec suit un téléchargement ; chaque envoi sans téléchargement réussit, au
menu, à l'écran de chargement ou en vol. Le rapport #8 (étape « carte », jeu calme) écarte « seulement sous forte
charge en vol ».

Navigateur : `Version/26.6.3 Mobile/15E148 Safari/604.1`, fenêtre 402×812 pour un écran 402×874, `pleinEcran:
false`. Le rapport ne dit pas si le jeu a été lancé depuis l'écran d'accueil (`isStandalone`, `js/Device.js:17-19`,
n'est pas joint) : piste « mode écran d'accueil » ni confirmée ni écartée par les données, mais inutile pour expliquer
le tableau (le même lancement réussit sans téléchargement et échoue avec).

### 3.2 Banc (`tools/turnstile-mesure.spec.js`, `playwright.turnstile.config.js`)

Sans réseau réel : script Turnstile et relais simulés par `page.route` (relais : 202, issue n° 7) ; défi simulé dans un
cadre d'une autre origine (`https://challenges.cloudflare.com/banc/…`, servi par la route) : 200 tranches de 5 ms de
calcul sur le fil du cadre, enchaînées par `setTimeout(0)`, puis le jeton par `postMessage` (quantité de calcul du vrai
Turnstile inconnue : non relu ; seul compte le rapport menu / vol). Clé de test officielle (`siteKeyFor` en mode
test). Verrou GPU pris par le `globalSetup` de la configuration de base, un navigateur à la fois
(`--workers=1`), projets `chromium` et `webkit-iphone` (profil iPhone 13). Lancé le 20/12/2026 de 20:19 à 20:27,
6 tests verts en 7,6 min ; relevés dans `mesures/turnstile/` (ignoré par git).

| Cas | Chromium | WebKit (profil iPhone) |
|---|---|---|
| Script coupé (`route.abort('failed')`) au menu : durée jusqu'au message | 82 ms | 167 ms |
| … message, journal, file | « Rapport gardé ✓ (partira tout seul) », message du § 2.4, journal « rapport-verification : chargement : script Turnstile injoignable (réseau ou bloqueur) », 1 rapport en file | identique |
| … deuxième appui | 2 rapports en file, 2 lignes au journal | identique |
| … lancement suivant (script joignable) | menu 1,5 s après le rechargement, renvoi 21,8 s après le menu, **2 rapports reçus** par le relais (les deux entrées de la file : c'est le doublon #5 / #6) | menu 9,7 s, renvoi 18,8 s après, 2 reçus |
| Script sans réponse, 60 s | bouton toujours « Envoi du rapport… », rien au journal, file vide | identique |
| … deuxième appui pendant l'attente | « en-file » : « partira tout seul dans quelques secondes » ; renvoi de la file impossible (`flushRelay` rend 0 : envoi en cours) | identique |
| … script enfin servi | les deux rapports partent, 4,9 s après | 13,1 s après |
| Défi simulé au menu : durée jusqu'au jeton (3 essais) | 2 036, 2 002, 2 003 ms (60 i/s) | 5 968, 5 928, 5 881 ms (46-49 i/s) |
| Défi simulé en vol C172 Campagne | 2 423, 2 359, 2 376 ms (60 i/s) : +19 % | 6 471, 6 483, 6 422 ms (**5 i/s**) : +9 % |

Ce que le banc ne reproduit pas : la feuille « Télécharger ? » d'iOS. Playwright accepte les téléchargements sans
demande ; au banc, l'appui du panneau P (téléchargement compris) obtient chaque fois son jeton, en Chromium comme en
WebKit (WebKit de Playwright sous Windows, pas Safari iOS). La cause retenue ne peut donc être confirmée que sur
l'iPhone (protocole proposé dans les critères). La clé de test officielle de Turnstile n'a pas été employée « pour de
vrai » : elle demande le vrai script de `challenges.cloudflare.com` (réseau réel exclu de cette enquête).

Profil « lancé depuis l'écran d'accueil » : Playwright n'émule ni `display-mode: standalone` ni le conteneur d'appli
web d'iOS ; seul `navigator.standalone` peut être forcé par un script d'initialisation (ce qui ne change pas le
comportement réseau de WebKit). Un test e2e de ce cas ne prouverait rien sur l'iPhone.

## 4. Sources

1. WebKit Bugzilla 220621, « iOS: requests started during pending download are cancelled or fail due to "access
   control checks" error », ouvert le 14/01/2021 (Safari 14, iOS 14), statut NEW, InRadar (rdar://73446249), dernière
   modification 27/09/2021 — https://bugs.webkit.org/show_bug.cgi?id=220621 (lu le 20/12/2026). Constat : `fetch`
   rejeté « TypeError: cancelled » pendant que la demande de téléchargement est en attente ; avec un court délai,
   « access control checks » ; un délai de 2 500 ms au lieu de 10 ms fait réussir les requêtes ; contournement par
   l'événement `focus` cassé par iOS 15. Reproduit sur iOS 13 et 14.4 bêta par un autre participant (commentaire 5, 29/01/2021).
   Pas de trace de correction ; comportement actuel sur iOS 26 : **non relu** (à vérifier sur l'iPhone).
2. Cloudflare, « Client-side rendering » (Turnstile), mis à jour le 16/11/2026 —
   https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/ : rendu explicite
   (`?render=explicit`, `turnstile.render()`), « Cloudflare recommends that you execute the Turnstile script as early
   upon the visitor's page entry as possible », `<link rel="preconnect">` facultatif, api.js à charger depuis l'adresse
   exacte : le mettre en cache ou le relayer « will cause Turnstile to fail when future updates are released » (un
   paramètre anti-cache ajouté à l'adresse s'écarte de cette consigne : à éviter).
3. Cloudflare, « Widget configurations », mis à jour le 28/06/2026 —
   https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/ : `retry`
   (`auto` par défaut), `retry-interval` (8 000 ms par défaut), `refresh-expired`, `refresh-timeout` (mode Managed),
   `execution: 'execute'` (défi lancé plus tard par `turnstile.execute()`), `appearance: 'interaction-only'`, jeton à
   usage unique valable 300 s.
4. Cloudflare, « Error codes » (Turnstile), mis à jour le 25/09/2026 —
   https://developers.cloudflare.com/turnstile/troubleshooting/client-side-errors/error-codes/ : 110600 (défi hors
   délai, à réessayer), 110620 (interaction hors délai), 200500 (cadre du défi pas chargé, à réessayer ; vérifier que
   challenges.cloudflare.com n'est pas bloqué), 200100 (horloge ou cache, pas à réessayer), 300xxx / 600xxx (échec du
   défi, à réessayer) ; extensions de blocage citées comme cause possible. Rien sur Safari, Private Relay, ni sur un
   délai de chargement du script.
5. Cloudflare, « Challenges : troubleshooting », mis à jour le 05/05/2026 —
   https://developers.cloudflare.com/cloudflare-challenges/troubleshooting/ : extensions (bloqueurs, outils de vie
   privée) ; rien sur Safari ni Private Relay.
6. Safari 26 / iOS 26, « Advanced Tracking and Fingerprinting Protection » étendue à toute la navigation par défaut
   (scripts de pistage connus privés de certaines API) : sources secondaires seulement —
   https://9to5mac.com/2025/07/29/with-ios-26-safari-will-counter-one-of-the-webs-most-invasive-tracking-methods/
   (29/07/2025), https://www.macrumors.com/guide/ios-26-safari-features/ ; billet WebKit d'origine non trouvé (non
   relu). Une protection de ce type agirait à chaque chargement, pas une fois sur deux dans la même page : écartée par
   les relevés du § 3.1.
7. iCloud Private Relay et Cloudflare : rapports d'utilisateurs seulement (WebKit 273374, « dynadot.com: Can't log in
   due to CloudFlare captcha not working », 28/04/2024, NEW, macOS, navigation privée —
   https://bugs.webkit.org/show_bug.cgi?id=273374 ; WebKit 279895 et fil Apple Community 256191439 vus en résultat de recherche seulement, non lus). Aucune
   déclaration d'Apple ou de Cloudflare. Milan est sans VPN ; même argument qu'au point 6.
8. GitHub REST, « List repository issues » — https://docs.github.com/en/rest/issues/issues : filtre `labels`, tri
   `created`. Aucune garantie de lecture immédiate après écriture trouvée, ni dans un sens ni dans l'autre (non relu) ;
   le retard observé (#5 / #6) est une mesure, pas une source.

## 5. Évaluation des pistes

| Piste | Effet attendu sur les relevés | Avis |
|---|---|---|
| **Pas de téléchargement avant le jeton** : envoyer d'abord (jeton + POST), télécharger le fichier ensuite ; ou, sur iOS, fichier sur un bouton séparé | supprime la cause commune des 6 échecs relevés (hypothèse à vérifier sur l'iPhone) | **prioritaire** ; seul moyen connu d'éviter le bogue 220621 sans délai arbitraire |
| Précharger Turnstile au menu | supprime « injoignable » à l'appui, **pas** « pas de jeton en 30 s » (le 19:00:30, script déjà chargé, échec quand même) | utile en complément ; **question de vie privée** : chaque joueur contacterait Cloudflare au menu, même sans jamais envoyer de rapport (aujourd'hui : seulement ceux qui envoient). À décider par Milan ; variante : précharger à l'ouverture du panneau P ou à la première alerte |
| 2-3 nouveaux essais espacés du script | aurait sans doute rattrapé les échecs (requêtes réussies après 2,5 s selon le bogue 220621) | complément peu coûteux ; sans paramètre anti-cache (source 2) |
| Délai maximal du chargement du script | aucun échec relevé n'est un délai (tous < 1 s) ; corrige le bouton bloqué et la file bloquée du banc | à faire (valeur non relue, proposée : 15 s) |
| Détail de l'erreur au journal | aurait tranché tout de suite (durée < 1 s, téléchargement en cours, écran d'accueil) | à faire |
| Jeton au calme (rendu en pause pendant l'attente) | aucun effet attendu : la charge n'est pas la cause (#5/#6 en vol, banc +9 %) | **pas retenu** |
| File renvoyée au menu ou au lancement, jamais en vol | aujourd'hui le renvoi part 20 s après le lancement, même en vol ; il a marché en vol | à faire pour la règle « jamais en vol » ; ajoute le passage au menu |
| Un seul rapport par session dans la file | supprime le doublon côté jeu (#5 / #6) | à faire |
| Relais : regroupement sûr | supprime le doublon même entre deux joueurs proches | à décider (Durable Object, déjà envisagé le 13/12) ; action de Milan pour le déploiement |
| Relais redéployé avec les types à jour | `cadence-basse` et `gel` reconnus | action de Milan (`npx wrangler deploy`, secrets inchangés) ; garde-fou proposé pour ne plus l'oublier |

## 6. Tableau Cloudflare (relevé par Milan, relayé le 21/12/2026, heures UTC)

### 6.1 Relevés

| Heure (UTC) | Worker `esme-rapports` | Turnstile (défis émis / résolus / siteverify) | Rapports du dépôt (§ 3.1) |
|---|---|---|---|
| 19/12 11 h | 2 requêtes, réussies | — | #4 (11:02:25) et son commentaire (11:02:37) : 2 |
| 20/12 18 h | 0 | 0 / 0 / 0 (script jamais chargé) | appuis de 18:51:26 et 18:51:35 : « injoignable » |
| 20/12 19 h | 4 requêtes, réussies | 5 / 5 / 5, dont l'échec « pas de jeton en 30 s » de 19:01 résolu plus tard | #5, #6, #7, #8 et le commentaire de #8 : 5 |
| 20/12 20 h | 0 | 1 / 1 / **0** | aucun (vol 20:04-20:10) |

Aucun échec côté serveur : toutes les requêtes reçues par le Worker ont réussi. Tous les rapports perdus ou retardés
l'ont été **dans le jeu, avant le relais**.

Écarts d'une unité, non expliqués (tableau non relu, sans accès au détail) : à 19 h, 4 requêtes du Worker pour 5
siteverify (chaque siteverify est fait par le Worker, donc 5 requêtes au moins) et 5 rapports créés dans GitHub ; les
rapports montrent 6 widgets rendus à 19 h (#5 et #6 par la file, l'appui de 19:00:30, #7 et #8 par la file, la boîte
d'erreur) pour 5 défis comptés. Le compte du tableau sert d'ordre de grandeur, pas de preuve à l'unité.

### 6.2 18 h : script jamais chargé

0 défi émis à l'heure des deux échecs « injoignable » (18:51:26, 18:51:35) : la demande du script n'a jamais atteint
Cloudflare, ou n'y a pas été servie jusqu'au bout. C'est ce qu'annonce le bogue WebKit 220621 (requête annulée par iOS
pendant la demande de téléchargement, § 1) ; ce n'est pas un refus de Cloudflare (il aurait compté la demande). Confirme
la cause retenue au § 1 sans la prouver (le tableau ne compte pas les demandes du script).

### 6.3 20 h : défi résolu, rapport jamais envoyé — cause dans le code

Code publié à cette heure (v1095, identique à `main` pour `js/Turnstile.js`, `js/ReportRelay.js`, `js/sim/Diagnostic.js`) :

1. Appui sur « Envoyer le rapport » en vol : le fichier est téléchargé d'abord (feuille « Télécharger ? » d'iOS), puis
   le jeton est demandé (`Diagnostic.js` de main, l. 421-424).
2. Le widget n'a pas de jeton en 30 s (`TOKEN_TIMEOUT`) : `finish()` rejette, **retire le widget** et passe `done` à
   vrai (`Turnstile.js` de main, `finish`) ; le rapport est mis en file (`verification`), message « repartira tout
   seul au prochain lancement ».
3. Le défi se résout ensuite (Cloudflare : 1 défi résolu à 20 h ; même schéma qu'à 19:01, où le tableau montre le défi
   de l'échec « pas de jeton en 30 s » résolu plus tard). Le `callback` du widget appelle `finish(null, jeton)` :
   `done` est vrai, **le jeton est jeté**. Aucun POST, donc 0 siteverify et 0 requête au Worker.
4. La file de main n'est renvoyée que 20 s après le **lancement** de la page (et à l'événement `online`) : ni au
   retour au menu, ni plus tard dans la même session. Sans nouveau lancement du jeu sur l'iPhone depuis 20:10, le
   rapport y attend encore (7 jours au plus).

Le défi lent s'explique par la même cause qu'au § 1 : les requêtes du cadre du défi sont gênées tant que la feuille de
téléchargement d'iOS est ouverte, et le défi reprend quand le joueur la ferme, après le délai de 30 s. La charge du vol
seule n'explique pas un défi de plus de 30 s (§ 3.2 : +9 % en WebKit à 5 i/s ; #5 et #6 en vol R44 en moins de 4 s).

Pistes écartées par les chiffres : **jeton expiré** (300 s) : le POST aurait atteint le Worker (siteverify aurait
répondu `timeout-or-duplicate`) ; **page fermée entre le jeton et le POST** : le POST part dans la même tâche que le
`callback`. Piste non exclue : **POST annulé par iOS** avec le jeton en main (feuille encore ouverte au moment du
jeton) : même relevé (0 siteverify) ; le code de main la confondait sans trace avec « hors ligne » (`catch` du `fetch`).

À vérifier sur l'iPhone de Milan (sans rien envoyer) : panneau P, « 1 rapport en attente d'envoi » s'il n'a pas relancé
le jeu depuis ; dans le journal de la session de 20:04, un événement `rapport-verification` « pas de jeton en 30 s »
confirme le point 2 (absent : POST annulé, piste non exclue).

### 6.4 Corrections (chantier `chantier/US-172-rapport-turnstile`)

- Envoyer d'abord (jeton, POST), fichier ensuite ou sur « Enregistrer le fichier » (iOS) : plus de feuille de
  téléchargement pendant le défi (décision de Milan du 21/12/2026).
- **Jeton tardif gardé** : `Turnstile.js` `token({ onLate })` garde le widget `LATE_TOKEN_MS` (120 s, non relu) après le
  délai de 30 s ; un jeton reçu entre-temps fait partir tout de suite le rapport de cet appui gardé dans la file
  (`RelaySender.send` / `sendLate` : une fois, rien si le renvoi de la file est en cours, retiré de la file au succès ;
  bouton du panneau P mis à jour, message « Un rapport qui n'avait pas pu partir plus tôt vient d'être envoyé (n° N) »).
  Le délai de 30 s reste celui du message au joueur (le bouton ne reste pas plus longtemps sur « Envoi du rapport… »).
- File renvoyée à **chaque arrivée au menu principal** (lancement compris), plus seulement 20 s après le lancement.
- POST sans réponse avec un jeton en main : événement `rapport-post` au journal (nom de l'erreur, durée, étape,
  téléchargement en cours ou non), au lieu d'un « hors ligne » muet.
- Tests : `tests/rapport-envoi.test.js` « rejeu du 20/12 20 h » (vrai `Turnstile.js`, navigateur factice, vrai
  `RelaySender` : rouge sans la correction, 0 POST ; vert, 1 POST avec le jeton tardif), fenêtre passée, erreur du widget,
  renvoi en cours, relais en panne, POST annulé ; `tests/e2e/rapport-relais.spec.js` « défi résolu après le délai de
  30 s » (Chromium et profil iPhone, défi simulé à 34 s).

### 6.5 Journaux du relais (proposés, pas déployés)

Le Worker n'écrivait que ses erreurs GitHub (`console.error`) : rien ne permettait de dire s'il avait reçu une requête,
ni ce que siteverify avait répondu. Proposé (code dans `relais/src/relais.js` `ligneJournal`, `relais/src/index.js`,
test dans `tests/relais-rapports.test.js`) : **une ligne JSON par requête** (`console.log`, gardée par Workers Logs :
`observability` déjà activée dans `wrangler.jsonc`, journaux d'invocation coupés, donc sans les en-têtes) :

```
{"evt":"esme-rapports","methode":"POST","statut":202,"ms":812,"issue":9,"regroupe":false,"sig":"sig:gel/telephone-ios/v1100",
 "origine":"panneau-p","essai":2,"jetonMs":41250,"echecs":["sans-jeton"],"memoire":false}
{"evt":"esme-rapports","methode":"POST","statut":403,"ms":95,"erreur":"jeton-refuse","turnstile":["timeout-or-duplicate"]}
{"evt":"esme-rapports","methode":"OPTIONS","statut":204,"ms":0}
```

Ni adresse IP, ni jeton, ni en-tête, ni pays, ni navigateur, ni texte libre du rapport (un texte venu du jeu qui n'a
pas la forme d'un code, `[a-z0-9-]`, devient « autre ») ; la signature (type, classe d'appareil, version) et le numéro
d'issue sont déjà dans le dépôt privé. Avec ces lignes, le cas de 20 h se lit directement : aucune ligne = rien reçu ;
`jeton-refuse` + `timeout-or-duplicate` = jeton expiré ; ligne `OPTIONS` seule = POST annulé après la préparation CORS.
Prend effet au prochain déploiement du relais par Milan (carte US-172).
