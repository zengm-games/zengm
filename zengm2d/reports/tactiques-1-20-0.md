# Tactiques 1.20.0 — tableau tactique branché + politique neuronale tactile (2026-12-30)

## Ajouts

| Couche              | Fichier(s)                                                                             | Contenu                                                                                                                                                                                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dessins d'équipe    | `engine/src/tactics.ts`, `engine/src/tacticConstraints.ts`, `engine/src/simulation.ts` | `TeamTactics.drawings?: TacticDrawing[]` nettoyés/bornés (200 éléments max, 100 points max/tracé), compilés par `constraintsFromDrawings` côté équipe (le `team` des dessins est rattaché au camp qui les porte) puis fusionnés avec le `tactic` global via `mergeTacticConstraints` |
| Tableau tactique    | `render/pixi/demo/tactique.html`, `render/pixi/src/tactic-ui.ts`                       | bouton **Export JSON** (schéma `zengm2d.tactic.v1`) ; `dist` reconstruit avec le moteur 1.20.0                                                                                                                                                                                       |
| UI Tactics          | `ui/views/Tactics.tsx`, `common/tactics.ts`                                            | carte **Tactical board (J8 drawings)** : import fichier JSON ou collage, compteur de dessins, bouton Clear ; `parseTacticBoardDrawings` accepte un board, un tableau de boards ou le localStorage `zengm2d.tactics.v1`                                                               |
| Politique neuronale | `engine/src/policy/neural.ts`                                                          | `ballMovement` appliqué par biais multiplicatif post-softmax sur `PASS_TO_*` (`exp(±0,6)` aux extrêmes, neutre 50 = identique) — aucun réentraînement, modèle `policy-v6`/schéma v3 inchangé                                                                                         |
| Version             | `simulation.ts`                                                                        | `ENGINE_VERSION = "1.20.0"`                                                                                                                                                                                                                                                          |

## Validation (protocole de calibration, neutre)

- **Calibration 200 matchs `heuristic`** : `0/17` hors ±10 % (pire : `stl` 8,17 %) ; moyennes/écarts-types **identiques** à la baseline 1.19.0 (0 ligne différente).
- **Calibration 200 matchs `neural`** : `0/17` hors ±10 %, 0 repli, pire écart `stl` 8,1 % (`reports/baseline-1.20.0-calibration-neural.json`).
- **Porte cinématique** : `15/15` clauses OK (`reports/baseline-1.20.0-kinematique-gate.txt`).
- **Tests moteur** : suite complète `165/165` (dont 15 dans `tests/tactics.test.ts` : biais `ballMovement` neuronal sur probabilités simulées ; dessins d'équipe — une zone couvrant le terrain donne `inAttackZoneBonus` à chaque porteur de l'équipe et à aucun adversaire).
- **Tests projet** : `411 passed`, 12 skipped, 0 échec sur 68 fichiers (dont nouveau `src/common/tactics.test.ts` : parseur JSON + normalisation des dessins).
- `tsc --build` et `eslint` propres ; bundle `render/pixi/demo/dist` reconstruit avec le moteur 1.20.0.

## Reste à faire

1. **Changement tactique en cours de match** (temps-morts, pauses de quart-temps) : nécessite un snapshot sérialisable/resumable de `MatchSimulation` ou une re-simulation live avec timeline ; les plans **clutch** (1.19.0) couvrent la fin de match sans snapshot.
