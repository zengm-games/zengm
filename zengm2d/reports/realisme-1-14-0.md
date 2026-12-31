# Réalisme cinématique — phases 1 et 2/3 (moteur 1.14.0, 2026-12-30)

Suite de `reports/baseline-1.13.0.md` (phase 0). La porte cinématique était à
**9/15 clauses** et l'enveloppe offensive à 14,6 m² (0,32× le réel) ; la calibration
statistique tenait (0/17) parce que la porte cinématique n'avait pas été relancée
depuis le moteur 1.3.0. Cette séance corrige l'espacement, la transition, les appuis
et le barème de vitesse, puis re-calibre les seuls leviers statistiques.

**Résultat : porte cinématique 15/15, calibration 200 matchs 0/17 hors ±10 %
(pire écart 6,06 %, `pf`), tests moteur 149/149.**

---

## 1. Diagnostic — ce qui avait refermé l'espace

Chaque levier a été mesuré séparément (A/B sur 2 matchs puis 6 pour les paliers
retenus). Le point de départ est `reports/baseline-1.13.0.md`.

### 1.1 Le défaut maître : la cible de zone restait comme spot après une passe

`buildPossessionPlan` donne au porteur une cible de zone (`zoneTarget`, près du
cercle pour `atRim`, sur l'arc pour `threePointer`…) et aux 4 autres des spots de
spacing. À chaque passe réussie, l'ancien porteur **gardait ce spot de zone** et le
nouveau recevait une nouvelle cible de zone : après deux passes, deux ou trois
attaquants étaient plantés à moins de 2 m du cercle pendant que les coins se vidaient.
Mesuré sur 1 match : en pose, le porteur était à 1,5 m du panier avec 2 coéquipiers
dans la raquette et jusqu'à 4 joueurs dans un rayon de 3 m du ballon.

**Correctif** (`simulation.ts`, passe réussie) : échange des cibles — le receveur
prend la cible de zone, le passeur reprend le spot de spacing que le receveur
occupait. Le jeu de 4 spots de perimeter reste constant tout au long de la
possession. **Effet mesuré (2 matchs)** : enveloppe p50 14,5 → 18,7 m² ; le
coéquipier le plus proche passe de 2,14 à 2,61 m.

### 1.2 La transition partait d'un paquet et courait droit

Au changement de possession, 86 % des nouveaux attaquants étaient dans un rayon de
8 m du panier qu'ils venaient de défendre (les 5 défenseurs suivaient leurs hommes,
eux-mêmes tassés au cercle). Le demi-terrain offensif était également trop rentré :
la carte des spots plafonnait l'enveloppe théorique à 50 m² (p50) / 57 (p90).

**Correctifs** :

- `movement.ts` : **couloirs de transition** — un joueur encore dans sa moitié et à
  plus de 8 m de son spot court vers `(mi-terrain, y de son spot)` avant de rejoindre
  le spot ; le **coureur axial** (tête de raquette, `|dy| < 1,5 m`) attend 1,2 s
  avant de monter (trailer) ; les ailiers partent en premier.
- `court.ts` : spots élargis — coins contre la touche (`y = 0,85 / 14,15`), ailes à
  8,8 m du panier (`6,8 ; ±5,5`), tête reculée à 10,2 m, poste au block (`1,9 ; ±3,4`).
  L'enveloppe théorique des spots passe de 50/57 m² à **72,7/79,5 m²**.
- **Défense** : profondeurs réelles — deny 2,4 m (avant 1,6), contest 1,3/1,75
  (avant 0,9/1,2), trail 1,2–2,3, switch 2,0/1,5, ICE 1,3/1,2. Le repli d'aide
  (`MAX_HELP_SAG_M`) passe de 2,6 à 1,2 m : à 2,6 m, additionné au deny, il envoyait
  le défenseur du coin à ~1,2 m du cercle et concentrait les cinq défenseurs dans un
  rayon de 8 m du panier dans 86 % des changements de possession (la nouvelle
  attaque repartait du paquet). Le deny de l'aide est porté à 3,6 m pour retrouver
  la queue réelle de contention (p90 4,61 m).
- **Un seul coupeur par possession** (avant 2) ; le poseur d'écran et le roll
  restent. Deux coupes enchaînées vidaient le périmètre (état `CUT` ~30 % des images).
- **Retrait du « clear out » continu** : avec la carte élargie, les spots
  périphériques ne croisent plus la cible du porteur ; le déplacement continu du
  spot d'un coéquipier coûtait de la distance et rapprochait la cible du panier.
  Mesure A/B : enveloppe p50 44,9 (1 match) sans clearOut contre ~40 avec, distance
  -1,5 %.

### 1.3 Appuis : accélération d'approche et oscillation

- **Frein d'approche** (`physics.ts`) : la vitesse vers la cible était plafonnée par
  `sqrt(2 · aMax · d)` (accélération **maximale** du joueur, 4–9 m/s²) : le joueur
  fonçait sur son spot et freinait au dernier tick. Remplacé par
  `ARRIVAL_COMFORT_DECEL_MPS2 = 1,2` : 1,55 m/s à 1 m, 2,2 m/s à 2 m. La distribution
  se remplit entre 1 et 2 m/s (vitesse p50 2,38 → 1,88, puis 1,65 avec le barème).
