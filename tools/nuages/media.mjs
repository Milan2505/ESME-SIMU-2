// Fichiers d'images du banc des nuages (chantier « nuages zéro défaut », lot banc), écrits par Node sans dépendance :
//  - png : image fixe (gris, RVB ou RVBA), relevés de synthèse (--simulation) et image de la sonde donnée en points bruts ;
//  - gifGris : image animée en 256 gris, SANS PERTE (le grain et le scintillement restent ceux du relevé) ; repli des
//    séquences quand l'encodeur vidéo du navigateur manque, et séquences du mode --simulation ;
//  - webm : conteneur WebM (Matroska) autour d'images VP9 déjà encodées (WebCodecs, dans une page) : quelques centaines de
//    Ko pour une séquence de 3,5 s là où le GIF sans perte en prendrait plusieurs Mo (budget de 45 Mo par série).
// Lu par Chromium : node tools/nuages/rapport.mjs --verifier ouvre la page index.html et vérifie images et séquences.
import { deflateSync } from 'node:zlib';

// Qualité des JPEG des séries (voir versJpeg ; réglée pour le budget de 45 Mo par série, docs/nuages-zero-defaut.md §3.8)
export const QUALITE_JPEG = 0.75;

// --- Octets ------------------------------------------------------------------------------------------------------------

// Tampon qui grandit (les GIF et WebM s'écrivent octet par octet)
class Octets {
    constructor(taille = 1 << 16) { this.b = new Uint8Array(taille); this.n = 0; }
    place(k) {
        if (this.n + k <= this.b.length) return;
        let t = this.b.length * 2;
        while (t < this.n + k) t *= 2;
        const nb = new Uint8Array(t);
        nb.set(this.b.subarray(0, this.n));
        this.b = nb;
    }
    u8(v) { this.place(1); this.b[this.n++] = v & 255; }
    u16le(v) { this.u8(v); this.u8(v >>> 8); }
    tout(a) { this.place(a.length); this.b.set(a, this.n); this.n += a.length; }
    fin() { return Buffer.from(this.b.buffer, this.b.byteOffset, this.n); }
}

// --- PNG ---------------------------------------------------------------------------------------------------------------

