# Tactiques d'équipe — moteur 1.18.0 (2026-12-30)

## Ce qui a été livré

| Couche              | Fichier(s)                                                                                                                         | Contenu                                                                                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Schéma + résolution | `engine/src/tactics.ts`                                                                                                            | `TeamTactics` (attaque/défense), normalisation bornée, presets nommés, facteurs neutres exacts                                                                     |
| Moteur              | `engine/src/simulation.ts`, `policy/movement.ts`, `policy/heuristic.ts`, `policy/policy.ts`, `types.ts`                            | `MatchOptions.tactics` ; lecture du plan de possession, des rôles, des couvertures, du stopper, des appariements, des curseurs de mouvement et des systèmes nommés |
| Dessins J8          | `policy/movement.ts`                                                                                                               | courses et écrans dessinés désormais consommés (en plus des zones/passes déjà lus)                                                                                 |
| Persistance + pont  | `common/types.ts`, `worker/core/game/loadTeams.ts`, `zengm2dBridge.basketball.ts`, `common/zengm2dReplay.basketball.ts`            | `team.tactics` sauvegardé, transmis à `MatchSimulation` et au descripteur de rejeu ; auto-tactiques des équipes IA quand le moteur 2D est actif                    |
| Auto-tactiques      | `worker/core/team/autoTactics.ts`                                                                                                  | identité tactique déduite de l'effectif (curseurs, rôles, stopper)                                                                                                 |
| UI / API            | `worker/views/tactics.ts`, `worker/api/index.ts` (`updateTeamTactics`), `ui/views/Tactics.tsx`, route `/l/:lid/tactics`, menu Team | page Tactics complète (curseurs, rôles, playbook, stopper, Auto/Reset), HUD Tactics dans la visionneuse 2D live                                                    |

## Neutralité (protocole de calibration)

- **Calibration 200 matchs, politique `heuristic`** : `0/17` statistiques hors ±10 % (pire écart : `stl` 8,17 %). Moyennes et écarts-types **identiques au bit près** à la baseline `1.17.0` (`reports/baseline-1.18.0-calibration-heuristic.json` vs `baseline-1.17.0-calibration-heuristic.json`, 0 ligne différente).
- **Porte cinématique** : `15/15` clauses OK (`reports/baseline-1.18.0-kinematique-gate.txt`).
- **Déterminisme** : sans tactiques, `simHash` identique à la baseline 1.17.0 sur les graines testées, pour `heuristic` **et** `neural` (vérifié avant/après sur 3 graines).
- **Tests moteur** : `161/161` (`node --test`), dont 11 nouveaux tests `tests/tactics.test.ts` (neutralité, bornage, tempo, profil de tir, PnR, systèmes, couverture, créateur, stopper, mouvement écran/course).
- **Tests pont/worker** : `17/17` sur les fichiers liés (dont 2 nouveaux `zengm2dBridge.tactics.test.ts` : transmission au moteur + rejeu identique avec tactiques ; et 2 `autoTactics.test.ts`).

## Ce que chaque levier change (vérifié par tests)

- **Tempo** 0..100 : multiplie la moyenne de `plannedShotAt` (0,85× à 100 → possessions plus courtes ; 1,15× à 0).
- **Profil de tir** : log-facteurs centrés par zone (gain 0,5, plafond ±0,5) sur les priors de zone.
- **Pick-and-roll** : facteur borné [0,4× ; 1,8×] sur `ballScreenRate` (plafond 0,85).
- **Transition** : pondère le `transitionBias()` déjà mesuré par le profil adverse (0 au neutre).
- **Circulation** : marge de passe heuristique 0,2 exactement à 50 ; s'abaisse quand la circulation demandée monte.
- **Rôles** : créateur (+12 au score de choix du porteur), roller (poseur d'écran préféré), post/spot-up/coupeur (biais de zone ; coupeur prioritaire à l'ordre de coupe).
- **Défense** : priorités drop/switch/ice (log-tilts centrés, gain 0,5, plafond ±0,45), profondeur d'aide (×0,6..1,4), pression (×0,75..1,25), stopper sur la plus grande menace adverse, appariements explicites.
- **Systèmes** : `Pick and Roll`, `Five Out`, `Post Up`, `Motion`, `Iso` (biais de zone, écran forcé/retiré, porteur/poseur désignés). Défaut : aucun système imposé aux équipes IA (identité de curseurs seulement).
- **Dessins J8** : courses (polyline suivie à l'horloge de possession), écrans (point d'écran), zones, passes.

## Limites connues / reste à faire

- **Changement tactique en cours de match** (temps-morts, pauses de quart-temps) non implémenté : le match est pré-simulé puis rejoué ; il faut rendre `MatchSimulation` sérialisable/resumable depuis un snapshot pour re-simuler la fin avec d'autres tactiques.
- **Tableau tactique autonome** (`render/pixi/demo/tactique.html`) toujours non branché sur le pont ZenGM : convertir ses dessins en `MatchOptions.tactic` via un appelant (machinerie moteur désormais complète).
- **Politique neuronale** : les leviers au niveau plan (zone, tempo, PnR, couverture, matchups) la concernent aussi ; les leviers au niveau décision (marge de passe, rôle créateur, mouvements de rôles) ne s'appliquent qu'à l'heuristique tant que les features tactiques ne sont pas ajoutées au modèle (phase 7).
- Les tactiques actives déplacent volontairement les distributions : la calibration ci-dessus prouve la neutralité par défaut, pas une cible de ligue « tout tactiques ».
