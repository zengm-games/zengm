# Salle de contrôle — Design system (DA B)

Direction artistique retenue pour la nouvelle interface de GM Basket. Les trois propositions initiales restent dans `../previews/` (A et C écartées).

## Ouvrir

- Styleguide interactif : `design/salle-controle/index.html` — thème sombre « Salle de contrôle » par défaut, bascule « Day game » (clair) en haut à droite, ou `?theme=light`.
- Écran d'accueil de référence : `design/previews/salle-controle/index.html`.
- Captures : `ds-dark-top.png`, `ds-dark-full.png`, `ds-light-top.png`, `ds-light-full.png` et `../previews/shots/B-salle-controle.png`.

Tout est local : fontes et CSS auto-hébergés, aucune requête réseau.

## Fichiers

| Fichier           | Rôle                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `index.html`      | Styleguide vivant : principes, palette, typo, composants, tokens de mouvement                       |
| `salle.css`       | Composants `.sc-*` (aucune dépendance Bootstrap/Tailwind)                                           |
| `tokens.css`      | Simple `@import` de la source unique `public/css/salle-controle-tokens.css`                         |
| `fonts.css`       | `@font-face` locaux (chemins relatifs), générés par `build-fonts.mjs`                               |
| `build-fonts.mjs` | Extrait les sous-ensembles latin / latin-ext et copie les woff2 dans `public/fonts/salle-controle/` |
| `render.mjs`      | Captures Playwright du styleguide (sombre + clair)                                                  |

## Tokens

Source unique : `public/css/salle-controle-tokens.css`.
Le thème sombre signature s'applique via `.dark` (classe déjà posée sur `<html>` par `public/index.html`) ou `[data-theme="dark"]` ; le thème clair « Day game » est le défaut (`:root`).

| Token                             | Salle de contrôle (sombre) | Day game (clair)            | Usage                    | Contraste         |
| --------------------------------- | -------------------------- | --------------------------- | ------------------------ | ----------------- |
| `--sc-bg`                         | `#0b0f14`                  | `#e8eae3`                   | Fond général             | —                 |
| `--sc-panel-hi` → `--sc-panel-lo` | `#121b25` → `#0d141c`      | `#fbfaf5` → `#f3f1e8`       | Panneaux, cartes         | —                 |
| `--sc-line` / `--sc-line-strong`  | `#1d2a37` / `#587086`      | `#c9c6b8` / `#7c7f76`       | Filets, bordures, champs | 3,43:1 (fort)     |
| `--sc-text`                       | `#ede6d6`                  | `#0f1620`                   | Texte principal          | 14,23:1 · 16,65:1 |
| `--sc-muted` / `--sc-dim`         | `#93a3b3` / `#8394a6`      | `#4f5c6b` / `#5a6572`       | Légendes                 | 6,85:1 · 5,69:1   |
| `--sc-amber` / `--sc-amber-fill`  | `#ffb020`                  | `#8a5200` / aplat `#ffb020` | Actif, score, bouton     | 9,67:1 · 5,86:1   |
| `--sc-on-accent`                  | `#0b0f14`                  | `#0b0f14`                   | Texte sur aplat ambre    | 10,51:1           |
| `--sc-orange`                     | `#ff7f2a`                  | `#a63f0a`                   | Marque, urgence douce    | 7,01:1 · 5,77:1   |
| `--sc-green`                      | `#35d07f`                  | `#0b6a42`                   | Delta positif, victoire  | 8,83:1 · 6,1:1    |
| `--sc-red`                        | `#f0533f`                  | `#b42318`                   | Delta négatif, blessure  | 5,07:1 · 6,03:1   |
| `--sc-blue`                       | `#7db8f0`                  | `#1b5e9e`                   | Développement, info      | 8,41:1 · 6,13:1   |
| `--sc-wood`                       | `#c98a4b`                  | `#b0763f`                   | Filet parquet (décor)    | —                 |

Toutes les paires texte/fond du système sont ≥ 4,5:1 (WCAG AA) ; les bordures de champs utilisent `--sc-line-strong` (≥ 3:1).

### Typographie

| Rôle    | Famille                    | Fichiers                   | Usage                                               |
| ------- | -------------------------- | -------------------------- | --------------------------------------------------- |
| Display | **Barlow Condensed** (OFL) | 400–900, latin & latin-ext | Codes d'équipe, scores, titres, boutons, onglets    |
| Texte   | **Sora** (OFL)             | variable                   | Corps, tableaux, formulaires                        |
| Données | **JetBrains Mono** (OFL)   | 400–700                    | Chiffres tabulaires, horaires, micro-libellés, tags |

16 fichiers woff2, ~252 Ko dans `public/fonts/salle-controle/` — auto-hébergés, `font-display: swap`.

