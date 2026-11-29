// Lecteur minimal du format OSM PBF (https://wiki.openstreetmap.org/wiki/PBF_Format), sans dépendance : blocs zlib,
// nœuds denses, chemins, relations. Utilisé par tools/provence-osm.mjs (outillage, non publié).
import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

// --- Protobuf : lecture des champs d'un message (varints jusqu'à 2^53)
class Reader {
    constructor(buf, start = 0, end = buf.length) { this.buf = buf; this.pos = start; this.end = end; }
    varint() {
        const b = this.buf;
        let x = 0, shift = 1, byte;
        do {
            byte = b[this.pos++];
            x += (byte & 0x7f) * shift;
            shift *= 128;
        } while (byte & 0x80);
        return x;
    }
    svarint() {
        const v = this.varint();
        return v % 2 === 1 ? -(v + 1) / 2 : v / 2;
    }
    // champs : rappel (numéro, type, lecteur) ; type 2 : sous-tampon [début, fin)
    fields(cb) {
        while (this.pos < this.end) {
            const key = this.varint(), num = Math.floor(key / 8), type = key & 7;
            if (type === 0) cb(num, 0, this.varint());
            else if (type === 2) {
                const len = this.varint(), s = this.pos;
                this.pos += len;
                cb(num, 2, s, s + len);
            } else if (type === 1) { this.pos += 8; } else if (type === 5) { this.pos += 4; } else throw new Error(`protobuf : type ${type}`);
        }
    }
}

function packed(buf, s, e, signed, delta) {
    const r = new Reader(buf, s, e), out = [];
    let acc = 0;
    while (r.pos < r.end) {
        const v = signed ? r.svarint() : r.varint();
        acc = delta ? acc + v : v;
        out.push(acc);
    }
    return out;
}

// Blocs de données du fichier, décompressés, dans l'ordre
function* blocks(file) {
    const fd = openSync(file, 'r');
    const size = fstatSync(fd).size;
    const head = Buffer.alloc(4);
    try {
        for (let pos = 0; pos < size;) {
            readSync(fd, head, 0, 4, pos);
            const hlen = head.readUInt32BE(0);
            const hbuf = Buffer.alloc(hlen);
            readSync(fd, hbuf, 0, hlen, pos + 4);
            let type = '', datasize = 0;
            new Reader(hbuf).fields((n, t, a, b) => {
                if (n === 1) type = hbuf.toString('utf8', a, b);
                else if (n === 3) datasize = a;
            });
            const blob = Buffer.alloc(datasize);
            readSync(fd, blob, 0, datasize, pos + 4 + hlen);
            pos += 4 + hlen + datasize;
            let data = null;
            new Reader(blob).fields((n, t, a, b) => {
                if (n === 1) data = blob.subarray(a, b);
                else if (n === 3) data = inflateSync(blob.subarray(a, b));
            });
            if (!data) throw new Error('PBF : compression non prise en charge');
            if (type === 'OSMData') yield data;
        }
    } finally {
        closeSync(fd);
    }
}

// Parcourt le fichier : visit.node(id, lat, lon, tags | null), visit.way(id, tags, refs), visit.relation(id, tags,
// members [{type, ref, role}]) ; tags : objet (null pour un nœud sans étiquette). want : {nodes, ways, relations}
// (booléens) pour sauter le décodage inutile
export function readPbf(file, visit) {
    for (const buf of blocks(file)) {
        let strings = [];
        const groups = [];
        let gran = 100, latOff = 0, lonOff = 0;
        new Reader(buf).fields((n, t, a, b) => {
            if (n === 1) {
                const tab = [];
                new Reader(buf, a, b).fields((m, tt, s, e) => { if (m === 1) tab.push(buf.toString('utf8', s, e)); });
                strings = tab;
            } else if (n === 2) groups.push([a, b]);
            else if (n === 17) gran = a;
            else if (n === 19) latOff = a;
            else if (n === 20) lonOff = a;
        });
        const tagsOf = (keys, vals) => {
            const o = {};
            for (let i = 0; i < keys.length; i++) o[strings[keys[i]]] = strings[vals[i]];
            return o;
        };
        for (const [gs, ge] of groups) {
            new Reader(buf, gs, ge).fields((n, t, a, b) => {
                if (n === 2 && visit.node) {
                    let ids, lats, lons, kv = null;
                    new Reader(buf, a, b).fields((m, tt, s, e) => {
                        if (m === 1) ids = packed(buf, s, e, true, true);
                        else if (m === 8) lats = packed(buf, s, e, true, true);
                        else if (m === 9) lons = packed(buf, s, e, true, true);
                        else if (m === 10) kv = packed(buf, s, e, false, false);
                    });
                    let k = 0;
                    for (let i = 0; i < ids.length; i++) {
                        let tags = null;
                        if (kv && k < kv.length) {
                            while (kv[k] !== 0) {
                                (tags ??= {})[strings[kv[k]]] = strings[kv[k + 1]];
                                k += 2;
                            }
                            k++;
                        }
                        visit.node(ids[i], 1e-9 * (latOff + gran * lats[i]), 1e-9 * (lonOff + gran * lons[i]), tags);
                    }
                } else if (n === 1 && visit.node) {
                    let id = 0, lat = 0, lon = 0, keys = [], vals = [];
                    new Reader(buf, a, b).fields((m, tt, s, e) => {
                        if (m === 1) id = tt === 0 ? (s % 2 === 1 ? -(s + 1) / 2 : s / 2) : 0;
                        else if (m === 2) keys = packed(buf, s, e, false, false);
                        else if (m === 3) vals = packed(buf, s, e, false, false);
                        else if (m === 8) lat = s % 2 === 1 ? -(s + 1) / 2 : s / 2;
                        else if (m === 9) lon = s % 2 === 1 ? -(s + 1) / 2 : s / 2;
                    });
                    visit.node(id, 1e-9 * (latOff + gran * lat), 1e-9 * (lonOff + gran * lon), keys.length ? tagsOf(keys, vals) : null);
                } else if (n === 3 && visit.way) {
                    let id = 0, keys = [], vals = [], refs = [];
                    new Reader(buf, a, b).fields((m, tt, s, e) => {
                        if (m === 1) id = s;
                        else if (m === 2) keys = packed(buf, s, e, false, false);
                        else if (m === 3) vals = packed(buf, s, e, false, false);
                        else if (m === 8) refs = packed(buf, s, e, true, true);
                    });
                    visit.way(id, tagsOf(keys, vals), refs);
                } else if (n === 4 && visit.relation) {
                    let id = 0, keys = [], vals = [], roles = [], mems = [], types = [];
                    new Reader(buf, a, b).fields((m, tt, s, e) => {
                        if (m === 1) id = s;
                        else if (m === 2) keys = packed(buf, s, e, false, false);
                        else if (m === 3) vals = packed(buf, s, e, false, false);
                        else if (m === 8) roles = packed(buf, s, e, false, false);
                        else if (m === 9) mems = packed(buf, s, e, true, true);
                        else if (m === 10) types = packed(buf, s, e, false, false);
                    });
                    visit.relation(id, tagsOf(keys, vals), mems.map((ref, i) => ({ type: ['node', 'way', 'relation'][types[i]], ref, role: strings[roles[i]] })));
                }
            });
        }
    }
}
