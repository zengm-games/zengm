# Référence cinématique — moteur 1.13.0 (2026-12-30)

Phase 0 du plan réalisme : figer l'état mesuré du moteur **1.13.0** avant de
toucher au mouvement. Le dernier référentiel cinématique datait du **1.3.0**
(`reports/kinematique-reelle-vs-moteur.md`) ; entre-temps, le moteur a changé
plusieurs fois (espacement, écrans, PnR, couverture défensive, plan de possession,
lecture du profil adverse) et **la cinématique n'avait pas été re-mesurée**.

## 1. Reproductibilité

Nouveau script unique (`engine/tools/kinematic-baseline.mjs`) : calibration
statistique, trajectoires, agrégation, comparaison et porte cinématique en une
commande.

```bash
cd zengm2d/engine
node tools/kinematic-baseline.mjs          # 200 matchs + 6 trajectoires, 15 clauses
# artefacts : reports/baseline-1.13.0-*
```

Il sort 1 si la porte cinématique est rouge. Les trajectoires temporaires sont
supprimées (option `--keep-traj` pour les garder).

Artefacts :

- `reports/baseline-1.13.0-calibration-heuristic.json` (200 matchs, `heuristic-v1`)
- `reports/baseline-1.13.0-kinematique-moteur.json` (6 matchs, `--trajectory 2`, 1 263 possessions retenues, 17 938 s)
- `reports/baseline-1.13.0-kinematique-compare.json`
- `reports/baseline-1.13.0-kinematique-gate.txt`

## 2. Contrat statistique — tenu

200 matchs, `heuristic-v1`, 0 repli de politique : **0/17 stats hors ±10 %**.
Pire écart : `poss` +7,84 %, puis `pts` +7,12 % ; tout le reste ≤ 5,5 %.
Calibration inchangée depuis la séance « lecture adverse » 1.13.0.

## 3. Contrat cinématique — dégradé depuis 1.3.0

Comparaison mesurée au flux SportVU (mêmes 6 matchs de graines, même décimation
`--trajectory 2`, mêmes 15 clauses que la porte — aucune bande n'a été élargie).

### 3.1 Porte cinématique : 9/15 clauses OK

| Clause                      | Moteur 1.13.0 |           Réel | Verdict   |
| --------------------------- | ------------: | -------------: | --------- |
| `speed_mps` p90             |          3,59 |   3,65 (0,98×) | OK        |
| `accel_mps2` p90            |          1,98 |   1,72 (1,15×) | OK        |
| `accel_mps2` p99            |          4,17 |   3,90 (1,07×) | OK        |
| `decel_mps2` p90            |          2,10 |   1,64 (1,28×) | OK        |
| `turn_rate_radps` p50       |          0,36 |   0,43 (0,83×) | OK        |
| `turn_rate_radps` p90       |          2,11 |   1,77 (1,19×) | OK        |
| `containment_m` p50         |      **1,34** |   2,20 (0,61×) | **ROUGE** |
| `containment_m` p90         |      **3,05** |   4,61 (0,66×) | **ROUGE** |
| `distance_per_minute_m` p50 |    **128,70** | 102,60 (1,25×) | **ROUGE** |
| `distance_per_minute_m` p90 |        149,28 | 134,55 (1,11×) | OK        |
| `offense_hull_area_m2` p50  |     **14,55** |  plancher 23,9 | **ROUGE** |
| `nearest_teammate_m` p50    |      **2,14** |  plancher 2,54 | **ROUGE** |
| `speed_mps` p50             |          2,28 |  plancher 0,95 | OK        |
| `decel_mps2` p99            |          5,90 |    plafond 6,8 | OK        |
| `turn_rate_radps` p99       |      **8,92** |    plafond 8,3 | **ROUGE** |

### 3.2 Ce que la mesure dit (écarts à la référence 1.3.0)

| Grandeur                       |     Réel | 1.3.0 | **1.13.0** |        Rapport 1.13.0 |
| ------------------------------ | -------: | ----: | ---------: | --------------------: |
| **Aire d'enveloppe p50**       |  45,1 m² |  26,5 |   **14,6** | **0,32** (était 0,59) |
| Aire d'enveloppe p90           |     76,0 |  36,3 |       28,8 |     0,38 (était 0,48) |
| **Plus proche coéquipier p50** |   3,98 m |  2,82 |   **2,14** | **0,54** (était 0,71) |
| **Contention p50**             |   2,20 m |  2,37 |   **1,33** | **0,61** (était 1,08) |
| Contention p90                 |     4,61 |  4,63 |       3,05 |     0,66 (était 1,00) |
| **Vitesse p50**                | 1,42 m/s |  1,05 |   **2,28** | **1,61** (était 0,74) |
| Vitesse p90                    |     3,65 |  3,60 |       3,59 |                  0,98 |
| Vitesse p99                    |     4,93 |  3,87 |       3,87 |                  0,78 |
| Vitesse max                    |     5,52 |  3,97 |       3,97 |                  0,72 |
| Distance / min p50             |  102,6 m | 102,2 |  **128,7** | **1,25** (était 1,00) |
| Accélération p90               |     1,72 |  1,63 |       1,98 |                  1,15 |
| Décélération p99               |     3,96 |  6,20 |       5,90 |                  1,49 |
| Rotation p90                   |     1,77 |  1,70 |       2,11 |                  1,19 |
| Rotation p99                   |     5,13 |  7,67 |       8,92 |                  1,74 |
| Séparation porteur-ballon p50  |     0,49 |  0,00 |       0,00 |        artefact connu |

Lecture :

1. **Le contrat statistique et le contrat cinématique ont divergé.** Les 17 stats
   sont toujours tenues (0/17), mais le mouvement réel s'est **refermé et
   accéléré** : l'attaque occupe 14,6 m² médians contre 45,1 réels (0,32×, contre
   0,59× en 1.3.0), les joueurs sont plus collés (coéquipier le plus proche 2,14 m
   contre 3,98) et se déplacent plus vite et plus loin (vitesse médiane ×1,61,
   distance/min ×1,25).
