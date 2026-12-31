# Vue live 2D — refonte broadcast SimCast (moteur 1.22.0, 2026-12-30)

Référence visuelle : NBA 2K SimCast Live. Travail mené sur le rendu et l'UI uniquement (le moteur ne lit jamais le rendu ; la simulation 1.22.0 ajoute seulement le placement d'entre-deux).

## Livré

### Terrain et scène

- **Canvas plein cadre 16:9** dans la vue live (`src/ui/views/LiveGame/index.tsx`) : la colonne étroite + play-by-play latéral est remplacée par une scène pleine largeur ; le play-by-play complet et le box score passent sous la scène.
- **Terrain broadcast** (`render/pixi/src/parquet.ts`, `render/src/pixiRenderer.ts`) :
  - parquet officiel NBA 2026-27 (`courtUrl`/`courtApron` via `getNbaTeam`) quand l'équipe à domicile est une vraie équipe NBA ;
  - repli broadcast pour les ligues fictives : bois naturel chaud, **peinture couleur équipe**, **logo de l'équipe au rond central**, lignes blanc cassé, **pourtour couleur équipe étendu à tout le canvas** (plus de barres noires sur les côtés).
- **Une seule source horloge/score** : le bandeau React `HeadlineScoreLive` est masqué en 2D ; le scoreboard du canvas est déplacé **en bas** (`position: "bottom"` dans `hud.ts`, bande réservée en bas dans `courtTransform`) et directement accolé à la console DOM (`BroadcastBar`) → un seul bloc bas.
- **Console broadcast DOM** (`BroadcastBar.tsx` + styles `.live-broadcast*`) : contrôles play/pause/next/fast-forward + vitesse, meilleurs joueurs en direct (PTS · REB · AST), **3 dernières actions** du play-by-play.
- Détails techniques (`Infos simulation`) et barre de seek redondante masqués en mode broadcast.

### Jetons joueurs (SimCast)

- Jetons circulaires **couleur équipe + numéro**, anneau de rôle/pression, chevron et traînée de cap, **étiquette « Nom, POSTE »** sous le jeton (suffixes générationnels Jr/II gérés), bascule au-dessus près de la ligne de touche.
- **Évitement de collision des étiquettes** avec hystérésis (pas de clignotement) et **écartement visuel** des jetons trop proches (positions moteur inchangées, rendu pur).
- Taille de jeton augmentée (0,46 m de rayon visuel) pour la lisibilité des numéros et étiquettes.
- Animation : geste **réception** (`RECEIVE`), lissage du ballon main↔balistique, interpolation des joueurs **par pid** (plus de glissement d'un remplaçant sur la position du sortant).

### Moteur (1.22.0, déjà validé par le protocole)

- Placement d'entre-deux réaliste (sauteurs au rond central, les quatre autres espacés dans leur moitié).
- Calibration 200 matchs `heuristic` : 0/17 hors ±10 % (pire `stl` 6,43 %) ; `neural` : 0/17 (pire `stl` 8,6 %), 0 repli ; porte cinématique 15/15 (`reports/baseline-1.22.0-*`).

## Validation

- `tsc --build` et `eslint` propres.
- Tests rendu (`node --test zengm2d/render/tests/*.test.ts`) : 62/62.
- Vitest complet : **413 passed**, 12 skipped, 0 échec.
- Tests moteur : **168/168** (`node --test`, bornes/attribution 1.22 mis à jour, dont `entre-deux` et les 17 tests tactiques).
- Capture réelle après refonte (build 0989, ligue 1, 1440×1000) : `reports/screenshots/17-live-broadcast-2d.png`.

## Reste / limites

- Pas de portraits joueurs embarqués : le jeton affiche le numéro (le descripteur de rejeu ne contient pas les visages) ; un avatar généré ou une photo nécessiterait de transporter l'identité visuelle dans le descripteur.
- Parquet officiel NBA réservé aux équipes dont le nom correspond exactement à `NBA_TEAMS` (les ligues fictives ou renommées gardent le parquet dérivé, désormais broadcast).
- Saisie manuelle des tactiques en cours de match (temps-morts) toujours hors périmètre (voir `tactiques-1-21-0.md`).
