# Repli Canvas animé : les mêmes avatars sans WebGL (2026-09-25)

Suite de `reports/gameplay-animation.md` (limite n° 2 : « le repli Canvas n'est pas
animé ») et de `reports/gameplay-mouvement.md`. Sans WebGL, l'app bascule sur
`render/src/renderer.ts` : elle dessinait des disques, là où la voie Pixi dessinait
déjà des avatars orientés. Deux rendus, deux aspects du même match — et le repli
restait le parent pauvre.

## 1. Le module de pose devient partagé

`render/pixi/src/avatar.ts` → **`render/src/avatar.ts`**. Il n'a jamais dépendu de
Pixi ; il n'avait rien à faire dans le sous-arbre pixi. Précédent dans ce dépôt :
`render/src/courtLines.ts`, géométrie partagée importée par la voie Pixi via
`../../src/…`. Conséquence vérifiée : `build-pixi.mjs` (qui émet en conservant la
profondeur source) produit `dist/render/src/avatar.js`, et les deux voies lisent le
même code — un seul endroit où vit le modèle de mouvement.

## 2. Dessin Canvas

`render/src/playersLayer.ts` : le joueur devient une ellipse de torse **orientée par
le cap**, une tête décalée vers l'avant, deux appuis qui oscillent le long de l'axe
du cap, une ombre portée allongée dans le sens du déplacement.

Contrainte d'interface : `CanvasContextLike` (l'abstraction testable hors
navigateur) n'expose **pas** `rotate()`. Plutôt que de l'étendre, l'orientation
passe par le paramètre `rotation` de `ellipse()` — les appuis et la tête sont placés
à la main par rotation 2D. L'interface reste donc minimale, et les tests
d'enregistreur continuent de voir exactement ce qui est dessiné.

`render/src/renderer.ts` tient l'`AvatarAnimator`, calcule le pas de temps en
**secondes de jeu** (delta de curseur / `ticksPerSecond`), réinitialise la mémoire
sur retour en arrière, et passe les poses à `drawPlayers` comme à `drawBall`
(ballon porté à la main + dribble, sinon balistique du moteur). `drawPlayers` garde
sa signature antérieure : sans `poses`, elle dessine les disques d'avant — les tests
qui l'appellent directement ne sont pas touchés.

## 3. Le défaut que seul un coup d'œil a trouvé

Premier rendu conforme à mes tests… et illisible : les joueurs apparaissaient en
**anneaux**, le maillot mangé par la tête sombre, les appuis sombres et le numéro
sombre. Les tests de pose passaient, parce qu'ils vérifient l'état — et l'état
était correct, c'est la _composition_ qui était fausse à cette échelle
(≈ 40 px/m, un torseau de 35 px).

Corrigé par : tête dans la couleur de l'équipe (contour foncé), appuis ramenés à
0,2 r et resserrés à 0,38 r, numéro en clair (`THEME.text`) comme côté Pixi. Le
silhouette d'équipe est redevenue une surface pleine.

**Leçon tenue écrite ici** : une assertion d'état ne remplace pas le regard sur le
résultat. Les deux sont nécessaires, et ici seul le second a vu le problème.

## 4. Critère de vérification modifié — et pourquoi

`tools/verify-visual.mjs` affirmait : « composantes connexes de couleur d'équipe :
doit donner 5 joueurs par camp » (taille 200-2 600 px). Ce critère est **mal
spécifié**, pas seulement déréglé. Mesure sur 5 images d'une même partie, après
rééchantillonnage :

| Image | Corps distincts domicile | Corps distincts extérieur |
| ----- | ------------------------ | ------------------------- |
| 1     | 5                        | 2                         |
| 2     | 1                        | 4                         |
| 3     | 3                        | 1                         |
| 4     | 2                        | 2                         |
| 5     | 4                        | 3                         |

Avec les **10 joueurs bien dessinés** (`drawnPlayers = 10`, état du renderer). La
raison est structurelle : la séparation minimale de corps dans le moteur est
0,6 m (`physics.MIN_BODY_DISTANCE`) soit ~24 px à cette échelle, pour un torseau
d'environ 35 px — deux joueurs en contact ne peuvent donc _pas_ produire deux
composantes. L'ancien test ne passait que parce que les joueurs se touchaient
rarement (espacement + jitter) ; les coupes et le talonnage de `reports/gameplay-mouvement.md`
les rapprochent, ce qui a révélé la fragilité.

Remplacé par, dans cet ordre de solidité :

1. `drawnPlayers === 10` — état exact du renderer, pas une inférence de pixels ;
2. surface de maillot dans le terrain ≥ 350 px par camp (mesuré 506-966 px pour
   5 joueurs ; un camp non dessiné = 0) ;
3. **médiane** des corps distincts ≥ 2 par camp — on garde le signal « des corps
   discrets existent, ce n'est pas une traînée », sans prétendre compter 5 ;
4. l'analyse échantillonne désormais **5 images** et agrège (min/median/max), au
   lieu d'un instant unique — une vérification par pixels prise sur une seule image
   est un tirage aléatoire ;
5. la distribution complète est écrite dans `reports/performance.json`
   (`pixelAnalysis.distribution`) pour qu'un humain puisse la lire.

## 5. Vérifications

| Contrôle                                                  | Résultat                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/render` : `node --test`                          | **37/37**, dont 5 nouveaux dans `tests/canvasAvatars.test.ts` : le torse est orienté au cap réel (un joueur vers l'est, un vers le sud, rotations vérifiées au `1e-9` près) ; les appuis suivent la foulée et **se figent à l'arrêt** ; sans poses le dessin historique en disques est intact ; le ballon porté n'est plus au centre du joueur ; **le renderer alimente réellement le contexte de dessin** (la pose calculée est retrouvée dans l'angle passé à `ellipse`) |
| `zengm2d/engine` : `node --test`                          | **85/85** — aucun fichier du moteur touché par cette partie                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npx vitest --run --project basketball` (pont + vue live) | **39/39**                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `tools/verify-visual.mjs` (repli Canvas, navigateur)      | **conforme** — 59,9 fps, 10/10 joueurs dessinés, maillots 1 000/859 px                                                                                                                                                                                                                                                                                                                                                                                                     |
| `pixi/tools/verify-pixi.mjs --gpu`                        | **conforme** — 59,9 fps, 186 cycles de foulée, `poseNotApplied: 0`                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npx tsc --build --force`, `node --run build`             | 0 erreur / OK (253 fichiers précachés)                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 6. Reste ouvert de ce côté

- Les deux voies partagent la pose mais **pas le style** : le Pixi a un maillot
  dégradé et un halo de possession, le Canvas des aplats. Converger est possible
  mais n'a de sens que si tu veux que le repli ressemble à s'y méprendre à la voie
  GPU.
- Les **écrans** (limite de `gameplay-mouvement.md`) et le **taux de prolongations**
  (2,5 % mesuré contre ~4-5 % réel, `tools/ot-rate.mjs`) sont les deux chantiers
  suivants les plus visibles, dans cet ordre.
