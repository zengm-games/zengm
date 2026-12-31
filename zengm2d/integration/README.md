# Adaptateur ZenGM — contrat d'integration

## Ce que l'adaptateur fait

| Fonction | Role |
|---|---|
| `inspectLeague(league)` | valide la forme de la ligue, liste les problemes (effectifs, ratings) |
| `simulateLeagueMatch(league, options)` | convertit la ligue, simule le match, renvoie `MatchResult` |
| `toGameResults(result, options)` | objet compatible `GameResults` pour `gameSimToBoxScore` |
| `buildScoringSummary(result)` | resume de marque par periode |
| `buildSeasonStatDeltas(result)` | deltas de saison (equipes + joueurs) a ecrire par le worker |
| `applySeasonStatDeltas(league, deltas)` | applique les deltas a une copie de ligue (tests, UI) |

## Point d'accroche dans le worker

Dans `src/worker/core/game/play.ts`, pour les matchs a visualiser :

```ts
import { simulateLeagueMatch, toGameResults } from "../../../zengm2d/integration/zengm2dAdapter.ts";

// 1. simuler avec le moteur 2D
const { result } = simulateLeagueMatch(league, {
	homeTid: game.teams[0].tid,
	awayTid: game.teams[1].tid,
	gid: game.gid,
	day: game.day,
});

// 2. reutiliser le chemin d'ecriture existant de ZenGM (aucun fichier modifie)
const results = toGameResults(result, { gid: game.gid, day: game.day, rosterByTid });
const boxScore = await gameSimToBoxScore(results as never, attendance);
```

Le reste du pipeline ZenGM (stockage du match, stats de saison, phase, series
de playoffs) se deroule normalement : l'adaptateur produit exactement la forme
attendue par `writeGameStats.ts`.

## Regles

1. Aucune ecriture directe IndexedDB depuis `zengm2d/` : toujours passer par les
   fonctions existantes du worker.
2. Toute erreur est typee (`InsufficientRosterError`,
   `CorruptedLeagueStateError`, `ModelUnavailableError`) : l'UI peut afficher un
   message clair sans rien ecrire.
3. Un match simule est toujours journalise (spec section 13) : `matchId`,
   `seed`, versions, `simHash`, play-by-play, box score.
4. En cas de modele absent ou d'inference en echec, le match se joue quand meme
   (`heuristic-v1`) : l'utilisateur n'est jamais bloque.

## Mode "authoritative" (option A du plan utilisateur)

Par defaut le moteur est utilise pour visualiser un match dont l'issue est
calquee sur le moteur statistique ZenGM (mode `visual`). Pour que le moteur 2D
soit la source de verite du score (`authoritative`), remplacer l'appel a
`new GameSim(...)` par `simulateLeagueMatch(...)` : le box score produit
remplace celui du moteur statistique. Les deux modes sont testes par la suite
d'integration.
