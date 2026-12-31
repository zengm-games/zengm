# Architecture — zengm2d

## Vue d'ensemble

```
ZenGM (fork)                              zengm2d
+------------------------------------+   +--------------------------------------+
| worker                             |   | engine/ (deterministe, pur)          |
|  core/game/play.ts                 |   |   simulation.ts   machine a etats    |
|    |                              <--+-- |               tick 60 Hz, physique |
|    +--> GameSim (natif, intacte)   |   |   policy/  heuristique | neurale     |
|  core/game/writeGameStats.ts       |   |   shooting.ts, court.ts, boxscore.ts |
|    ^-- gameSimToBoxScore(GameResults)  | render/  Canvas 2D + HUD + playback  |
| ui                                 |   | ml/       dataset -> TF -> export    |
|  views (ecrans)                    |   | integration/ adaptateur ZenGM        |
|    ^-- zengm2d/render/demo + history   | persistence/ journal + rejeu         |
+------------------------------------+   +--------------------------------------+
```

## Points d'accroche dans ZenGM (aucune modification du coeur)

| Point | Fichier ZenGM | Usage |
|---|---|---|
| Lecture d'une ligue | `src/worker/core/league/index.ts`, `idb.cache` | `leagueToMatchInputs(league, homeTid, awayTid)` |
| Remplacement de la simulation | `src/worker/core/game/play.ts` | appeler `simulateLeagueMatch(...)` au lieu de `new GameSim(...)` quand `mode = "authoritative"` |
| Ecriture du box score | `src/worker/core/game/writeGameStats.ts` | `toGameResults(result, ...)` -> `gameSimToBoxScore(results, att)` (fonction existante, intacte) |
| Ecriture des stats de saison | `src/worker/core/season/index.ts` | `buildSeasonStatDeltas(result)` -> `writePlayerStats` / `writeTeamStats` |
| Ecran de rendu | `src/ui/router/index.ts` + `src/ui/views` | monter `render/demo` (ou importer `render/src/renderer.ts`) |
| Journal des matchs | `src/ui/views` | ecran `render/history.html` alimente par `persistence/` |

## Flux d'un match

1. **Lecture** : la ligue est validee (`inspectLeague`), les effectifs sont
   convertis (`leagueToMatchInputs`), les ratings ZenGM sont mappes sur les
   attributs moteur (`deriveEngineAttributes`).
2. **Simulation** : `MatchSimulation` tourne a tick fixe (60 Hz de temps de jeu),
   produit `events[]`, `trajectory[]`, `boxScore`, `advancedStats` et `simHash`.
3. **Decision** : a chaque point de decision, la `MatchPolicy` (heuristique ou
   neurale) choisit une action dans le masque d'actions valides. En cas d'echec
   d'inference, repli automatique + evenement `POLICY_FALLBACK`.
4. **Ecriture** : `toGameResults` + `gameSimToBoxScore` (code ZenGM existant),
   `buildSeasonStatDeltas` + fonctions d'ecriture existantes.
5. **Journalisation** : `createMatchRecord` -> store (fichier, memoire, ou
   IndexedDB cote worker) ; `verifyReplay` garantit la rejouabilite.
6. **Rendu** : `RecordedPlayback` (relecture) ou `LivePlayback` (temps reel) ->
   `MatchRenderer` -> Canvas 2D. Le rendu ne lit jamais l'etat interne.

## Pourquoi ces choix

| Decision | Raison |
|---|---|
| Moteur sans dependance, TypeScript erasable | verification sans installation, execution native Node 24, portage navigateur direct |
| Canvas 2D (pas PixiJS) | zero dependance, testable hors navigateur ; l'abstraction `CanvasContextLike` laisse un portage WebGL possible |
| Modele = imitation + valeur | entrainable CPU, mesurable face a une baseline ; MAPPO possible plus tard (J4) |
| JSON de poids + TFJS | deux chemins d'inference, un seul artefact d'entrainement |
| Separation par match dans le dataset | elimine toute fuite entre train et test |
| Machine a etats + physique separees | les regles du basket restent auditable et testables independamment du rendu |

## Determinisme

- PRNG `xorshift128` seme par `cyrb128(seed)` + canaux nommes ;
- aucune horloge murale dans `engine/src` (test statique) ;
- ordre d'iteration fixe (par pid) ;
- `simHash = sha256(canonicalJson(events) + canonicalJson(boxScore) + ...)`.

## Extension

- **Nouveau sport** : implementer un `SportConfig` (geometrie, regles) ; le
  moteur est parametre par configuration, pas code en dur pour le basket.
- **Nouvelle politique** : implementer `MatchPolicy` (ou `NeuralPolicy` avec un
  autre reseau) ; aucun changement du moteur.
- **Replay video** : la trajectoire est un flux independant ; ajouter un
  encodeur cote rendu sans toucher a la simulation.
