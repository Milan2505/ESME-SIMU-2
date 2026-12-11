# Historique git : stratégie validée par Milan (lot 8, 11/12/2026), exécution plus tard

## Mesure (11/12/2026, `git count-objects`, `git rev-list --objects --all`)

- Paquets : **195,9 Mo** (5 112 fichiers distincts dans l'historique).
- Chemins encore présents dans main (version actuelle et anciennes versions) : **138,1 Mo**.
- Chemins disparus de main : **57,4 Mo**, dont `docs/captures/` 36,7 Mo (anciennes captures), anciens fichiers de
  `asset/r44/` 11,1 Mo, `asset/blender/` 3,3 Mo (dont les `.blend1`, désormais ignorés), `asset/vendor/` 2,9 Mo.
- Par type : WAV 31,4 Mo, JPG 27,4 Mo, WebM 25,9 Mo, GLB 24,5 Mo, MP4 23,6 Mo, PNG 16,3 Mo, FLAC 14,7 Mo.

Depuis la publication par GitHub Actions (`.github/workflows/publication.yml`), le poids de l'historique ne touche plus
le site : la copie publiée part de la seule version de main (`tools/publication.mjs`). Il ne coûte plus que le
clonage d'un nouveau poste et l'espace des copies de travail.

## Options

| Option | Gain | Risques et coûts |
|---|---|---|
| A. Clone partiel des nouveaux postes : `git clone --filter=blob:none` | Clonage ~60 Mo au lieu de 196 (blobs anciens téléchargés seulement à la demande) | Aucune réécriture ; `git log -p` sur de vieux fichiers binaires redemande le réseau |
| B. Réécriture ciblée (`git filter-repo --path docs/captures --path-glob '*.blend1' --invert-paths`, plus anciens fichiers du R44) | ~-50 Mo (196 -> ~145 Mo) | Tous les numéros de commit changent : chaque copie des deux postes et chaque chantier (`../ESME-SIMU-2-chantiers/*`) à recloner ou rebaser à la main ; relevés `esme-verifications/<commit>.json` caducs (check:full à refaire) ; poussée forcée sur main (interdite à Claude par `.claude/settings.json` : à faire par toi) ; liens vers d'anciens commits cassés |
| C. Git LFS (`git lfs migrate import` des binaires) | Historique léger (pointeurs) | Réécriture complète (mêmes coûts que B, en pire) ; quota LFS gratuit de 1 Go de transfert par mois : chaque publication par Actions retélécharge ~150 Mo de binaires, quota épuisé en ~6 publications ; GitHub Pages publié depuis une branche ne sert pas les fichiers LFS |

## Proposition (validée par Milan le 11/12/2026 ; rien d'exécuté, B attend son feu vert le jour venu)

1. **A tout de suite** (aucun risque) : nouveaux postes clonés avec `--filter=blob:none`.
2. **B une seule fois, plus tard, si le poids gêne** : un jour où tous les chantiers sont fusionnés, sauvegarde du dépôt
   (`git clone --mirror`), réécriture, poussée forcée par toi, puis reclonage des deux postes. Gain modeste (~25 %).
3. **Pas de LFS** : le quota de transfert ne tient pas avec la publication par Actions.
4. Pour la suite : sons compressés et modèles compressés publiés (lot 8), sources lourdes hors du dépôt ou une seule
   fois ; captures de `docs/` en PNG réduits ou WebP, remplacées plutôt qu'ajoutées.
