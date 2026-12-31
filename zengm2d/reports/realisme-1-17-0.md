# Phase 7 — politique neuronale réentraînée (moteur 1.17.0, 2026-12-30)

Dernière étape du plan réalisme : le modèle `neural-policy-v1` chargé par le moteur
était `policy-v4`, entraîné sur `basket-v6` avec le **moteur 1.10.0**. Depuis, le
mouvement a changé quatre fois (1.11 → 1.16) et le modèle, qui ne reconnaissait
plus le contexte, était tombé à **8/17 stats hors bornes** (tov +54,1 %, blk -36,7 %,
ast +23,4 %, fta -22,1 %, pts -21,3 %, stl -21,3 %, orb -11,9 %, fga -16,2 %).

## 1. Dataset `basket-v8` (moteur 1.16.0)

Généré avec le moteur courant :
`.venv/bin/python data/generate_dataset.py --games 60 --seed-base 9000 --dataset-id basket-v8 --stride 24`

- 60 matchs (42 train / 9 val / 9 test), **69 877 échantillons** (48 910 / 10 482 / 10 485)
- schéma `zengm2d.dataset.v2`, features v3 (144), 13 actions, label heuristic
- moteur : `1.16.0` (état avant le bump de version de la politique)

## 2. Entraînement `policy-v6`

`.venv/bin/python train/train_policy.py --dataset-dir data/datasets/basket-v8 --name policy-v6 --epochs 160`

- **accuracy 0,477** (baseline marginale 0,167, gain 0,309) contre **0,382** pour
  `policy-v4` ; macro-F1 0,304 (0,248) ; KL moyen 1,29
- tête de valeur : MAE 1,153 contre baseline 1,146 (-0,6 %) — non utilisée par la
  politique de jeu, signalée honnêtement dans `model-card.json`
- poids : `ml/models/policy-v6/weights/weights.json` (schéma `zengm2d.nn.v1`,
  `feature-schema.v3`)

## 3. Calibration mesurée

| Échantillon                                                                                 | `heuristic-v1`                | `neural-policy-v1` (policy-v6)         |
| ------------------------------------------------------------------------------------------- | ----------------------------- | -------------------------------------- |
| 60 matchs (contrôle candidat)                                                               | —                             | **0/17**, pire 4,65 % (`drb`)          |
| 200 matchs (`baseline-1.17.0-calibration-heuristic.json`, `calibration-neural-1.17.0.json`) | **0/17**, pire 8,17 % (`stl`) | **0/17**, pire 8,1 % (`stl`)           |
| 30 graines du test de contrat                                                               | —                             | pire **15,3 %** (`blk`), reste ≤ 6,8 % |

Le contrat `engine/tests/policyCalibration.test.ts` est resserré sur ces mesures
(bornes = max des deux échantillons + ~3 points : `pts 0,06`, `blk 0,19`, etc.)
et son en-tête documente l'état 1.15.0 (8/17) et l'état 1.17.0 (0/17).

## 4. Promotion

- `engine/src/policy/weights.ts` charge désormais
  `ml/models/policy-v6/weights/weights.json` (`NEURAL_POLICY_WEIGHTS_PATH`).
- `engine/cli.ts` (deux chemins par défaut), `render/pixi/tools/build-pixi.mjs`
  (trajectoire démo neurale) et `zengm2d/tsconfig.json` pointent vers `policy-v6`.
- **`ENGINE_VERSION` 1.17.0** : l'heuristique est inchangée, mais les matchs joués
  en mode `neural` divergent — les rejeux neuronaux 1.16.0 sont explicitement
  refusés plutôt que rejoués faux.
- La démo Pixi a été reconstruite : `trajectory-neural.json` et `trajectory-rl.json`
  régénérés avec le nouveau modèle (rendu vérifié `--gpu` : conforme, 59,9 fps).

## 5. Vérifications

| Contrôle                                                                           | Résultat                                           |
| ---------------------------------------------------------------------------------- | -------------------------------------------------- |
| Porte cinématique 6 matchs (1.17.0)                                                | **15/15** (`baseline-1.17.0-kinematique-gate.txt`) |
| Calibration 200 matchs heuristique                                                 | **0/17** (pire 8,17 %, `stl`)                      |
| Calibration 200 matchs neuronale                                                   | **0/17** (pire 8,1 %, `stl`)                       |
| `cd zengm2d/engine && node --test`                                                 | **150/150**                                        |
| `cd zengm2d/render && node --test`                                                 | **60/60**                                          |
| `npx vitest --run --project basketball src/worker/core/game src/ui/views/LiveGame` | **41/41**                                          |
| `npx tsc --build --force`                                                          | 0 erreur                                           |
| `verify-pixi.mjs --gpu`                                                            | conforme (59,9 fps)                                |

## 6. Plan réalisme — état

Phases 0 à 7 livrées : baseline, espacement/transition (1.14), lissage/appuis et
barème de vitesse (1.14), drives courbes + sécurité sur tir + télémétrie + avatar
articulé (1.15), anticipation de remise en jeu (1.16), politique neuronale
réentraînée (1.17). Reste ouvert, hors plan initial : l'early offense complète
(enveloppe 0,90× / 0,85× du réel, contention p99 0,70×, vitesse médiane 1,17×) et
le saut des rebondeurs / phase de dribble exportée pour le rendu.

## 7. A/B testé puis rejeté : aide profonde côté faible (free safety)

Piste pour combler le dernier écart cinématique (queue de contention p99 4,95 m
contre 7,10 réels, max 5,07 contre 7,81) : un seul défenseur — l'homme dont le
spot assigné est le plus éloigné du panier (> 7,5 m, hors défenseur du porteur) —
lâche son homme pour protéger le cercle (`state HELP`, cible stable sur la
possession). Mesures 6 matchs :

- **gain** : contention p99 **4,95 → 6,12 m** (0,86× du réel), max **5,07 → 6,97**
  (0,89×), p50/p90 2,43/4,61 ;
- **coût** : enveloppe p50 40,5 → 39,3 m², coéquipier le plus proche 3,74 → 3,56 m,
  distance/min 110,1 → 112,0 ; `stl` heuristique +12,1 % (recalé à
  `stealCreditRate` 0,42 et base de contre 0,093) ;
- **et surtout** : le contrat neuronal 1.17.0 casse (tpa +9,2 %, stl −17,3 % sur
  30 graines). Deux réentraînements successifs sur le comportement 1.18
  (`basket-v9` → `policy-v7`, puis `basket-v10` 100 matchs → `policy-v8`,
  accuracy 0,464 et 0,507) restent à 2/17 en calibration fermée (`fta +15 %`,
  `pf +10,4 %` pour `policy-v8`). Restreindre l'aide au shot clock < 8 s ne
  préserve pas la queue (p99 4,99) et casse le modèle aussi (`drb +11,9 %`).

Décision : **rejeté**, code et poids `policy-v6` inchangés (1.17.0), portes
15/15, calibrations 0/17 et 0/17 conservées. Les jeux `basket-v9/v10` et modèles
`policy-v7/v8` générés pour l'essai ont été supprimés.

Piste suivante si on veut la queue de contention sans casser le modèle : l'aide
profonde doit être **apprise** (phase RL / imitation avec l'aide dans le jeu de
données) plutôt que codée en règle géométrique qui déplace la loi des décisions.