## Composants (`.sc-*`)

Scoping dans `.sc-ds` (classe à poser sur le conteneur ou `body`) ; le fond de salle (grille + lueurs + grain) s'obtient avec `.sc-grid`.

- **Structure** : `sc-panel` > `sc-panel-in` (chanfrein 16px, bordure 1px), `sc-panel-head`, `sc-panel-title`, `sc-panel-sub`, `sc-wood-rule`
- **Navigation** : `sc-nav` / `sc-nav a`, `sc-ticker` + `sc-ticker-label` / `sc-ticker-items` / `sc-ticker-time`, `sc-mark`, `sc-mark-badge`, `sc-link`, `sc-seg`
- **Actions** : `sc-btn` (+ `sc-btn--ghost`, `[disabled]`), `sc-icon-btn`, `sc-avatar`
- **Pastilles** : `sc-chip` (+ `--green`, `--red`, `--blue`, `--muted`), `sc-tag` (+ `--perf`, `--marche`, `--dev`, `--vest`, `--fin`, `--red`), `sc-pos`
- **Scoreboard** : `sc-score`, `sc-score-side` (+ `.is-away`), `sc-score-code`, `sc-score-name`, `sc-score-sub`, `sc-kickoff` + `sc-kickoff-time`, `sc-form`, `sc-stat-inline`, `sc-actions`
- **Données** : `sc-table-wrap`, `sc-table`, `sc-jersey`, `sc-player-name`, `sc-cap`, `sc-cell`, `sc-ovr` / `sc-ovr-bars`, `sc-trends` / `sc-trend`, `sc-spark*`
- **Joueur & flux** : `sc-player`, `sc-ghost-num`, `sc-p-name`, `sc-p-row`, `sc-p-ovr`, `sc-p-mini`, `sc-ratings` / `sc-rating` / `sc-segs`, `sc-feed` / `sc-fitem`, `sc-st-row` (+ `.is-me`)
- **Formulaires & états** : `sc-field`, `sc-label`, `sc-input`, `sc-select-wrap` + `sc-select`, `sc-field-hint`, `sc-empty` + `sc-empty-title` / `sc-empty-text`, `sc-statusbar`, `sc-live-dot`

Règles : display toujours en capitales, ambre réservé à l'élément actif/clé, deltas en vert/rouge, chiffres en `tabular-nums`, aucun dégradé décoratif. Focus visible : contour ambre 2px. `prefers-reduced-motion` neutralise transitions et clignotement LED.

## Déjà branché dans l'app

- `public/css/tailwind.src.css` importe `salle-controle-tokens.css` et `salle-controle-fonts.css` : les deux thèmes de l'app disposent des tokens et des fontes sans requête externe.
- `@theme static` expose les utilitaires Tailwind v4 (préfixe `tw:` de la migration) :
  - couleurs : `tw:bg-sc-bg`, `tw:bg-sc-bg-deep`, `tw:bg-sc-panel-hi`, `tw:bg-sc-panel-lo`, `tw:border-sc-line`, `tw:border-sc-line-soft`, `tw:border-sc-line-strong`, `tw:text-sc-text`, `tw:text-sc-muted`, `tw:text-sc-dim`, `tw:text-sc-amber`, `tw:bg-sc-amber-fill`, `tw:text-sc-on-accent`, `tw:text-sc-orange`, `tw:text-sc-green`, `tw:text-sc-red`, `tw:text-sc-blue`, `tw:text-sc-wood`
  - fontes : `tw:font-sc-display`, `tw:font-sc-body`, `tw:font-sc-mono`
- Vérifié : `pnpm exec vitest --run tools/build/tailwindCss.test.ts` (6/6) et `node --run build` (CSS minifié : 22 `@font-face`, tokens clairs + sombres, 16 woff2 copiés dans `build/fonts/salle-controle/`).
- La bascule clair/sombre de l'app pose déjà la classe `.dark` sur `<html>` : les composants qui consomment les tokens passent automatiquement de « Day game » à « Salle de contrôle ».

## Appliqué à toute l'app (v1.0)

