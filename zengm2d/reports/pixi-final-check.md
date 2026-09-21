# Vérification finale — environnement TensorFlow + moteur PixiJS (2026-09-20)

## 1. Environnement TensorFlow

| Contrôle | Commande | Résultat |
|---|---|---|
| Installation depuis lockfile | `bash ml/env/install-env.sh` (rejouable) | TF 2.21.0 + 35 paquets, 0 erreur |
| Import sans erreur | `import tensorflow as tf` | `TensorFlow 2.21.0 importé avec succès` |
| numpy | `import numpy` | 2.5.3 |
| GPU | `tf.config.list_physical_devices('GPU')` | 0 device — CPU suffisant (réserve R5 justifiée) |
| Entraînement nominal | `train_policy.py` (25 epochs) | EXIT=0, T1 acc **0.8019** vs 0.3301 (**+0.47**), T2 MAE 1.070 < 1.086 |
| Export TF.js | `export_tfjs.py` | 6 tenseurs, 103 720 o, **round-trip bit à bit OK** |
| Inférence client | `NeuralNet.fromJson(weights)` (TS) | softmax somme = 1, argmax déterministe |

Lockfile : `ml/env/requirements.lock.txt` (36 paquets). Journal réserve→cause→correctif :
`ml/env/reserves-journal.md` (8 réserves : 7 corrigées, 1 justifiée).

## 2. Moteur 2D PixiJS

| Contrôle | Résultat |
|---|---|
| Page de démo | `http://localhost:4173/render/pixi/demo/index.html` (HTTP 200) |
| Chargement scène | 10 joueurs + ballon + terrain parquet/marquage jaune + HUD |
| Framerate | **59.9 fps** en mode GPU (ANGLE/Metal) ; 15 fps en headless logiciel (limite d'environnement, cf. note) |
| Console | **0 erreur** |
| Interactions | pause (fige), vitesse x0.25…x8, boucle de démo |
| Modèle TensorFlow actif | politique `neural-policy-v1`, 0 fallback, score démo 107–119 |
| Comparaison référence | `reports/screenshots/08-comparaison-reference-pixi.png` |

Note fps : en Chromium headless sans GPU, WebGL bascule sur SwiftShader (rendu logiciel, 15 fps).
Avec l'accélération GPU (`--use-angle=metal`), chemin nominal d'un vrai poste : **59.9 fps**.
La version Canvas 2D conserve 59.9 fps partout et sert de repli (lien « Version Canvas »).

## 3. Conformité à l'image de référence

Palette extraite par analyse pixel de l'image fournie (1 920×1 080) et appliquée au moteur :
parquet bois `#b88858`/`#c89868`/`#a87848`, marquage jaune vif `#f8f808`/`#ffff00`,
équipes verte `#11725e` / bleue `#028aee`, fond sombre `#080808`.

Écarts assumés (à valider par l'utilisateur lors de la passe visuelle) :
1. Vue du terrain : la référence semble en perspective légèrement inclinée ; le moteur livre une
   vue de dessus stricte (cohérente avec le moteur de simulation et le box score).
2. Joueurs : cercles numérotés (silhouettes non reproduites).
3. Éléments d'interface avancés de la référence (panneaux latéraux, visuels de foule) non reproduits.
