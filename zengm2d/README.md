# zengm2d — moteur de match 2D pour ZenGM

`zengm2d` est un sous-projet autonome greffe sur ce fork de ZenGM : un **moteur de
match 2D headless deterministe**, une **couche de rendu 2D temps reel** (Canvas),
un **pipeline de donnees + entrainement TensorFlow** et un **adaptateur
d'integration ZenGM**. Il ne modifie aucun fichier du coeur ZenGM.

- Specification contractuelle : [docs/00-specification-moteur-2d.md](docs/00-specification-moteur-2d.md)
- Validation statistique : [docs/05-validation-statistique.md](docs/05-validation-statistique.md) et [reports/validation-statistique.md](reports/validation-statistique.md)
- Verification visuelle/performance : [reports/performance.json](reports/performance.json)

## Demo

Deux moteurs de rendu sont livres :

```bash
# Version Canvas 2D (sans dependance)
cd zengm2d/render
node tools/build-demo.mjs && node tools/serve.mjs 4173
# http://localhost:4173/render/demo/index.html
node tools/verify-visual.mjs       # captures + fps + determinisme

# Version PixiJS v8 (WebGL, conforme a l'image de reference)
cd zengm2d/render/pixi
npm install --prefix .. pixi.js@8 --no-save   # une seule fois
node tools/build-pixi.mjs
cd .. && node serve.mjs 4173
# http://localhost:4173/render/pixi/demo/index.html
cd pixi && node tools/verify-pixi.mjs --gpu    # 59.9 fps, 0 erreur console
```

## Simuler un match sans rendu

```bash
cd zengm2d/engine
node cli.ts simulate --games 5                 # 5 matchs, statistiques et hashs
node cli.ts simulate --games 5 --policy neural # avec le modele entraine (repli heuristique sinon)
node cli.ts generate-dataset --games 20        # dataset brut pour l'apprentissage
```

## Environnement TensorFlow (reproductible)

```bash
bash ml/env/install-env.sh   # venv vierge + versions verrouillees + controle d'import
```

Journal des reserves et correctifs : [ml/env/reserves-journal.md](ml/env/reserves-journal.md)
(lockfile : [ml/env/requirements.lock.txt](ml/env/requirements.lock.txt), TF 2.21.0 / numpy 2.5.3 / keras 3.15.1)

## Entrainement du modele

```bash
python3 ml/data/generate_dataset.py --games 20 --dataset-id basket-v1
ml/.venv/bin/python ml/train/train_policy.py --dataset-dir ml/data/datasets/basket-v1   # TensorFlow 2.21 (nominal)
ml/.venv/bin/python ml/export/export_tfjs.py --model ml/models/policy-v1/policy.keras --out ml/models/policy-v1/tfjs
```

Resultat verifie (TF 2.21.0) : T1 precision **0.8019** vs baseline 0.3301 (**gain +0.47**),
T2 MAE 1.070 < baseline 1.086 ; export TF.js avec round-trip bit a bit OK.
Repli sans TensorFlow : `ml/ref/reference_trainer.py` (memes artefacts).
Guide complet : [docs/02-guide-entrainement.md](docs/02-guide-entrainement.md)

## Structure

```
zengm2d/
├── docs/            specification, guides, architecture, validation
├── engine/          moteur headless deterministe (TypeScript, 0 dependance)
├── render/          rendu 2D temps reel (Canvas) + demo + harnais Playwright
├── ml/              pipeline de donnees, entrainement, export, repli
├── integration/     adaptateur ZenGM (GameResults, stats de saison)
├── persistence/     enregistrement des matchs, journal, rejeu
├── references/      distributions de reference (calibration)
├── reports/         rapports de verification (statistique, performance)
└── tools/           scripts utilitaires
```

## Resultats cles (voir reports/)

| Verification | Resultat |
|---|---|
| Tests moteur + rendu + integration | 88 tests verts (`node --test`) |
| Determinisme | meme graine => meme `simHash` (20 matchs x2, bit a bit) |
| Calibration statistique | 17/17 statistiques dans la tolerance de ±10 % |
| Temps de simulation | mediane ~0.34 s par match (budget 3 s) |
| Rendu | 59.9 fps mesures a 1920x1080, 0.37 ms de travail par frame |
| Modele (TensorFlow 2.21.0) | precision 0.8019 vs baseline 0.3301 (gain +0.47) |
| Rendu PixiJS v8 | 59.9 fps (GPU), 0 erreur console |

## Licences et perimetre

Aucun nom, logo ou visuel de ligue ou de joueur reel n'est utilise. Les
statistiques de reference sont des ordres de grandeur publics de ligue, servis
uniquement a la calibration du moteur.
