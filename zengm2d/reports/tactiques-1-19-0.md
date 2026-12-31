# Tactiques 1.19.0 — fin de match (clutch) + playbook personnalisé (2026-12-30)

## Ajouts

| Couche               | Fichier(s)                                        | Contenu                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schéma               | `engine/src/tactics.ts`, `common/tactics.ts`      | `clutchSet`, `clutchZone` (attaque), `clutchCoverage` (défense) ; normalisation/bornage ; `CLUTCH_ZONE_GAIN = 0.45`                                                                                                                                                                                                                                           |
| Moteur               | `engine/src/simulation.ts`, `engine/src/types.ts` | Dans les 2 dernières minutes (`period >= numPeriods`, `clock <= 120 s`) : le système actif peut être remplacé (`clutchSet`), une zone cible ajoutée (`clutchZone`, +0,45 de log, plafonné par `totalClip`), la priorité de couverture remplacée (`clutchCoverage`) ; journal `possessionPlan[*].clutch` (lecture, hors `simHash`) ; `ENGINE_VERSION = 1.19.0` |
| Couverture explicite | `engine/src/tactics.ts`                           | gain 1,0 / plafond ±1,2 (au lieu de 0,5 / ±0,45) : un réglage `switch 100` produit majoritairement du switch malgré le prior de ligue `drop 0.68` ; neutre = 0 exact                                                                                                                                                                                          |
| UI                   | `ui/views/Tactics.tsx`                            | sélecteurs **Clutch set** / **Clutch shot zone**, case **Override coverage in the last 2 minutes** + 3 curseurs, éditeur **Playbook** (créer/supprimer des systèmes nommés : nom, action, zone, porteur, poseur)                                                                                                                                              |
| Tests                | `engine/tests/tactics.test.ts`                    | 13 tests (dont 2 nouveaux : clutch set/couverture par capture de vues ; `clutchZone` par `zoneLogFactors` déterministe)                                                                                                                                                                                                                                       |

## Neutralité (protocole de calibration)

- **Calibration 200 matchs, `heuristic`** : `0/17` hors ±10 % (pire : `stl` 8,17 %) ; moyennes et écarts-types **identiques** aux baselines 1.18.0 et 1.17.0 (0 ligne différente).
- **Porte cinématique** : `15/15` clauses OK (`reports/baseline-1.19.0-kinematique-gate.txt`).
- **Tests moteur** : suite complète relancée après 1.19.0 (13 tests tactiques inclus).
- **Tests projet (vitest)** : `409 passed`, `12 skipped`, 0 échec.
- `tsc --build` et `eslint` propres.

## Comportement vérifié par les tests

- `clutchSet: "Five Out"` remplace `activeSet: "Motion"` uniquement dans les vues où `period >= 4` et `clockRemaining <= 120` (toutes les vues clutch contrôlées).
- `clutchCoverage` switch 100 / drop 1 en clutch contre drop 100 hors clutch : part de switch significativement plus haute en fin de match (test sur 8 matchs).
- `clutchZone: "lowPost"` ajoute exactement `CLUTCH_ZONE_GAIN` au facteur lowPost en fin de match et laisse les 3 autres zones et le hors-clutch inchangés.

## Reste inchangé

- Pas de changement tactique **en direct** (temps-mort/quart-temps) : le match reste pré-simulé puis rejoué ; les plans clutch couvrent le besoin « fin de match » sans snapshot resumable.
- Tableau tactique autonome `render/pixi/demo/tactique.html` toujours à brancher sur le pont ZenGM.
- Politique neuronale : profite des leviers simulation (clutch inclus) ; `ballMovement` reste heuristique seule.
