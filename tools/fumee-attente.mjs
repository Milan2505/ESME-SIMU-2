// Attente de la version publiée avant le test de fumée (US-009, 16/12/2026 ; workflow .github/workflows/fumee.yml) :
// relit js/Version.js sur le site en ligne (adresse ordinaire, comme le jeu, sans cache) jusqu'à y trouver le numéro de
// js/Version.js du commit vérifié. Essais bornés : ESME_FUMEE_ESSAIS (40) toutes les ESME_FUMEE_PAUSE secondes (15),
// soit 10 min au plus, puis échec (statut rouge). Version en ligne plus récente (main publiée de nouveau entre-temps) :
// rien à vérifier pour ce commit, sortie plus_recente=oui dans GITHUB_OUTPUT (la fumée de la publication suivante juge).
// Adresse : ESME_FUMEE_URL (le site en ligne par défaut). Testé par tests/fumee-workflow.test.js.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { FUMEE_URL_DEFAUT, versionAttendue } from '../tests/e2e/fumee-commun.js';

// Rend { etat: 'egale' | 'plus-recente' | 'absente', en_ligne, essais } ; `lire` : numéro en ligne ou null (injecté par les tests)
export async function attendreVersion({ attendue, lire, essais = 40, pause = 15_000, dormir = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log }) {
    let enLigne = null;
    for (let essai = 1; essai <= essais; essai++) {
        enLigne = await lire().catch(() => null);
        if (enLigne === attendue) return { etat: 'egale', en_ligne: enLigne, essais: essai };
        if (enLigne > attendue) return { etat: 'plus-recente', en_ligne: enLigne, essais: essai };
        log(`[fumée] essai ${essai}/${essais} : en ligne ${enLigne === null ? 'illisible' : `0.${enLigne}`}, attendue 0.${attendue}`);
        if (essai < essais) await dormir(pause);
    }
    return { etat: 'absente', en_ligne: enLigne, essais };
}

export function lireVersionEnLigne(adresse) {
    return async () => {
        const reponse = await fetch(new URL('js/Version.js', adresse), { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
        if (!reponse.ok) return null;
        const numero = Number((await reponse.text()).match(/VERSION\s*=\s*(\d+)/)?.[1]);
        return numero || null;
    };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const adresse = process.env.ESME_FUMEE_URL || FUMEE_URL_DEFAUT;
    const attendue = versionAttendue().numero;
    const r = await attendreVersion({
        attendue, lire: lireVersionEnLigne(adresse),
        essais: Number(process.env.ESME_FUMEE_ESSAIS) || 40, pause: (Number(process.env.ESME_FUMEE_PAUSE) || 15) * 1000,
    });
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `plus_recente=${r.etat === 'plus-recente' ? 'oui' : 'non'}\n`);
    if (r.etat === 'egale') console.log(`[fumée] ${adresse} sert la version 0.${attendue} (essai ${r.essais})`);
    else if (r.etat === 'plus-recente') console.log(`::notice::${adresse} sert déjà la version 0.${r.en_ligne}, plus récente que 0.${attendue} : fumée laissée à la publication suivante`);
    else {
        console.log(`::error::${adresse} ne sert pas la version 0.${attendue} après ${r.essais} essais (en ligne : ${r.en_ligne === null ? 'illisible' : `0.${r.en_ligne}`})`);
        process.exit(1);
    }
}
