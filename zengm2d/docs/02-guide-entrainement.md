# Guide d'entrainement du modele — zengm2d

## Ce que le modele apprend

Deux taches (spec section 12.1) :

| Tache | Entree | Sortie | Baseline |
|---|---|---|---|
| **T1 politique** | vecteur d'etat de 132 valeurs (positions, vitesses, attributs, shot clock, pression defensive) | distribution sur 10 actions (`HOLD`, `DRIBBLE_TO`, `PASS`, `SHOOT_*`, `SCREEN`, `CUT`, `SPOT_UP`) | distribution marginale des actions |
| **T2 valeur** | le meme vecteur | points marques sur la possession en cours | moyenne du jeu d'entrainement |

Le modele n'apprend **pas** le deplacement : le mouvement reste une regle
deterministe commune (spacing/defense), ce qui garantit des visuels plausibles
quels que soient les poids (decisions J3/J4 de la spec).

## 1. Generer le dataset (versionne)

```bash
python3 ml/data/generate_dataset.py --games 20 --seed-base 1000 --dataset-id basket-v1
```

- appelle le moteur (`engine/cli.ts generate-dataset`) ;
- separe train (70 %) / validation (15 %) / test (15 %) **par match** : aucun
  `gameIndex` n'apparait dans deux jeux, donc aucune fuite ;
- ecrit `ml/data/datasets/basket-v1/{train,val,test}.jsonl` + `manifest.json`
  (empreintes SHA-256, version du moteur, nombre d'echantillons).

## 2. Entrainer (chemin nominal : TensorFlow)

```bash
zengm2d/ml/.venv/bin/python ml/train/train_policy.py \
  --dataset-dir ml/data/datasets/basket-v1 \
  --name policy-v1 --epochs 40 --batch-size 256
```

- T1 : `132 -> 128 (relu) -> dropout 0.1 -> 64 (relu) -> 10 (softmax)`, Adam 1e-3 ;
- T2 : `132 -> 96 (relu) -> 48 (relu) -> 1 (lineaire)` ;
- arret anticipé sur `val_loss` (patience 5), graines fixees (numpy + TF) ;
- sorties : `metrics.json` (perte, precision, F1 macro, KL, MAE, baselines,
  gains, historique), `model-card.json`, `policy.keras`, `value.keras`,
  `weights/weights.json` (format `zengm2d.nn.v1` pour le moteur).

## 2bis. Repli sans TensorFlow

```bash
python3 ml/ref/reference_trainer.py \
  --dataset-dir ml/data/datasets/basket-v1 --name policy-v1 \
  --max-samples 4000 --epochs 20 --hidden 40,32
```

Meme procedure, reseau plus petit, **stdlib uniquement**. Produit les memes
artefacts, y compris `weights/weights.json`, donc le modele est reellement
utilisable par le moteur.

## 3. Export TF.js (optionnel, navigateur)

```bash
zengm2d/ml/.venv/bin/python ml/export/export_tfjs.py \
  --model ml/models/policy-v1/policy.keras --out ml/models/policy-v1/tfjs
```

Si `tensorflowjs` n'est pas installe, l'inférence navigateur utilise le JSON de
poids via `engine/src/neuralNet.ts` (chemin de secours garanti).

## 4. Utiliser le modele

```bash
cd zengm2d/engine
node cli.ts simulate --games 5 --policy neural
# -> policyId "neural-policy-v1", policyFallbacks 0
```

Dans la demo : bouton **Modele** (`loadNeuralPolicy`) — si le fichier est absent,
la demo affiche `Modele indisponible ... repli sur heuristic-v1` et continue.

## 5. Critere d'acceptation

| Condition | Seuil |
|---|---|
| Gain de precision (T1) | `accuracy >= baseline + 0.05` |
| Gain de MAE (T2) | `mae <= 0.9 * baseline` |

Verifie automatiquement a la fin de l'entrainement (`metrics.acceptance`).

## Reproducibilite

- graines fixes (`SEED = 20260920`) : Python, numpy et TensorFlow ;
- dataset versionne par empreinte SHA-256, reference dans la fiche du modele ;
- relancer la meme sequence de commandes sur une copie propre produit les memes
  metriques (a la tolerance numerique pret).

## Limites connues

- Le modele apprend a imiter la politique heuristique : il ne depasse pas son
  professeur, il la reproduit avec une vue globale de l'etat (et s'en ecarte
  legerement en production, ce qui peut modifier le rythme : voir le rapport de
  validation statistique).
- L'entrainement MARL complet (MAPPO) est hors perimetre de cette version ;
  l'interface `MatchPolicy` le permet sans reecrire le moteur (J4).