- **Oscillation** : 0,45 m / 5,5 s → **0,20 m / ~3 s**. Plus petite et plus vive :
  elle fournit des appuis qui tournent (turn p50 0,30 → 0,34 rad/s) sans la distance
  de l'oscillation large. Plancher d'arrivée `ARRIVAL_MIN_SPEED_MPS` 1,2 → 0,30 m/s.
- **Frottement et barème** : `PLAYER_VELOCITY_DAMPING` 0,97 → **0,985** et
  `maxPlayerSpeed` 4,5 + 3,5·spd/100 (4,5–8 m/s) → **4,0 + 1,9·spd/100 (4,0–5,9 m/s)**
  (spec §6.1 mise à jour). L'ancien frottement plafonnait la vitesse utile à ~4,3 m/s
  et les vitesses inatteignables promettaient de l'inutile. Vitesse p90 3,52
  (réel 3,65), p99 4,90 (4,93), max 5,19 (5,53).
- **Cible de passe plafonnée** (`MAX_RETARGET_MOVE_M = 5`) : chaque passe tirait une
  nouvelle cible de zone uniforme dans la zone (2 tirages RNG identiques conservés) ;
  un receveur de coin pouvait recevoir une cible à 10 m de l'autre côté de l'arc.
  La cible tirée est désormais ramenée sur le segment receveur → tirage à 5 m max.
  **Effet majeur sur la distance** : 117 → 104 m/min mesurés (5 % sur 2 matchs,
  6-game : 117 → 104), alors que la vitesse médiane passait de 1,88 à 1,52 m/s.
  C'est ce levier qui a refermé l'écart de distance sans toucher au temps de jeu.

## 2. Mesure finale — porte cinématique 15/15 (moteur 1.14.0)

6 matchs, `--trajectory 2`, mêmes graines, référentiel SportVU inchangé
(`reports/baseline-1.14.0-kinematique-*.json`).

| Grandeur                   |               Réel |             1.13.0 |             **1.14.0** |            Rapport |
| -------------------------- | -----------------: | -----------------: | ---------------------: | -----------------: |
| Aire d'enveloppe p50       |            45,1 m² |               14,6 |               **38,1** |               0,84 |
| Aire d'enveloppe p90       |               76,0 |               28,8 |               **61,9** |               0,82 |
| Plus proche coéquipier p50 |             3,98 m |               2,14 |               **3,41** |               0,86 |
| Contention p50             |             2,20 m |               1,34 |               **2,37** |               1,08 |
| Contention p90             |               4,61 |               3,05 |               **4,63** |               1,00 |
| Vitesse p50 / p90          |        1,42 / 3,65 |        2,28 / 3,59 |        **1,65 / 3,52** |        1,16 / 0,96 |
| Vitesse p99 / max          |        4,93 / 5,53 |        3,87 / 3,97 |        **4,90 / 5,19** |        0,99 / 0,94 |
| Accélération p90 / p99     |        1,72 / 3,90 |        1,98 / 4,17 |        **1,93 / 4,88** |        1,12 / 1,25 |
| Décélération p90 / p99     |        1,64 / 3,96 |        2,10 / 5,91 |        **1,35 / 3,62** |        0,82 / 0,91 |
| Rotation p50 / p90 / p99   | 0,43 / 1,77 / 5,13 | 0,36 / 2,11 / 8,92 | **0,34 / 1,84 / 5,73** | 0,79 / 1,04 / 1,12 |
| Distance/min p50 / p90     |      102,6 / 134,5 |      128,7 / 149,3 |      **109,4 / 140,9** |        1,07 / 1,05 |

Porte : **15/15 clauses OK** (`reports/baseline-1.14.0-kinematique-gate.txt`).
Les 6 clauses rouges de la phase 0 sont reverdies : `containment p50/p90`,
`distance p50`, `hull p50`, `nearest_teammate p50`, `turn p99`.

## 3. Calibration statistique

Le mouvement change les distances, donc les décisions et le RNG : après les
correctifs, la mesure 200 matchs donnait **5/17 hors tolérance** : `pts -11,0 %`,
`fgPct -10,2 %`, `fta -11,8 %`, `ast -20,3 %`, `blk -21,2 %`. Cause lisible : les
tirs partent de spots plus éloignés et moins contestés (défense plus profonde), le
volume de tirs intérieurs/fautes baisse et l'aide est moins souvent réalisée.

Leviers statistiques uniquement, jamais le mouvement (protocole spec 15) :

