# Revue coordination décision / mouvement — moteur 1.25.0

Date : 2026-12-30/31. Issue de la revue du plan de possession et de la matrice de tests proposée
(`decisionCoordination.test.ts`, `movementCoordination.test.ts`).

## Résumé

- `PolicyView.coordination` expose la phase d'écran, le poseur et le mismatch après switch (`screenCoordination`, `pickBallScreenSetter`).
- L'heuristique consomme cet état et les contextes qui manquaient : couloir de passe en attaque placée, `defenseIQ` du défenseur sur un coéquipier, `lowPost` pour un partenaire (`lowPost` cote tir utilise `insideShooting`), avantage de transition (`numbersAdvantage`/`clearPathToRim`), bonus mismatch petit-sur-grand, passe dessinée conditionnée à la position du porteur.
- Mouvement : poseur d'écran multicritère, drop PnR dynamique sur la ligne de drive courante, aide défensive modulée par la menace du porteur, course dessinée déviée par un défenseur, jitter 0,20 → 0,07 m + lacet de course + accélération plafonnée.
- **Validation** : 200 tests moteur OK, 23 tests applicatifs zengm2d OK, `tsc --build --force` OK, **porte cinématique 15/15**, **calibration 200 matchs 0/17 aux deux politiques** (heuristique écart max 8,88 %, neurale 7,13 %).

## Décisions (heuristique)

| Changement              | Détail                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Coordination PnR        | `screenMismatch === "roller"` ajoute +0,62 au score de passe vers le poseur en roll ; `"handler"` ajoute +0,08 aux tirs intérieurs                                                         |
| Couloir de passe        | pénalité 0,12 en attaque placée (le couloir ignorait le trafic hors transition) ; le couloir est borné aux défenseurs strictement ENTRE passeur et receveur (1,2 m / 1,0 m aux extrémités) |
| Contestation coéquipier | `contestOnPlayer` applique le même bonus `defenseIQ` que `contestLevel`                                                                                                                    |
| `lowPost`               | meilleur tir du coéquipier évalué dans les mêmes zones que le porteur (dont `lowPost`) ; `shooterRatingFor(lowPost)` utilise `insideShooting`                                              |
| Transition              | `fastBreakHasAdvantage` (avantage ≥ 2 ou couloir libre) ; sans avantage, pénalité 1,20 sur tirs intérieurs                                                                                 |
| Passe dessinée          | déclenchée seulement si le porteur est à ≤ 3,5 m de `pass.from`                                                                                                                            |
| Marge de passe          | 0,20 → 0,34, risque de base 0,34, seuil 3 pts 0,97                                                                                                                                         |

## Mouvement et physique

| Correctif           | Détail                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sélection du poseur | score `0.38 taille + 0.18 vitesse + 0.10 détente + 0.18 QI + 0.08 finition + 0.08 proximité` ; désignation explicite / rôle `roller` prioritaire |
| Drop PnR            | cible recalculée sur la ligne porteur → panier courante (profondeur 4,3 m plafonnée avant le roll), plus de point figé                           |
| Aide défensive      | `ballThreat = clamp01((8 - distPorteurPanier)/4)`, `helpScale = 1,3 + 1,25 × menace` ; seuil d'activation > 1,3                                  |
| Course dessinée     | déviation perpendiculaire (≤ 0,9 m) si un défenseur est à < 1,2 m du point courant                                                               |
| Jitter              | amplitude 0,20 → 0,07 m ; au repos : 23,4 → **7,2 m/min**, accélération p95 7,2 → **1,74 m/s²**                                                  |
| Lacet de course     | ondulation perpendiculaire déterministe (amplitude ≤ 0,85 m, période ~3 s) sur courses > 1,5 m (hors écran/switch/ice/tag/contre-attaque)        |
| Accélération        | `maxPlayerAcceleration` 4+5x → 2,5+3,15x ; plafond de proximité `1,5 + 6·dist` dans `steerPlayer`                                                |

## Calibration 200 matchs (référence `league-references.json`, tolérance ±10 %)

### Heuristique — `0/17 hors tolérance` (max 8.88 %)

| Stat   |  Moteur |   Réf |  Écart | État |
| ------ | ------: | ----: | -----: | :--: |
| pts    | 116.543 |   112 | +4.06% |  OK  |
| fga    |  95.060 |    89 | +6.81% |  OK  |
| fgPct  |   0.452 | 0.475 | +4.92% |  OK  |
| tpa    |  35.367 |    35 | +1.05% |  OK  |
| tpPct  |   0.375 |  0.36 | +4.04% |  OK  |
| fta    |  23.140 |    22 | +5.18% |  OK  |
| ftPct  |   0.754 |  0.78 | +3.32% |  OK  |
| orb    |  10.713 |  10.5 | +2.02% |  OK  |
| drb    |  36.403 |  33.5 | +8.66% |  OK  |
| ast    |  27.580 |    26 | +6.08% |  OK  |
| stl    |   8.137 |   7.5 | +8.50% |  OK  |
| blk    |   4.963 |     5 | +0.75% |  OK  |
| tov    |  13.262 |  13.5 | +1.76% |  OK  |
| pf     |  21.095 |    20 | +5.47% |  OK  |
| poss   | 107.792 |    99 | +8.88% |  OK  |
| tsPct  |   0.554 |  0.58 | +4.50% |  OK  |
| eFgPct |   0.522 | 0.545 | +4.27% |  OK  |

