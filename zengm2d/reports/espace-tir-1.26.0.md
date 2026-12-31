# Espace libre, drive 1v1, cerceau réel et dribble — moteur 1.26.0

Date : 2026-12-31. Issue de la revue visuelle du match MIN–PHO 1.25.0.

## Ce qui est corrigé

### 1. Notion d'espace libre (`engine/src/policy/space.ts`, `PolicyView.space`)

- `OpenSpace` calcule à chaque décision : distance minimale d'un défenseur au couloir porteur → panier (`rimLaneClearance`), ouverture normalisée (`rimLaneOpen`), défenseurs dans la raquette (`paintDefenders`), distance au défenseur le plus proche, isolement 1v1 et avantage de dribble.
- `EngineAttributes.ballHandling` dérivé de `drb` (0,8) et de la vitesse (0,2).
- **Boulevard** : couloir ≥ 3,5 m, porteur à ≥ 3 m de son défenseur, raquette vide, ≤ 9 m du panier → décision `DRIBBLE_TO` et cible de mouvement vers le cercle (`driveCurve`).
- **1v1 dribble** : isolement (défenseur ≤ 2,4 m, aide ≥ 4 m), `ballHandling ≥ 55` et avantage > 0 → cible latérale ancrée sur le spot (côté opposé au défenseur), pas une course rectiligne vers le cerceau ; le porteur crée l'espace.
- **Transition** : la passe en arrière est interdite tant que `transition.active` (et non plus seulement `fastBreak`) dans l'heuristique ET le masque d'actions.
- **Coupes** : annulées si ≥ 2 défenseurs dans le rayon de raquette (2,6 m), au lieu de ne compter que les attaquants.

### 2. Cerceau réel et tirs

- Le repère de hauteur de balle devient un repère de projection écran : le tir est un arc qui atterrit à `z = 0` sur le **cerceau peint au sol** (avant, la balle finissait 3,05 m × 0,85 ≈ 90 px au-dessus du panier dessiné).
- Un tir manqué touche désormais le **bord du cerceau** (72 %) ou la **planche** (28 %) via `missContactPoint()` ; le rebond démarre au point d'impact avec un arc visible, plus de téléport au centre du panier.
- `RIM_RADIUS`, `BACKBOARD_OFFSET`, `BACKBOARD_HALF_WIDTH` ajoutés dans `court.ts`.

### 3. Dribble visible

- Ballon porté : z de 0,04 à 1,06 m (au lieu de 0,22–0,92), offset main jusqu'à 0,46/0,56 m, fréquence 2,5 Hz (+ vitesse).
- Le lissage 35 ms du ballon est supprimé pour la balle tenue (`pixiRenderer.ts`) : le rebond du dribble n'est plus écrasé.

## Calibration 200 matchs (référence `league-references.json`, ±10 %)

### Heuristique — 0/17 hors tolérance (max 8.09 %)

| Stat   |  Moteur |   Réf |  Écart | État |
| ------ | ------: | ----: | -----: | :--: |
| pts    | 120.935 |   112 | +7.98% |  OK  |
| fga    |  94.638 |    89 | +6.33% |  OK  |
| fgPct  |   0.487 | 0.475 | +2.59% |  OK  |
| tpa    |  34.517 |    35 | +1.38% |  OK  |
| tpPct  |   0.387 |  0.36 | +7.62% |  OK  |
| fta    |  20.405 |    22 | +7.25% |  OK  |
| ftPct  |   0.752 |  0.78 | +3.58% |  OK  |
| orb    |  10.232 |  10.5 | +2.55% |  OK  |
| drb    |  33.735 |  33.5 | +0.70% |  OK  |
| ast    |  28.082 |    26 | +8.01% |  OK  |
| stl    |   8.015 |   7.5 | +6.87% |  OK  |
| blk    |   4.668 |     5 | +6.65% |  OK  |
| tov    |  13.623 |  13.5 | +0.91% |  OK  |
| pf     |  20.340 |    20 | +1.70% |  OK  |
| poss   | 107.006 |    99 | +8.09% |  OK  |
| tsPct  |   0.584 |  0.58 | +0.66% |  OK  |
| eFgPct |   0.558 | 0.545 | +2.45% |  OK  |

