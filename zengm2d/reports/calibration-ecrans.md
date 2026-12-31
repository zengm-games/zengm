# Calibration après l'écran sans ballon (2026-09-25)

Suite de `calibration-mouvement.md` (même protocole, même raison d'être : chaque
changement de position dans le moteur oblige à re-mesurer les 17 stats).

## 1. Protocole appliqué

1. Référence avant : `heuristic-v1` à 0/17 hors ±10 %, pire écart 5,5 %
   (`calibration-mouvement.md` §4, `reports/calibration-heuristic-post-mouvement.json`).
2. Comportement seul (`policy/movement.ts`, écran), aucune constante touchée, puis
   mesure à 60 matchs.
3. Retouche des leviers statistiques **seulement si nécessaire**.
4. Re-mesure à 200 matchs des deux politiques, mise à jour du contrat
   `tests/policyCalibration.test.ts`, version moteur **1.2.0**.

## 2. Coût mesuré de l'écran

60 matchs, `heuristic`, avant toute retouche : **0 stat hors tolérance**, pire
écart `pf` +8,13 % puis `stl` -7,44 %. Aucune retouche n'a donc été nécessaire —
c'est la différence notable avec les coupes, qui avaient sorti 4 stats.

Explication : l'écran ne déplace qu'un corps pendant ~1,5 s et ne modifie ni la
durée des possessions ni la fréquence des tirs ; les coupes, elles, convergeaient
plusieurs attaquants vers le cercle et changeaient le partage rebond offensif /
défensif.

## 3. Résultat final, 200 matchs par politique

**`heuristic-v1` (décideur par défaut) : 0/17 hors ±10 %, pire écart 6,4 % (`pf`).**

```
pts 0,6% | fga 2,4% | fgPct 2,8% | tpa 4,3% | tpPct 4,4% | fta 1,1% | ftPct 2,2%
orb 2,8% | drb 5,5% | ast 2,0% | stl 0,5% | blk 0,1% | tov 2,8% | pf 6,4%
poss 5,4% | tsPct 3,9% | eFgPct 3,6%
```

`reports/calibration-heuristic-post-ecrans.json` (et `reports/calibration.json`,
régénéré). 0 repli de politique, 360 ms par match en médiane.

**`neural-policy-v1` (option) : 4/17** — `blk` +36 %, `fta` +13 %, `drb` +13 %,
`pf` +12 % (points justes à -3 %). Trajectoire du modèle sur ce chantier :
6/17 avant les coupes → 2/17 après re-calibration partagée → **4/17** avec
l'écran. Ce n'est pas une dégradation du moteur : le modèle imite un jeu de données
étiqueté sous un mouvement plus ancien, donc chaque changement de comportement
l'éloigne un peu plus de sa cible. `heuristic` reste le décideur par défaut.

## 4. Contrat de non-régression : un trou bouché au passage

`policyCalibration.test.ts` bornait 11 stats — et **pas `pf`**, alors que `pf` est
justement une des 4 sorties du modèle (+12 %). Le contrat est donc passé au vert
alors que la fidélité bougeait. Bande `pf: 0.2` ajoutée (mesuré +12 % sur 200
matchs, +14 % sur les 30 du test), et l'en-tête réécrit avec les chiffres actuels.

Une borne qu'on ne mesure pas n'est pas une borne : c'est le deuxième trou de ce
type trouvé dans la série (le premier était un critère de pixels qui comptait
« 5 blobs par camp », voir `gameplay-canvas-repli.md` §4).

## 5. Vérifications

| Contrôle                                                  | Résultat                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/engine` : `node --test`                          | **89/89** (dont 4 nouveaux tests d'écran : il s'établit et se relâche, le poseur est **immobile** pendant la tenue, distance légale au défenseur, le coureur part après l'établissement et sa route **contourne** à > 0,8 m, un seul écran par possession, jamais sur le porteur) |
| `zengm2d/render` : `node --test`                          | 37/37                                                                                                                                                                                                                                                                             |
| `verify-pixi.mjs --gpu` sur la trajectoire régénérée      | conforme — 59,9 fps, `poseNotApplied: 0`, `strideWhileStopped: 0`                                                                                                                                                                                                                 |
| `verify-visual.mjs` (repli Canvas)                        | conforme — 59,9 fps, 10/10 joueurs dessinés                                                                                                                                                                                                                                       |
| `npx tsc --build --force`                                 | 0 erreur                                                                                                                                                                                                                                                                          |
| `npx vitest --run --project basketball` (pont + vue live) | **38/39** — le 39ᵉ est le défaut de +/- préexistant documenté à `gameplay-ecrans.md` §5, reproduit à 10/40 matchs écrans désactivés                                                                                                                                               |
