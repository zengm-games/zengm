# Anticipation de la remise en jeu — moteur 1.16.0 (2026-12-30)

Suite de `reports/realisme-1-15-0.md`. La 1.15.0 avait laissé un défaut net dans
la transition : après un **panier marqué**, le ballon traverse le filet pendant
0,55 s (`ballMode === "drop"`, horloge arrêtée) et les cinq défenseurs qui vont
prendre la remise en jeu restaient plantés dans leur placement défensif sous le
cercle. Ils ne commençaient à courir qu'au changement de possession — d'où un
départ en paquet encore visible sur la première seconde (enveloppe p50 des frames
de transition ~28 m² contre ~57 en pose).

## 1. Comportement ajouté

Dans `movement.ts`, branche défense : quand `view.ballMode === "drop"`, chaque
défenseur vise le couloir de transition — `x = mi-terrain`, `y = la hauteur du spot
de son homme` (`state = "SAFETY"`). Les cinq couloirs sont donc déjà étalés sur la
largeur (coins, ailes, tête) pendant la chute au filet ; la remise en jeu suit son
plan normal (`transitionLane` + trailer axial) sans rupture. Règle géométrique pure,
sans RNG ; les cinq joueurs sont concernés (le défenseur du porteur vise le
`y` de la cible de zone, près du centre).

Test ajouté (`tests/movement.test.ts`) : en `ballMode: "drop"`, le défenseur de pid 3
(spot à y = 12) reçoit un intent `SAFETY` à `x ≈ mi-terrain`, `y ≈ 12` ; hors drop,
pas de `SAFETY`.

### 1.1 Complément télémétrie/animation : rebond

Le rebondeur crédité (rebond offensif ou défensif) publie désormais **18 ticks**
(0,3 s) de télémétrie `action: "REBOUND"` avec `jumpZ` (cloche 0,30 m) — même
canal additif que `SHOOT`/`PASS` (hors simHash, comportement inchangé). La pose
partagée ajoute le geste `rebound` (deux mains larges vers le haut, buste soulevé
par `jumpZ`) ; l'avatar Canvas et Pixi le dessinent sans changement de rendu.

### 1.2 Posture de rôle (rendu seul)

Le rendu passe l'état moteur (`state`) dans la pose : un **poseur d'écran** (halo)
ou un **défenseur sous pression** (anneau de pression : CONTEST, DENY, DROP,
SWITCH, ICE, TAG, TRAIL, HELP) élargit ses appuis (`stance` 0..1) et ouvre les
bras ; un joueur en course ou porteur reste en posture neutre. Les pieds et les
hanches s'écartent dans les deux voies (Canvas `footSpread`, Pixi `footSpread` +
`legSpread`). Un écran se lit désormais comme un obstacle large, pas comme un
coureur à l'arrêt. Tests de pose + posture : rendu **60/60**.

### 1.3 Gestes annexes : réception de passe (rendu seul)

La télémétrie `action: "RECEIVE"` (déjà publiée par le moteur pendant le vol d'une
passe) est maintenant consommée par la pose : le receveur tend les deux mains vers
l'avant (`gesture: "receive"`), puis les ramène légèrement à l'arrivée du ballon.
Test de pose ajouté (render **61/61**).

### 1.4 A/B testés et rejetés (aucun n'est dans le code)

