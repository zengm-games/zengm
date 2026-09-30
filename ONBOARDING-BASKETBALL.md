# Feuille de route onboarding — Module Basketball (ZenGM fork + zengm2d)

> Document d'accueil pour un nouveau développeur qui travaille sur le module
> basketball : où trouver la logique, le design, les animations, et comment
> éditer chaque maillon du flux. Écrit le 2026-09-22. Les chemins sont donnés
> depuis la racine du dépôt : `/Users/mac/projects/games/zengm`.

---

## 1. Le projet en 3 minutes

C'est un fork de **ZenGM (Basketball GM)** — jeu de management sportif 100 %
client (pas de serveur de jeu) : données dans **IndexedDB**, UI **React +
Bootstrap**, cœur du jeu dans un **Shared Worker**. Le repo contient 4 sports
(basketball, football, baseball, hockey) qui partagent le même code ; ce doc
couvre le **basketball**, qui est le sport par défaut et le seul concerné par
le moteur 2D `zengm2d`.

Le dépôt a **2 grosses parties** :

| Partie           | Rôle                                                                                                   | Racine     |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ---------- |
| **ZenGM (fork)** | Le jeu complet : simulation statistique native, ligues, drafts, trades, UI                             | `src/`     |
| **zengm2d**      | Moteur de match 2D déterministe (physique 5v5, IA, rendu Canvas/PixiJS, tactique, ML) greffé sur ZenGM | `zengm2d/` |

`zengm2d` **ne modifie aucun fichier du cœur ZenGM** : il est branché par un
« pont » dans le worker. La simulation statistique native (`GameSim`) reste
toujours le moteur de repli.

### Docs à lire en priorité (dans l'ordre)

1. `README.md` (racine) — setup, architecture worker/UI, debug.
2. `zengm2d/DELIVERABLES.md` — **état réel du projet** : ce qui marche, ce qui
   reste à faire, preuves. À lire avant toute modification de zengm2d.
3. `zengm2d/docs/00-specification-moteur-2d.md` — référence contractuelle du
   moteur 2D (19 sections : géométrie, modèle temporel, physique, politique,
   événements, contrat simulation⇄rendu, déterminisme…).
4. `zengm2d/docs/04-architecture.md` — schéma ZenGM ⇄ zengm2d et flux d'un match.
5. `zengm2d/reports/live-view-fix.md` — cause racine + correctif du bug
   « joueurs figés » (à connaître avant de toucher à `movement.ts` ou `clock.ts`).

---

## 2. Jour 1 — environnement et commandes

```bash
# Prérequis : Node.js 24, pnpm 11
pnpm install

node --run dev          # dev server basket → http://localhost:3000
# (autres sports : SPORT=football node --run dev)

node --run lint         # eslint + tsc --build (les DEUX doivent passer)
node --run test         # vitest (tests *.test.ts(x) de src/)
node --run build        # build complet

# Démos autonomes zengm2d (sans l'app) :
cd zengm2d/render
node tools/build-demo.mjs        # paquet Canvas (une fois)
node tools/build-pixi.mjs        # paquet PixiJS (une fois)
node tools/serve.mjs 4177
#   Simulation PixiJS : http://localhost:4177/render/pixi/demo/index.html
#   Tableau tactique : http://localhost:4177/render/pixi/demo/tactique.html
#   Historique       : http://localhost:4177/render/demo/history.html

# Simuler des matchs 2D en CLI :
cd zengm2d/engine && node cli.ts simulate --games 5 --policy neural --json

# Tests zengm2d :
cd zengm2d/engine && node --test        # ~69 tests moteur
cd zengm2d/render && node --test        # 21 tests (clock + render)
cd zengm2d/integration && node --test   # 8 tests
```

