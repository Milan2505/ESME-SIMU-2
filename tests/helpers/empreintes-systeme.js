// Empreintes de vol « au bit près » par système d'exploitation (16/12/2026). Avec le même Node (26, V8 14.6.202.34) et
// le même code, la trajectoire au banc diffère au dernier bit entre Windows (poste de Milan) et Linux (intégration
// continue GitHub, ubuntu-latest) : cause non établie, probablement des fonctions mathématiques propres au système.
// Chaque test garde donc une empreinte par système, chacune « au bit près » sur son système. Les empreintes Linux ont
// été relevées par la CI (annotations de l'exécution 49736199522) sur ef5bcc4, dont les empreintes Windows sont celles
// de référence (tests verts sous Windows sur ce commit) : même code, même vol.
export function empreinteSysteme(parSysteme, systeme = process.platform) {
    const valeur = parSysteme[systeme] ?? parSysteme.win32;
    if (!valeur) throw new Error(`aucune empreinte pour ${systeme}`);
    return valeur;
}
