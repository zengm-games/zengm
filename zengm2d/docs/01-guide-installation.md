# Guide d'installation — zengm2d

## Prerequis

| Outil | Version minimale | Verifie avec |
|---|---|---|
| Node.js | 24.x (execution native de TypeScript) | `node -v` -> v24.3.0 |
| Python | 3.11+ (3.13 utilise ici) | `python3 -V` |
| TensorFlow (optionnel) | 2.16+ | `python -c "import tensorflow"` |

Aucune dependance npm n'est requise pour le moteur, le rendu ou les tests : le
sous-projet s'appuie sur `node:test` et sur la transformation native de
TypeScript de Node 24.

## Installation

```bash
# 1. Moteur + rendu + integration (aucune installation necessaire)
cd zengm2d/engine && node --test          # doit afficher 0 fail

# 2. Pipeline Python (optionnel, chemin nominal TensorFlow)
python3 -m venv zengm2d/ml/.venv
zengm2d/ml/.venv/bin/pip install -r zengm2d/ml/requirements.txt
```

Si TensorFlow ne peut pas etre installe (reseau restreint, Python non supporte),
le pipeline reste executable avec le repli documente :

```bash
python3 ml/data/generate_dataset.py --games 20 --dataset-id basket-v1
python3 ml/ref/reference_trainer.py --dataset-dir ml/data/datasets/basket-v1
```

## Verification de l'installation

```bash
cd zengm2d && node --test engine/ render/ integration/ 2>/dev/null || \
  (cd engine && node --test) && (cd render && node --test) && (cd integration && node --test)
```

Sortie attendue : `pass 88`, `fail 0`.

## Demo navigateur

```bash
cd zengm2d/render && node tools/build-demo.mjs && node tools/serve.mjs 4173
```

Ouvrir http://localhost:4173/render/demo/index.html — le match tourne en direct,
les boutons controlent la vitesse, « Simuler sans rendu » produit un box score
complet et « Rejouer l'enregistrement » relit la trajectoire enregistree.

## Verification visuelle automatisee

```bash
cd zengm2d/render && node tools/verify-visual.mjs
```

Produit `reports/performance.json` et 5 captures dans `reports/screenshots/`.

## Integrer dans un fork ZenGM

Voir [docs/04-architecture.md](docs/04-architecture.md) (points d'accroche) et
[integration/README.md](../integration/README.md) (contrat d'appel et ecritures).
