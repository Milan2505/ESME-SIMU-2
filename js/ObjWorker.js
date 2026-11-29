// Lecture d'un fichier OBJ hors du fil principal (voir Utils3d.js) : le texte est découpé par l'OBJLoader de three.js,
// le même que dans la page, et les sommets reviennent en tableaux transférés (sans copie). Les matières ne sont pas
// créées ici (textures : seulement dans la page) : leurs noms et réglages reviennent avec chaque maillage (ObjData.js).
// Les workers ne lisent pas la carte d'import de la page : three.js arrive par son adresse complète (résolue dans la
// page), et l'OBJLoader, qui importe « three », est relu avec cette adresse à la place
import { serializeObj } from './ObjData.js';

let loading = null;
function objLoader(threeUrl, objLoaderUrl) {
    loading ??= fetch(objLoaderUrl).then((response) => {
        if (!response.ok) throw new Error(`${objLoaderUrl} : ${response.status}`);
        return response.text();
    }).then((source) => {
        const patched = source.replace(/from\s*(['"])three\1/g, `from '${threeUrl}'`);
        return import(URL.createObjectURL(new Blob([patched], { type: 'text/javascript' })));
    }).then((module) => module.OBJLoader);
    return loading;
}

self.onmessage = async ({ data }) => {
    const { id, text, threeUrl, objLoaderUrl } = data;
    try {
        const OBJLoader = await objLoader(threeUrl, objLoaderUrl);
        const { transfer, ...result } = serializeObj(new OBJLoader().parse(text));
        self.postMessage({ id, result }, transfer);
    } catch (error) {
        loading = null;   // (nouvel essai au prochain fichier)
        self.postMessage({ id, error: String(error?.message ?? error) });
    }
};
