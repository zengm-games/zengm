# Journal des réserves — environnement TensorFlow zengm2d

Chaque réserve détectée lors de l'installation/initiale, sa cause, le correctif
appliqué et sa date. Format : une ligne par réserve, statut en fin de ligne.

| # | Date | Réserve détectée | Cause racine | Correctif appliqué | Statut |
|---|---|---|---|---|---|
| R1 | 2026-09-20 | `pip install tensorflow` échoue : Python 3.14.7 par défaut sur la machine, aucun wheel TensorFlow pour 3.14 | TensorFlow 2.21 supporte Python 3.9–3.13 uniquement | Le script `ml/env/install-env.sh` sélectionne automatiquement un interpréteur < 3.14 (3.13 trouvé) et refuse avec un message clair sinon | ✅ corrigée |
| R2 | 2026-09-20 | Téléchargements PyPI interrompus de façon répétée (5 tentatives, timeouts 60–900 s, `grpcio` puis `tensorflow` 213 Mo) | Latence réseau vers pypi.org très dégradée depuis cette machine (8 s de TTFB, connexions coupées) | Bascule sur le miroir Aliyun (`https://mirrors.aliyun.com/pypi/simple/`), paramétré par défaut dans le script d'installation ; installation réussie en une passe | ✅ corrigée |
| R3 | 2026-09-20 | `tensorflowjs 4.x` incompatible avec TensorFlow ≥ 2.16 : `module 'tensorflow.compat.v1' has no attribute 'estimator'` | `estimator` supprimé du paquet TF principal en 2.16 ; tensorflowjs 4.x l'importe encore | Réimplémentation de l'export TF.js dans `ml/export/export_tfjs.py` (format layers standard : `model.json` + `group1-shard1of1.bin`), avec **vérification du round-trip bit à bit** des poids | ✅ corrigée |
| R4 | 2026-09-20 | `tensorflowjs` référence `np.object` / `np.bool`, supprimés dans numpy 2.x (`AttributeError` à l'import du module `read_weights.py`) | API numpy 2.0 : alias supprimés | Shim posé avant tout import tensorflowjs dans le script d'export (et l'export ne dépend plus de cette bibliothèque, cf. R3) ; documenté en tête du fichier | ✅ corrigée |
| R5 | 2026-09-20 | Aucune GPU détectée (`tf.config.list_physical_devices('GPU')` → 0) | macOS sans GPU configuré pour TF (Metal non requis pour ce projet) | Accepté et tracé : l'entraînement T1+T2 (25 930 + 17 473 paramètres) s'effectue sur CPU en ~3 min ; hors périmètre du goal (GPU/CUDA explicitement hors scope) | ✅ justifiée |
| R6 | 2026-09-20 | Avertissements numpy lors de l'export TF.js (`np.object` deprecated originellement en 1.20) | Même origine que R4 | Même shim ; plus aucun avertissement à l'exécution | ✅ corrigée |
| R7 | 2026-09-20 | Versions non verrouillées : `requirements.txt` antérieur en plages ouvertes (`tensorflow>=2.16`) | Choix initial avant résolution de l'environnement | Verrouillage complet 36 paquets dans `ml/env/requirements.lock.txt` (tensorflow==2.21.0, numpy==2.5.3, keras==3.15.1, pillow==12.3.0, …), utilisé par le script d'installation | ✅ corrigée |
| R8 | 2026-09-20 | Réserve antérieure du rapport de livraison : « scripts TensorFlow nominaux non exécutés » (blocage R1+R2) | Conséquence directe de R1 et R2 | Entraînement nominal exécuté de bout en bout sous TensorFlow 2.21.0 : T1 précision 0.8019 vs baseline 0.3301 (gain +0.4718), T2 MAE 1.070 < baseline 1.086 ; artefacts produits (`policy.keras`, `value.keras`, `weights.json`, `tfjs/model.json`) | ✅ corrigée |

## Contrôles d'installation (preuves)

```
$ .venv/bin/python - <<'PY'
import tensorflow as tf, numpy as np
PY
TensorFlow 2.21.0 importé avec succès
numpy 2.5.3
GPU détecté : 0 device(s) (CPU suffisant pour ce projet)
```

```
$ python ml/train/train_policy.py --dataset-dir ml/data/datasets/basket-v1 \
    --name policy-v1 --epochs 25 --batch-size 256
EXIT=0
T1 accuracy 0.8019 | baseline 0.3301 | gain 0.4718
T2 mae 1.070 | baseline 1.0862
acceptance: policyGainAtLeast005=True, valueMaeBelowBaseline=True
```

```
$ python ml/export/export_tfjs.py --model ml/models/policy-v1/policy.keras \
    --out ml/models/policy-v1/tfjs
Modèle TF.js écrit dans …/tfjs/model.json (6 tenseurs, 103720 octets)
Round-trip bit à bit : OK
```

## Reproduire depuis zéro

```bash
bash ml/env/install-env.sh          # environnement vierge + versions verrouillées
python3 ml/data/generate_dataset.py --games 20 --dataset-id basket-v1
ml/.venv/bin/python ml/train/train_policy.py --dataset-dir ml/data/datasets/basket-v1 --name policy-v1
ml/.venv/bin/python ml/export/export_tfjs.py --model ml/models/policy-v1/policy.keras --out ml/models/policy-v1/tfjs
```