const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
})();
function crc32(a) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < a.length; i++) c = CRC[(c ^ a[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}
function morceau(type, donnees) {
    const t = Buffer.from(type, 'ascii'), l = Buffer.alloc(4), c = Buffer.alloc(4);
    l.writeUInt32BE(donnees.length);
    c.writeUInt32BE(crc32(Buffer.concat([t, donnees])));
    return Buffer.concat([l, t, donnees, c]);
}

// Image PNG : donnees de largeur × hauteur × canaux octets (1 gris, 3 RVB, 4 RVBA), lignes de haut en bas
export function png(largeur, hauteur, donnees, canaux = 1) {
    const type = { 1: 0, 3: 2, 4: 6 }[canaux];
    if (type === undefined) throw new Error(`png : ${canaux} canaux`);
    const ligne = largeur * canaux, brut = Buffer.alloc((ligne + 1) * hauteur);
    for (let y = 0; y < hauteur; y++) {
        brut[y * (ligne + 1)] = 0;
        brut.set(donnees.subarray(y * ligne, (y + 1) * ligne), y * (ligne + 1) + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(largeur, 0);
    ihdr.writeUInt32BE(hauteur, 4);
    ihdr.set([8, type, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), morceau('IHDR', ihdr),
        morceau('IDAT', deflateSync(brut, { level: 9 })), morceau('IEND', Buffer.alloc(0))]);
}

// --- GIF animé en gris -------------------------------------------------------------------------------------------------

// Compression LZW du GIF (codes de 9 à 12 bits, table vidée quand elle est pleine) ; même découpage que les encodeurs
// courants (omggif) : la largeur des codes grandit juste avant la première entrée qui ne tiendrait plus
const TABLE = new Int16Array(1 << 20);
function lzw(indices, sortie) {
    const MIN = 8, CLEAR = 1 << MIN, EOI = CLEAR + 1;
    let taille = MIN + 1, suivant = EOI + 1, cur = 0, nbits = 0;
    const blocs = new Octets(indices.length);
    const ecrire = (code) => {
        cur |= code << nbits;
        nbits += taille;
        while (nbits >= 8) { blocs.u8(cur & 255); cur >>>= 8; nbits -= 8; }
    };
    TABLE.fill(0);
    ecrire(CLEAR);
    let prefixe = indices[0];
    for (let i = 1; i < indices.length; i++) {
        const k = indices[i], cle = (prefixe << 8) | k, code = TABLE[cle];
        if (code) { prefixe = code; continue; }
        ecrire(prefixe);
        if (suivant === 4096) {
            ecrire(CLEAR);
            TABLE.fill(0);
            taille = MIN + 1;
            suivant = EOI + 1;
        } else {
            if (suivant >= (1 << taille)) taille++;
            TABLE[cle] = suivant++;
        }
        prefixe = k;
    }
    ecrire(prefixe);
    ecrire(EOI);
    if (nbits > 0) blocs.u8(cur & 255);
    const b = blocs.fin();
    sortie.u8(MIN);
    for (let i = 0; i < b.length; i += 255) {
        const n = Math.min(255, b.length - i);
        sortie.u8(n);
        sortie.tout(b.subarray(i, i + n));
    }
    sortie.u8(0);
}

// GIF animé en boucle : images = [Uint8Array de largeur × hauteur gris] ; cadence en images par seconde (délai du GIF
// arrondi au centième de seconde, 2 au moins : les navigateurs ralentissent les délais plus courts)
export function gifGris(largeur, hauteur, images, cadence) {
    const o = new Octets();
    o.tout(Buffer.from('GIF89a', 'ascii'));
    o.u16le(largeur); o.u16le(hauteur);
    o.u8(0xF7); o.u8(0); o.u8(0);
    for (let v = 0; v < 256; v++) { o.u8(v); o.u8(v); o.u8(v); }
    o.tout(Buffer.from([0x21, 0xFF, 0x0B, ...Buffer.from('NETSCAPE2.0', 'ascii'), 0x03, 0x01, 0x00, 0x00, 0x00]));
    const delai = Math.max(2, Math.round(100 / cadence));
    for (const image of images) {
        o.tout(Buffer.from([0x21, 0xF9, 0x04, 0x04]));
        o.u16le(delai);
        o.u8(0); o.u8(0);
        o.u8(0x2C); o.u16le(0); o.u16le(0); o.u16le(largeur); o.u16le(hauteur); o.u8(0);
        lzw(image, o);
    }
    o.u8(0x3B);
    return o.fin();
}

// --- WebM --------------------------------------------------------------------------------------------------------------

// Élément EBML : identifiant (marqueur compris, tel qu'écrit dans la norme), taille en entier variable, contenu
function id(v) {
    const o = [];
    while (v > 0) { o.unshift(v & 255); v = Math.floor(v / 256); }
    return o;
}
function taille(n) {
    let w = 1;
    while (n >= 2 ** (7 * w) - 1) w++;
    const o = [];
    let v = n;
    for (let i = 0; i < w; i++) { o.unshift(v % 256); v = Math.floor(v / 256); }
    o[0] |= 1 << (8 - w);
    return o;
}
function el(ident, contenu) {
    const c = Buffer.isBuffer(contenu) ? contenu : Buffer.concat(contenu.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x))));
    return Buffer.concat([Buffer.from(id(ident)), Buffer.from(taille(c.length)), c]);
}
function uint(ident, v) {
    const o = [];
    do { o.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0);
    return el(ident, Buffer.from(o));
}
const chaine = (ident, s) => el(ident, Buffer.from(s, 'utf8'));
function flottant(ident, v) { const b = Buffer.alloc(8); b.writeDoubleBE(v); return el(ident, b); }