### Neurale — `0/17 hors tolérance` (max 7.13 %)

| Stat   |  Moteur |   Réf |  Écart | État |
| ------ | ------: | ----: | -----: | :--: |
| pts    | 107.660 |   112 | +3.88% |  OK  |
| fga    |  88.035 |    89 | +1.08% |  OK  |
| fgPct  |   0.444 | 0.475 | +6.45% |  OK  |
| tpa    |  34.500 |    35 | +1.43% |  OK  |
| tpPct  |   0.352 |  0.36 | +2.16% |  OK  |
| fta    |  23.025 |    22 | +4.66% |  OK  |
| ftPct  |   0.753 |  0.78 | +3.48% |  OK  |
| orb    |   9.812 |  10.5 | +6.55% |  OK  |
| drb    |  34.742 |  33.5 | +3.71% |  OK  |
| ast    |  24.723 |    26 | +4.91% |  OK  |
| stl    |   7.040 |   7.5 | +6.13% |  OK  |
| blk    |   5.320 |     5 | +6.40% |  OK  |
| tov    |  14.072 |  13.5 | +4.24% |  OK  |
| pf     |  21.425 |    20 | +7.13% |  OK  |
| poss   | 102.426 |    99 | +3.46% |  OK  |
| tsPct  |   0.548 |  0.58 | +5.45% |  OK  |
| eFgPct |   0.513 | 0.545 | +5.80% |  OK  |

## Porte cinématique

```
OK   speed_mps                       p90   moteur 3.21 / reel 3.65 = 0.88
OK   accel_mps2                      p90   moteur 1.86 / reel 1.72 = 1.08
OK   accel_mps2                      p99   moteur 3.26 / reel 3.90 = 0.84
OK   decel_mps2                      p90   moteur 1.28 / reel 1.64 = 0.78
OK   turn_rate_radps                 p50   moteur 0.34 / reel 0.43 = 0.80
OK   turn_rate_radps                 p90   moteur 1.31 / reel 1.77 = 0.74
OK   containment_m                   p50   moteur 2.09 / reel 2.20 = 0.95
OK   containment_m                   p90   moteur 4.01 / reel 4.61 = 0.87
OK   distance_per_minute_m           p50   moteur 108.28 / reel 102.60 = 1.06
OK   distance_per_minute_m           p90   moteur 133.55 / reel 134.55 = 0.99
OK   offense_hull_area_m2            p50   moteur 38.29, plancher 23.9
OK   nearest_teammate_m              p50   moteur 3.60, plancher 2.54
OK   speed_mps                       p50   moteur 1.78, plancher 0.95
OK   decel_mps2                      p99   moteur 3.50, plafond 6.8
OK   turn_rate_radps                 p99   moteur 4.55, plafond 8.3
porte cinematique : 15/15 clauses OK
```

## Leviers de recalibration (1.24.0 → 1.25.0)

`zonePriors` 0,38/0,365/0,085/0,17 → **0,355/0,38/0,09/0,175** · `possessionShotAt.mean` 15,7 →
**16,2 s** · `assistRate` 0,72 → **0,73** · `deadBallReboundRate` 0,14 → **0,15** ·
`turnoverPerDecision` 0,00162 → **0,00176** · `block base` 0,105 → **0,112** ·
`stealCreditRate` 0,62 → **0,66** · `stealSkillLever` 0,85 → **0,90** · `stealReachSkill` 0,8 → **0,85** ·
`shootingFoul` base 0,150/0,062 → **0,152/0,064**.
`offensiveReboundBase` reste 0,229.

## Tests ajoutés

- `engine/tests/decisionCoordination.test.ts` (11 tests) : `DEC-BASE-01`, `DEC-PNR-DROP-01`, `DEC-PNR-ICE-01`,
  `DEC-PASS-LANE-FB-01`, `DEC-PASS-LANE-01`, `DEC-PASS-IQ-01`, `DEC-PASS-LOWPOST-01`, `DEC-PNR-SWITCH-01`,
  `DEC-TRANS-ADV-01`, `DEC-TACT-PASS-01`, `COORD-VIEW-01`.
- `engine/tests/movementCoordination.test.ts` (6 tests) : `MOV-PNR-DROP-01`, `MOV-SCREEN-SEL-01`,
  `MOV-HELP-01`, `MOV-RUN-STOP-01`, `MOV-RUN-ADAPT-01`, `PHY-JITTER-01`.

## Reproduction

```bash
cd zengm2d/engine && node --test
node tools/kinematic-baseline.mjs --games 6 --trajectory 2 --policy heuristic --calibration-games 200
node tools/calibrate.mjs --games 200 --policy neural --json
```
