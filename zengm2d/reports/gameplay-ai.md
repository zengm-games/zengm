# IA du gameplay 2D : le modele du repo decide, Laya reste au GM (2026-09-25)

## 1. Decision d'architecture

| Couche                                                     | Decideur                                                                                                            | Pourquoi                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Gameplay 2D (10 joueurs, tirs, passes)                     | **Notre modele** (`zengm2d/ml/models/policy-v2`, MLP 26 186 parametres) infere **en TypeScript pur** dans le worker | Deterministe, seede, rejouable, sans dependance TF.js, charge a la demande |
| Front office (strategie, trades, cap, rotations, articles) | **Laya** (serveur GM local, `zengm2d/gm/serve.py`)                                                                  | Decisions rares, riches en contexte, journalisees (`Tools > God Mode`)     |

Laya ne doit pas entrer dans la boucle de gameplay : batch mesure a ~4 s pour
30 contextes, non-determinisme (box score, rejeu, integrite de ligue), et la
calibration du moteur (17/17 stats ±10 %) ne s'applique pas a un decideur externe.

## 2. Ce qui a ete branche

| Element                                                                                             | Role                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reglage `zengm2dPolicy` (`heuristic` par defaut / `neural`) — Settings > General, basket uniquement | Choisit le decideur des matchs simules par le moteur 2D                                                                                                                                                           |
| `zengm2d/engine/src/policy/weights.ts`                                                              | Import **paresseux** des poids (`import(..., { with: { type: "json" } })`) : chunk separe, jamais charge si le reglage reste sur `heuristic`                                                                      |
| `zengm2d/engine/src/policy/selection.ts`                                                            | `createPolicy(selection)` : heuristique, ou modele (`policy-v2`) construit depuis les poids ; cache d'une instance par worker ; **repli heuristique** si les poids sont absents/corrompus (jamais de match perdu) |
| `src/worker/core/game/zengm2dBridge.basketball.ts`                                                  | Passe la politique au `MatchSimulation` ; le descripteur de rejeu consigne `policySelection` + `policyId`                                                                                                         |
| `src/common/zengm2dReplay.basketball.ts`                                                            | Contrat de rejeu partage : `policySelection` + option `policy` — une seule definition pour le worker et l'UI                                                                                                      |
| `src/ui/views/LiveGame/Match2D.basketball.tsx`                                                      | Reconstruit la **meme** politique que le worker avant de rejouer (sinon la visionneuse afficherait un autre match que le box score)                                                                               |

## 3. Determinsme : ce qui est garanti

1. **Meme graine + memes entrees + meme politique + memes poids => meme match**,
   verifie par `simHash` (test bout-en-bout worker -> descripteur -> rejeu).
2. **Le garde-fou de latence du moteur est inerte en simulation** :
   `MatchSimulation.nowMs()` renvoie 0 tant que `clockSource` est `null` (horloge
   injectee uniquement par la demo temps reel). Un match ne peut donc pas basculer
   sur l'heuristique parce que la machine est lente.
3. L'inference est un MLP en `number[]` (aucun GPU, aucun runtime natif) :
   reproductible d'une machine a l'autre pour la meme version de poids.
4. La politique reelle est **consignee** : un repli eventuel apparait dans
   `descriptor.policySelection` (et `policyId`), donc le rejeu reste coherent avec
   le box score.

## 4. Verifications