| Piste                                                                                                                    | Ce qui a été mesuré                                                                                                                                    | Décision                                                                  |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Retour défensif collectif (4 défenseurs non-porteurs protègent la raquette tant que le ballon n'a pas franchi le milieu) | Queue de contention p99 4,96 → 5,42 m mais `accel p90` 2,35 (ratio 1,37, clause rouge) et enveloppe 40,2 contre 40,5 m²                                | rejeté                                                                    |
| Retour défensif d'un seul homme (l'homme le plus loin du ballon)                                                         | porte 15/15 mais enveloppe 40,1 contre 41,4 m² (échantillon 2 matchs), coéquipier 3,69 contre 3,84, distance 111,2 contre 109,1 — pas de gain de queue | rejeté                                                                    |
| Crash au rebond offensif (2 puis 1 meilleur rebondeur vers le cercle pendant le vol)                                     | enveloppe 40,2 / 40,1 contre 40,5 (6 matchs) ; coéquipier 3,66 contre 3,74 ; distance 111 contre 110                                                   | rejeté (le box-out est déjà le placement deny entre l'homme et le panier) |
| Sécurité sur tir élargie aux coins (seuil 7,5 → 6,0 m)                                                                   | enveloppe 38,2 / 63,3 contre 38,5 / 63,0 ; coéquipier 3,47 contre 3,59                                                                                 | rejeté                                                                    |

## 2. Effet mesuré (6 matchs, mêmes graines)

| Grandeur                       |             1.15.0 |             **1.16.0** |               Réel |            Rapport |
| ------------------------------ | -----------------: | ---------------------: | -----------------: | -----------------: |
| **Enveloppe offensive p50**    |            38,5 m² |               **40,5** |               45,1 |           **0,90** |
| **Enveloppe offensive p90**    |               63,0 |               **64,6** |               76,0 |           **0,85** |
| **Plus proche coéquipier p50** |             3,59 m |               **3,74** |               3,98 |           **0,94** |
| Contention p50 / p90           |        2,32 / 4,55 |        **2,32 / 4,56** |        2,20 / 4,61 |        1,06 / 0,99 |
| Vitesse p50 / p90 / p99        | 1,73 / 3,52 / 4,86 | **1,66 / 3,52 / 4,80** | 1,42 / 3,65 / 4,93 | 1,17 / 0,96 / 0,97 |
| Rotation p50 / p90             |       0,347 / 1,85 |       **0,343 / 1,84** |       0,428 / 1,77 |        0,80 / 1,04 |
| **Distance/min p50 / p90**     |      112,8 / 142,7 |      **110,1 / 138,4** |      102,6 / 134,5 |    **1,07 / 1,03** |

Porte cinématique : **15/15** (`reports/baseline-1.16.0-kinematique-gate.txt`).
Tous les indicateurs de forme s'approchent du réel par rapport à 1.15.0, la vitesse
médiane redescend de 1,22× à 1,17× et la distance de 1,10× à 1,07×.

## 3. Calibration

200 matchs `heuristic-v1` : **0/17 hors ±10 %**, pire écart 8,17 % (`stl`) — la
dérive de possession (le rebond offensif après un panier manqué part d'un
placement un peu différent) reste dans la bande sans retoucher de levier
statistique. `realism.test.ts`, `policyCalibration.test.ts` (bornes du modèle
neuronal inchangées, 8/17) et `skillAttribution.test.ts` passent.

## 4. Vérifications

| Contrôle                                                                           | Résultat                                 |
| ---------------------------------------------------------------------------------- | ---------------------------------------- |
| Porte cinématique 6 matchs                                                         | **15/15**                                |
| Calibration 200 matchs heuristique                                                 | **0/17** (pire 8,17 %, `stl`)            |
| `cd zengm2d/engine && node --test`                                                 | **150/150**                              |
| `cd zengm2d/render && node --test`                                                 | **61/61** (rebond + posture + réception) |
| `npx vitest --run --project basketball src/worker/core/game src/ui/views/LiveGame` | **41/41**                                |
| `npx tsc --build --force`                                                          | 0 erreur                                 |
| `verify-pixi.mjs --gpu` (démo 1.16.0 + build Pixi)                                 | **conforme** (59,9 fps)                  |

Démo régénérée (`render/pixi/demo/trajectory.json`, 22 073 frames, 1.16.0) et
`build-pixi.mjs` réémis.

## 5. Ce qui reste

- **Phase 4 (suite)** : les closeouts et le box-out sont couverts par le placement
  deny/CONTEST et la décélération confortable ; les crashs et retours défensifs
  testés ci-dessus ont été rejetés sur la porte. Reste l'early offense complète —
  enveloppe 0,90× (p50) / 0,85× (p90), queue de contention p99 0,70 (max 0,65),
  vitesse médiane 1,17×.
- **Phase 5 (suite)** : saut des rebondeurs, phase de dribble exportée.
- **Phase 7** : réentraînement de la politique neuronale (8/17) et resserrement des
  bornes. `ENGINE_VERSION = 1.16.0` rend les rejeux 1.15.0 non rejouables.
