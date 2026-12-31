# Gameplay 2D : mouvement réaliste par la couche rendu (2026-09-25)

## 1. Decision : l'animation ne passe pas par le moteur

Le moteur de simulation **ne doit pas être « animé » pour des raisons visuelles** :
une réécriture de `engine/src/policy/movement.ts` avait déjà été tentée (errance
multi-harmonique, avance défensive) et avait cassé la calibration — `poss` 99 → 114,
`pts` 112 → 136, 8 stats hors tolérance (`reports/live-view-fix.md` §5). Les
décisions consomment le RNG : toute dérive de position change le match entier.

Le travail de la séance précédente (`reports/gameplay-ai.md`) portait sur le
**décideur** (heuristique vs modèle entraîné). Celui-ci porte sur la **lecture** du
match : ce que voit le spectateur entre deux ticks. Aucun fichier de
`zengm2d/engine/` n'a été modifié ici — vérifié (`node --test` : 76/76, et
`heuristic-v1` reste à 0/17 stats hors tolérance puisque le moteur est identique).

## 2. Ce qui a été construit

| Fichier                                                 | Rôle                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/render/pixi/src/avatar.ts` _(nouveau)_         | Pose dérivée des frames du moteur : cap, inclinaison, foulée, respiration, dribble. **Aucune dépendance à Pixi** → testable hors navigateur.                                                                                                                                                          |
| `render/pixi/src/engine2d.ts`                           | `buildPlayers` ne dessine plus un disque : ancre positionnée + conteneur orienté (torse allongé dans l'axe, tête décalée vers l'avant, deux appuis) + numéro redressé + ombre étirée. `updateAvatar()` et `updateBall()` sont les **deux seuls** points d'application, partagés par la démo et l'app. |
| `render/pixi/src/playback.ts`                           | Le pixi `interpolate()` interpolait x/y mais pas `vx/vy` : la vitesse (donc le cap) avançait par marches d'escalier. Corrigé.                                                                                                                                                                         |
| `render/pixi/src/main.ts`, `render/src/pixiRenderer.ts` | Alimentent l'animator avec un `dt` en **secondes de jeu** (delta de curseur / `ticksPerSecond`), reset sur seek, tri des joueurs sortis.                                                                                                                                                              |
| `render/tests/avatar.test.ts` _(nouveau)_               | 11 tests numériques de la pose.                                                                                                                                                                                                                                                                       |
| `render/pixi/tools/verify-pixi.mjs`                     | Sonde l'état réel du graphe de scène (voir §4).                                                                                                                                                                                                                                                       |

### Le modèle de pose

- **Cap** : suit la direction de la vélocité, lissé exponentiellement
  (constante de temps 0,11 s de jeu) et en angle court — un joueur ne pivote pas en
  une image et ne fait pas le tour de lui-même sur un demi-tour. À l'arrêt il regarde
  la balle ; **le porteur arrêté garde son orientation** (il fait face au panier).
- **Inclinaison** : accélération tangentielle filtrée, normalisée — le torse
  s'allonge quand le joueur pousse, se tasse quand il freine.
- **Foulée** : la phase avance à un rythme dérivé de la vitesse avec une longueur de
  pas qui grandit avec elle (0,85 m à l'arrêt → 3,1 m au sprint). C'est ce qui
  empêche le « moonwalk » : les appuis parcourent à peu près la distance réelle.
  À l'arrêt, la phase se fige et une respiration lente (0,28 Hz) prend le relais.
- **Ballon porté** : le moteur place le ballon au centre du porteur (z = 1,05 m), ce
  qui le dessinait sous le maillot. Le rendu le replace à portée de main (0,30 m
  devant, 0,34 m sur le côté, perpendiculaire au cap) et le fait rebondir
  (2,3–2,9 Hz selon la vitesse). En ballon libre, la balistique du moteur est
  inchangée.
- **Temps de jeu, pas temps mural** : à x8 la foulée s'accélère avec le match. Un
  `dt` nul (image redessinée, pause) ou supérieur à 1 s (seek, avance rapide) ne
  fait pas avancer la pose.

## 3. Le paquet de démo était cassé avant cette séance (corrigé)

`render/pixi/src/engine2d.ts` et `parquet.ts` importent la géométrie du terrain
depuis `render/src/courtLines.ts` (`../../src/courtLines.ts`, ajout non commité du
22/09). Or `build-pixi.mjs` émettait les modules Pixi dans `dist/pixi/` — un niveau
plus haut que leur arborescence source — donc ce specifier pointait sur
`demo/src/courtLines.js`, fichier jamais produit : **404, et tout le graphe de
modules de la démo mourait** (`window.zengm2dPixi` restait undefined, la page
affichait « démarrage » sans jamais être prête). La vue live **dans l'application**
n'était pas touchée (bundler différent) ; seule la démo autonome était morte.

Correctif : `build-pixi.mjs` émet désormais en **conservant la profondeur source**
(`dist/render/pixi/src/…`, `dist/render/src/…`, `dist/engine/src/…`), donc tous les
imports relatifs entre arbres résolvent dans le paquet comme dans le dépôt ; les
deux pages HTML pointent sur les nouveaux chemins. 41 fichiers → 58 (les modules
partagés de `render/src` s'ajoutent).

## 4. Vérifications

La règle : affirmer sur un **état observable**, pas sur des pixels. La démo expose
donc `window.zengm2dPixi.probePose(pid)` (la pose calculée) et
`probeSprite(pid)` (rotation, échelle et positions **réellement portées au conteneur
Pixi**). Sans cela, un `updateAvatar()` jamais appelé n'aurait rien « cassé » aux
yeux des tests.

| Contrôle                                                                           | Résultat                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `zengm2d/render` : `node --test`                                                   | **32/32** (dont 11 nouveaux sur la pose : convergence du cap ±5°, pas de saut > 60°/image, foulée ∝ distance et figée à l'arret, dribble borné, aucun NaN sur entrées dégénérées, reproductibilité image par image)                                                                        |
| `zengm2d/engine` : `node --test`                                                   | **76/76** — le moteur n'a pas bougé                                                                                                                                                                                                                                                        |
| `npx vitest --run --project basketball src/worker/core/game src/ui/views/LiveGame` | **39/39**, dont « le rejeu reproduit exactement le match simulé » et « la visionneuse live rejoue le match du modèle à l'identique » (déterminisme conservé)                                                                                                                               |
| `node tools/verify-pixi.mjs --gpu`                                                 | **conforme** — 59,9 fps, 10 joueurs, 151 images sondées, `poseNotApplied: 0`, `feetFrozen: 0`, `strideWhileStopped: 0`, `cyclesSeen: 185,1`, cadence de rotation max 945 °/s de jeu (garde-fou 2 200), dribble : 127 images, amplitude 0,69 m, `nonFinite: 0`, 0 erreur console inattendue |
| `npx tsc --build --force` (dépôt)                                                  | 0 erreur (dont `avatar.ts` et `main.ts` ajoutés au `include` de `zengm2d/tsconfig.json`)                                                                                                                                                                                                   |
| `node --run build`                                                                 | OK — 251 fichiers précachés                                                                                                                                                                                                                                                                |
| `npx eslint`                                                                       | non applicable : `zengm2d/` est exclu par `eslint.config.js`, et `src/` n'a pas été modifié                                                                                                                                                                                                |

## 5. Limites assumées

- **Le rendu ne peut pas rendre crédible une intention pauvre.** Les positions
  viennent de `policy/movement.ts` (cibles de spacing + jitter sinusoïdal) : les
  joueurs coupent, écrans et jeux de pieds défensifs relèvent du moteur, donc de la
  re-calibration (§1). Ce qui a été gagné ici, c'est l'orientation, la foulée,
  l'inertie et la main — pas les trajectoires tactiques.
- **Le repli Canvas** (`render/src/playersLayer.ts`) n'était pas animé à la rédaction
  de ce rapport : **c'est corrigé depuis** — la pose est un module partagé
  (`render/src/avatar.ts`) et le rendu Canvas dessine les mêmes avatars orientés.
  Voir `reports/gameplay-canvas-repli.md`, qui documente aussi le critère de
  vérification par pixels remplacé au passage.
- Les **slots de sprites PNG** (`GUIDE-SPRITES.md`) sont respectés : un sprite fourni
  remplace le vectoriel et n'est **pas** pivoté (son auteur l'a dessiné droit) — il
  reçoit la position et la montée du buste.
- `reports/pixi-verification.json` porte le bloc `animation` (schéma inchangé
  `zengm2d.pixi-verification.v1`).

## 6. Voir soi-même

```bash
cd zengm2d/render/pixi && node tools/build-pixi.mjs
cd zengm2d/render && node tools/serve.mjs 4177
# http://localhost:4177/render/pixi/demo/index.html  (vitesse x4 par defaut)
node zengm2d/render/pixi/tools/verify-pixi.mjs --gpu   # rapport + capture
```

Dans l'app : Réglages > Général > « 2D Game Engine (zengm2d) » = _User teams only_,
puis regarder un match (la vue live applique la même animation).
