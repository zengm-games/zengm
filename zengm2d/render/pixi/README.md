# Moteur 2D PixiJS — zengm2d

Deux vues sur le même moteur de simulation, **commutables en un clic** :

| Vue                   | URL                                        | Rôle                                                                             |
| --------------------- | ------------------------------------------ | -------------------------------------------------------------------------------- |
| **Tactique** (défaut) | `/render/pixi/demo/tactique.html`          | Tableau d'entraîneur : pions draggables, dessins, animation, schémas sauvegardés |
| **Simulation**        | onglet « Simulation » dans la vue tactique | Le match joué par le moteur (modèle TensorFlow) animé frame par frame            |

La vue Canvas 2D sans dépendance reste disponible (`demo/index.html`) comme repli
sans WebGL.

## Lancer

```bash
cd zengm2d/render/pixi
npm install --prefix .. pixi.js@8 --no-save   # une seule fois
node tools/build-pixi.mjs
cd .. && node tools/serve.mjs 4173
# Tactique : http://localhost:4173/render/pixi/demo/tactique.html
# Démo pure : http://localhost:4173/render/pixi/demo/index.html
```

Le paquet est émis **en conservant la profondeur source** (`dist/render/pixi/src/…`,
`dist/render/src/…`, `dist/engine/src/…`) : les imports entre arbres
(`../../src/courtLines.ts`, `../../engine/src/…`) résolvent alors dans le paquet
comme dans le dépôt. Changer cette arborescence casse silencieusement la démo
(404 de module → `window.zengm2dPixi` jamais prêt).

## Animation des joueurs (couche rendu)

`../src/avatar.ts` (module **partagé** avec le rendu Canvas, aucune dépendance à
Pixi) dérive de la trajectoire du moteur — **sans jamais l'influencer** — ce que
porte l'avatar : cap (lissé en secondes de jeu, angle court), inclinaison
(accélération tangentielle), foulée (longueur de pas ∝ vitesse, figée à l'arrêt),
respiration, et le ballon porté à la main qui rebondit. `engine2d.ts` dessine un
avatar orienté (torse, tête, deux appuis, ombre étirée) et expose `updateAvatar()` /
`updateBall()`, appliqués à l'identique par la démo (`main.ts`) et par la vue live de
l'app (`../src/pixiRenderer.ts`). Le repli Canvas (`../src/playersLayer.ts`,
`../src/renderer.ts`) utilise le même module : les deux voies montrent le même
mouvement. Pourquoi le moteur n'anime rien :
`zengm2d/reports/live-view-fix.md` §5, et les détails de séance dans
`zengm2d/reports/gameplay-animation.md` + `zengm2d/reports/gameplay-canvas-repli.md`.

Sonde d'état (utilisée par `tools/verify-pixi.mjs`) :
`window.zengm2dPixi.probePose(pid)` et `probeSprite(pid)` — la pose calculée d'un
côté, ce que le conteneur Pixi porte réellement de l'autre.

## Vue tactique — fonctionnalités

- **Parquet dynamique** : les couleurs (bois, zones peintes, accents) dérivent de
  l'équipe sélectionnée (domicile ou extérieur), luminance bornée pour la lisibilité
  (`src/parquet.ts`).
- **Pions** : 10 joueurs + ballon, drag souris ET tactile (pointer events), bornage
  au terrain, réinitialisation.
- **Outils** : flèches passe / dribble / écran / course, tracé libre, zones, texte,
  gomme — chaque élément est sélectionnable, déplaçable, supprimable.
- **Animation** : capture d'étapes, lecture/pause, vitesse x0.25…x3, interpolation
  continue des positions.
- **Schémas** : création, nom, duplication, sauvegarde locale (localStorage avec
  repli mémoire), suppression, liste datée, rechargement à l'identique.
- **Historique** : annuler/rétablir (Ctrl+Z / Ctrl+Y) couvrant déplacements, dessins,
  suppressions ; export PNG et PDF (impression navigateur).

## Intégration dans l'app ZenGM (LiveGame)

Le renderer de match PixiJS est branché dans la vue live de l'application
(`src/ui/views/LiveGame/Match2D.basketball.tsx`) via
`zengm2d/render/src/pixiRenderer.ts` (`PixiMatchRenderer`) :

- **Même contrat que le renderer Canvas** (`start/stop/play/pause/setSpeed/
seekTick/restart/resize/destroy` + `tickCursor`) : swap sans changer la vue ;
- **Habillage broadcast** : parquet dérivé des couleurs des équipes
  (`deriveParquet`), scoreboard avec les vrais logos (`imgURL` des équipes,
  fallback = bloc couleur), score, chrono, QT (`Q1…OT2`), shot clock,
  possession, et bannière de commentaire anglaise alimentée par les
  événements du moteur (`render/src/commentary.ts`, noms des joueurs issus
  du descripteur) ;
- **pixi.js est une dépendance racine** (`pnpm add pixi.js`) : le bundler
  (rolldown) le place dans un chunk lazy (~590 Ko minifié), chargé seulement
  à l'ouverture d'une visionneuse 2D ;
- **Repli automatique** sur le renderer Canvas si WebGL/pixi est indisponible ;
- Tests headless : `src/ui/views/LiveGame/pixiRenderer.basketball.test.ts`
  (vue injectée, `pixi.js` mocké) + vérification navigateur de la démo
  (`node tools/verify-pixi.mjs --gpu`).

## Vérification automatisée

```bash
node tools/verify-tactique.mjs             # recette complète Chromium (11 contrôles)
node tools/verify-tactique.mjs --firefox   # idem sous Firefox
node pixi/tools/verify-tactile.mjs         # émulation iPad (drag + dessin au doigt)
node tools/verify-pixi.mjs --gpu           # démo simulation, fps + console
```

Rapports : `reports/tactique-verification.json`,
`reports/tactique-verification-firefox.json`, `reports/tactile-verification.json`,
`reports/pixi-verification.json`.

## Étendre

- **Nouveau calque** : `createEngine2D()` (`engine2d.ts`).
- **Palette** : `theme.ts` (référence image) + `parquet.ts` (dérivation équipes).
- **Nouvel outil de dessin** : ajouter le mode dans `tacticDraw.ts` (rendu + hit-test)
  et le bouton correspondant (`tactique.html`).
- **Nouveau flux de simulation** : la vue Simulation consomme `demo/trajectory.json`
  (produit par le moteur headless, cf. rapport de remise).
