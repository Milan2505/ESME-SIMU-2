// Fil de calcul des instantanés d'anomalie grave (US-155, Diagnostic.js instantSnapshot) : encodage en PNG hors du fil
// principal. Constat du 19/12/2026 : l'instantané pris d'un bloc dans l'image (toDataURL de l'image du jeu en pleine
// taille, cibles des nuages relues, converties point par point et encodées) figeait l'image (voir
// tests/e2e/instantane-ipad.spec.js). Ici : image du jeu (ImageBitmap copiée dans l'image, transférée) et cibles des
// nuages (pixels bruts relus de façon asynchrone, transférés) -> adresses data: en PNG, comme avant.
// Créé une seule fois, au chargement de la page, et essayé tout de suite (SnapshotChannel.js : relecture du 19/12/2026,
// créé à chaque anomalie, il ne se chargeait pas hors ligne et l'instantané était perdu).
// Messages : { id, kind: 'essai' } (contexte 2D d'OffscreenCanvas et PNG) ; { id, kind: 'image', bitmap } -> chaîne ;
// { id, kind: 'cible', w, h, half, raw } -> { size, color, alpha } ; réponse { id, ok, result | error, back } ; back : en
// cas d'erreur, données reçues rendues (transférées) pour que le fil principal refasse le travail (repli).
import { targetRows } from './SnapshotPixels.js';

const dataUrl = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

async function png(width, height, draw) {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('contexte 2D refusé dans OffscreenCanvas');
    draw(ctx);
    return dataUrl(await canvas.convertToBlob({ type: 'image/png' }));
}

self.onmessage = async ({ data }) => {
    const { id, kind } = data;
    try {
        let result;
        if (kind === 'essai') {
            result = (await png(1, 1, (ctx) => ctx.fillRect(0, 0, 1, 1))).length;
        } else if (kind === 'image') {
            const bitmap = data.bitmap;
            result = await png(bitmap.width, bitmap.height, (ctx) => ctx.drawImage(bitmap, 0, 0));
            bitmap.close();
        } else {
            const { w, h, half, raw } = data;
            const color = new ImageData(w, h), alpha = new ImageData(w, h);
            targetRows(raw, w, h, half, color.data, alpha.data);
            result = { size: [w, h], color: await png(w, h, (ctx) => ctx.putImageData(color, 0, 0)), alpha: await png(w, h, (ctx) => ctx.putImageData(alpha, 0, 0)) };
        }
        self.postMessage({ id, ok: true, result });
    } catch (error) {
        const message = String(error?.message ?? error);
        // (données rendues : image ou pixels, pour le repli sur le fil principal)
        const back = kind === 'image' ? { bitmap: data.bitmap } : kind === 'cible' ? { raw: data.raw } : null;
        const transfer = kind === 'image' ? [data.bitmap] : kind === 'cible' ? [data.raw.buffer] : [];
        try {
            self.postMessage({ id, ok: false, error: message, back }, transfer);
        } catch {
            self.postMessage({ id, ok: false, error: message, back: null });
        }
    }
};
