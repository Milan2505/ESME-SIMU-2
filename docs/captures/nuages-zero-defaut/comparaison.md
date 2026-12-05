# Nuages zéro défaut : comparaison avant / après

Écrit par `node tools/nuages/rapport.mjs` (ne pas modifier à la main). Seuils : `tools/nuages/seuils.mjs`. Vues côte à côte : `index.html`.

## Séries

- avant (docs/captures/nuages-zero-defaut/avant) : lots rtx, intel, iphone, multijoueur, 186 scénarios dont 1 en échec, commit d40d305, 2026-12-05 08:07, carte graphique rtx : ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU (0x00002F58) Direct3D11 vs_5_0 ps_5_0, D3D11) ; intel : ANGLE (Intel, Intel(R) Graphics (0x00007D67) Direct3D11 vs_5_0 ps_5_0, D3D11) ; iphone : ANGLE (NVIDIA, NVIDIA GeForce RTX 5070 Ti Laptop GPU (0x00002F58) Direct3D11 vs_5_0 ps_5_0, D3D11)
- après : absente

## Par métrique

« Au-dessus » : scénarios dont le verdict relève un dépassement de cette métrique. Pire cas : le plus haut (le plus bas pour un seuil minimal).

| Métrique | Seuil | Médiane avant | Médiane après | 95e centile avant | 95e centile après | Pire avant | Pire après | Au-dessus avant | Au-dessus après |
|---|---|---|---|---|---|---|---|---|---|
| `scintillementFixe` | ≤ 0.5 niveaux | 0.110 | - | 1.013 | - | 4.458 | - | 14 | - |
| `scintillementFixeP99` | ≤ 1 niveaux | 0.609 | - | 4.939 | - | 11.1 | - | 46 | - |
| `scintillementMouvement` | ≤ 0.75 niveaux | 0.255 | - | 1.572 | - | 2.813 | - | 27 | - |
| `scintillementMouvementP99` | ≤ 1.5 niveaux | 0.958 | - | 5.797 | - | 7.712 | - | 50 | - |
| `grain` | ≤ 1.5 niveaux | 1.456 | - | 3.944 | - | 11.3 | - | 70 | - |
| `grainFige` | ≤ 1.5 niveaux | 1.347 | - | 3.896 | - | 11.1 | - | 65 | - |
| `bandes` | ≤ 0.05 part | 0.012 | - | 0.079 | - | 0.248 | - | 25 | - |
| `lignesH` | ≤ 0.7 niveaux | 0 | - | 3.403 | - | 19.5 | - | 23 | - |
| `lignesV` | ≤ 0.7 niveaux | 0 | - | 0.139 | - | 1.529 | - | 1 | - |
| `sautes` | ≤ 1 niveaux | 0.339 | - | 44.4 | - | 127 | - | 60 | - |
| `sautesNombre` | ≤ 0 sautes | 0 | - | 10 | - | 24 | - | 60 | - |
| `trainees` | ≤ 1 niveaux × images | 9.228 | - | 64.9 | - | 123 | - | 121 | - |
| `traineesImages` | ≤ 6 images | 6 | - | 39 | - | 48 | - | 75 | - |
| `clignotementLointain` | ≤ 1 bascules par 1 000 cellules et par s | 0 | - | 299 | - | 560 | - | 34 | - |
| `monteeIrregularite` | ≤ 0.5 points | 0.163 | - | 1.585 | - | 3.884 | - | 15 | - |
| `pompage` | ≤ 0.05 part par s | 0.003 | - | 0.068 | - | 0.348 | - | 22 | - |
| `remisesInattendues` | ≤ 0 remises | 0 | - | 0 | - | 2 | - | 3 | - |
| `gpuNuages` | ≤ 1.1 × avant | - | - | - | - | - | - | 0 | - |
| `gpuImage` | ≤ 1.1 × avant | - | - | - | - | - | - | 0 | - |
| `ips` | ≥ 30 i/s | - | - | - | - | - | - | 0 | - |

## Scénarios en dépassement (avant) : 160 sur 186

