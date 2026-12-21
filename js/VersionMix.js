// Mélange de versions (US-173, 21/12/2026) : filet, au démarrage, pour le cas qui passerait malgré les adresses à empreinte
// des modules (index.html, tools/asset-hashes.mjs) et leur vérification par le service worker (sw.js). La version de la
// page (<meta name="esme-version">, écrite dans index.html par tools/version.sh) est comparée à celle du code exécuté
// (js/Version.js, importé par les modules). Différentes : anomalie « melange-versions » (journal, rapport : versions
// vues), message au joueur et rechargement propre ; si le rechargement retombe sur le même mélange (copies gardées par le
// navigateur ou le serveur), « Fermez puis rouvrez le simulateur ». Avant : erreur JavaScript quelconque
// (`S.graphics.hud?.warm is not a function`, iPhone v1095), ou jeu qui marche à moitié.
// Pur sauf showVersionMix (DOM) : tests/version-mix.test.js.

export const MIX_KEY = 'esme-melange-versions';
export const MIX_RETRY_MS = 5 * 60_000;   // même mélange revu moins de 5 min après le rechargement : on ne recharge plus (choix, non relu)
export const MIX_RELOAD_DELAY = 2500;     // ms : message lu avant le rechargement (choix, non relu)

// Version écrite dans la page (null : page sans version, ou d'avant US-173)
export function pageVersion(doc) {
    const content = doc?.querySelector?.('meta[name="esme-version"]')?.getAttribute('content');
    const n = Number(content);
    return content && Number.isFinite(n) && n > 0 ? n : null;
}

// Jugement : { mix, reload, versions } ; storage (sessionStorage) garde le dernier mélange vu, pour ne pas recharger en boucle
export function judgeVersionMix({ page, code, storage = null, now = Date.now() }) {
    const versions = { page, code };
    if (page === null || page === code) {
        try { storage?.removeItem(MIX_KEY); } catch { /* stockage indisponible */ }
        return { mix: false, reload: false, versions };
    }
    let seen = null;
    try { seen = JSON.parse(storage?.getItem(MIX_KEY) ?? 'null'); } catch { seen = null; }
    const again = seen?.page === page && seen?.code === code && now - seen.le < MIX_RETRY_MS;
    if (again) return { mix: true, reload: false, versions: { ...versions, deja: true } };
    let stored = false;
    try {
        storage?.setItem(MIX_KEY, JSON.stringify({ page, code, le: now }));
        stored = Boolean(storage);
    } catch { /* stockage indisponible : pas de garde-fou contre la boucle, pas de rechargement */ }
    return { mix: true, reload: stored, versions };
}

// Texte montré au joueur
export function mixMessage(judgement) {
    return judgement.reload
        ? { titre: 'Une mise à jour est en cours d\'installation', texte: 'Le simulateur va se recharger dans quelques secondes.' }
        : { titre: 'Fermez puis rouvrez le simulateur pour finir la mise à jour',
            texte: 'Une partie du simulateur est encore dans l\'ancienne version. Fermez l\'onglet ou l\'application, puis rouvrez le simulateur.' };
}

// Boîte du message (au-dessus de tout, comme celle du démarrage raté d'index.html) ; « Continuer quand même » la ferme
export function showVersionMix(doc, judgement) {
    const { titre, texte } = mixMessage(judgement);
    const box = doc.createElement('div');
    box.id = 'melange-versions';
    box.dataset.recharge = judgement.reload ? '1' : '0';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;background:#0f1218;color:#e8edf2;font:16px DejaVu Sans Mono,monospace';
    const title = doc.createElement('strong');
    title.style.fontSize = '22px';
    title.textContent = titre;
    const text = doc.createElement('span');
    text.style.maxWidth = '640px';
    text.textContent = texte;
    const detail = doc.createElement('small');
    detail.style.opacity = '.6';
    detail.textContent = `Version de la page 0.${judgement.versions.page}, du code 0.${judgement.versions.code}`;
    box.append(title, text, detail);
    if (!judgement.reload) {
        const button = doc.createElement('button');
        button.textContent = 'Continuer quand même';
        button.style.cssText = 'padding:10px 22px;font:bold 15px DejaVu Sans Mono,monospace;cursor:pointer';
        button.addEventListener('click', () => box.remove());
        box.append(button);
    }
    doc.body.appendChild(box);
    return box;
}
