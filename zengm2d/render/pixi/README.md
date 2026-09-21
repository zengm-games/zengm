# Moteur 2D PixiJS — zengm2d

Deux vues sur le même moteur de simulation, **commutables en un clic** :

| Vue | URL | Rôle |
|---|---|---|
| **Tactique** (défaut) | `/render/pixi/demo/tactique.html` | Tableau d'entraîneur : pions draggables, dessins, animation, schémas sauvegardés |
| **Simulation** | onglet « Simulation » dans la vue tactique | Le match joué par le moteur (modèle TensorFlow) animé frame par frame |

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
