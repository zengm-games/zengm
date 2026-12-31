# Pertinence et amelioration du modele entraine — mesures du 2026-09-29

Arbre courant, moteur `1.10.0` (non re-versionne depuis les editions de `movement.ts` du 27/09),
politique par defaut `heuristic-v1`, modele embarque `policy-v4` (`basket-v6`,
`zengm2d.feature-schema.v3`, 144 entrees / 13 sorties).

## 1. Ce que la mesure remplace

| Affirmation consignee                                                                                         | Mesure du jour                                                                                          |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| « 51 % de win rate miroir vs heuristique (102/200) — la parite est atteinte » (`v4-schema-dagger-rl.md` §9.4) | **48,5 % ± 4,7 (IC 95 %)** sur 200 graines fraiches (base 88000), meme arbre                            |
| « calibration 4/17 hors tolerance — `blk` +29,6 %, `fta` +14,9 %, `pf` +13,6 %, `drb` +11,2 % »               | 4/17 aussi, mais **un autre ensemble** : `stl` **−26,9 %**, `blk` +13,9 %, `tov` −12,6 %, `drb` +11,1 % |

Le chiffre publie avait ete mesure sur le moteur d'avant la derniere edition de mouvement. Les
160 confrontations (80 graines) qui avaient fait annoncer « 44 % » le matin meme portaient une
erreur type d'environ 3,8 pt : ni ce 44 % ni le « 51 % » publie n'etaient separables de la parite.
Le modele, lui, etait bien a jour : `basket-v6` (genere le 27/09 a 10:45, apres l'edition de
`movement.ts` a 07:09) a ete compare point a point au moteur courant sur les memes graines —
**3 175 paires (seed, tick) trouvees, 3 175 vecteurs de features identiques au bit pres, 3 175
etiquettes identiques**. La provenance des etiquettes n'est donc pour rien dans l'ecart :
c'est bien l'apprentissage qui est en cause, pas un jeu de donnees fantome.

## 2. Harnais rendu bon marche, puis rendu honnete

- **Parallelation** (`ml/train/evaluate_policies.py`) : les graines sont independantes et les
  rosters viennent d'une chaine fixe, donc le decoupage du travail sur N processus Node ne change
  **aucune** confrontation. Verifie : 40 matchs, graines 71000, serial et 8 processus donnent le
  resultat au bit pres (`32/48`, marge `-2,79`). Gain **3,0× a 40 matchs** (54,9 s → 18,3 s) ; a
  200 matchs le cout de demarrage s'amortit davantage.
- **Incertitude par graine, plus par confrontation** : chaque graine est jouee deux fois (le
  modele est home puis away) et les deux volets ne sont pas independants — l'unite statistique est
  la graine. Annoncer l'erreur type sur les confrontations la divise gratuitement par racine de 2.
  Le rapport porte desormais `seeds`, `winRateSe`, `winRateCi95`, `marginSe` (schema
  `zengm2d.policy-eval.v3`).
- **Calibration d'un candidat sans l'installer** : `node tools/calibrate.mjs --policy neural
--weights <chemin>` — la garde de schema de `buildNeuralPolicy` s'applique quand meme.
- **Accord en jeu** (`engine/tools/agreement.mjs`) : frequence a laquelle le modele rejoue la
  decision de l'heuristique **sur les etats qu'il visite lui-meme**, detaillee par action.
  L'exactitude d'imitation d'un `metrics.json` est mesuree sur les etats visits par l'heuristique :
  les deux peuvent diverger, et c'est ce qui s'est passe (voir §4).
