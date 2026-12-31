# Capteur de profil adverse (palier v1.11.1, comportement identique a 1.11.0)

Un **instrument de mesure**, pas une modification du comportement du moteur. Le
palier est garde separable de `v1.11.0-possession-memory` pour cette raison.

## 1. Ce qui est ajoute

- `engine/src/defensiveProfile.ts` — `DefensiveProfile` : EWMA (alpha 0,12) des points
  encaisses par plan attaque, par couverture, en place et en transition, plus le taux
  de possessions prolongees par rebond offensif. Chaque grandeur est comparee a **son
  propre rendement de ligue**, jamais au melange global (c'est l'erreur qui avait fait
  favorise le cercle de +2,9 pt dans la memoire de possession, cf.
  `gameplay-plan-possession.md` §2). Les facteurs sont bornes a ±0,3 de log, credit `n/(n+8)`.
- `simulation.ts` — les deux defenses tiennent leur profil ; `flushPossession` enregistre
  la possession soldee du cote de **celle qui vient de tenir le plan**.
- Journal `possessionPlan` enrichi de `coverage`, `transition`, `extended` ;
  `MatchResult.defensiveProfiles` expose la lecture (outils, GM, rapports).
- `engine/tools/defensive-profile.mjs` — lit les ancres reelles et montre ce que la
  defense sait faire.

Les deux champs sont **hors `simHash`** (qui ne couvre que
`events/boxScore/score/overtimes/policyId/policyVersion`), donc aucun match archive ne
change d'identite.

## 2. La preuve que c'est un capteur

60 matchs, graines 1000, avant et apres le cablage :

```
pts 120.3583 | tpa 32.9 | blk 5.1583 | poss 107.1283 | 0 echec
```

identique au bit pres a l'etat de `v1.11.0-possession-memory`. Suite moteur **138/138**
(6 tests de profil), `tsc` racine et zengm2d sans erreur, app vitest zengm2d 13/13.

**Decision de versioning** : `ENGINE_VERSION` reste a `1.11.0`. La regle du projet est
qu'un bump rend non-rejouables les matchs deja enregistres ; ici le hash est prouve
identique, donc un bump coutait l'identite de rejeu des matchs du jour pour aucun gain.
Le palier s'appelle donc `v1.11.1-defensive-profile` (etiquette de depot), pas moteur 1.11.1.

## 3. Ce que la mesure dit (60-100 matchs, 21 000-34 800 possessions)

| grandeur              | valeur                                                                           |
| --------------------- | -------------------------------------------------------------------------------- |
| concede par plan      | trois 1,029-1,038 · cercle 1,147 · poste 1,041-1,068 · mi-distance 0,898 pt/poss |
| **couvertures vues**  | **drop 6 520 possessions · switch 0 · ice 0**                                    |
| place vs transition   | 1,050 vs 1,018 pt/poss (1 632 possessions de contre-attaque, 7,7 %)              |
| possession avec ecran | 28,0 % ; prolongee par rebond offensif 8,9 %                                     |

Ces valeurs deviennent les **ancres** du capteur (`TUNING.planMemory.profileAnchors`),
mesurees et non inventees.

Le `switch = 0 / ice = 0` n'est pas un trou a combler : c'est la baseline. Il dit que la
defense ne choisit pas encore — `movement.ts` ne connait qu'une couverture (`BALL_SCREEN_DROP_M`).
Tout profil qui pretendrait mesurer un taux de changement mesurerait du vide. Apres la
decision de couverture, la comparaison qui a du sens sera :

```
                  v1.11.1    v1.12.0
DROP              6 520      xxxx
SWITCH                0      xxxx
ICE                   0      xxxx
P&R vs DROP        1,052     xxxx
P&R vs SWITCH         —      xxxx
P&R vs ICE            —      xxxx
```

## 4. Defaut trouve par un test, pas par la relecture

`ballScreenPlanned` est remis a `false` des que le tir part (`resolveShot`), donc une
possession ecrannee sortait du journal avec `screened: false, coverage: "drop"` — le
profil aurait compte des ecrans qui n'avaient pas eu lieu. Le test
le test `le journal porte la couverture et la situation` l'a refuse. Corige par un snapshot
d'intention (`possessionScreenPlanned`) : le journal et la memoire lisent l'intention du
plan, pas l'etat residuel de la possession.

## 5. Ce que ce palier ne fait volontairement pas

Aucun facteur de profil n'entre encore dans la selection de plan (`matchupBias` et
`transitionBias` sont calcules, testes, et **non consommes**). La decision de couverture
(drop / switch / ice) vient avant : sans elle, il n'y a rien a contredire. La selection
offensive par matchup (`v1.13.0`) ne viendra qu'apres, pour que chaque recalibration
n'impute qu'une loi.

## 6. Reproduction

```bash
cd zengm2d/engine
node tools/defensive-profile.mjs --games 100
node tools/defensive-profile.mjs --games 100 --json
node tools/calibrate.mjs --games 60 --policy heuristic   # doit sortir 120.3583 / 32.9 / 5.1583 / 107.1283
node --test
```
