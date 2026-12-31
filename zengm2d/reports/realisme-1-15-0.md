# Comportements collectifs, télémétrie corporelle et animation (moteur 1.15.0, 2026-12-30)

Suite de `reports/realisme-1-14-0.md`. La 1.14.0 avait remis la porte cinématique à
15/15 et la calibration à 0/17 ; restaient les comportements collectifs (phase 4),
la télémétrie pour l'animation (phase 5) et le squelette dessiné (phase 6).

## 1. Phase 4 — comportements ajoutés

### 1.1 Sécurité sur tir (`ballMode === "shot"`)

Nouvelle observation dans `PolicyView` : `ballMode` (`held | pass | shot | loose |
dead | drop`) — observation seule, pas une feature. Pendant le vol du tir, un
défenseur non-porteur dont l'homme est à son **spot** (à moins de 1,5 m) et à plus
de **7,5 m du cercle** (tête de raquette, ailes) vise le couloir au milieu du
terrain, à la hauteur du spot, `state = "SAFETY"` : ce sont les coureurs de
contre-attaque qui prennent l'avance avant même le rebond. Règle géométrique pure,
sans RNG. Si l'adversaire reprend le rebond, ils reviennent défendre (risque réel
du contre-attaque).

### 1.2 Drive courbe

Le porteur dont un défenseur occupe le couloir devant lui (moins de 3,2 m devant,
moins de 1,1 m latéralement) décale sa cible du côté opposé (jusqu'à 1,4 m) : la
trajectoire devient un arc autour du corps au lieu d'une ligne droite coupée par
`separateBodies`. Exclu quand un plan d'écran sur ballon pilote déjà le porteur
(PnR : coude / roll déjà dessinés).

### 1.3 Effet mesuré (6 matchs, mêmes graines)

| Grandeur                   |             1.14.0 |             **1.15.0** |               Réel |
| -------------------------- | -----------------: | ---------------------: | -----------------: |
| Enveloppe p50 / p90        |     38,1 / 61,9 m² |        **38,5 / 63,0** |        45,1 / 76,0 |
| Plus proche coéquipier p50 |             3,41 m |               **3,59** |               3,98 |
| Contention p50 / p90       |        2,37 / 4,63 |        **2,32 / 4,55** |        2,20 / 4,61 |
| Vitesse p50 / p90 / p99    | 1,65 / 3,52 / 4,90 | **1,73 / 3,52 / 4,86** | 1,42 / 3,65 / 4,93 |
| Rotation p50 / p90         |       0,337 / 1,84 |       **0,347 / 1,85** |       0,428 / 1,77 |
| Distance/min p50 / p90     |      109,4 / 140,9 |      **112,8 / 142,7** |      102,6 / 134,5 |

Porte cinématique : **15/15** (`reports/baseline-1.15.0-kinematique-*.json`).

## 2. Phase 5 — télémétrie corporelle (observation seule)

`TrajectoryPlayer` reçoit trois champs **optionnels**, hors `simHash` :
`action?: "SHOOT" | "PASS" | "RECEIVE"`, `actionProgress?: number` (0..1),
`jumpZ?: number` (m, 0 au sol). Calculés dans `currentFrame()` depuis l'état du
tir (`flight.releaseTick/arriveTick`, `shooterId`) et de la passe
(`lastPassTick/passArriveTick`, `lastPasserId/passTarget`) — aucune décision, aucun
RNG, déterminisme inchangé. Contrôle sur une trajectoire 1 match : `RECEIVE`
7 241, `PASS` 7 241, `SHOOT` 4 140 frames, saut maximal 0,38 m.

## 3. Phase 6 — animation articulée (Canvas et Pixi)

Le modèle de pose partagé (`render/src/avatar.ts`) gagne le geste et les mains :

- `gesture` / `gesturePhase` : un **tir** monte les deux mains au-dessus de la tête
  (amplitude liée à l'avancement du vol) et le **saut** soulève le buste et la tête
  (`jump` 0..1 depuis `jumpZ`, l'ombre rétrécit) ; une **passe** tend les bras vers
  l'avant ; le porteur tient la main forte côté ballon ; en course les bras
  balancent à contre-sens des appuis.
- `render/src/playersLayer.ts` (Canvas) dessine désormais **jambes** (hanche →
  appui) et **bras** (épaule → main, avec mains en pastille) en capsules sombres,
  sous/par-dessus le maillot ; `render/pixi/src/engine2d.ts` ajoute les quatre
  membres (`legBack/legFront/armBack/armFront`, capsule unitaire étirée entre
  articulation et extrémité) et `updateAvatar` les positionne à partir de la même
  pose — une seule grammaire pour les deux rendus. La tête au repos ne bouge plus
  avec la respiration (test d'immobilité des appuis conservé).
- Un test de pose ajouté : tir → mains levées + saut, passe → bras tendus, porteur
  → main forte sur le ballon.
- **`facing`** (même flux, additif, hors simHash) : orientation du corps distincte
  de la vitesse — défenseur → ballon, porteur → panier. Le rendu garde le buste
  vers l'objectif quand la vitesse s'écarte de plus de 75° de l'orientation
  (glissement latéral, recul) ; en dessous il suit la course. Un défenseur qui
  slide regarde désormais le ballon au lieu de tourner le dos.

## 4. Re-calibration

La phase 4 change les distances → dérive statistique mesurée puis corrigée par les
seuls leviers :

- `TUNING.reboundSkillLever` 0,35 → **0,5** : le test d'attribution du rebond
  (un cinq à 95 contre 25 doit capter > 2 rebonds offensifs de plus) retombait à
  1,75 ; à 0,5 l'étalement repasse au-dessus de la barre.
- `TUNING.stealCreditRate` 0,55 → **0,50** : `stl` remontait à +10,2 % sur les
  graines du test de réalisme et +6,2 % sur les 200 matchs ; retour à +2,3 %
  (200 matchs).
- Modèle neuronal : 8/17 hors bornes documentées (pire `tov` +54,1 %, `blk`
  -36,7 %) — la dérive liée au mouvement continue de s'aggraver, bornes restituées
  avec la mesure 1.15.0 ; le réentraînement reste la phase 7.

**Calibration finale 200 matchs (`heuristic-v1`) : 0/17 hors ±10 %, pire écart
6,49 % (`tpa`).**

## 5. Vérifications

| Contrôle                                                                            | Résultat                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Porte cinématique 6 matchs                                                          | **15/15**                                                                                                                                                                                        |
| Calibration 200 matchs heuristique                                                  | **0/17** (pire 6,49 %, `tpa`)                                                                                                                                                                    |
| `cd zengm2d/engine && node --test`                                                  | **149/149**                                                                                                                                                                                      |
| `cd zengm2d/render && node --test`                                                  | **58/58** (geste tir/passe + facing)                                                                                                                                                             |
| `npx vitest --run --project basketball src/worker/core/game src/ui/views/LiveGame`  | **41/41**                                                                                                                                                                                        |
| `npx tsc --build --force`                                                           | 0 erreur                                                                                                                                                                                         |
| `node render/pixi/tools/verify-pixi.mjs --gpu` (démo régénérée 1.15.0 + build Pixi) | **conforme** — 59,9 fps, 10 joueurs, 151 images sondées, `poseNotApplied: 0`, `feetFrozen: 0`, `nonFinite: 0`, 238,2 cycles de foulée ; seuls 404 attendus (slots de sprites optionnels absents) |

La démo Pixi a été régénérée avec la trajectoire 1.15.0
(`render/pixi/demo/trajectory.json`, 22 073 frames, 102-108) et `build-pixi.mjs`
réémis : la démo montre désormais les gestes (tir / passe / facing) et les membres.

## 6. Ce qui reste

- **Phase 4 (suite)** : box-out / crash au rebond offensif, closeouts avec pas de
  freinage, early offense complète — l'enveloppe reste à 0,85 (p50) / 0,83 (p90)
  du réel, la queue de contention p99 à 0,70 (max 0,65), la vitesse médiane à
  1,22×, la distance/min à 1,10×.
- **Phase 5 (suite)** : saut des rebondeurs, phase de dribble exportée — le rendu
  approxime encore ces deux-là (le `facing` est désormais publié et consommé).
- **Phase 7** : régénération du dataset et réentraînement de la politique
  neuronale (8/17), resserrement des bornes ; `ENGINE_VERSION = 1.15.0` rend les
  rejeux 1.14.0 explicitement non rejouables.