- Tests : `ml/tests/test_eval_harness.py` (5 : invariance de decoupage, symetrie miroir,
  nettoyage des artefacts, deux sur l'erreur type) et `ml/tests/test_rebalance.py` (4 : noms
  d'actions lus dans le moteur, plafond tenu, decisions preservees, choix reproductible).
  `pytest ml/tests` : **29 passed**.

## 3. Leviers testes, chiffres

Base de comparaison : **appariee** (memes graines 88000, 200 graines), donc la difference a sa
propre erreur type, plus petite que celle des deux bras.

| Candidat                | Recette                                       | Exactitude test             | Accord en jeu | Win rate vs heur. | Difference appariee vs incombant | Calibration 200 matchs                                                                   |
| ----------------------- | --------------------------------------------- | --------------------------- | ------------- | ----------------- | -------------------------------- | ---------------------------------------------------------------------------------------- |
| `policy-v4` (incombant) | basket-v6 (26 340 echantillons), 40 epoques   | 0,3820                      | 51,6 %        | 48,5 % ± 2,4 (SE) | —                                | **4/17** hors ±10 % (`stl` −26,9 %, `blk` +13,9 %, `tov` −12,6 %, `drb` +11,1 %)         |
| `policy-ab-ep160`       | basket-v6, 160 epoques (coupe a 75)           | 0,3848                      | —             | non joue          | —                                | —                                                                                        |
| `policy-ab-v7ep40`      | **basket-v7 ×4** (105 275), 40 epoques        | 0,4223                      | 63,7 %        | 42,0 %            | **−6,5 pt ± 3,5** (z −1,86)      | —                                                                                        |
| **`policy-ab-v7ep160`** | basket-v7 ×4, 160 epoques (coupe a 137)       | **0,4385**                  | 66,8 %        | 47,5 %            | **−1,0 pt ± 3,2** (z −0,31)      | **3/17** (`drb` +11,5 %, `blk` +18,2 %, `poss` +10,4 %) ; `stl` **+0,2 %**, `tov` +0,9 % |
| `policy-v5-dag1`        | DAgger round 1 sur basket-v6                  | 0,3013 (autre distribution) | **67,4 %**    | 39,5 %            | **−9,0 pt ± 3,4** (z −2,64)      | —                                                                                        |
| `policy-v5-dag2`        | DAgger round 2                                | —                           | —             | 35,0 %            | rejete par le garde-fou          | —                                                                                        |
| `policy-cap15`          | basket-v7, part de placement plafonnee a 0,15 | 0,4047                      | 67,3 %        | non joue          | —                                | —                                                                                        |

Lectures qui tiennent :

1. **Le budget d'entrainement seul ne fait rien.** Sur basket-v6, 160 epoques coupent a 75 et
   donnent la meme meilleure exactitude de validation (0,3890 contre 0,3890). Ce n'est qu'avec 4×
   de donnees que les epoques ajoutent quelque chose (0,4272 → 0,4446 en validation) : les deux
   leviers sont dependants, et conclure « les epoques ne servent a rien » sur une seule cellule du
   2×2 etait une erreur.
2. **DAgger, tel que configure, casse le modele** : −9 pt, z −2,64 — le seul resultat franchement
   significatif de la serie. Le mecanisme est visible dans l'accord par action : le round 1 passe
   a **99 % d'accord sur DRIBBLE_TO** mais a **4 % sur SHOOT_THREE**, et prend 3 594 tirs a trois
   points et 13 975 tirs interieurs sur 8 matchs (contre 847 et 8 009 pour l'incombant). Les
   etiquettes DAgger sont prelevees sur les etats visites par le modele : un modele qui tire trop
   fabrique des etats de tir, qui l'entrainent a tirer encore plus. C'est une boucle de
   retroaction de distribution, pas un probleme d'optimisation. Le round 0 de la meme echelle,
   lui, n'avait jamais ete evalue : le garde-fou compare chaque round au precedent sur 120
   confrontations (SE 4,6 pt), il ne pouvait pas voir un desastre de 9 pt.
3. **L'accord en jeu ne predict pas la force de jeu** : le pire joueur des quatre est le meilleur
   imitateur en jeu (67,4 %). Toute strategie de selection de modele fondee sur un score
   d'imitation — y compris l'exactitude du `metrics.json` — est donc mal alignee sur l'objectif.
4. **L'equilibrage des classes par plafond de placement echoue** (hypothese testee puis rejetee) :
   descendre la part de `HOLD`/`DRIBBLE_TO` du train a 0,15 fait chuter l'exactitude (0,4385 →
   0,4047) **et** aggrave precisement ce qu'il visait : tir a trois points 6 % d'accord (contre
   13 %), et davantage de tirs pris. Moins d'exemples de placement deplace le a priori vers le
   tir, ce qui est le defaut oppose a celui recherche.

## 4. Ce qui est ameliore, et ce qui ne l'est pas

**Ameliore, mesure : `policy-ab-v7ep160`** (donnees x4 + budget d'epochs). Gagnant sur les deux
axes qui comptent pour le projet, neutre sur le troisieme :

- fidelite d'imitation **+5,7 pt** (0,3820 → 0,4385 au test, meme jeu d'evaluation intact) ;
- **calibration 4/17 → 3/17** hors ±10 %, et surtout **`stl` −26,9 % → +0,2 %** et
  **`tov` −12,6 % → +0,9 %** : les deux deriveurs les plus graves de l'incombant disparaissent.
  C'est le defaut qui empechait le neuronal de sortir du statut optionnel ;
- force de jeu **indistinguable** de l'incombant (−1,0 pt ± 6,3 pt a 95 %) : le modele n'est pas
  passe au-dessus de l'heuristique, et c'etait structurellement improbable — imiter son adversaire
  ne peut pas faire mieux que la parite.

**Non ameliore, et ce n'etait pas dans ce levier :** le neuronal reste a `2×` le cout d'un match
(0,84-1,02 s contre 0,475 s en heuristique), `poss` sort a +10,4 % des qu'on remonte le volume de
donnees, et `blk`/`drb` restent hors bandes. **Il n'y a donc aucune raison de passer `neural` en
defaut**, et aucun changement de `engine/src/policy/weights.ts` n'est fait ici. Remplacer le
fichier `ml/models/policy-v4/weights/weights.json` sous le meme chemin ne se peut pas faire en
passant : le descripteur de rejeu consigne bien `modelVersion` et `policyId`
(`src/worker/core/game/zengm2dBridge.basketball.ts:459-461`), mais la seule verification au rejeu
porte sur `engineVersion` (`:504`) — `modelVersion` est simplement retransmis comme option, et le
`simHash` enregistre n'est pas compare. Des matchs archives joues en `neural` se re-simuleraient
donc avec le nouveau reseau en pretendant l'ancien. C'est une decision d'identite de rejeu, pas un
detail d'implementation.

## 5. Prochaines etapes, dans l'ordre de rente attendue

1. Trancher l'identite d'installation : nouveau `policyId`/version pour `policy-ab-v7ep160` (les
   rejeux de `policy-v4` restent resimulables) puis resserrer les bandes de
   `engine/tests/policyCalibration.test.ts` sur les valeurs du tableau ci-dessus — le contrat est
   actuellement rouge sur `stl`, et il redeviendrait vert avec la mesure honnete du nouveau modele.
2. Reparler DAgger avec les deux garde-fous qui manquent : evaluer le round 0 sur les graines
   partagees, et refuser une round qui fait grimper la frequence de tir au-dela d'une bande (le
   signal etait `SHOOT_AT_RIM` ×1,7 des le round 1).