| Controle                                                                         | Resultat                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/engine` : `node --test`                                                 | 76/76 (dont 7 sur la selection de politique et 1 contrat de calibration du modele)                                                                                                                                     |
| `npx vitest --run --project basketball` (perimetre moteur/pont/live)             | 15 fichiers / 82 tests OK (dont 4 nouveaux)                                                                                                                                                                            |
| Rejeu : match neuronal -> `simulateFromReplay(..., { policy })`                  | `simHash` identique, score identique ; **sans** la politique, hash different (test explicite)                                                                                                                          |
| `npx tsc --build --force`                                                        | 0 erreur                                                                                                                                                                                                               |
| `npx eslint` (fichiers `src/`)                                                   | 0 erreur                                                                                                                                                                                                               |
| `node --run build`                                                               | OK ; poids dans un chunk **dedie** : `worker-chunk-*.js` / `ui-chunk-*.js` de 504 Ko, importes dynamiquement (le socle heuristique ne les execute jamais) ; precache PWA +1 Mo (offline assume)                        |
| Cout CPU mesure (`cli.ts simulate --games 6`, Node 24, M-series)                 | heuristique **415 ms/match**, neurone **796 ms/match** (memes 175 000 ticks, 10 769 decisions, `policyFallbacks: 0`) — ~2x plus lent, negligeable devant les 4-5 s/match que l'app doit tenir                          |
| Calibration mesuree (200 matchs par politique, `tools/calibrate.mjs --policy …`) | `heuristic-v1` **0/17 hors tolerance** (pire 6,7 %) ; `neural-policy-v1` **6/17** (stl +30 %, blk +21 %, tov +12 %, fta +12 %, orb +12 %, drb +11 %) — rapports dans `reports/calibration-policy-v2-vs-heuristic.json` |

## 5. Calibration mesuree : le modele ne peut pas etre le defaut (2026-09-25)

Protocole commun, par politique : `node tools/calibrate.mjs --games 200 --policy <p>`
(200 matchs, 400 observations d'equipe, memes equipes et memes graines pour les
deux) — 17 stats d'equipe comparees aux references de basketball reel, tolerance
±10 %. Rapports archives : `reports/calibration-policy-v2-vs-heuristic.json`.

| Stat        | Reference | `heuristic-v1`                       | `neural-policy-v1`      |
| ----------- | --------- | ------------------------------------ | ----------------------- |
| pts         | 112       | 110,8 (-1,0 %)                       | 111,3 (-0,6 %)          |
| fga         | 89        | 89,3 (+0,3 %)                        | 92,8 (+4,2 %)           |
| fgPct       | 0,475     | 0,462 (-2,6 %)                       | 0,440 (**-7,4 %**)      |
| tpa         | 35        | 32,7 (-6,5 %)                        | 33,4 (-4,5 %)           |
| tpPct       | 0,36      | 0,344 (-4,4 %)                       | 0,334 (-7,2 %)          |
| fta         | 22        | 22,3 (+1,2 %)                        | 24,8 (**+12 % KO**)     |
| ftPct       | 0,78      | 0,764 (-2,0 %)                       | 0,757 (-3,0 %)          |
| orb         | 10,5      | 11,0 (+4,4 %)                        | 11,8 (**+12 % KO**)     |
| drb         | 33,5      | 34,0 (+1,6 %)                        | 37,2 (**+11 % KO**)     |
| ast         | 26        | 24,9 (-4,4 %)                        | 24,1 (-7,4 %)           |
| stl         | 7,5       | 7,9 (+5,1 %)                         | 9,8 (**+30 % KO**)      |
| blk         | 5         | 4,7 (-6,7 %)                         | 6,1 (**+21 % KO**)      |
| tov         | 13,5      | 13,3 (-1,1 %)                        | 15,2 (**+12 % KO**)     |
| pf          | 20        | 20,9 (+4,7 %)                        | 22,0 (+10,0 %)          |
| poss        | 99        | 101,5 (+2,5 %)                       | 107,0 (+8,1 %)          |
| tsPct       | 0,58      | 0,559 (-3,6 %)                       | 0,537 (-7,4 %)          |
| eFgPct      | 0,545     | 0,526 (-3,5 %)                       | 0,500 (-8,3 %)          |
| **Verdict** |           | **0/17 hors tolerance** (pire 6,7 %) | **6/17 hors tolerance** |

Lecture : le modele joue un basket **plus desordonne** — un peu plus de
possessions (+8 %), plus de pertes de balle (+12 %), des tirs plus nombreux et
moins efficaces (fga +4 %, fgPct -7,4 %) ; les rebonds (+11-12 %), contres
(+21 %) et interceptions (+30 %) en decoulent mecaniquement. Le **total de points
reste juste** (-0,6 %), donc la ligue ne devient pas absurde : ce sont les stats
d'equipe — et donc les stats individuelles, les records et les recompenses — qui
perdent en fidelite.

**Decision : `heuristic` reste le decideur par defaut.** `neural` reste une option
explicite (le texte du reglage annonce les 6 ecarts mesures). Le test
`tests/policyCalibration.test.ts` encode ces ecarts comme contrat de
non-regression : une mise a jour de poids qui degrade davantage la fidelite casse
la CI, et une recalibration reussie invite a resserrer les bornes.

### Pour rendre le modele utilisable par defaut (par ordre de cout)

1. **Melange de prior a l'inference** (le moins cher, mesurable en ~10 min avec le
   meme harnais) : combiner la distribution du modele avec le classement de
   l'heuristique (ou penaliser les actions a forte variance) jusqu'a faire tomber
   les 6 KO. Determinisme conserve (melange deterministe + argmax).
2. **Reentrainement** : plus de donnees/epochs, perte equilibree en classes (le
   macro F1 de 0,38 montre que les actions rares sont mal apprises), puis nouvelle
   mesure. C'est la voie propre : c'est le _modele_ qui doit apprendre la
   discipline de tir, pas le moteur qui doit tricher.
3. **RL** (`reinforce_selfplay.py --episodes 500`, ~6 h CPU) : attention, le RL
   optimise la marge de points, pas la fidelite statistique — il faudra donc soit
   une passe de recalibration, soit une reference dediee « basket joue par l'IA ».

## 6. Ce qui reste (assume)

- **Calibration** : mesuree (§5) — `policy-v2` sort de la tolerance sur 6/17 stats,
  donc `heuristic` reste le defaut. `policy-v2` est une imitation de l'heuristique
  (accuracy 0,8078 vs 0,3301 pour la baseline uniforme, mais macro F1 0,38) : les
  ecarts viennent des actions rares mal apprises, pas du moteur.
- **Force de jeu** : pour depasser l'heuristique il faut du RL serieux
  (`ml/train/reinforce_selfplay.py --episodes 500`, ~6 h CPU) puis une recalibration.
- **Laya** garde son role GM (batch 7 jours + narratif) et consomme les sorties de
  notre moteur (box scores, bilan, masse salariale).

## 7. Verifier a la main

```bash
# 1) moteur seul, modele du repo
cd zengm2d/engine && node cli.ts simulate --games 5 --policy neural \
  --weights ../ml/models/policy-v2/weights/weights.json --json

# 1bis) calibration des deux politiques (17 stats, tolerance ±10 %)
cd zengm2d/engine && node tools/calibrate.mjs --games 200 --policy heuristic
cd zengm2d/engine && node tools/calibrate.mjs --games 200 --policy neural

# 2) dans le jeu : Settings > General > "2D Game Engine (zengm2d)" = User teams only
#    puis "2D Engine AI (zengm2d)" = Trained model (policy-v2), et simuler des matchs.

# 3) non-regression determinisme
npx vitest --run --project basketball src/worker/core/game src/ui/views/LiveGame
```
