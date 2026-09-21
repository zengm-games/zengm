# zengm2d — état du jeu et guide de démarrage (2026-09-21)

## Ce qui est prêt (jouable maintenant)

| Composant | État | Preuve |
|---|---|---|
| Moteur de match headless déterministe (basket 5v5 complet) | ✅ | 68/68 tests, 17/17 stats calibrées ±10 %, 330 ms/match |
| IA TensorFlow intégrée au moteur | ✅ | `--policy neural` : T1 précision 0.8078 vs baseline 0.3301 ; matchs 95-104 / 117-111 ; 0 repli |
| Vue simulation 2D (Canvas, sans dépendance) | ✅ | `http://localhost:4177/render/demo/index.html` — HTTP 200 |
| Vue simulation 2D (PixiJS v8, WebGL) | ✅ | `http://localhost:4177/render/pixi/demo/index.html` — HTTP 200, 59.9 fps GPU |
| Vue tactique complète (dessins, animation, schémas, undo/redo, exports) | ✅ | `http://localhost:4177/render/pixi/demo/tactique.html` — recettes 11/11 Chromium, 11/11 Firefox, 2/2 iPad |
| Commutateur tactique ⇄ simulation | ✅ | `switch-verification.json` conforme |
| Contraintes tactiques dans la simulation (J8) | ✅ | passes forcées, courses, écrans, zones (+0,8 m) — `engine/src/tacticConstraints.ts` |
| Self-play RL (socle MAPPO) | ✅ exécutable | `ml/train/reinforce_selfplay.py`, 6 épisodes joués par le moteur |
| Historique des matchs + rejeu | ✅ | `http://localhost:4177/render/demo/history.html` |
| Sauvegardes locales (schémas) + journal des matchs | ✅ | localStorage + `persistence/data/records/journal.json` |
| Modèle TF 2.21.0 entraîné (v2, 134 features incl. rythme) | ✅ | `ml/models/policy-v2/` (T2 MAE 1.067 < 1.086) |

## Démarrage en 3 commandes

```bash
cd /Users/mac/projects/games/zengm/zengm2d/render
node tools/build-demo.mjs          # paquet Canvas (une fois)
node tools/build-pixi.mjs          # paquet PixiJS (une fois)
node tools/serve.mjs 4177
```

Puis ouvrir :
- **Jouer / voir un match simulé par l'IA** : http://localhost:4177/render/pixi/demo/index.html
- **Tableau tactique** : http://localhost:4177/render/pixi/demo/tactique.html (onglet « Simulation » pour basculer)
- **Historique** : http://localhost:4177/render/demo/history.html

## Ce qui n'est PAS inclus (décisions de périmètre)

- **Intégration dans l'app ZenGM réelle** (menu, IndexedDB de la ligue) : l'adaptateur
  `integration/zengm2dAdapter.ts` produit le format `GameResults` attendu par
  `writeGameStats.ts` et est testé (8/8), mais le branchement dans le worker ZenGM
  (`src/worker/core/game/play.ts`) reste à faire — c'est une modification du cœur
  ZenGM que je n'ai pas faite sans ton accord explicite.
- **RL compétitif** : la boucle self-play fonctionne mais 6 épisodes ne suffisent pas
  pour battre l'imitation (voir `reports/ia-v3-verification.md`, section « Lancer plus loin »).
- Sons, assets graphiques riches, multijoueur : hors périmètre.

## Lancer une partie IA en ligne de commande

```bash
cd zengm2d/engine
node cli.ts simulate --games 5 --policy neural --json
```
