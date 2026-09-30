# Guide — ajouter vos sprites riches (sans toucher au cœur RL ni au moteur)

## Où déposer vos fichiers

```
zengm2d/render/pixi/demo/sprites/
├── player-home.png   (64×64 conseillé)  → remplace le disque de l'équipe domicile
├── player-away.png   (64×64)            → remplace le disque de l'équipe extérieur
├── ball.png          (32×32)            → remplace le ballon orange
├── court-plank.png   (256×128, optionnel) → remplace les lattes du parquet
└── court-apron.png   (512×512, optionnel) → remplace le fond hors terrain
```

Un `README.txt` rappelle ces noms dans le dossier. **Formats** : PNG (recommandé,
transparence), WebP ou AVIF. Résolutions supérieures acceptées (le moteur met à
l'échelle, ancrage centré).

## Comment ça marche (aucun code à modifier)

1. `render/pixi/src/engine2d.ts` définit `SPRITE_SLOTS` — les 5 emplacements nommés.
2. `demo/main.ts` tente de charger `./sprites/<slot>.png` au démarrage :
   - fichier présent → le sprite **remplace** le rendu vectoriel (même origine, même
     échelle, ancre centrée : positions et logique inchangées) ;
   - fichier absent → rendu vectoriel actuel (dégradé gracieux, aucun crash).
3. Rebuild : `cd zengm2d/render/pixi && node tools/build-pixi.mjs`, puis
   `node tools/serve.mjs 4177` et rafraîchir la page.

## Vue tactique

Les pions tactiques (`tactic-ui.ts:buildPions`) utilisent le même principe. Pour
brancher vos sprites dans la vue tactique aussi, reproduire le motif du
`main.ts` (lignes « Sprites riches ») dans `startTacticUI()` : charger via
`Assets.load`, passer les textures à `buildPions`, et remplacer le `body.clear().circle(...)`
par `new Sprite(texture)` avec `anchor.set(0.5)`. La structure est prête
(`SPRITE_SLOTS` partagé) — c'est un copier-coller de ~10 lignes.

## Vérifier

```bash
cd zengm2d/render/pixi && node tools/verify-pixi.mjs --gpu
# → les 404 de sprites disparaissent de « expectedErrors » dès que les fichiers existent
```

## Règles à respecter (pour ne pas casser le moteur)

1. **Ne pas renommer les slots** dans `SPRITE_SLOTS` : la vue tactique et la vue
   simulation les partagent.
2. **Fond transparent** obligatoire (sinon le sprite masque le terrain).
3. **Point de pivot centré** : le code applique `anchor.set(0.5)` — un sprite conçu
   centré (joueur au milieu de l'image) s'alignera parfaitement.
4. **Un sprite n'est jamais pivoté** : l'animation applique la position et la montée
   du buste, mais garde votre dessin droit (`engine2d.ts: updateAvatar`, branche
   `parts.texture`). L'orientation par la vélocité n'est appliquée qu'au rendu
   vectoriel — si vous voulez des avatars qui tournent, fournissez un sprite par
   orientation et dites-le, c'est un cas à traiter à part.
5. Si vous ajoutez un slot (ex. `hoop`, `coach`), ajoutez-le dans `SPRITE_SLOTS`
   puis utilisez `tryLoadSprite` + `Assets.load` — jamais de `readFileSync` dans le
   navigateur.

## Ce que vous ne devez PAS toucher

- `zengm2d/engine/**` (moteur de simulation, IA, RL) — aucune dépendance aux sprites.
- `zengm2d/ml/**` (entraînement, checkpoints, évaluation).
- **Tout ce qui retourne dans la simulation** : le rendu lit des frames, il n'en
  écrit jamais. (`render/pixi/src/playback.ts` interpole désormais `vx/vy` en plus de
  `x/y` parce que l'animation en a besoin — c'est toujours du lecture seule.)