⚠️ L'arbre git contient souvent du **work-in-progress non commité**
(vérifier `git status` avant de partir d'un état supposé propre).

### Debug essentiel

- **Shared Worker** : les `console.log` du worker n'apparaissent pas dans la
  console normale. Chrome → `chrome://inspect/#workers` → Inspect
  `http://localhost/gen/worker.js`. Si on recharge une tab, le worker ne
  recharge pas : **fermer toutes les tabs sauf une** avant de recharger.
- **`self.bbgm`** : variable globale (worker ET ui) exposant les fonctions
  internes du jeu — pratique dans la console du navigateur.

---

## 3. Architecture générale — qui parle à qui

```
┌──────────────────── UI (chaque tab) ────────────────────┐
│ src/ui — React + Bootstrap                              │
│   views/ (pages) ← components/ ← hooks/ ← router/       │
│   reçoit les données via toUI, envoie des actions via   │
│   toWorker (api)                                        │
└───────────────────────────┬─────────────────────────────┘
                            │ toUI / toWorker
┌─────────────────────── Shared Worker ───────────────────┐
│ src/worker                                              │
│   api/index.ts (actions) + api/processInputs.ts (routes)│
│   views/ (prépare les données de chaque page)           │
│   core/ (TOUTE la logique jeu : GameSim, game/, draft/, │
│          trade/, freeAgents/, phase/, gm/…)              │
│   db/Cache.ts (cache au-dessus d'IndexedDB)             │
│                                                          │
│   core/game/play.ts ──► GameSim (moteur statistique)     │
│                     └─► zengm2dBridge ──► zengm2d/engine │
│                                          (moteur 2D)     │
└──────────────────────────────────────────────────────────┘
                            │
┌────────────── zengm2d (sous-projet autonome) ───────────┐
│ engine/ (simu 2D headless) · render/ (Canvas + PixiJS)  │
│ gm/ (serveur GM laya) · ml/ (TensorFlow) · docs/        │
└──────────────────────────────────────────────────────────┘
```

### Le dispatch par sport (à comprendre AVANT toute modification)

Le même code source sert 4 sports. Deux mécanismes :

1. **`bySport()` / `isSport()`** — `src/common/sportFunctions.ts`. `__SPORT`
   est une constante injectée à la build (var d'env `SPORT`). Le plugin
   `tools/babel-plugin-sport-functions` élimine les branches mortes à la
   compilation → le bundle basket ne contient pas le code football.
   ```ts
   const Match2D = bySport({ basketball: Match2DComponent }); // undefined ailleurs
   if (isSport("basketball")) { ... }
   ```
2. **Fichiers suffixés** — `*.basketball.ts`, `*.basketball.tsx` (+ football,
   baseball, hockey). Ex : `GameSim.basketball/`, `BoxScore.basketball.tsx`,
   `processLiveGameEvents.basketball.tsx`, `zengm2dBridge.basketball.ts`.
   **Règle pratique : si ta modif est basket-only, elle vit dans un fichier
   `.basketball.*` ou derrière un `bySport`/`isSport`.**

### Données et cache (piège n°1 du codebase)

Les données sont dans IndexedDB mais passent par un cache mémoire
(`src/worker/db/Cache.ts`). Les objets renvoyés sont **mutables** : quand on
modifie un objet (stats d'un joueur…), il faut **le ré-écrire soi-même** avec
`idb.cache.*.put`. Oublier = modification silencieusement perdue.

---

## 4. Le flux d'un match basketball — de bout en bout

C'est LE flux à connaître. Deux moteurs possibles, choisis dans
`src/worker/core/game/play.ts`.

### 4.1 Orchestration d'une journée : `src/worker/core/game/play.ts`

`play(numDays, conditions)` simule une ou plusieurs journées :

1. Récupère le calendrier (`season.getSchedule()`) et charge les équipes
   (`src/worker/core/game/loadTeams.ts`).
2. **`cbSimGames`** (l. 482) : pour chaque match du jour appelle
   **`getResult`** (l. 375).
3. **`getResult`** (l. 375-479) — **point de branchement des moteurs** :
   - Calcule le taux de blessure, gère l'All-Star Game.
   - **Choix zengm2d** (l. 421-464) : lit le réglage `g.get("zengm2d")` :
     - `off` (défaut) → moteur natif ;
     - `userOnly` → moteur 2D si une des 2 équipes est à l'utilisateur ;
     - `authoritative` → moteur 2D pour toute la ligue ;
     - **garde-fous** (toujours moteur natif) : match forcé (god mode
       `forceWin`), Elam ending actif, All-Star Game ;
     - **toute erreur du pont → repli automatique sur `GameSim`** + log
       d'erreur, jamais de match perdu.
   - Sinon → `new GameSim({...}).run()` (moteur statistique natif).
4. **`cbSaveResults`** (l. 113) — écriture des résultats, dans l'ordre :
   - `setLiveSimRatingsStatsPopoverPlayers` (si match regardé) ;
   - `writePlayerStats` (`src/worker/core/game/writePlayerStats.ts`) —
     fatigue, blessures ;
   - `writeTeamStats` + **`writeGameStats`**
     (`src/worker/core/game/writeGameStats.ts`) — box score, présence, etc. ;
   - suppression du match du calendrier, `updatePlayoffSeries`
     (`src/worker/core/game/updatePlayoffSeries.ts`) en playoffs ;
   - fin de journée : décompte blessures, puis **`layaBridge.runDay`** (GM
     IA, l. 291), `freeAgents.autoSign` (l. 312), `trade.betweenAiTeams`
     (l. 315) — les hints laya biaisent ces deux derniers.
5. Plus de matchs → changement de phase (`phase.newPhase`).

### 4.2 Moteur statistique natif : `src/worker/core/GameSim.basketball/`

- `index.ts` (≈ 2900 lignes) : la classe `GameSim` basket — possessions,
  tirs, fautes, rotations, prolongations. Entrée : `run()` (l. 366).
  Blessures in-game vers l. 1338. **Ne pas confondre** avec le moteur 2D :
  celui-ci est purement statistique (pas de positions de joueurs).
- `PlayByPlayLogger.ts` : définit les **types d'événements play-by-play**
  (`tov`, `stl`, `fgAtRim`, `tp`, `injury`, …) consommés par l'UI pour
  afficher le texte du match. La base commune est dans
  `src/worker/core/GameSim/PlayByPlayLoggerBase.ts`.
- `getInjuryRate.ts`, `jumpBallWinnerStartsThisPeriodWithPossession.ts`.
- Le dispatcher 4 sports : `src/worker/core/GameSim.ts` (19 lignes) +
  dossiers `GameSim/` (base), `GameSim.basketball/`, etc.

### 4.3 Moteur 2D zengm2d : le pont côté ZenGM

| Fichier                                                | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/worker/core/game/zengm2dBridge.ts`                | Dispatch par sport — `undefined` hors basket                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/worker/core/game/zengm2dBridge.basketball.ts`     | **Le cœur du pont** : `zengm2dResult()` convertit équipes ZenGM → `PlayerInput`/`TeamInput` (ratings via `playerToRatings`), construit la config depuis les réglages de ligue (`quarterLength`, `numPeriods`, `foulsNeededToFoulOut`…), lance `MatchSimulation` avec un **seed déterministe** (gid/day/tids/homeCourtFactor), remplit un `GameResults` **natif** (box score autorité moteur 2D, splits AtRim/LowPost/MidRange, `pm` = +/-, `ptsQtrs`, `newInjury`). Exporte aussi `simulateFromReplay` + `Zengm2dReplayDescriptor` (descripteur JSON compact : plutôt que transférer des Mo de trajectoire, **l'UI rejoue le match à l'identique**, vérifié par `simHash`) |
| `src/worker/core/game/zengm2dPlayByPlay.basketball.ts` | `buildPlayByPlay` : traduit les `MatchEvent` du moteur 2D vers les canaux natifs ZenGM (canal `stat` pour le box score live + événements sémantiques pour le texte)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/common/zengm2dReplay.basketball.ts`               | `engineOptionsFromReplay` : recrée les options moteur depuis le descripteur (utilisé par la visionneuse 2D)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Réglage `zengm2d`                                      | Déclaré dans `src/common/defaultGameAttributes.ts`, exposé dans **Settings > General** (`src/ui/views/Settings/settings.tsx` l. 2551, basket uniquement)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### 4.4 Match regardé en direct (« Watch ») — le flux complet

```
UI: PlayMenu/Controller (src/ui/components/PlayMenu.tsx, Controller/)
 │  toWorker("play", …, watch)
 ▼
worker: api/index.ts ("play") → core/game/play.ts (playByPlay=true, gidOneGame)
 │  getResult → zengm2dBridge (avec doPlayByPlay) OU GameSim natif
 │  cbSaveResults → écrit le match + garde le play-by-play
 ▼
worker: src/worker/views/liveGame.ts → boxScoreToLiveSim()
 │  renvoie { initialBoxScore (stats remises à 0), events (play-by-play),
 │            confetti, zengm2d?: descriptor de rejeu 2D }
 ▼
UI: src/ui/views/LiveGame/index.tsx
 │  - affiche score, box score, texte play-by-play
 │  - cadence : PaceEstimator (src/ui/util/liveGamePace.ts) + vitesse utilisateur
 │  - si descriptor zengm2d ET réglage actif : monte Match2D
 ▼
src/ui/util/processLiveGameEvents.basketball.tsx  (getText : événement → texte EN)
src/ui/views/LiveGame/Match2D.basketball.tsx      (visionneuse 2D, voir §6)
```

Détails UI live : `LiveGame/index.tsx` (≈ 1200 lignes) gère la file
d'événements (`speedToMs`, `speed` persisté en localStorage
`live-game-speed`), les substitutions, la pause, et passe `pace` mesuré à la
visionneuse 2D. `Confetti.tsx` = confettis en cas de titre.

---

## 5. La logique basketball hors match (worker)

Tout est dans `src/worker/core/`. Les dossiers importants pour le basket :

| Dossier                                                     | Contenu                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `player/`                                                   | Génération de joueurs, ratings, développement/vieillissement, retraite                                                                                                                                                                                                                                         |
| `draft/`                                                    | Draft, lottery, scouting                                                                                                                                                                                                                                                                                       |
| `freeAgents/`                                               | Agence libre (`autoSign.ts` — signatures IA quotidiennes)                                                                                                                                                                                                                                                      |
| `trade/`                                                    | Échanges (`betweenAiTeams.ts` — trades IA↔IA, biaisés par les hints laya)                                                                                                                                                                                                                                      |
| `phase/`                                                    | Phases de saison (PLAYOFFS, DRAFT_LOTTERY, …) — `src/common/constants.ts`                                                                                                                                                                                                                                      |
| `season/`                                                   | Calendrier, classements, `newSeason`                                                                                                                                                                                                                                                                           |
| `team/`                                                     | Équipes, depth chart, strategie (rebuild/win now)                                                                                                                                                                                                                                                              |
| `finances/`                                                 | Salaires, cap, billets, budgets                                                                                                                                                                                                                                                                                |
| `awards/`                                                   | Récompenses de fin de saison                                                                                                                                                                                                                                                                                   |
| `allStar/`                                                  | All-Star Game et concours                                                                                                                                                                                                                                                                                      |
| `contractNegotiation/`                                      | Négociations de contrat                                                                                                                                                                                                                                                                                        |
| `expansionDraft/`, `realRosters/`, `league/`, `headToHead/` | Divers                                                                                                                                                                                                                                                                                                         |
| `gm/`                                                       | Couche « GM vivants » laya : `layaBridge.ts` (décisions batch tous les 7 jours simulés : `strategy`, `tradeFocus`, `capMove`, `rotation`) + `layaLog.ts` (journal auditable, visible dans **Tools > God Mode**, bouton Refresh ; API `api.main.getLayaGmLog`). Serveur local : `zengm2d/gm/serve.py` (voir §8) |

**Création de ligue** : `src/worker/views/newLeague.ts` (génère équipes,
joueurs, calendrier initial). Réglages par défaut d'une nouvelle ligue :
`src/common/defaultGameAttributes.ts` (types dans `src/common/types.ts`) —
c'est là que vivent `quarterLength`, `numPeriods`, `overtimeLength`,
`maxOvertimes`, `foulsNeededToFoulOut`, `foulsUntilBonus`,
`numPlayersOnCourt`, `injuryRate`, `elam`, et les réglages ajoutés par le
fork : `zengm2d` et `laya`.

**API** : `src/worker/api/index.ts` (≈ 5500 lignes) = toutes les actions
appelées par l'UI (`toWorker`). `src/worker/api/processInputs.ts` = mapping
route ↔ view (ex. `liveGame` l. 488 ; les routes `…/watch` y sont gérées).

**Views worker** : `src/worker/views/*.ts` — une fonction par page, prépare
les données (renvoie un `ViewInput`) envoyées à l'UI via `toUI`.

---

## 6. L'UI et le design

### 6.1 Structure de `src/ui`

| Dossier       | Contenu                                                                                                                                                                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `views/`      | Une page = un dossier/fichier (ex. `views/LiveGame/`, `views/Dashboard.tsx`). Souvent un simple composant qui reçoit les `ViewInput` du worker                                                                                                                       |
| `components/` | Réutilisables : `DataTable/`, `BoxScore.basketball.tsx` + `BoxScoreRow.basketball.tsx` (box score basket), `ScoreBox/`, `PlayerPicture.tsx`, `PlayerNameLabels.tsx`, `LogoAndText.tsx`, `Modal.tsx`, `PlayMenu.tsx`, `NegotiationModal.tsx`, `RatingsStatsPopover/`… |
| `router/`     | Routeur maison (`router/index.ts`) ; les routes sont enregistrées avec `initView` (`src/ui/util/initView.ts`)                                                                                                                                                        |
| `hooks/`      | `useTitleBar`, `useDropdownOptions`, …                                                                                                                                                                                                                               |
| `util/`       | `helpers.ts`, `menuItems.tsx` (menu latéral), `processLiveGameEvents.basketball.tsx`, `liveGamePace.ts`, `framerMotionFeatures.ts` (animations Framer Motion), `formatLiveGameStat.ts`                                                                               |

**Flux pour ajouter/modifier une page** :

1. Données : fonction dans `src/worker/views/machin.ts` (typée
   `ViewInput<"machin">`).
2. Routage : brancher dans `src/worker/api/processInputs.ts` +
   enregistrer la route côté UI (`initView`).
3. UI : composant dans `src/ui/views/Machin/`.
4. Menu : `src/ui/util/menuItems.tsx`.

### 6.2 Design system (styles, couleurs, images)

- **Pas de CSS dans `src/`** : les styles sont des **SCSS** dans
  `public/css/` : `light.scss` / `dark.scss` (thèmes), `datatable.scss`,
  `sidebar.scss`, `glyphicons.scss`, `bbgm-notifications.scss`. Ils sont
  compilés vers `build/gen/*.css`. Le jeu est **Bootstrap + React** ; le
  dark mode est un thème alternatif.
- **Logos** : `public/img/logos`, `logos-primary`, `logos-secondary`
  (rendus par `LogoAndText.tsx` ; `imgURL` dans les données équipe).
- **Têtes de joueurs** : `public/basketball/img/` (visages générés —
  `blank-face.png`, `players/`) + icônes `public/basketball/ico/`. Voir
  `PlayerPicture.tsx` / `MyFace.tsx`.
- **Couleurs d'équipe** : stockées sur les équipes en DB (`colors`),
  utilisées partout (UI classique ET rendu 2D — le parquet est teinté par
  les couleurs home/away).
- Animations UI : **Framer Motion** (`src/ui/util/framerMotionFeatures.ts`),
  confettis (`src/ui/views/LiveGame/Confetti.tsx`).

### 6.3 Deux vues d'administration à connaître

- `src/ui/views/Settings/settings.tsx` — réglages de ligue. Contient les
  réglages ajoutés par le fork : **2D Game Engine (zengm2d)** (l. 2551 :
  off / userOnly / authoritative) et **laya** (l. 2576) — basket uniquement.
- `src/ui/views/GodMode.tsx` — outils de triche/debug, dont l'affichage du
  **journal des décisions GM laya** (bouton Refresh, basket uniquement).

---

## 7. zengm2d — moteur 2D, rendu et animations

Sous-projet autonome : `zengm2d/`. Le moteur (`engine/`) n'a **zéro
dépendance** ; le rendu existe en 2 saveurs (Canvas sans dépendance, PixiJS
v8 WebGL) qui consomment **le même contrat** (`TrajectoryFrame`).

### 7.1 Moteur headless — `zengm2d/engine/src/`

- **`simulation.ts`** (≈ 2400 lignes, le pivot) : classe `MatchSimulation`,
  `simulateMatch()`, `ENGINE_VERSION`, et **`TUNING`** (l. 73) = toutes les
  constantes de calibration (rythme d'une possession, taux de turnover,
  `assistRate`, rebounds, `decisionIntervalTicks: 15`,
  `moveRefreshTicks: 6`…). **Pour changer le style de jeu / le réalisme
  statistique, c'est ICI** (puis re-calibrer, voir §9).
- **Boucle** : `run()` (l. 509) / `advanceTick()` (l. 582) — tick fixe
  **60 Hz de temps de jeu**. Chaque tick : horloge + shot clock →
  possession/décision → mouvement → physique + stamina + blessures → ballon
  → rebonds/lancers francs → fin de période → rotations → capture
  `TrajectoryFrame`.
- **Entités** : structures plates (`SimPlayer` dans `types.ts` l. 212) ;
  pas de classes Player/Ball.
- **Déterminisme** (sacré) : PRNG `xorshift128` semé `cyrb128(seed)`
  (`rng.ts`, canaux nommés), aucune horloge murale, empreinte
  `simHash = sha256(canonicalJson(...))`. **Règle : jamais de `Math.random()`
  ni `Date.now()` dans le moteur** — utiliser le RNG passé dans la vue.
- **`types.ts`** : contrats d'entrée/sortie — `PlayerInput` (15 ratings
  ZenGM), `TeamInput`, `MatchOptions` (seed, policy, `tactic`,
  `recordTrajectory`), `MatchResult` (schéma `zengm2d.match.v1` : score,
  `events`, `boxScore`, `advancedStats`, `injuries`, `trajectory`,
  `simHash`) et **`TrajectoryFrame`** = le contrat moteur ⇄ rendu (tick,
  horloges, score, 10 joueurs x/y/vx/vy/state/jersey, ballon x/y/z).
- **`policy/`** — l'IA décisionnelle (interface `MatchPolicy` dans
  `policy.ts`, avec `PolicyView` : 134 features, 10 actions, `actionMask`) :
  - `heuristic.ts` (`HeuristicPolicy`) : **repli obligatoire**, utilitariste
    (espérance de points tir vs passe, seuils 3P/2P, tir forcé < 5 s de
    shot clock).
  - `neural.ts` (`NeuralPolicy`) : réseau entraîné (TF.js ou poids JSON) ;
    **toute erreur d'inférence → repli heuristique** + événement
    `POLICY_FALLBACK`.
  - `movement.ts` (`computeMoveIntents`) : placement attaque (spacing,
    spots) / défense homme-à-homme (états `HANDLER/SPOT/CONTEST/DENY/HELP`).
    ⚠️ Lire `reports/live-view-fix.md` avant d'y toucher (risque de
    joueurs figés).
- **`features.ts`** : les 10 actions
  (`HOLD, DRIBBLE_TO, PASS, SHOOT_AT_RIM, SHOOT_LOW_POST, SHOOT_MID_RANGE,
SHOOT_THREE, SCREEN, CUT, SPOT_UP`) et le vecteur de features
  (`zengm2d.feature-schema.v2`).
- **`tacticConstraints.ts`** : `constraintsFromDrawings()` convertit les
  dessins du tableau tactique en contraintes moteur. **État actuel : seules
  les zones d'attaque influencent la simu** ; passes/courses/écrans sont
  parsés mais pas appliqués (TODO connu).
- Autres : `sportConfig.ts` (`NBA_CONFIG`/`FIBA_CONFIG` — dimensions,
  `timeScale: 8`), `shooting.ts` (probabilités de tir), `court.ts`
  (géométrie mètres), `events.ts` (24 types d'événements
  `zengm2d.events.v1`), `trajectory.ts` (décimation — 1 frame sur 6 par
  défaut pour le rejeu), `boxscore.ts`, `synthetic.ts` (équipes de démo),
  `adapter.ts` (`leagueToMatchInputs`).

### 7.2 Rendu Canvas — `zengm2d/render/src/`

Principe fondateur : **le rendu ne lit jamais l'état interne du moteur**,
il ne consomme que `TrajectoryFrame` + événements.

| Fichier                              | Rôle                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `renderer.ts`                        | `MatchRenderer` — boucle **requestAnimationFrame** (fallback setTimeout), `step()` → `PlaybackClock` → `source.sampleAt()` → `drawFrame()`. Ordre de dessin : terrain → joueurs → trainée ballon → ballon → HUD. Vitesses ×0.25…×16, seek                                                                                                                                          |
| `playback.ts`                        | `RecordedPlayback` (trajectoire enregistrée, **interpolation linéaire** entre frames) et `LivePlayback` (le moteur avance à la demande — utilisé par la visionneuse in-app)                                                                                                                                                                                                        |
| `clock.ts`                           | **`PlaybackClock`** — source de vérité temporelle partagée Canvas/Pixi. Mode libre et mode calé sur le play-by-play (`pace`), avance bornée (`leadSeconds`), « creep » au plafond (ralentit au lieu de figer)                                                                                                                                                                      |
| `courtLayer.ts` + `courtLines.ts`    | Terrain FIBA/NBA en vecteurs (raquettes, arcs 3 pts, cercles)                                                                                                                                                                                                                                                                                                                      |
| `playersLayer.ts`                    | Joueurs = **avatars vus de dessus** (torse orienté par le cap via la rotation de `ellipse()`, tête décalée, deux appuis qui suivent la foulée, ombre allongée) + numéro clair + anneau d'état. Poses fournies par `avatar.ts` (module partagé avec la voie Pixi) ; **sans `poses`, retour au disque** — les appels directs gardent l'ancien comportement. Pas de sprites en Canvas |
| `ballLayer.ts`                       | Ballon (disque orange, hauteur z projetée, trainée) ; position du **ballon porté** passée par la pose (main + dribble)                                                                                                                                                                                                                                                             |
| `hudLayer.ts`                        | Scoreboard texte Canvas, chrono, shot clock, derniers événements                                                                                                                                                                                                                                                                                                                   |
| `context.ts` / `recordingContext.ts` | Abstraction du contexte 2D / enregistreur d'appels → tests de rendu sans navigateur                                                                                                                                                                                                                                                                                                |
| `pixiRenderer.ts`                    | **`PixiMatchRenderer` + `createBroadcastView`** — la passerelle Pixi utilisée par l'app (même contrat que `MatchRenderer`, swap sans changer la vue)                                                                                                                                                                                                                               |
| `commentary.ts`                      | Libellés de la bannière de commentaire (EN)                                                                                                                                                                                                                                                                                                                                        |

### 7.3 Rendu PixiJS v8 — `zengm2d/render/pixi/`

- **`src/engine2d.ts`** — `createEngine2D()` : `Application` Pixi
  (`preference: "webgl"`), scène en calques
  `world → floorLayer / shadowLayer / playersLayer / ballLayer / hudLayer`.
  `buildFloor` (parquet 22 lattes, 3 teintes), `buildPlayers` (**avatars orientés** :
  ancre positionnée + conteneur pivoté — torse allongé dans l'axe du cap, tête, deux
  appuis — numéro redressé, ombre étirée — appliqués par `updateAvatar()` ;
  **slots de sprites PNG optionnels** `SPRITE_SLOTS`/`tryLoadSprite`
  avec dégradation gracieuse — voir `GUIDE-SPRITES.md`),
  `buildBall` + `updateBall` (z projeté ; ballon porté à la main qui rebondit),
  alimentés par **`src/avatar.ts`** (cap, inclinaison, foulée, dribble dérivés des
  frames du moteur — lecture seule, jamais l'inverse).
  **C'est ici qu'on ajoute un calque ou un effet
  visuel.**
- **`src/hud.ts`** — `buildHud()` : scoreboard broadcast (blocs couleur
  équipe, **logo `logoTexture` sinon abbreviation**, nom, scores, chrono,
  période **FR** (« 1ER QUART-TEMPS » / « PROLONGATION n »), shot clock avec
  **anneau rouge < 5 s**, pastille possession, **bannière de commentaire
  jaune** (`setCommentary`), chip de situation (`setSituation`).
- **`src/parquet.ts`** — `deriveParquet(homeHex, awayHex)` : dérive
  bois/zones peintes/liserés des couleurs des équipes avec luminance bornée
  [0.46..0.62] (lisibilité garantie). **C'est ici qu'on change l'apparence
  du terrain.**
- **`src/main.ts`** — démo navigateur autonome (ticker `maxFPS = 120`,
  delta clampé, vitesse ×4).
- **`tools/build-pixi.mjs`** — build **sans bundler** : copie
  `pixi.mjs` dans `demo/dist/vendor/`, transpile les TS (imports `.ts`
  réécrits en `.js`), import map dans le HTML.
- Dans l'app : pixi.js est un **chunk lazy ~590 Ko**, chargé seulement à
  l'ouverture d'une visionneuse 2D ; **repli Canvas automatique** si
  WebGL indisponible.

### 7.4 Visionneuse 2D dans l'app — `src/ui/views/LiveGame/Match2D.basketball.tsx`

Rejoue le match regardé en direct : `engineOptionsFromReplay(descriptor)` →
`MatchSimulation` (déterministe, `recordTrajectory: "none"`) → avance via
`LivePlayback` au rythme du play-by-play → rendu `PixiMatchRenderer`
(logos/couleurs réels, parquet teinté), **repli Canvas** si besoin. Le
descripteur vient de `boxScoreToLiveSim` (worker) via `props.zengm2d`.

### 7.5 Tableau tactique — `zengm2d/render/pixi/src/tactic*.ts`

| Fichier              | Rôle                                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tacticModel.ts`     | Modèle JSON `zengm2d.tactic.v1` : positions `h0..a4`, ballon, `drawings` (flèches passe/dribble/écran/déplacement, zone, texte libre), `animation.steps`         |
| `tacticApp.ts`       | `TacticEngine` : noyau testable — screen⇄mètres, **undo/redo** (piles de mutations), drag pions/ballon/dessins, gomme, interpolation entre keyframes d'animation |
| `tactic-ui.ts`       | Câblage DOM : pointer events souris+touch, panneaux, Ctrl+Z/Ctrl+Y, **exports PNG et PDF**                                                                       |
| `tacticDraw.ts`      | Rendu vectoriel des éléments + hit-test + gomme                                                                                                                  |
| `tacticStore.ts`     | Persistance localStorage (`zengm2d.tactics.v1`)                                                                                                                  |
| `demo/tactique.html` | La page + bascule Tactique ⇄ Simulation (démarre une `Application` Pixi éphémère qui rejoue `trajectory.json`)                                                   |

Pont vers la simu : les `DrawElement` sont compatibles avec
`TacticDrawing` moteur → `constraintsFromDrawings` (voir §7.1).

### 7.6 gm (laya) et ml — en bref

- `zengm2d/gm/` : serveur HTTP Python localhost (**laya-mlx**, Apple
  Silicon) — `/ping`, `/decide` (batch ≤ 32 contextes), `/score`. Lancement
  manuel : `cd zengm2d/gm && .venv/bin/python serve.py`. Sans serveur, le
  jeu se comporte normalement (repli règles déterministes). Garde-fous des
  deux côtés (Python + TS), timeout client 8 s, jamais de journée bloquée.
- `zengm2d/ml/` : pipeline TensorFlow (imitation sur le vecteur 134
  features — modèle `policy-v2` ; `ml/train/reinforce_selfplay.py` = RL
  expérimental). Env reproductible : `ml/env/install-env.sh`.

---

## 8. Recettes rapides — « je veux modifier… »

| Je veux…                                                   | Ouvrir                                                                                                                                                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Le rythme/style d'un match 2D (possessions, tirs, rebonds) | `zengm2d/engine/src/simulation.ts` (`TUNING` l. 73) + `policy/heuristic.ts`, puis calibrer (§9)                                                                                                                                 |
| Les décisions des joueurs (quand tirer/passer)             | `zengm2d/engine/src/policy/heuristic.ts` (repli) et `neural.ts` ; features/actions dans `features.ts`                                                                                                                           |
| Les déplacements/placements des joueurs                    | `zengm2d/engine/src/policy/movement.ts` (⚠️ `reports/live-view-fix.md` d'abord)                                                                                                                                                 |
| Le texte du play-by-play (match regardé)                   | `src/ui/util/processLiveGameEvents.basketball.tsx` (`getText`) — côté moteur 2D : `zengm2d/engine/src/events.ts` + `zengm2d/render/src/commentary.ts`                                                                           |
| L'apparence du terrain 2D (bois, peinture)                 | Pixi : `zengm2d/render/pixi/src/parquet.ts` + `engine2d.ts` (`buildFloor`) ; Canvas : `render/src/courtLayer.ts`, `courtTheme.ts`                                                                                               |
| Le scoreboard / HUD 2D                                     | `zengm2d/render/pixi/src/hud.ts` (app) ; `render/src/hudLayer.ts` (Canvas)                                                                                                                                                      |
| L'animation de lecture (vitesse, fluidité, figeage)        | `zengm2d/render/src/clock.ts` (`PlaybackClock`), `playback.ts` (interpolation), `src/ui/util/liveGamePace.ts` (`PaceEstimator`), slider vitesse dans `src/ui/views/LiveGame/index.tsx`                                          |
| L'orientation / la foulée / le dribble des joueurs         | `zengm2d/render/src/avatar.ts` (module de pose partagé) — puis `render/pixi/src/engine2d.ts` et `render/src/playersLayer.ts` pour le dessin. Jamais dans `zengm2d/engine/**` : voir `zengm2d/reports/live-view-fix.md` §5       |
| Des sprites joueurs à la place des avatars vectoriels      | `zengm2d/render/pixi/src/engine2d.ts` (`SPRITE_SLOTS`, `tryLoadSprite`) + `GUIDE-SPRITES.md`                                                                                                                                    |
| Les stats du box score (ajout d'une stat)                  | Moteur natif : `GameSim.basketball/index.ts` + `PlayByPlayLogger.ts` ; écriture : `writeGameStats.ts` ; types : `src/common/types.ts`, `player.stats` ; UI : `components/BoxScore.basketball.tsx`, `BoxScoreRow.basketball.tsx` |
| Le comportement des GM IA (hors laya)                      | `src/worker/core/team/` (stratégie), `trade/betweenAiTeams.ts`, `freeAgents/autoSign.ts`                                                                                                                                        |
| Les couleurs/logo d'une équipe                             | Couleurs en DB (`teams.colors`, éditable GodMode) ; fichiers : `public/img/logos*` ; rendu : `LogoAndText.tsx` ; effet sur le 2D : `parquet.ts` + `hud.ts` les consomment                                                       |
| Le thème de l'UI / dark mode                               | `public/css/light.scss`, `dark.scss` (compilés vers `build/gen/`)                                                                                                                                                               |
| Ajouter/enlever un réglage de ligue                        | `src/common/defaultGameAttributes.ts` + `src/common/types.ts` + `src/worker/views/settings.ts` + `src/ui/views/Settings/settings.tsx`                                                                                           |
| Le tableau tactique (outils de dessin, animation)          | `zengm2d/render/pixi/src/tacticDraw.ts` (outils), `tacticApp.ts` (undo/redo, keyframes), `tacticModel.ts` (schéma)                                                                                                              |
| Les contraintes tactiques appliquées à la simu             | `zengm2d/engine/src/tacticConstraints.ts` ( parsing ) → application dans `simulation.ts`/`heuristic.ts` (TODO : passes/courses/écrans non appliqués)                                                                            |
| Le calendrier/le format de ligue                           | `src/worker/core/season/`, `src/worker/views/newLeague.ts`                                                                                                                                                                      |
| Les dégâts/durées de blessures                             | Fréquence : réglage `injuryRate` (2D : `MatchOptions.injuryPerPlayerMinute`) ; durée/type : décidé par ZenGM (modèle finances) — `writePlayerStats.ts`                                                                          |

---

## 9. Tests et vérifications — quoi lancer selon la modif

| Modif                            | À lancer                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| N'importe quoi dans `src/`       | `node --run lint` (eslint + tsc) puis `node --run test` (vitest)                                                                                                                     |
| Pont zengm2d                     | `npx vitest run src/worker/core/game/zengm2dBridge.basketball.test.ts zengm2dPlayByPlay.basketball.test.ts`                                                                          |
| Visionneuse 2D in-app            | `npx vitest run src/ui/views/LiveGame/Match2D.basketball.test.ts pixiRenderer.basketball.test.ts src/ui/util/liveGamePace.test.ts`                                                   |
| Moteur 2D                        | `cd zengm2d/engine && node --test` (dont `determinism.test.ts` : même graine ⇒ même `simHash` ; `realism.test.ts`)                                                                   |
| Rendu 2D                         | `cd zengm2d/render && node --test`                                                                                                                                                   |
| Calibration stats moteur         | `cd zengm2d/engine && node tools/calibrate.mjs --games 200` → comparé à `zengm2d/references/league-references.json` (objectif 17/17 stats ±10 %, rapport `reports/calibration.json`) |
| Recettes navigateur (Playwright) | `render/tools/verify-visual.mjs`, `render/pixi/tools/verify-pixi.mjs --gpu`, `verify-tactique.mjs [--firefox]`, `verify-tactile.mjs` (iPad)                                          |
| Sondes animation                 | `zengm2d/tools/clock-probe.mjs` (frames figées), `motion-probe.mjs` (continuité de mouvement moteur)                                                                                 |
| Déterminisme après modif moteur  | `cd zengm2d/engine && node cli.ts replay --seed <S>` (rejoue 2× et compare les `simHash`)                                                                                            |

---

## 10. Pièges classiques (à lire une fois, ça évite des heures)

1. **Console du Shared Worker** : voir §2. Fermer toutes les tabs avant
   reload.
2. **`idb.cache` renvoie des objets mutables** : toute mutation doit être
   suivie de `idb.cache.*.put`, sinon perte silencieuse.
3. **Déterminisme du moteur 2D** : jamais de `Math.random()`/`Date.now()`
   dans `zengm2d/engine` — utiliser le RNG passé (canaux nommés). Toute
   sortie non déterministe casse le rejeu de la visionneuse (`simHash`).
4. **Garde-fous zengm2d** : god mode forcé, Elam ending, All-Star Game
   restent toujours sur `GameSim` natif ; toute erreur du pont → repli
   natif automatique. Si un match « n'a pas l'air 2D », vérifier d'abord
   ces conditions (et le réglage dans Settings).
5. **Performance** : moteur 2D ≈ 0,5 s/match (vs natif bien plus rapide).
   `userOnly` par défaut ; `authoritative` réservé aux ligues courtes.
6. **laya** : nécessite le serveur local lancé à la main ; sans lui,
   comportement 100 % natif (repli déterministe). Usage par batch (coûts).
7. **`movement.ts`** : lire `zengm2d/reports/live-view-fix.md` avant de
   modifier (risque de joueurs figés en défense).
8. **Contraintes tactiques** : seul le bonus de zone d'attaque est réellement
   appliqué aujourd'hui — le reste est parsé mais inerte (TODO documenté
   dans `zengm2d/DELIVERABLES.md`).
9. **Connexion hot reload zengm2d démos** : les paquets `demo/dist` sont
   générés — re-lancer `build-demo.mjs`/`build-pixi.mjs` après une modif
   des sources TS des démos.
10. **CLA** : toute contribution upstream exige un CLA signé
    (`CLA-individual.md`) — voir `README.md`.

---

## 11. Checklist de fin de première semaine

- [ ] `pnpm install` + `node --run dev` OK, partie lancée en local.
- [ ] A regardé un match en direct (Watch) avec le réglage `zengm2d` sur
      `userOnly` : visionneuse 2D + play-by-play + box score.
- [ ] A visité les 3 démos du port 4177 (simulation Pixi, tactique,
      historique) et lancé `node cli.ts simulate` dans `zengm2d/engine`.
- [ ] A lancé `node --run lint`, `node --run test`, et les 3 suites
      `node --test` de zengm2d — tout vert.
- [ ] A lu `zengm2d/DELIVERABLES.md` et la section « Ce qui reste à faire »
      (play-by-play 2D dans l'app, Elam, contraintes tactiques, perf).
- [ ] Sait où est `TUNING` (style de jeu), `getText` (textes), `parquet.ts`
      (terrain), `hud.ts` (scoreboard), `clock.ts` (animations/cadence).