La DA est maintenant appliquée à l'ensemble de l'application, dans les deux thèmes (la bascule suit le thème clair/sombre de l'app : « Day game » en clair, « Salle de contrôle » en sombre).

- **`public/css/salle-controle-app.css`** — couche de thème globale, importée en tête de `public/css/tailwind.src.css` (avant Tailwind : les utilitaires `tw:` gardent la priorité). Elle remappe les variables `--bs-*` et surcharge Bootstrap en s'appuyant uniquement sur les tokens `--sc-*`.
- **Shell** : navbar 52 px (marque Barlow Condensed, liens capitales, CTA « Jouer » ambre à coin coupé, statut de phase en mono), sidebar (fond nuit, rubriques mono ambre, lien actif ambre + barre), barre de titre (titre Barlow 32 px, sélecteurs de saison ambre), pied de page en barre de statut.
- **Composants Bootstrap** : boutons (toutes variantes + `btn-light-bordered*` + god-mode), cartes, tableaux (en-têtes mono, flèches de tri CSS, lignes `table-*` et `.sorting_highlight`, colonnes sticky), formulaires (inputs, selects, cases, switches, ranges, `dark-select`), dropdowns, onglets, modales + backdrop, popovers, tooltips, alertes, badges, progress, pagination, list-group.
- **Vues** : accueil (cartes de nouvelle ligue en panneaux), new league, dashboard (bilan façon scoreboard ambre), roster, trade, draft, free agency, fiche joueur, calendrier, game log / box score, daily schedule, live game, settings, news, finances, power rankings, history, etc.
- **Ajustements TSX** : `NavBar` (`.phase-status`), `DataTable/useStickyXX` (recalcul des colonnes sticky quand les fontes finissent de charger), `PlayingTime` (classes `.pt-modifier-0..4` au lieu de styles inline), `LeagueDashboard` (`.sc-record-score` / `.sc-record-rank`), `ScoreBox` (fond `--sc-panel-hi`), textes « highlighted in amber » (PlayerStats, Relatives, DraftTeamHistory).
- **Vérifié** : `node --run build`, `tsc --build`, `vitest tools/build/tailwindCss.test.ts` (6/6), captures avant/après dans `design/ui-audit/keep/` (26 fichiers, sombre + clair).

## Page détail joueur — Cockpit (UX 1 retenue)

- **`src/ui/views/Player/Cockpit.tsx`** remplace `TopStuff` sur la page joueur (`/l/:lid/player/:pid`). `TopStuff.tsx` reste utilisé par `PlayerGameLog` et `Roster`.
- **Header** : portrait `PlayerPicture`, position/statut, nom en Barlow 44 px, méta (équipe, taille/poids, âge, draft, BBRef), chips (santé, contrat, n° maillot, watch), bloc OVR/POT, actions (Trade for / Trading block / Negotiate, Compare player, Edit, boutons god-mode).
- **Colonne principale** : Attributs (3 blocs, barres segmentées 10 crans), Production (4 KPI + 8 stats + graphique points par match), Recent games (5 derniers matchs).
- **Rail** : Contrat (montant annuel, années, valeur restante, cap hit, expiration), Scouting summary (forces/faiblesses dérivées des ratings), GM notes (composant `Note` existant).
- **Player file** sous la grille : bio, famille, honneurs, maillots.
- **Données** : `recentGames` ajouté à la vue worker `player` (10 derniers matchs de la dernière saison via `idb.getCopies.games`).
- **Titre** : le `TitleBar` est masqué sur cette page (`body:has(.pk-cockpit) .title-bar`) ; le toolbar Cockpit fournit fil d'Ariane, Overview / Game log, sélecteur rapide Roster (`DropdownLinks`) et ouverture dans une nouvelle fenêtre.
- **Styles** : classes `.pk-*` dans `public/css/salle-controle-app.css`. Les composants `.sc-*` du design system sont passés dans `public/css/salle-controle-components.css`, importé par le build Tailwind (`design/salle-controle/salle.css` n'est plus qu'un `@import`).
- **Captures** : `design/ui-audit/keep/final-cockpit-dark.png`, `final-cockpit-light.png`, `final-cockpit-free-agent-dark.png`.

## Topbar T1 — Contrôle allégé

- `NavBar.tsx` : à gauche menu + marque + **contexte club/saison** (`teamInfoCache[userTid]` + `phaseText · statusText`, logique anti-spoiler live conservée) + PLAY + nav principale (League, Team, Players, Stats — ou Liens non-ligue sur l'accueil).
- À droite : bouton **Search ⌘K** (déclenche `CommandPalette` via l'événement `openCommandPalette`), menu **« ? »** regroupant Help puis Tools (`DropdownLinks` avec un header synthétique), bouton utilisateur compact (Login/Register ou compte).
- Styles `.nav-*` ajoutés en section 19 de `public/css/salle-controle-app.css` ; captures `design/ui-audit/keep/final-topbar-dark.png` / `final-topbar-light.png` ; propositions dans `design/topbar-ux/`.

## Suite

1. Basculer `PlayerGameLog` sur le même header Cockpit (il utilise encore l'ancien `TopStuff`).
2. Polissage au cas par cas des vues les plus spécifiques (live game 2D `zengm2d`, graphiques de finances, éditeurs de ligue).
3. Aligner le rendu 2D du match (`zengm2d/render`) sur les mêmes tokens `--sc-*` (il partage déjà `#0d1117` / ambre).