2. **La contention est devenue un contact permanent** : les défenseurs sont à
   1,33 m de leur homme au p50 (réel 2,20 ; 1.3.0 : 2,37). Le p90 a chuté dans la
   même proportion (3,05 contre 4,61) : ce n'est plus un jeu de pieds, c'est un
   collage.
3. **Les queues restent brutales** : rotation p99 8,92 rad/s (plafond 8,3) et
   décélération p99 5,90 (plafond 6,8) ; la médiane de vitesse a bondi mais la
   pointe est toujours bornée par le frottement (`speed` p99 0,78×, max 0,72×).
4. **Le ballon tenu est toujours au centre du porteur** dans le modèle
   (`ball_handler_separation_m` = 0) — corrigé au rendu seulement, comme documenté.

### 3.3 Candidats à vérifier en Phase 1 (hypothèses, pas des conclusions)

- `containment_m` 0,61× et `nearest_teammate` 0,54× vont dans le même sens : les
  règles de placement (clear-out, coupes, écrans, `help`) rapprochent tout le monde
  du porteur et de la raquette. Le plan de possession 1.11.0 et la défense 1.10.0
  sont les deux changements majeurs depuis 1.3.0.
- `speed` p50 ×1,61 sans changement du barème de vitesse : le volume de déplacement
  rectiligne a augmenté (le correctif « marche soutenue » est en fait dépassé),
  pas la vitesse de pointe (toujours plafonnée à ~4 m/s par `PLAYER_VELOCITY_DAMPING`).
- La porte cinématique n'avait pas été relancée depuis 1.3.0 ; le script unique
  comble ce trou de procédure.

## 4. Suite

Phase 1 du plan : espacement et transition (remonter `offense_hull_area` et
`nearest_teammate`, desserrer la contention), puis Phase 2 : lissage des appuis
(rotation p99, décélération p99, vitesse médiane). Protocole inchangé : un levier
à la fois, re-mesure 200 matchs, calibration corrigée par `TUNING`/`shooting.ts`
seulement, `ENGINE_VERSION` incrémenté, aucune bande de porte élargie.
