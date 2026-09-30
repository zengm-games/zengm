# Vue live : fin des joueurs figés + journal des décisions GM (2026-09-22)

## 1. Symptôme

Dans la vue live (LiveGame), les 10 joueurs se figent par intermittence : l'écran
reste immobile plusieurs secondes alors que le match continue.

## 2. Cause racine : l'horloge du rendu, pas le moteur

Le play-by-play n'avance le match que par « arrêts » : ~645 arrêts pour ~720 s de
temps de jeu, soit ~4,5 s de jeu (≈ 271 ticks) par arrêt. Le rendu, lui, était calé
sur `speed * ticksPerSecond` — à la vitesse par défaut (7) il voulait ~1 680 ticks/s
alors que le play-by-play n'en fournit que ~200-290 : le curseur de tick était donc
**épinglé (pin) sur le tick du play-by-play ~85 % du temps**, d'où l'écran figé.

## 3. Correctif

| Élément                                             | Rôle                                                                                                                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/render/src/clock.ts`                       | `PlaybackClock` partagée : mode libre (`targetTick = null`) et mode calé sur le play-by-play (avance bornée `maxLeadSeconds`, rattrapage, « creep » lent au lieu d'un arrêt net) |
| `src/ui/util/liveGamePace.ts`                       | `PaceEstimator` + `initialPaceFromSchedule` : mesure le rythme réel du play-by-play (ticks/s) et le passe au rendu                                                               |
| `zengm2d/render/src/pixiRenderer.ts`, `renderer.ts` | `setPace` / `setTargetTick` / `seekTick` / `getSyncInfo`, option `pace` du constructeur                                                                                          |
| `src/ui/views/LiveGame/index.tsx`                   | mesure du rythme et passage de `tickPace` à `Match2D`                                                                                                                            |

## 4. Preuves (`zengm2d/tools/`)

`node zengm2d/tools/clock-probe.mjs` — 3 graines, vitesse 7, 60 images/s :

| Graine | Arrêts | Rythme (ticks/s) | Images figées AVANT | APRÈS | Avance max |
| ------ | ------ | ---------------- | ------------------- | ----- | ---------- |
| 7      | 645    | 199              | 41,9 %              | 0,3 % | 15 s       |
| 21     | 648    | 287              | 42,1 %              | 0,6 % | 14 s       |
| 99     | 637    | 257              | 41,2 %              | 0,1 % | 14 s       |

Le plus long gel résiduel (0,9-4,3 s) tombe toujours **en toute fin de match**
(`worstFreezeAtMs` ≈ `matchMs`) : c'est l'arrêt final, attente légitime du dernier
tick.

`node zengm2d/tools/motion-probe.mjs` — mouvement **du moteur** (trajectoire
complète, 10 joueurs), seuil « visuellement figé » = 2 mm/tick (≈ 0,5 px par image
à 4x sur un parquet de 1 600 px) :

| Graine | Frames joueur figées | Frames 10/10 figées | Plus longue série figée (joueur / 10 joueurs) |
| ------ | -------------------- | ------------------- | --------------------------------------------- |
| 7      | 3,2 %                | 0 %                 | 1,5 s / 0 s                                   |
| 21     | 3,3 %                | 0 %                 | 2,0 s / 0 s                                   |
| 99     | 3,0 %                | 0 %                 | 2,0 s / 0 s                                   |

## 5. Ce qui n'est PAS la cause (avertissement pour la suite)

Une réécriture de `zengm2d/engine/src/policy/movement.ts` (errance
multi-harmonique + respiration radiale + avance défensive) avait été tentée pour
« animer » les joueurs. Mesures : elle supprimait effectivement les rares
immobilités du moteur, mais **cassait la calibration statistique** —
`poss` 99 → 114, `pts` 112 → 136, `ast` 26 → 32, `blk` 5 → 2,5 : le test
`engine/tests/realism.test.ts` passait de 17/17 stats dans ±10 % à 8 hors
tolérance. Le rythme d'un match dépend du moindre détail de position (les
décisions consomment le RNG, donc toute dérive change la séquence entière).

Conclusion : le moteur **ne doit pas** être « animé » pour des raisons visuelles.
Le fichier a été restauré à l'identique (`node --test` : 68/68) et le correctif
reste côté rendu, où il n'influence jamais la simulation (test « le rendu ne
modifie jamais la simulation »).

## 6. Journal des décisions GM Laya (vérifiable)

La couche laya décidait en arrière-plan sans trace consultable côté jeu.

| Élément                                     | Rôle                                                                                                                                                                                                                                                                  |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker/core/gm/layaLog.ts`             | Journal en mémoire du worker : `passes` (saison, jour, phase, nb d'équipes évaluées, puis une ligne par équipe : `source` `laya`/`rules`, `strategy`, `tradeFocus`, `capMove`, `rotation`, `changedStrategy`, motif du repli) et `notices` (serveur muet, dédupliqué) |
| `runGmDay.basketball.ts`                    | Enregistre la passe après application ; note explicite quand le serveur GM est injoignable                                                                                                                                                                            |
| `layaBridge.ts` / `src/worker/api/index.ts` | `getLog()` exposé en `api.main.getLayaGmLog` (+ `enabled` = réglage `laya` courant)                                                                                                                                                                                   |
| `src/ui/views/GodMode.tsx`                  | Carte **Laya GM Decisions** (basket uniquement) : dernière passe sous forme de tableau, passes précédentes repliées, incidents ; bouton Refresh                                                                                                                       |

L'audit complet et persistant reste côté serveur :
`zengm2d/gm/data/gm-decisions.jsonl`.

## 7. Vérifications passées

| Contrôle                                | Résultat                                          |
| --------------------------------------- | ------------------------------------------------- |
| `npx tsc --build`                       | 0 erreur                                          |
| `npx eslint` (fichiers touchés)         | 0 erreur                                          |
| `npx vitest --run --project basketball` | 60 fichiers / 383 tests OK, dont 24 tests GM/laya |
| `zengm2d/render` : `node --test`        | 21/21                                             |
| `zengm2d/engine` : `node --test`        | 68/68                                             |
| `node --run build`                      | OK                                                |