// images = [{ temps (ms depuis le début), cle (image clé), donnees (Uint8Array) }] ; duree en ms
export function webm({ largeur, hauteur, codec = 'V_VP9', images, duree }) {
    const entete = el(0x1A45DFA3, [uint(0x4286, 1), uint(0x42F7, 1), uint(0x42F2, 4), uint(0x42F3, 8), chaine(0x4282, 'webm'), uint(0x4287, 4), uint(0x4285, 2)]);
    const info = el(0x1549A966, [uint(0x2AD7B1, 1_000_000), flottant(0x4489, duree), chaine(0x4D80, 'banc des nuages ESME'), chaine(0x5741, 'banc des nuages ESME')]);
    const piste = el(0x1654AE6B, [el(0xAE, [uint(0xD7, 1), uint(0x73C5, 1), uint(0x83, 1), uint(0x9C, 0), chaine(0x86, codec),
        el(0xE0, [uint(0xB0, largeur), uint(0xBA, hauteur)])])]);
    // Grappes de 30 s au plus (temps relatif de chaque bloc sur 16 bits signés, en ms)
    const grappes = [];
    let debut = null, blocs = [];
    const ferme = () => { if (blocs.length) grappes.push(el(0x1F43B675, [uint(0xE7, debut), ...blocs])); blocs = []; };
    for (const im of images) {
        const t = Math.round(im.temps);
        if (debut === null || t - debut > 30_000) { ferme(); debut = t; }
        const tete = Buffer.alloc(4);
        tete[0] = 0x81;
        tete.writeInt16BE(t - debut, 1);
        tete[3] = im.cle ? 0x80 : 0;
        blocs.push(el(0xA3, Buffer.concat([tete, Buffer.from(im.donnees)])));
    }
    ferme();
    return Buffer.concat([entete, el(0x18538067, [info, piste, ...grappes])]);
}

// --- Encodage dans une page (WebCodecs, OffscreenCanvas) ---------------------------------------------------------------

