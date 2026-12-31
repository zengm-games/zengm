# Tactiques 1.21.0 — plan de match situationnel (2026-12-30)

## Ajouts

| Couche | Fichier(s)                                         | Contenu                                                                                                                                                                                                                                                                                                          |
| ------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schéma | `engine/src/tactics.ts`, `common/tactics.ts`       | `TeamTactics.plans` : jusqu'à 16 règles `{ when: { periodMin, periodMax, scoreDiffMin, scoreDiffMax }, offense: { activeSet?, zone?, tempo? }, defense: { coverage? } }` ; normalisation/bornage, résolution des noms de systèmes (playbook + presets)                                                           |
| Moteur | `engine/src/simulation.ts`                         | `ruleMatches()` évaluée à chaque possession (période + écart de score du point de vue de l'équipe, dernière règle gagnante) ; `activeSetFor`, `tempoFor`, `coverageFor`, biais de zone `PLAN_ZONE_GAIN = 0.45` ; les réglages **clutch** des 2 dernières minutes gardent la priorité ; `ENGINE_VERSION = 1.21.0` |
| UI     | `ui/views/Tactics.tsx`                             | carte **Match plan** : liste des règles (description + suppression) et formulaire d'ajout (périodes de/à, situation : any/leading/trailing/close, set offensif ou « no set », zone, priorité défensive drop/switch/ice, tempo 0..100)                                                                            |
| Rejeu  | `MatchOptions.tactics` + `Zengm2dReplayDescriptor` | les règles étant dans `team.tactics`, elles sont persistées, transmises au pont et rejouées à l'identique                                                                                                                                                                                                        |

## Validation (protocole de calibration, neutre)

- **Calibration 200 matchs `heuristic`** : `0/17` hors ±10 % (pire `stl` 8,17 %) ; moyennes/écarts-types **identiques** à 1.20.0 (0 ligne différente).
- **Calibration 200 matchs `neural`** : `0/17` hors ±10 %, 0 repli (pire `stl` 8,1 %).
- **Porte cinématique** : `15/15` clauses OK (`reports/baseline-1.21.0-kinematique-gate.txt`).
- **Tests moteur** : suite complète `167/167` (dont 17 dans `tests/tactics.test.ts` : règle Q2 → système + couverture switch vérifiée par capture de vues ; tempo/zone de règle vérifiés par `tempoFor`/`zoneLogFactors` déterministes).
- **Tests projet** : `412 passed`, 12 skipped, 0 échec sur 68 fichiers (dont 3 dans `src/common/tactics.test.ts` : parseur, dessins, règles de plan).
- `tsc --build` et `eslint` propres.

## Portée et limite restante

Le plan de match permet des **ajustements tactiques pendant le match** (par période, par écart de score : systèmes, zones, tempo, couverture) sans snapshot : le moteur ré-évalue les règles à chaque possession, donc le match pré-simulé et son rejeu sont cohérents et déterministes.
La **saisie manuelle en direct** (temps-mort / pause de quart-temps pendant la lecture du match, avec réécriture du résultat officiel) reste hors périmètre : elle nécessiterait un mode de simulation live non pré-commité ou un snapshot resumable de `MatchSimulation`.
