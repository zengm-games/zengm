# Remise — vue tactique 2D + commutateur de vues (2026-09-20)

## État livré

| Livrable | État | Preuve |
|---|---|---|
| Terrain réglementaire complet (lignes, cercles, raquettes, arcs 3 pts) | ✅ | `render/pixi/src/parquet.ts` (géométrie en mètres), capture `09-tactique-ui.png` |
| Bascule terrain entier / demi-terrain | ✅ | bouton `⇥ Demi-terrain` (recette ok) |
| Parquet aux couleurs de l'équipe (domicile/extérieur, sélecteur) | ✅ | `src/parquet.ts:deriveParquet`, luminance bornée à ~0.62 quelle que soit la couleur (tests noir/blanc/fluo passés), captures 09/10 |
| 10 pions + ballon draggables souris ET tactile | ✅ | pointer events unifiés ; recette bureau 11/11 + émulation iPad (`tactile-verification.json`) |
| Outils de dessin (4 flèches typées, libre, zone, texte, gomme) | ✅ | recette : 7 éléments créés puis gomme 7→5 |
| Animation par étapes (capture, lecture/pause, vitesse x0.25–x3) | ✅ | recette : 2 étapes, lecture vérifiée |
| Schémas persistés (créer/nommer/dupliquer/supprimer/recharger, datés) | ✅ | localStorage `zengm2d.tactics.v1` + repli mémoire ; rechargement après rafraîchissement vérifié |
| Annuler/rétablir + export PNG + PDF | ✅ | Ctrl+Z/Y + boutons ; export PNG testé, PDF via impression navigateur |
| UI française complète (toolbar, équipes, panneau, états vides, aide) | ✅ | `demo/tactique.html` — aucun bouton mort (tous testés par la recette) |
| Chemins d'erreur (schéma corrompu, couleurs invalides, stockage indisponible) | ✅ | `validateBoard` + replis testés (injection d'un enregistrement corrompu) |
| **Commutateur Simulation ↔ Tactique** | ✅ | onglets dans `tactique.html` ; moteur de match recréé/arrêté proprement, tactique préservée (`switch-verification.json`, captures 12/13) |
| Simulation IA réaliste (continuité) | ✅ | la vue Simulation joue la trajectoire produite par le moteur headless + modèle TF 2.21 (T1 gain +0.47) |

Recettes : **Chromium 11/11**, **Firefox 11/11**, **tactile iPad 2/2** — 0 erreur console.

## Fichiers clés

```
render/pixi/
├── src/
│   ├── parquet.ts       parquet dérivé des couleurs d'équipe (lisibilité garantie)
│   ├── tacticModel.ts   schéma de données + validation tolérante + bornage
│   ├── tacticStore.ts   localStorage + repli mémoire + messages d'erreur FR
│   ├── tacticDraw.ts    flèches/libre/zones/texte/gomme (rendu + hit-test)
│   ├── tacticApp.ts     noyau interactif (drag, outils, undo, animation)
│   └── tactic-ui.ts     câblage DOM complet (boutons, panneaux, exports)
├── demo/tactique.html   vue tactique + commutateur
└── tools/verify-*.mjs   recettes automatisées
```

## Déploiement

1. `cd zengm2d/render/pixi && npm install --prefix .. pixi.js@8 --no-save`
2. `node tools/build-pixi.mjs`
3. Servir `zengm2d/` en statique (ex. `node ../serve.mjs 4173`).
4. Recette : `node tools/verify-tactique.mjs` puis `--firefox`, `node tools/verify-tactile.mjs`.

## Rollback

- La vue tactique est **additive** : elle ne touche ni le moteur headless ni la vue
  simulation existante. Rollback = supprimer `render/pixi/src/tactic*.ts`,
  `render/pixi/demo/tactique.html` et les entrées de menu (aucune migration de
  données : les schémas restent dans le localStorage du navigateur, inaccessibles
  mais non destructifs).
- Les schémas utilisateur sont exportables par copie de la clé
  `localStorage["zengm2d.tactics.v1"]`.

## Risques connus

1. Le bouton **demi-terrain** zoome (x1.9) mais ne réorganise pas le repère — les
   positions restent sur tout le terrain (usage : se concentrer sur une moitié).
2. L'export PDF passe par l'impression navigateur (pas de PDF vectoriel natif).
3. Sous Chromium headless sans GPU, WebGL tombe à ~15 fps (SwiftShader) ; sur poste
   réel : 59.9 fps (mesuré, `pixi-verification.json`).
4. La limite de stockage localStorage (~5 Mo) couvre des centaines de schémas ;
   au-delà, le store bascule en mémoire avec avertissement à l'utilisateur.