### Neurale — 0/17 hors tolérance (max 7.95 %)

| Stat   |  Moteur |   Réf |  Écart | État |
| ------ | ------: | ----: | -----: | :--: |
| pts    | 112.560 |   112 | +0.50% |  OK  |
| fga    |  92.558 |    89 | +4.00% |  OK  |
| fgPct  |   0.451 | 0.475 | +5.00% |  OK  |
| tpa    |  35.760 |    35 | +2.17% |  OK  |
| tpPct  |   0.353 |  0.36 | +1.84% |  OK  |
| fta    |  21.867 |    22 | +0.60% |  OK  |
| ftPct  |   0.753 |  0.78 | +3.44% |  OK  |
| orb    |  10.627 |  10.5 | +1.21% |  OK  |
| drb    |  35.130 |  33.5 | +4.87% |  OK  |
| ast    |  25.328 |    26 | +2.59% |  OK  |
| stl    |   7.405 |   7.5 | +1.27% |  OK  |
| blk    |   5.397 |     5 | +7.95% |  OK  |
| tov    |  13.992 |  13.5 | +3.65% |  OK  |
| pf     |  20.645 |    20 | +3.22% |  OK  |
| poss   | 105.544 |    99 | +6.61% |  OK  |
| tsPct  |   0.551 |  0.58 | +4.99% |  OK  |
| eFgPct |   0.520 | 0.545 | +4.62% |  OK  |

## Porte cinématique

```
OK   speed_mps                       p90   moteur 3.26 / reel 3.65 = 0.89
OK   accel_mps2                      p90   moteur 1.87 / reel 1.72 = 1.09
OK   accel_mps2                      p99   moteur 3.26 / reel 3.90 = 0.84
OK   decel_mps2                      p90   moteur 1.29 / reel 1.64 = 0.79
OK   turn_rate_radps                 p50   moteur 0.34 / reel 0.43 = 0.80
OK   turn_rate_radps                 p90   moteur 1.32 / reel 1.77 = 0.75
OK   containment_m                   p50   moteur 2.13 / reel 2.20 = 0.97
OK   containment_m                   p90   moteur 4.06 / reel 4.61 = 0.88
OK   distance_per_minute_m           p50   moteur 109.34 / reel 102.60 = 1.07
OK   distance_per_minute_m           p90   moteur 135.74 / reel 134.55 = 1.01
OK   offense_hull_area_m2            p50   moteur 39.39, plancher 23.9
OK   nearest_teammate_m              p50   moteur 3.64, plancher 2.54
OK   speed_mps                       p50   moteur 1.78, plancher 0.95
OK   decel_mps2                      p99   moteur 3.61, plafond 6.8
OK   turn_rate_radps                 p99   moteur 4.62, plafond 8.3
porte cinematique : 15/15 clauses OK
```

## Leviers de recalibration (1.25.0 → 1.26.0)

`offensiveReboundBase` 0,229 → **0,232** · `assistRate` 0,73 → **0,68** ·
`turnoverPerDecision` 0,00176 → **0,00195** · `blockProbability` base 0,112 → **0,105**
avec facteur concave `0,25 + 0,75 × contest` · `stealSkillLever` 0,90 → **0,95** ·
`stealReachSkill` 0,85 → **0,90** · `shootingFoulProbability` base 0,152/0,064 →
**0,141/0,058**. `zonePriors` et `possessionShotAt` inchangés.

## Validation

- 208/208 tests moteur OK (`node --test`), 64/64 tests rendu OK, `tsc --build --force` OK.
- Tests ajoutés : `engine/tests/spaceShot.test.ts` (8) : `SPACE-01`, `SPACE-02`, `DEC-DRIVE-01`,
  `MOV-ISO-01`, `DEC-TRANS-NOBACK-01`, `SHOT-CONTACT-01`, `SHOT-ARC-01`, `SPACE-VIEW-01`.
- Match test relancé dans le navigateur intégré sur le build `2026.12.31.0270` (moteur 1.26.0,
  Denver High – Boston Massacre).