// Séquence VP9 : images en points gris (1 octet) ou RVBA (4 octets) de largeur × hauteur ; octets visés -> débit. Les
// images partent en RVBA : l'encodeur fait lui-même la conversion en YUV (plage limitée), le lecteur la défait.
// -> { donnees: Buffer (WebM), codec } ; lève une erreur si WebCodecs manque ou refuse la configuration
export async function encoderSequence(page, { largeur, hauteur, images, cadence, octetsVises }) {
    // (envoyées telles quelles, 1 ou 4 octets par point : la page les passe en RVBA image par image)
    const n = largeur * hauteur, canaux = images[0].length / n;
    if (canaux !== 1 && canaux !== 4) throw new Error(`séquence : ${canaux} octets par point`);
    const tout = Buffer.concat(images.map((im) => Buffer.from(im.buffer, im.byteOffset, im.byteLength)));
    const duree = images.length / cadence;
    let debit = Math.max(50_000, Math.round(octetsVises * 8 / duree * 0.9)), essai = null;
    // (débit constant de VP9 approché sur une séquence si courte : réencodée plus bas si elle dépasse de 25 %)
    for (let k = 0; k < 3; k++) {
        essai = await page.evaluate(async ({ b64, largeur, hauteur, nb, cadence, debit, canaux }) => {
            const brut = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            const n = largeur * hauteur, rvba = new Uint8Array(n * 4);
            const morceaux = [];
            let erreur = null;
            const codecs = ['vp09.00.10.08', 'vp8'];
            let codec = null;
            for (const c of codecs) {
                const r = await VideoEncoder.isConfigSupported({ codec: c, width: largeur, height: hauteur, bitrate: debit, framerate: cadence });
                if (r.supported) { codec = c; break; }
            }
            if (!codec) throw new Error('WebCodecs : ni VP9 ni VP8');
            const enc = new VideoEncoder({
                output: (m) => { const b = new Uint8Array(m.byteLength); m.copyTo(b); morceaux.push({ t: m.timestamp, cle: m.type === 'key', b }); },
                error: (e) => { erreur = e; },
            });
            enc.configure({ codec, width: largeur, height: hauteur, bitrate: debit, framerate: cadence, bitrateMode: 'constant', latencyMode: 'quality' });
            const us = 1e6 / cadence;
            for (let i = 0; i < nb; i++) {
                if (canaux === 4) rvba.set(brut.subarray(i * n * 4, (i + 1) * n * 4));
                else for (let p = 0, o = i * n; p < n; p++) { const v = brut[o + p]; rvba[p * 4] = v; rvba[p * 4 + 1] = v; rvba[p * 4 + 2] = v; rvba[p * 4 + 3] = 255; }
                const f = new VideoFrame(rvba, { format: 'RGBA', codedWidth: largeur, codedHeight: hauteur, timestamp: Math.round(i * us), duration: Math.round(us) });
                enc.encode(f, { keyFrame: i === 0 });
                f.close();
            }
            await enc.flush();
            enc.close();
            if (erreur) throw erreur;
            // (retour en base64 : un tableau d'octets passerait nombre par nombre)
            const total = morceaux.reduce((s, m) => s + m.b.length, 0), tout = new Uint8Array(total);
            let o = 0;
            for (const m of morceaux) { tout.set(m.b, o); o += m.b.length; }
            let s = '';
            for (let i = 0; i < tout.length; i += 0x8000) s += String.fromCharCode(...tout.subarray(i, i + 0x8000));
            return { codec, b64: btoa(s), images: morceaux.map((m) => ({ t: m.t, cle: m.cle, n: m.b.length })) };
        }, { b64: tout.toString('base64'), largeur, hauteur, nb: images.length, cadence, debit, canaux });
        const total = essai.images.reduce((s, m) => s + m.n, 0);
        if (total <= octetsVises * 1.25) break;
        debit = Math.max(30_000, Math.round(debit * octetsVises / total * 0.9));
    }
    const brut = Buffer.from(essai.b64, 'base64');
    let o = 0;
    const blocs = essai.images.map((m) => { const d = brut.subarray(o, o + m.n); o += m.n; return { temps: m.t / 1000, cle: m.cle, donnees: d }; });
    return { donnees: webm({ largeur, hauteur, codec: essai.codec.startsWith('vp09') ? 'V_VP9' : 'V_VP8', images: blocs, duree: duree * 1000 }), codec: essai.codec };
}

// Image fixe : PNG (Buffer) -> JPEG de largeur points (qualité 0 à 1), redimensionnée par le navigateur. Hauteur null : celle
// qui garde les proportions de l'image (le canvas du jeu fait 1280 × 680 en CSS sur ordinateur, 1,88 : forcé en 960 × 540,
// 1,78, il était écrasé de 5,5 % en largeur ; 844 × 390 en profil iPhone, 2,16)
export async function versJpeg(page, pngDonnees, largeur = 960, hauteur = null, qualite = QUALITE_JPEG) {
    const b64 = await page.evaluate(async ({ b64, largeur, hauteur, qualite }) => {
        const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
        const bmp = await createImageBitmap(blob);
        hauteur ??= Math.max(1, Math.round(largeur * bmp.height / bmp.width));
        const c = new OffscreenCanvas(largeur, hauteur);
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0, largeur, hauteur);
        const jpeg = await c.convertToBlob({ type: 'image/jpeg', quality: qualite });
        const url = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(jpeg); });
        return url.slice(url.indexOf(',') + 1);
    }, { b64: Buffer.from(pngDonnees).toString('base64'), largeur, hauteur, qualite });
    return Buffer.from(b64, 'base64');
}