- rtx-023-c172-virage30-sous-tempete-aube-campagne-bas-chg : `bandes` 0.144 (seuil 0.050), `sautes` 6.360 (seuil 1), `sautesNombre` 1 (seuil 0)
- rtx-026-c172-virage30-dans-jour60-nuit-campagne-bas-cab : `grain` 2.167 (seuil 1.500), `grainFige` 2.167 (seuil 1.500)
- rtx-037-c172-virage45-dessus-jour30-aube-campagne-bas-chg : `grain` 2.668 (seuil 1.500), `grainFige` 2.656 (seuil 1.500), `sautes` 14.6 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 3.987 (seuil 1)
- rtx-050-c172-descente-dessus-reelle-nuit-campagne-bas-ext : `bandes` 0.061 (seuil 0.050)
- rtx-054-c172-descente-dessus1500-jour100-coucher-campagne-bas-cab : `grain` 1.813 (seuil 1.500), `grainFige` 1.813 (seuil 1.500)
- rtx-070-f15-montee5000-sous-reelle-midi-campagne-bas-chg : `lignesH` 4.414 (seuil 0.700), `sautes` 52.5 (seuil 1), `sautesNombre` 1 (seuil 0)
- rtx-085-f15-pique25-sous-jour30-soir-campagne-bas-chg : `sautes` 69.5 (seuil 1), `sautesNombre` 1 (seuil 0)
- rtx-090-f15-pique25-travers-nuageux-coucher-campagne-bas-cab : `trainees` 3.926 (seuil 1)
- rtx-094-f15-pique25-flanc-jour30-aube-campagne-bas-ext : `monteeIrregularite` 0.680 (seuil 0.500)
- rtx-103-f15-virage-serre-dans-jour60-soir-campagne-bas-chg : `sautes` 93.8 (seuil 1), `sautesNombre` 1 (seuil 0)
- rtx-121-r44-stationnaire-flanc-reelle-nuit-campagne-bas-cab : `grain` 2.306 (seuil 1.500), `grainFige` 2.306 (seuil 1.500), `lignesV` 1.529 (seuil 0.700)
- rtx-008-c172-montee-dessus-jour60-aube-campagne-moyen-chg : `grain` 3.528 (seuil 1.500), `grainFige` 3.497 (seuil 1.500), `lignesH` 0.991 (seuil 0.700), `trainees` 37.9 (seuil 1), `traineesImages` 21 (seuil 6)
- rtx-016-c172-palier-dans-jour30-soir-campagne-moyen-chg : `sautes` 3.566 (seuil 1), `sautesNombre` 2 (seuil 0), `trainees` 11.2 (seuil 1), `traineesImages` 11 (seuil 6)
- rtx-022-c172-palier-dessus1500-nuageux-midi-campagne-moyen-ext : `grain` 1.572 (seuil 1.500), `grainFige` 1.529 (seuil 1.500), `trainees` 14.8 (seuil 1), `traineesImages` 9 (seuil 6)
- rtx-030-c172-virage30-flanc-nuageux-coucher-campagne-moyen-chg : `trainees` 10.3 (seuil 1), `traineesImages` 24 (seuil 6)
- rtx-033-c172-virage45-sous-tempete-midi-campagne-moyen-cab : `bandes` 0.248 (seuil 0.050), `trainees` 3.263 (seuil 1)
- rtx-047-c172-descente-travers-jour30-soir-campagne-moyen-cab : `grain` 1.518 (seuil 1.500), `trainees` 21.0 (seuil 1), `traineesImages` 17 (seuil 6)
- rtx-058-f15-rapide-dans-nuageux-nuit-campagne-moyen-cab : `scintillementMouvement` 0.897 (seuil 0.750), `scintillementMouvementP99` 1.989 (seuil 1.500), `sautes` 7.324 (seuil 1), `sautesNombre` 2 (seuil 0), `trainees` 24.1 (seuil 1), `traineesImages` 26 (seuil 6), `pompage` 0.060 (seuil 0.050)
- rtx-062-f15-rapide-flanc-jour60-midi-campagne-moyen-chg : `trainees` 9.605 (seuil 1), `traineesImages` 8 (seuil 6)
- rtx-075-f15-montee5000-dessus-nuageux-nuit-campagne-moyen-chg : `grain` 2.085 (seuil 1.500), `grainFige` 2.040 (seuil 1.500), `trainees` 47.9 (seuil 1), `traineesImages` 29 (seuil 6), `pompage` 0.090 (seuil 0.050)
- rtx-097-f15-pique25-alt6km-jour30-soir-campagne-moyen-cab : `grain` 3.944 (seuil 1.500), `grainFige` 3.922 (seuil 1.500), `sautes` 1.439 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 64.9 (seuil 1), `traineesImages` 28 (seuil 6)
- rtx-101-f15-virage-serre-sous-tempete-coucher-campagne-moyen-ext : `bandes` 0.105 (seuil 0.050), `trainees` 3.228 (seuil 1)
- rtx-108-f15-virage-serre-flanc-tempete-midi-campagne-moyen-chg : `scintillementFixeP99` 1.075 (seuil 1), `trainees` 123 (seuil 1), `traineesImages` 48 (seuil 6), `pompage` 0.068 (seuil 0.050)
- rtx-113-f15-virage-serre-alt12km-jour60-aube-campagne-moyen-cab : `trainees` 1.162 (seuil 1), `clignotementLointain` 31.1 (seuil 1)
- rtx-124-f15-rapide-dessus-jour100-soir-campagne-moyen-ext-ev-couverture : `grain` 2.041 (seuil 1.500), `grainFige` 1.967 (seuil 1.500), `sautes` 6.576 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 9.157 (seuil 1), `remisesInattendues` 1 (seuil 0)
- rtx-129-r44-stationnaire-sous-jour60-aube-campagne-moyen-ext-ev-reglage : `grain` 1.564 (seuil 1.500), `grainFige` 1.531 (seuil 1.500), `sautes` 2.988 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 10.7 (seuil 1), `remisesInattendues` 2 (seuil 0)
- rtx-003-c172-montee-dans-jour100-coucher-campagne-haut-chg : `trainees` 10.6 (seuil 1), `traineesImages` 8 (seuil 6)
- rtx-011-c172-montee-dessus1500-reelle-soir-campagne-haut-cab : `trainees` 43.8 (seuil 1), `traineesImages` 38 (seuil 6)
- rtx-019-c172-palier-flanc-jour60-midi-campagne-haut-ext : `trainees` 6.464 (seuil 1)
- rtx-032-c172-virage30-dessus1500-jour100-aube-campagne-haut-ext : `grain` 1.816 (seuil 1.500), `grainFige` 1.757 (seuil 1.500), `trainees` 28.2 (seuil 1), `traineesImages` 9 (seuil 6), `clignotementLointain` 13.7 (seuil 1)
- rtx-040-c172-virage45-flanc-tempete-coucher-campagne-haut-ext : `scintillementMouvementP99` 1.762 (seuil 1.500), `bandes` 0.059 (seuil 0.050), `trainees` 5.199 (seuil 1)
- rtx-041-c172-virage45-dessus1500-nuageux-aube-campagne-haut-cab : `scintillementFixeP99` 1.062 (seuil 1), `grain` 2.106 (seuil 1.500), `grainFige` 2.032 (seuil 1.500), `trainees` 11.1 (seuil 1), `clignotementLointain` 18.4 (seuil 1)
- rtx-045-c172-descente-dans-tempete-nuit-campagne-haut-chg : `trainees` 10.7 (seuil 1), `traineesImages` 7 (seuil 6)
- rtx-060-f15-rapide-dessus-jour60-coucher-campagne-haut-chg : `scintillementFixeP99` 1.275 (seuil 1), `grain` 3.967 (seuil 1.500), `grainFige` 3.908 (seuil 1.500), `lignesH` 1.084 (seuil 0.700), `trainees` 37.2 (seuil 1), `traineesImages` 17 (seuil 6)
- rtx-073-f15-montee5000-travers-jour100-aube-campagne-haut-ext : `scintillementMouvement` 1.187 (seuil 0.750), `scintillementMouvementP99` 3.436 (seuil 1.500), `bandes` 0.053 (seuil 0.050), `sautes` 2.739 (seuil 1), `sautesNombre` 2 (seuil 0), `trainees` 12.4 (seuil 1), `traineesImages` 34 (seuil 6)
- rtx-083-f15-montee5000-alt12km-reelle-aube-campagne-haut-chg : `pompage` 0.060 (seuil 0.050)
- rtx-088-f15-pique25-dans-tempete-midi-campagne-haut-ext : `scintillementMouvement` 0.940 (seuil 0.750), `scintillementMouvementP99` 2.812 (seuil 1.500), `bandes` 0.070 (seuil 0.050), `trainees` 18.1 (seuil 1), `traineesImages` 15 (seuil 6), `pompage` 0.052 (seuil 0.050)
- rtx-091-f15-pique25-dessus-jour100-soir-campagne-haut-cab : `trainees` 16.7 (seuil 1), `traineesImages` 23 (seuil 6)
- rtx-110-f15-virage-serre-dessus1500-jour100-nuit-campagne-haut-ext : `scintillementMouvementP99` 1.888 (seuil 1.500), `grain` 2.072 (seuil 1.500), `grainFige` 1.985 (seuil 1.500), `sautes` 19.1 (seuil 1), `sautesNombre` 12 (seuil 0), `trainees` 14.6 (seuil 1), `traineesImages` 7 (seuil 6), `clignotementLointain` 1.927 (seuil 1)
- rtx-115-r44-stationnaire-sous-nuageux-soir-campagne-haut-chg : `grain` 2.608 (seuil 1.500), `grainFige` 2.578 (seuil 1.500), `lignesH` 2.750 (seuil 0.700), `trainees` 14.2 (seuil 1), `traineesImages` 39 (seuil 6)
- rtx-005-c172-montee-travers-tempete-nuit-campagne-ultra-ext : `sautes` 21.8 (seuil 1), `sautesNombre` 13 (seuil 0), `trainees` 1.254 (seuil 1), `monteeIrregularite` 1.190 (seuil 0.500), `pompage` 0.348 (seuil 0.050)
- rtx-014-c172-palier-sous-jour60-coucher-campagne-ultra-cab : `grain` 1.676 (seuil 1.500), `grainFige` 1.628 (seuil 1.500), `trainees` 15.7 (seuil 1), `traineesImages` 13 (seuil 6)
- rtx-018-c172-palier-dessus-reelle-nuit-campagne-ultra-ext : `trainees` 29.3 (seuil 1), `traineesImages` 47 (seuil 6)
- rtx-027-c172-virage30-dessus-jour100-midi-campagne-ultra-chg : `grain` 1.526 (seuil 1.500), `trainees` 16.5 (seuil 1), `traineesImages` 18 (seuil 6)
- rtx-043-c172-descente-sous-reelle-soir-campagne-ultra-ext : `trainees` 7.599 (seuil 1)
- rtx-052-c172-descente-flanc-jour100-soir-campagne-ultra-chg : `grain` 1.539 (seuil 1.500), `trainees` 11.1 (seuil 1), `traineesImages` 9 (seuil 6)
- rtx-125-c172-virage30-flanc-jour30-aube-campagne-ultra-cab-ev-graine : `grain` 3.362 (seuil 1.500), `grainFige` 3.341 (seuil 1.500), `sautes` 20.8 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 24.1 (seuil 1), `traineesImages` 15 (seuil 6), `remisesInattendues` 1 (seuil 0)
- rtx-056-f15-rapide-sous-reelle-aube-campagne-ultra-cab : `grain` 1.677 (seuil 1.500), `grainFige` 1.623 (seuil 1.500), `trainees` 23.0 (seuil 1), `traineesImages` 14 (seuil 6)
- rtx-063-f15-rapide-dessus1500-jour30-nuit-campagne-ultra-ext : `trainees` 16.2 (seuil 1), `traineesImages` 28 (seuil 6)
- rtx-072-f15-montee5000-dans-nuageux-midi-campagne-ultra-cab : `trainees` 5.003 (seuil 1), `traineesImages` 14 (seuil 6)
- rtx-080-f15-montee5000-dessus1500-jour60-nuit-campagne-ultra-cab : `grain` 3.397 (seuil 1.500), `grainFige` 3.371 (seuil 1.500), `trainees` 28.2 (seuil 1), `traineesImages` 35 (seuil 6)
- rtx-096-f15-pique25-dessus1500-nuageux-coucher-campagne-ultra-chg : `scintillementFixeP99` 1.339 (seuil 1), `scintillementMouvementP99` 1.591 (seuil 1.500), `grain` 3.046 (seuil 1.500), `grainFige` 3.009 (seuil 1.500), `trainees` 32.3 (seuil 1), `traineesImages` 43 (seuil 6), `clignotementLointain` 3.545 (seuil 1), `monteeIrregularite` 0.572 (seuil 0.500), `pompage` 0.064 (seuil 0.050)
- rtx-105-f15-virage-serre-dessus-reelle-nuit-campagne-ultra-ext : `lignesH` 0.786 (seuil 0.700), `trainees` 23.5 (seuil 1), `traineesImages` 42 (seuil 6)
- rtx-111-f15-virage-serre-alt6km-jour30-midi-campagne-ultra-chg : `clignotementLointain` 45.9 (seuil 1), `pompage` 0.062 (seuil 0.050)
- rtx-117-r44-stationnaire-dans-tempete-aube-campagne-ultra-cab : `bandes` 0.075 (seuil 0.050)
- rtx-006-c172-montee-travers-reelle-midi-provence-bas-chg : `bandes` 0.053 (seuil 0.050), `sautes` 18.9 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 2.154 (seuil 1)
- rtx-031-c172-virage30-dessus1500-jour60-nuit-provence-bas-chg : `sautes` 68.4 (seuil 1), `sautesNombre` 1 (seuil 0)
- rtx-034-c172-virage45-sous-nuageux-soir-provence-bas-ext : `bandes` 0.063 (seuil 0.050)
- rtx-044-c172-descente-sous-jour100-midi-provence-bas-cab : `grain` 1.640 (seuil 1.500), `grainFige` 1.640 (seuil 1.500)
- rtx-046-c172-descente-dans-jour60-midi-provence-bas-ext : `trainees` 2.377 (seuil 1)
- rtx-057-f15-rapide-dans-tempete-soir-provence-bas-chg : `sautes` 127 (seuil 1), `sautesNombre` 1 (seuil 0), `pompage` 0.071 (seuil 0.050)
- rtx-074-f15-montee5000-travers-jour60-coucher-provence-bas-cab : `trainees` 1.830 (seuil 1)
- rtx-081-f15-montee5000-alt6km-jour100-nuit-provence-bas-chg : `pompage` 0.064 (seuil 0.050)
- rtx-106-f15-virage-serre-dessus-nuageux-aube-provence-bas-cab : `trainees` 6.570 (seuil 1)
- rtx-114-f15-virage-serre-alt12km-jour30-nuit-provence-bas-chg : `pompage` 0.096 (seuil 0.050)
- rtx-002-c172-montee-sous-jour60-soir-provence-moyen-ext : `scintillementFixe` 0.761 (seuil 0.500), `scintillementFixeP99` 6.098 (seuil 1), `scintillementMouvement` 0.752 (seuil 0.750), `scintillementMouvementP99` 3.541 (seuil 1.500), `grain` 2.510 (seuil 1.500), `grainFige` 2.327 (seuil 1.500), `lignesH` 3.106 (seuil 0.700), `sautes` 1.525 (seuil 1), `sautesNombre` 6 (seuil 0), `trainees` 15.9 (seuil 1)
- rtx-009-c172-montee-flanc-jour100-nuit-provence-moyen-cab : `grain` 1.753 (seuil 1.500), `grainFige` 1.726 (seuil 1.500), `sautes` 4.132 (seuil 1), `sautesNombre` 3 (seuil 0), `trainees` 16.8 (seuil 1), `traineesImages` 17 (seuil 6)
- rtx-020-c172-palier-flanc-reelle-aube-provence-moyen-cab : `grain` 2.705 (seuil 1.500), `grainFige` 2.686 (seuil 1.500), `lignesH` 1.416 (seuil 0.700), `trainees` 12.7 (seuil 1), `traineesImages` 41 (seuil 6)
- rtx-025-c172-virage30-dans-reelle-coucher-provence-moyen-ext : `scintillementFixeP99` 1.605 (seuil 1), `scintillementMouvementP99` 1.860 (seuil 1.500), `bandes` 0.065 (seuil 0.050), `trainees` 26.1 (seuil 1), `traineesImages` 9 (seuil 6)
- rtx-038-c172-virage45-dessus-jour100-nuit-provence-moyen-ext : `scintillementMouvement` 1.872 (seuil 0.750), `scintillementMouvementP99` 3.009 (seuil 1.500), `grain` 2.111 (seuil 1.500), `grainFige` 2.070 (seuil 1.500), `lignesH` 0.767 (seuil 0.700), `sautes` 4.702 (seuil 1), `sautesNombre` 14 (seuil 0), `trainees` 68.4 (seuil 1), `traineesImages` 23 (seuil 6)
- rtx-042-c172-virage45-dessus1500-reelle-coucher-provence-moyen-chg : `sautes` 5.177 (seuil 1), `sautesNombre` 9 (seuil 0), `clignotementLointain` 93.0 (seuil 1)
- rtx-051-c172-descente-flanc-jour30-nuit-provence-moyen-chg : `scintillementMouvementP99` 2.867 (seuil 1.500), `bandes` 0.057 (seuil 0.050), `sautes` 1.186 (seuil 1), `sautesNombre` 2 (seuil 0), `trainees` 60.4 (seuil 1), `traineesImages` 29 (seuil 6), `monteeIrregularite` 0.775 (seuil 0.500)
- rtx-053-c172-descente-dessus1500-tempete-aube-provence-moyen-ext : `scintillementFixeP99` 1.076 (seuil 1), `scintillementMouvement` 1.039 (seuil 0.750), `scintillementMouvementP99` 4.121 (seuil 1.500), `grain` 3.387 (seuil 1.500), `grainFige` 3.336 (seuil 1.500), `sautes` 1.780 (seuil 1), `sautesNombre` 5 (seuil 0), `trainees` 75.0 (seuil 1), `traineesImages` 26 (seuil 6), `clignotementLointain` 84.2 (seuil 1), `monteeIrregularite` 1.639 (seuil 0.500)
- rtx-069-f15-montee5000-sous-tempete-nuit-provence-moyen-cab : `trainees` 1.101 (seuil 1), `clignotementLointain` 182 (seuil 1), `monteeIrregularite` 0.923 (seuil 0.500)
- rtx-079-f15-montee5000-dessus1500-jour30-aube-provence-moyen-ext : `scintillementFixe` 0.932 (seuil 0.500), `scintillementFixeP99` 4.830 (seuil 1), `scintillementMouvement` 1.591 (seuil 0.750), `scintillementMouvementP99` 5.797 (seuil 1.500), `grain` 1.784 (seuil 1.500), `grainFige` 1.585 (seuil 1.500), `sautes` 3.745 (seuil 1), `sautesNombre` 10 (seuil 0), `trainees` 15.8 (seuil 1), `clignotementLointain` 348 (seuil 1), `monteeIrregularite` 1.480 (seuil 0.500)
- rtx-089-f15-pique25-travers-jour60-aube-provence-moyen-chg : `scintillementFixeP99` 1.948 (seuil 1), `scintillementMouvement` 0.986 (seuil 0.750), `scintillementMouvementP99` 2.950 (seuil 1.500), `lignesH` 0.835 (seuil 0.700), `sautes` 4.228 (seuil 1), `sautesNombre` 3 (seuil 0), `trainees` 33.8 (seuil 1), `traineesImages` 34 (seuil 6), `monteeIrregularite` 0.853 (seuil 0.500)
- rtx-095-f15-pique25-dessus1500-reelle-midi-provence-moyen-cab : `scintillementMouvementP99` 3.536 (seuil 1.500), `grain` 2.192 (seuil 1.500), `grainFige` 2.159 (seuil 1.500), `sautes` 1.594 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 25.7 (seuil 1), `traineesImages` 36 (seuil 6), `clignotementLointain` 191 (seuil 1), `monteeIrregularite` 0.715 (seuil 0.500)
- rtx-112-f15-virage-serre-alt6km-reelle-coucher-provence-moyen-ext : `scintillementFixe` 1.353 (seuil 0.500), `scintillementFixeP99` 8.087 (seuil 1), `scintillementMouvement` 2.597 (seuil 0.750), `scintillementMouvementP99` 7.263 (seuil 1.500), `grain` 1.902 (seuil 1.500), `grainFige` 1.722 (seuil 1.500), `sautes` 7.898 (seuil 1), `sautesNombre` 24 (seuil 0), `trainees` 23.5 (seuil 1), `clignotementLointain` 299 (seuil 1)
- rtx-128-f15-virage-serre-flanc-nuageux-soir-provence-moyen-cab-ev-resolution : `scintillementFixeP99` 3.049 (seuil 1), `scintillementMouvementP99` 2.575 (seuil 1.500), `sautes` 2.063 (seuil 1), `sautesNombre` 4 (seuil 0), `trainees` 9.385 (seuil 1)
- rtx-118-r44-stationnaire-dans-jour100-coucher-provence-moyen-chg : `scintillementFixeP99` 1.968 (seuil 1), `bandes` 0.179 (seuil 0.050), `sautes` 1.111 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 1.575 (seuil 1)
- rtx-007-c172-montee-dessus-jour30-coucher-provence-haut-ext : `grain` 4.352 (seuil 1.500), `grainFige` 4.326 (seuil 1.500), `lignesH` 1.436 (seuil 0.700), `trainees` 37.1 (seuil 1), `traineesImages` 22 (seuil 6), `clignotementLointain` 16.7 (seuil 1)
- rtx-013-c172-palier-sous-nuageux-nuit-provence-haut-chg : `grain` 1.973 (seuil 1.500), `grainFige` 1.939 (seuil 1.500), `lignesH` 3.403 (seuil 0.700), `trainees` 6.148 (seuil 1), `traineesImages` 19 (seuil 6)
- rtx-024-c172-virage30-sous-jour30-nuit-provence-haut-cab : `scintillementFixeP99` 2.747 (seuil 1), `scintillementMouvementP99` 1.525 (seuil 1.500), `grain` 1.527 (seuil 1.500), `trainees` 3.864 (seuil 1)
- rtx-028-c172-virage30-dessus-tempete-soir-provence-haut-cab : `trainees` 26.3 (seuil 1), `traineesImages` 19 (seuil 6)
- rtx-036-c172-virage45-dans-reelle-midi-provence-haut-chg : `scintillementFixeP99` 1.562 (seuil 1), `scintillementMouvementP99` 1.576 (seuil 1.500), `bandes` 0.109 (seuil 0.050), `trainees` 10.4 (seuil 1), `pompage` 0.168 (seuil 0.050)
- rtx-049-c172-descente-dessus-jour60-aube-provence-haut-cab : `scintillementFixeP99` 1.081 (seuil 1), `scintillementMouvementP99` 1.786 (seuil 1.500), `grain` 2.906 (seuil 1.500), `grainFige` 2.859 (seuil 1.500), `trainees` 54.2 (seuil 1), `traineesImages` 25 (seuil 6), `clignotementLointain` 41.1 (seuil 1)
- rtx-123-c172-palier-sous-nuageux-coucher-provence-haut-cab-ev-meteo : `grain` 3.508 (seuil 1.500), `grainFige` 3.486 (seuil 1.500), `lignesH` 3.120 (seuil 0.700), `trainees` 10.3 (seuil 1), `traineesImages` 31 (seuil 6)
- rtx-126-c172-montee-travers-jour60-midi-provence-haut-ext-ev-prereglage : `sautes` 83.5 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 5.741 (seuil 1), `traineesImages` 20 (seuil 6)
- rtx-055-f15-rapide-sous-nuageux-midi-provence-haut-ext : `grain` 3.058 (seuil 1.500), `grainFige` 3.032 (seuil 1.500), `lignesH` 5.769 (seuil 0.700), `trainees` 12.3 (seuil 1), `traineesImages` 35 (seuil 6)
- rtx-064-f15-rapide-dessus1500-reelle-soir-provence-haut-cab : `scintillementFixeP99` 2.024 (seuil 1), `scintillementMouvement` 0.948 (seuil 0.750), `scintillementMouvementP99` 2.110 (seuil 1.500), `grain` 2.370 (seuil 1.500), `grainFige` 2.254 (seuil 1.500), `sautes` 3.296 (seuil 1), `sautesNombre` 4 (seuil 0), `trainees` 66.9 (seuil 1), `traineesImages` 18 (seuil 6), `clignotementLointain` 100 (seuil 1)
- rtx-071-f15-montee5000-dans-jour60-soir-provence-haut-ext : `scintillementFixeP99` 1.772 (seuil 1), `scintillementMouvement` 0.773 (seuil 0.750), `bandes` 0.070 (seuil 0.050), `sautes` 5.244 (seuil 1), `sautesNombre` 2 (seuil 0), `trainees` 13.0 (seuil 1)
- rtx-078-f15-montee5000-flanc-jour30-midi-provence-haut-cab : `scintillementFixe` 0.837 (seuil 0.500), `scintillementFixeP99` 3.709 (seuil 1), `scintillementMouvement` 1.572 (seuil 0.750), `scintillementMouvementP99` 4.872 (seuil 1.500), `grain` 1.824 (seuil 1.500), `grainFige` 1.668 (seuil 1.500), `sautes` 4.477 (seuil 1), `sautesNombre` 11 (seuil 0), `trainees` 11.8 (seuil 1), `clignotementLointain` 65.1 (seuil 1), `monteeIrregularite` 1.270 (seuil 0.500)
- rtx-093-f15-pique25-flanc-tempete-nuit-provence-haut-chg : `scintillementMouvement` 0.809 (seuil 0.750), `scintillementMouvementP99` 2.377 (seuil 1.500), `lignesH` 2.417 (seuil 0.700), `sautes` 2.417 (seuil 1), `sautesNombre` 12 (seuil 0), `trainees` 67.9 (seuil 1), `traineesImages` 47 (seuil 6), `clignotementLointain` 80.1 (seuil 1), `pompage` 0.077 (seuil 0.050)
- rtx-107-f15-virage-serre-flanc-jour30-coucher-provence-haut-ext : `scintillementFixeP99` 1.129 (seuil 1), `scintillementMouvement` 1.068 (seuil 0.750), `scintillementMouvementP99` 3.779 (seuil 1.500), `grain` 4.195 (seuil 1.500), `grainFige` 4.152 (seuil 1.500), `lignesH` 1.002 (seuil 0.700), `sautes` 1.838 (seuil 1), `sautesNombre` 9 (seuil 0), `trainees` 68.3 (seuil 1), `traineesImages` 26 (seuil 6), `clignotementLointain` 119 (seuil 1)
- rtx-120-r44-stationnaire-dessus-reelle-soir-provence-haut-cab : `grain` 2.542 (seuil 1.500), `grainFige` 2.282 (seuil 1.500), `lignesH` 2.136 (seuil 0.700), `trainees` 26.4 (seuil 1), `traineesImages` 47 (seuil 6)
- rtx-004-c172-montee-dans-nuageux-aube-provence-ultra-cab : `scintillementFixeP99` 1.846 (seuil 1), `bandes` 0.068 (seuil 0.050), `trainees` 20.4 (seuil 1), `traineesImages` 13 (seuil 6)
- rtx-012-c172-montee-dessus1500-tempete-midi-provence-ultra-chg : `clignotementLointain` 77.7 (seuil 1), `monteeIrregularite` 1.014 (seuil 0.500)
- rtx-021-c172-palier-dessus1500-jour100-soir-provence-ultra-chg : `sautes` 2.346 (seuil 1), `sautesNombre` 7 (seuil 0), `clignotementLointain` 83.0 (seuil 1)
- rtx-029-c172-virage30-flanc-jour30-aube-provence-ultra-ext : `scintillementFixeP99` 1.379 (seuil 1), `scintillementMouvementP99` 1.542 (seuil 1.500), `grain` 2.509 (seuil 1.500), `grainFige` 2.446 (seuil 1.500), `lignesH` 1.228 (seuil 0.700), `trainees` 20.5 (seuil 1), `traineesImages` 12 (seuil 6)
- rtx-039-c172-virage45-flanc-jour60-soir-provence-ultra-cab : `scintillementFixeP99` 2.777 (seuil 1), `scintillementMouvementP99` 1.640 (seuil 1.500), `grain` 2.319 (seuil 1.500), `grainFige` 2.215 (seuil 1.500), `trainees` 25.0 (seuil 1), `traineesImages` 14 (seuil 6)
- rtx-048-c172-descente-travers-nuageux-coucher-provence-ultra-chg : `scintillementMouvementP99` 1.917 (seuil 1.500), `bandes` 0.057 (seuil 0.050), `sautes` 1.562 (seuil 1), `sautesNombre` 5 (seuil 0), `trainees` 35.4 (seuil 1), `traineesImages` 21 (seuil 6), `clignotementLointain` 32.0 (seuil 1)
- rtx-059-f15-rapide-dessus-jour30-midi-provence-ultra-ext : `sautes` 8.798 (seuil 1), `sautesNombre` 4 (seuil 0), `clignotementLointain` 90.9 (seuil 1)
- rtx-066-f15-rapide-alt6km-nuageux-aube-provence-ultra-chg : `sautes` 2.814 (seuil 1), `sautesNombre` 11 (seuil 0), `clignotementLointain` 552 (seuil 1), `pompage` 0.061 (seuil 0.050)
- rtx-076-f15-montee5000-dessus-tempete-soir-provence-ultra-chg : `scintillementMouvementP99` 1.770 (seuil 1.500), `grain` 1.630 (seuil 1.500), `grainFige` 1.580 (seuil 1.500), `sautes` 1.860 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 65.9 (seuil 1), `traineesImages` 36 (seuil 6), `clignotementLointain` 90.6 (seuil 1), `pompage` 0.063 (seuil 0.050)
- rtx-087-f15-pique25-dans-reelle-nuit-provence-ultra-cab : `bandes` 0.128 (seuil 0.050), `trainees` 14.9 (seuil 1), `traineesImages` 19 (seuil 6)
- rtx-092-f15-pique25-dessus-jour60-coucher-provence-ultra-ext : `scintillementFixe` 0.701 (seuil 0.500), `scintillementFixeP99` 5.449 (seuil 1), `scintillementMouvement` 1.621 (seuil 0.750), `scintillementMouvementP99` 6.588 (seuil 1.500), `grain` 4.105 (seuil 1.500), `grainFige` 3.896 (seuil 1.500), `sautes` 3.864 (seuil 1), `sautesNombre` 23 (seuil 0), `trainees` 2.542 (seuil 1)
- rtx-099-f15-pique25-alt12km-jour100-aube-provence-ultra-chg : `sautes` 3.290 (seuil 1), `sautesNombre` 3 (seuil 0), `clignotementLointain` 560 (seuil 1), `monteeIrregularite` 0.552 (seuil 0.500)
- rtx-104-f15-virage-serre-dans-jour100-midi-provence-ultra-cab : `scintillementMouvement` 1.527 (seuil 0.750), `scintillementMouvementP99` 3.209 (seuil 1.500), `sautes` 2.075 (seuil 1), `sautesNombre` 4 (seuil 0), `trainees` 4.544 (seuil 1), `traineesImages` 13 (seuil 6), `pompage` 0.266 (seuil 0.050)
- rtx-116-r44-stationnaire-sous-jour60-nuit-provence-ultra-ext : `grain` 3.218 (seuil 1.500), `grainFige` 3.193 (seuil 1.500), `trainees` 3.654 (seuil 1)
- rtx-122-r44-stationnaire-flanc-tempete-midi-provence-ultra-ext : `bandes` 0.073 (seuil 0.050), `trainees` 7.151 (seuil 1)
- intel-014-c172-descente-dessus1500-jour60-aube-campagne-bas-ext : `grain` 2.039 (seuil 1.500), `grainFige` 2.039 (seuil 1.500)
- intel-005-f15-montee5000-flanc-tempete-nuit-campagne-bas-chg : `scintillementMouvementP99` 6.087 (seuil 1.500), `sautes` 55.5 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 2.508 (seuil 1), `pompage` 0.081 (seuil 0.050)
- intel-008-f15-virage-serre-alt12km-reelle-midi-campagne-moyen-chg : `pompage` 0.060 (seuil 0.050)
- intel-011-f15-montee5000-travers-nuageux-coucher-campagne-moyen-cab : `scintillementFixeP99` 1.724 (seuil 1), `scintillementMouvementP99` 2.004 (seuil 1.500), `grain` 3.229 (seuil 1.500), `grainFige` 3.023 (seuil 1.500), `lignesH` 3.848 (seuil 0.700), `sautes` 42.9 (seuil 1), `sautesNombre` 3 (seuil 0), `trainees` 20.2 (seuil 1), `traineesImages` 8 (seuil 6)
- intel-010-c172-virage30-dans-jour100-soir-campagne-haut-ext : `scintillementFixeP99` 1.295 (seuil 1), `bandes` 0.074 (seuil 0.050), `trainees` 12.4 (seuil 1)
- intel-021-c172-virage45-flanc-tempete-soir-campagne-haut-cab : `trainees` 5.181 (seuil 1)
- intel-025-f15-rapide-sous-jour60-nuit-campagne-haut-chg : `trainees` 4.798 (seuil 1), `traineesImages` 9 (seuil 6)
- intel-018-r44-stationnaire-dans-reelle-coucher-campagne-haut-chg : `scintillementFixeP99` 1.415 (seuil 1)
- intel-020-f15-virage-serre-dessus-jour30-nuit-campagne-ultra-ext : `grain` 2.487 (seuil 1.500), `grainFige` 2.454 (seuil 1.500), `trainees` 9.870 (seuil 1), `traineesImages` 10 (seuil 6), `clignotementLointain` 32.6 (seuil 1), `pompage` 0.066 (seuil 0.050)
- intel-004-r44-stationnaire-dessus-nuageux-aube-campagne-ultra-ext : `grain` 1.878 (seuil 1.500), `grainFige` 1.834 (seuil 1.500)
- intel-019-c172-montee-travers-nuageux-soir-provence-bas-chg : `sautes` 20.6 (seuil 1), `sautesNombre` 1 (seuil 0)
- intel-017-c172-virage30-sous-tempete-aube-provence-moyen-cab : `bandes` 0.079 (seuil 0.050)
- intel-026-c172-palier-flanc-jour100-midi-provence-moyen-ext-ev-resolution : `scintillementFixeP99` 2.305 (seuil 1), `scintillementMouvement` 0.773 (seuil 0.750), `scintillementMouvementP99` 6.443 (seuil 1.500), `grain` 2.182 (seuil 1.500), `grainFige` 2.106 (seuil 1.500), `sautes` 1.001 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 6.869 (seuil 1)
- intel-002-f15-rapide-dans-jour60-soir-provence-moyen-ext : `scintillementFixeP99` 1.548 (seuil 1), `scintillementMouvement` 1.368 (seuil 0.750), `scintillementMouvementP99` 2.432 (seuil 1.500), `sautes` 5.194 (seuil 1), `sautesNombre` 3 (seuil 0), `trainees` 21.6 (seuil 1), `traineesImages` 10 (seuil 6)
- intel-013-r44-stationnaire-flanc-jour30-soir-provence-moyen-chg : `scintillementFixeP99` 3.605 (seuil 1), `scintillementMouvementP99` 2.053 (seuil 1.500), `grain` 2.722 (seuil 1.500), `grainFige` 2.630 (seuil 1.500), `trainees` 1.313 (seuil 1)
- intel-003-c172-descente-travers-jour100-coucher-provence-haut-chg : `scintillementFixeP99` 1.973 (seuil 1), `scintillementMouvementP99` 3.114 (seuil 1.500), `grain` 2.716 (seuil 1.500), `grainFige` 2.614 (seuil 1.500), `trainees` 20.2 (seuil 1), `traineesImages` 9 (seuil 6)
- intel-007-f15-pique25-alt6km-jour30-aube-provence-haut-cab : `scintillementFixe` 1.267 (seuil 0.500), `scintillementFixeP99` 8.312 (seuil 1), `scintillementMouvement` 1.455 (seuil 0.750), `scintillementMouvementP99` 4.002 (seuil 1.500), `grain` 1.608 (seuil 1.500), `sautes` 4.069 (seuil 1), `sautesNombre` 5 (seuil 0), `trainees` 3.828 (seuil 1), `clignotementLointain` 72.3 (seuil 1), `monteeIrregularite` 2.631 (seuil 0.500)
- intel-016-f15-pique25-alt12km-nuageux-midi-provence-haut-ext : `scintillementFixeP99` 1.398 (seuil 1), `sautes` 10.7 (seuil 1), `sautesNombre` 3 (seuil 0), `trainees` 10.5 (seuil 1), `traineesImages` 9 (seuil 6), `clignotementLointain` 47.4 (seuil 1)
- intel-006-c172-palier-dessus1500-reelle-nuit-provence-ultra-cab : `scintillementFixe` 1.013 (seuil 0.500), `sautes` 2.874 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 23.0 (seuil 1), `clignotementLointain` 27.4 (seuil 1)
- intel-012-c172-virage45-dessus-jour60-midi-provence-ultra-chg : `scintillementFixeP99` 2.096 (seuil 1), `scintillementMouvement` 1.500 (seuil 0.750), `scintillementMouvementP99` 4.288 (seuil 1.500), `sautes` 2.889 (seuil 1), `sautesNombre` 7 (seuil 0), `trainees` 14.7 (seuil 1), `traineesImages` 8 (seuil 6)
- intel-022-f15-montee5000-dessus1500-jour100-aube-provence-ultra-chg : `scintillementFixe` 0.884 (seuil 0.500), `scintillementFixeP99` 5.623 (seuil 1), `scintillementMouvement` 1.360 (seuil 0.750), `scintillementMouvementP99` 4.377 (seuil 1.500), `grain` 2.873 (seuil 1.500), `grainFige` 2.559 (seuil 1.500), `trainees` 11.2 (seuil 1), `clignotementLointain` 6.126 (seuil 1), `monteeIrregularite` 0.570 (seuil 0.500)
- iphone-001-c172-montee-sous-jour30-midi-campagne-bas-cab : `scintillementMouvementP99` 1.538 (seuil 1.500)
- iphone-014-c172-descente-dessus1500-jour60-aube-campagne-bas-ext : `grain` 2.959 (seuil 1.500), `grainFige` 2.959 (seuil 1.500)
- iphone-005-f15-montee5000-flanc-tempete-nuit-campagne-bas-chg : `scintillementMouvementP99` 3.484 (seuil 1.500), `grain` 1.917 (seuil 1.500), `grainFige` 1.698 (seuil 1.500), `sautes` 53.7 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 59.6 (seuil 1), `traineesImages` 14 (seuil 6), `pompage` 0.082 (seuil 0.050)
- iphone-008-f15-virage-serre-alt12km-reelle-midi-campagne-moyen-chg : `pompage` 0.051 (seuil 0.050)
- iphone-011-f15-montee5000-travers-nuageux-coucher-campagne-moyen-cab : `scintillementFixeP99` 3.137 (seuil 1), `scintillementMouvement` 1.688 (seuil 0.750), `scintillementMouvementP99` 6.368 (seuil 1.500), `grain` 3.641 (seuil 1.500), `grainFige` 3.182 (seuil 1.500), `lignesH` 7.004 (seuil 0.700), `sautes` 44.4 (seuil 1), `sautesNombre` 3 (seuil 0), `trainees` 12.7 (seuil 1), `traineesImages` 9 (seuil 6)
- iphone-010-c172-virage30-dans-jour100-soir-campagne-haut-ext : `scintillementFixeP99` 1.502 (seuil 1), `bandes` 0.057 (seuil 0.050), `trainees` 13.9 (seuil 1), `traineesImages` 8 (seuil 6)
- iphone-021-c172-virage45-flanc-tempete-soir-campagne-haut-cab : `scintillementFixeP99` 1.088 (seuil 1), `trainees` 3.839 (seuil 1)
- iphone-025-f15-rapide-sous-jour60-nuit-campagne-haut-chg : `scintillementMouvementP99` 2.528 (seuil 1.500), `grain` 2.855 (seuil 1.500), `grainFige` 2.823 (seuil 1.500), `lignesH` 0.774 (seuil 0.700), `trainees` 5.143 (seuil 1), `traineesImages` 8 (seuil 6)
- iphone-018-r44-stationnaire-dans-reelle-coucher-campagne-haut-chg : `scintillementFixeP99` 1.441 (seuil 1), `grain` 1.876 (seuil 1.500), `grainFige` 1.726 (seuil 1.500)
- iphone-015-f15-rapide-alt6km-jour100-nuit-campagne-ultra-cab : `trainees` 3.892 (seuil 1), `traineesImages` 7 (seuil 6)
- iphone-020-f15-virage-serre-dessus-jour30-nuit-campagne-ultra-ext : `scintillementMouvementP99` 4.302 (seuil 1.500), `grain` 2.744 (seuil 1.500), `grainFige` 2.718 (seuil 1.500), `trainees` 7.103 (seuil 1), `traineesImages` 10 (seuil 6), `pompage` 0.064 (seuil 0.050)
- iphone-004-r44-stationnaire-dessus-nuageux-aube-campagne-ultra-ext : `scintillementFixeP99` 1.188 (seuil 1), `grain` 3.633 (seuil 1.500), `grainFige` 3.563 (seuil 1.500), `lignesH` 1.981 (seuil 0.700), `trainees` 1.066 (seuil 1)
- iphone-019-c172-montee-travers-nuageux-soir-provence-bas-chg : `sautes` 15.6 (seuil 1), `sautesNombre` 1 (seuil 0)
- iphone-023-f15-virage-serre-alt6km-jour60-coucher-provence-bas-cab : `scintillementMouvement` 0.774 (seuil 0.750), `scintillementMouvementP99` 2.726 (seuil 1.500)
- iphone-017-c172-virage30-sous-tempete-aube-provence-moyen-cab : `bandes` 0.114 (seuil 0.050), `trainees` 1.253 (seuil 1)
- iphone-026-c172-palier-flanc-jour100-midi-provence-moyen-ext-ev-resolution : `scintillementFixeP99` 2.912 (seuil 1), `scintillementMouvement` 0.780 (seuil 0.750), `scintillementMouvementP99` 3.356 (seuil 1.500), `grain` 1.963 (seuil 1.500), `grainFige` 1.842 (seuil 1.500), `bandes` 0.070 (seuil 0.050), `sautes` 9.703 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 6.482 (seuil 1)
- iphone-002-f15-rapide-dans-jour60-soir-provence-moyen-ext : `scintillementFixeP99` 2.847 (seuil 1), `scintillementMouvement` 1.440 (seuil 0.750), `scintillementMouvementP99` 2.737 (seuil 1.500), `sautes` 5.112 (seuil 1), `sautesNombre` 4 (seuil 0), `trainees` 20.5 (seuil 1), `traineesImages` 10 (seuil 6)
- iphone-013-r44-stationnaire-flanc-jour30-soir-provence-moyen-chg : `scintillementFixe` 0.737 (seuil 0.500), `scintillementFixeP99` 4.939 (seuil 1), `scintillementMouvementP99` 3.118 (seuil 1.500), `grain` 2.514 (seuil 1.500), `grainFige` 2.101 (seuil 1.500)
- iphone-003-c172-descente-travers-jour100-coucher-provence-haut-chg : `scintillementFixe` 1.543 (seuil 0.500), `scintillementFixeP99` 6.684 (seuil 1), `scintillementMouvement` 2.813 (seuil 0.750), `scintillementMouvementP99` 7.689 (seuil 1.500), `grain` 3.024 (seuil 1.500), `grainFige` 2.637 (seuil 1.500), `sautes` 2.858 (seuil 1), `sautesNombre` 7 (seuil 0), `trainees` 2.543 (seuil 1)
- iphone-007-f15-pique25-alt6km-jour30-aube-provence-haut-cab : `scintillementFixe` 2.642 (seuil 0.500), `sautes` 2.046 (seuil 1), `sautesNombre` 1 (seuil 0), `trainees` 1.605 (seuil 1), `clignotementLointain` 44.9 (seuil 1)
- iphone-016-f15-pique25-alt12km-nuageux-midi-provence-haut-ext : `scintillementFixe` 1.287 (seuil 0.500), `clignotementLointain` 30.8 (seuil 1)
- iphone-006-c172-palier-dessus1500-reelle-nuit-provence-ultra-cab : `scintillementFixe` 4.458 (seuil 0.500), `trainees` 3.762 (seuil 1), `clignotementLointain` 103 (seuil 1)
- iphone-012-c172-virage45-dessus-jour60-midi-provence-ultra-chg : `sautes` 1.057 (seuil 1), `sautesNombre` 1 (seuil 0)
- iphone-022-f15-montee5000-dessus1500-jour100-aube-provence-ultra-chg : `scintillementFixe` 1.955 (seuil 0.500), `scintillementFixeP99` 11.1 (seuil 1), `scintillementMouvement` 2.167 (seuil 0.750), `scintillementMouvementP99` 7.712 (seuil 1.500), `grain` 6.395 (seuil 1.500), `grainFige` 5.687 (seuil 1.500), `trainees` 3.664 (seuil 1), `clignotementLointain` 2.723 (seuil 1), `monteeIrregularite` 0.905 (seuil 0.500)
- mj-004-rtx-c172-palier-sous-jour60-coucher-campagne-moyen-ext-j3 : `grain` 1.668 (seuil 1.500), `grainFige` 1.626 (seuil 1.500), `trainees` 11.3 (seuil 1)
- mj-001-rtx-c172-palier-flanc-jour60-midi-campagne-ultra-ext-j3 : `scintillementFixeP99` 1.233 (seuil 1), `grain` 11.3 (seuil 1.500), `grainFige` 11.1 (seuil 1.500), `lignesH` 16.9 (seuil 0.700), `trainees` 35.3 (seuil 1), `traineesImages` 38 (seuil 6)
- mj-003-rtx-f15-rapide-dessus-nuageux-midi-campagne-ultra-cab-j3 : `bandes` 0.058 (seuil 0.050), `trainees` 6.516 (seuil 1), `traineesImages` 10 (seuil 6)
- mj-002-rtx-c172-virage30-flanc-jour100-soir-provence-haut-cab-j3 : `trainees` 9.054 (seuil 1), `traineesImages` 8 (seuil 6)
- mj-005-iphone-c172-palier-flanc-jour60-midi-campagne-ultra-ext-j3 : `scintillementFixeP99` 1.351 (seuil 1), `scintillementMouvementP99` 1.981 (seuil 1.500), `grain` 10.2 (seuil 1.500), `grainFige` 10.1 (seuil 1.500), `lignesH` 19.5 (seuil 0.700), `trainees` 9.228 (seuil 1), `traineesImages` 7 (seuil 6)

### Échecs (avant) : 1

- rtx-086-f15-pique25-sous-jour100-midi-provence-moyen-ext : erreur : page.evaluate: Error: pilote : trajectoire à -115.2 m du sol (rtx-086-f15-pique25-sous-jour100-midi-provence-moyen-ext)