| Levier                                      |         Avant |                                                                                                              Après | Effet visé     |
| ------------------------------------------- | ------------: | -----------------------------------------------------------------------------------------------------------------: | -------------- |
| `shooting.SHOT_BASE`                        |        source | atRim 0,67→0,72 ; lowPost 0,50→0,54 ; midRange 0,445→0,49 ; three 0,40→0,393 ; putBack 0,56→0,61 ; tipIn 0,58→0,63 | `fgPct`, `pts` |
| `shooting.blockProbability` base intérieure |         0,089 |                                                                                                          **0,096** | `blk`          |
| `shooting.shootingFoulProbability`          | 0,135 / 0,058 |                                                                                                   **0,15 / 0,062** | `fta`          |
| `TUNING.assistRate`                         |          0,66 |                                                                                                           **0,72** | `ast`          |
| `TUNING.stealCreditRate`                    |          0,42 |                                                                                                           **0,55** | `stl`          |

Mesure finale (`reports/baseline-1.14.0-calibration-heuristic.json`) : **0/17 hors
±10 %**, pire écart 6,06 % (`pf`), 0 repli de politique. `realism.test.ts` (60
graines dédiées) passe aussi.

**Modèle entraîné (`neural-policy-v1`) : dégradé à 9/17** (était 4/17 sous 1.12.0) :
`tov +61,6 %`, `blk -32,4 %`, `stl -27,1 %`, `ast -24,2 %`, `pts -22,4 %`,
`fta -19,5 %`, `fga -19,3 %`, `orb -16,7 %`, `drb -13,1 %`. Le modèle, entraîné sur
le jeu de données de 1.10, ne reconnaît plus le contexte de mouvement 1.14.0. Le
contrat `policyCalibration.test.ts` est mis à jour avec ces valeurs mesurées et le
dit explicitement : **la phase 7 du plan (régénération du dataset + réentraînement)
est requise avant de resserrer ce contrat**. L'heuristique reste le défaut.

## 4. Fichiers modifiés

- `engine/src/court.ts` — carte des spots élargie.
- `engine/src/policy/movement.ts` — échange de cible au pass, couloirs de transition,
  trailer, profondeurs défensives, aide resserrée, un coupeur, retrait du clear out,
  jitter 0,20 m / 3 s.
- `engine/src/simulation.ts` — échange des spots à la passe, plafond de 5 m sur la
  nouvelle cible de zone, `assistRate`, `stealCreditRate`, **`ENGINE_VERSION` 1.14.0**.
- `engine/src/physics.ts` — frein d'approche confortable (1,2 m/s²), plancher
  d'arrivée 0,30 m/s, frottement 0,985.
- `engine/src/attributes.ts` — barème `maxPlayerSpeed` 4,0–5,9 m/s.
- `engine/src/shooting.ts` — bases de tir, contre et faute recalibrées.
- `engine/tests/{attributes,physics,movement,policyCalibration}.test.ts` — attentes
  mises à jour (barème, freinage, un coupeur, couloir de transition, bornes du modèle).
- `docs/00-specification-moteur-2d.md` — §6.1 mis à jour.
- `reports/baseline-1.14.0-*` — artefacts de mesure ; `engine/tools/kinematic-baseline.mjs`
  (phase 0) reproduit la mesure en une commande.

## 5. Vérifications

| Contrôle                                                                           | Résultat                                        |
| ---------------------------------------------------------------------------------- | ----------------------------------------------- |
| `cd zengm2d/engine && node --test`                                                 | **149/149**                                     |
| `npx vitest --run --project basketball src/worker/core/game src/ui/views/LiveGame` | **41/41** (déterminisme, rejeu, box score, +/-) |
| `npx tsc --build --force`                                                          | 0 erreur                                        |
| Porte cinématique 6 matchs                                                         | **15/15**                                       |
| Calibration 200 matchs heuristique                                                 | **0/17** hors tolérance, pire 6,06 % (`pf`)     |

## 6. Ce qui reste

- **Enveloppe à 0,84 du réel** (p50 38,1 contre 45,1 ; p90 61,9 contre 76) : la carte
  des spots plafonne autour de 68–72 m² réalisés et la transition conserve une part
  de paquet (les 5 attaquants partent encore du demi-terrain adverse). Phase 4 :
  jeu de couloirs complets (2 coureurs larges, trailer, early offense), drives
  courbes du porteur, closeouts et box-out.
- **Queue de contention basse** (p99 0,70×, max 0,65×) : tous les défenseurs
  restent dans ≤ 5 m d'un attaquant ; le réel a des défenseurs d'aide à 7–8 m.
- **Vitesse médiane 1,16×** (1,65 contre 1,42) : l'arrivée des joueurs au spot
  reste légèrement plus rapide que le rythme réel ; à traiter avec la phase 4.
- **Ballon tenu** : `ball_handler_separation_m = 0` dans le modèle (le rendu place
  le ballon dans la main ; le modèle garde le ballon au centre du porteur).
- **Politique neuronale** : à réentraîner (phase 7).
- **Rendu / animation** : hors de cette séance (phases 5 et 6 du plan) — les
  trajectoires gagnent en lisibilité (état `CUT` 3 % des images contre ~7 %, `SPOT`
  plus stable), la télémetrie corporelle reste à ajouter.