3. Le vrai plafond du modele appris est ailleurs : ce que le projet veut (mouvements reels) se
   juge par la **porte cinematique** (`ml/tracking/ingest.py gate`, 15 clauses), pas par le win
   rate. Rien dans cette serie ne la mesure — c'est la prochaine evaluation a brancher sur les
   candidats.
4. `policy-rl-v4` (26/09) est perime d'une generation de moteur ; sa mesure du jour (47,5 % a 80
   confrontations) ne vaut plus que comme ordre de grandeur.

## 6. Reproduction

```bash
cd zengm2d
ml/.venv/bin/python ml/data/generate_dataset.py --games 100 --seed-base 7000 --stride 24 --dataset-id basket-v7
ml/.venv/bin/python ml/train/train_policy.py --dataset-dir ml/data/datasets/basket-v7 \
    --name policy-ab-v7ep160 --epochs 160 --patience 20
ml/.venv/bin/python ml/train/evaluate_policies.py --model ml/models/policy-ab-v7ep160/weights/weights.json \
    --games 200 --seed-base 88000 --workers 8 --label dure-v7ep160 --out ml/models/dure-v7ep160.json
node engine/tools/calibrate.mjs --games 200 --policy neural --weights ../ml/models/policy-ab-v7ep160/weights/weights.json
node engine/cli.ts generate-dataset --games 8 --seed-base 91000 --stride 1 --out /tmp/agree.jsonl \
    --rollout-policy neural --weights ml/models/policy-ab-v7ep160/weights/weights.json --label heuristic
node engine/tools/agreement.mjs /tmp/agree.jsonl
```

Artefacts laisses en place : datasets `basket-v7`, `basket-v6-dag1`, `basket-v6-agg1` ; modeles
`policy-v5{,-dag1,-dag2}`, `policy-ab-ep160`, `policy-ab-v7ep40`, `policy-ab-v7ep160`,
`policy-bal-v7ep160` (controle : plafond a 0,5 inert, metriques identiques a `policy-ab-v7ep160`
au digit pres), `policy-cap15`.
