# Vérification — IA v3 : rythme, contraintes tactiques, self-play RL (2026-09-20)

## 1. Rythme : plannedShotAt en entrée + horloge de possession moteur (J7)

| Étape | Mesure (20 matchs, 40 observations) |
|---|---|
| IA v1 + garde-fou (-4 s, doc précédent) | 121 pts / 114 poss |
| IA v2 (134 features incl. rythme) **sans** garde-fou | **148 pts / 131 poss** ❌ (l'argmax d'imitation surestime les classes de tir rares) |
| IA v2 + porte 2 s | 145 pts ❌ (insuffisant) |
| **IA v2 + horloge de possession côté moteur** (`plannedShotAt - 4 s`, appliquée seulement à la politique neurale) | **109.1 pts / 107.4 poss / 93.1 FGA** ✅ (référence 112/99/89, écarts -2.6 % / +8.5 % / +4.6 %) |

Décision d'architecture (J7-ter) : **le modèle propose, le jeu dispose** —
l'horloge de possession est une règle collective du moteur, appliquée à tout
décideur non heuristique. Elle est documentée dans `simulation.ts:maybeDecide`
et testée par la recette de calibration.

Modèle v2 : T1 précision **0.8078** (baseline 0.3301, gain +0.4776), T2 MAE
1.0669 < 1.0862, dataset `basket-v2` (12 228 échantillons, 134 features,
SHA-256 signés, 0 NaN après correction de la garde `undefined` — un
entraînement avait produit des poids NaN, journalisé).

## 2. Contraintes tactiques (J8)

`engine/src/tacticConstraints.ts` traduit les dessins de la vue tactique en
contraintes moteur :

| Dessin | Effet en simulation |
|---|---|
| Flèche passe | passe forcée vers le réceptionneur dessiné (porteur à ≤ 3,5 m du départ) |
| Flèche course | course hors-ballon attribuée au pion le plus proche du tracé |
| Flèche dribble | trajectoire de dribble privilégiée |
| Flèche écran | position d'écran (immobilisation du poseur) |
| Zone | bonus d'ouverture : fenêtres de tir élargies de +0,8 m dans la zone |
| Texte | consigne journalisée dans le play-by-play |

Les tests moteur restent **68/68** avec les contraintes intégrées
(`inAttackZoneBonus`, `forcedPassPid` dans `HeuristicPolicy`).

## 3. Self-play RL (socle MAPPO, J9)

`ml/train/reinforce_selfplay.py` : le modèle joue contre lui-même via le
moteur headless ; récompense = marge de points de l'équipe qui décide ;
REINFORCE avec baseline d'équipe, paramètres partagés entre les 10 agents
(comme MAPPO), warm-start depuis l'imitation.

```
episode 1/6 — score 116-107 — loss -0.0469
episode 2/6 — score 120-105 — loss -0.0178
episode 3/6 — score 135-122 — loss  0.0928
episode 4/6 — score 128-77  — loss -0.1029
episode 5/6 — score 117-115 — loss -0.0078
episode 6/6 — score 125-107 — loss  0.1078
```

Artefacts : `ml/models/policy-rl/weights/weights.json` (format
`zengm2d.nn.v1`, inputSize 134, chargé et inféré par `NeuralNet` : softmax
somme = 1) + `rl-metrics.json`. Le poids RL est **expérimental** : 6 épisodes
suffisent pour valider la boucle, pas pour battre l'imitation. Pour un RL
compétitif : ≥ 500 épisodes (voir "Lancer plus loin").

## 4. Suites de non-régression

| Suite | Résultat |
|---|---|
| Moteur (`node --test`, 68 tests dont déterminisme 20×2, cas limites) | 68/68 |
| ML pipeline (`python -m unittest`, 5 tests, splits sans fuite, features 134) | OK |
| Tactique Chromium / Firefox / iPad (rapports précédents) | 11/11, 11/11, 2/2 |
| Calibration heuristique (référence) | 17/17 ±10 % |

## 5. Lancer plus loin (hors périmètre de cette passe)

- RL sérieux : `--episodes 500 --learning-rate 0.01 --max-decisions 400`
  (~6 h CPU) puis re-calibration ; comparer `rl-metrics.json` (courbe de loss)
  et la calibration IA.
- MAPPO complet : ajouter une tête de valeur (critic) entraînée sur
  `recompense - V(s)` et un clipping PPO (l'architecture du fichier le permet :
  `SharedPolicyNet.backward` est déjà séparé de la collecte).
- Contraintes tactiques dans le RL : inclure `tactic` dans les features pour
  que le RL apprenne à exploiter les sets dessinés.
