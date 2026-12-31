Sims basketball games without the UI, and compares the results with the NBA. Run it before and after changing game sim, progs, player generation, ovr, or real player ratings.

    node analysis/game-sim-basketball/scorecard.ts

The results are in `data-scorecard.html`. Open it in your browser, and refresh it after running this again. It takes about 6 minutes with 6 threads, and there are three parts:

- **Random players leagues**: averages and distributions of all league, team, and player stats, histograms of ratings, types of players, playoffs, the value of each rating, and unbalanced lineups
- **Real players**: every season since 1947, simmed with the ratings from real players leagues. It has the league leaders of recent seasons, the top 50 player seasons by ovr, the best offenses, defenses, and teams, how ovr compares to BPM, and how similar stats are to real life
- **Many seasons of random players leagues**: career arcs, rookie season and career VORP for each draft pick, and teams over time. This is not included by default, see below

To see what a change did:

    node analysis/game-sim-basketball/scorecard.ts --save before
    (change some code)
    node analysis/game-sim-basketball/scorecard.ts --compare before

Everything is also compared with the master branch, if there is a saved run of it. Make that once, and again after master changes:

    node analysis/game-sim-basketball/scorecard.ts all --branch master

That uses the source code and data files from master, including its real player ratings. It doesn't touch your files, because it gets them from git and puts them in a temporary folder. `--branch` works for any other branch or commit too, and then you can show it with `--compare`. Use the default settings like `--leagues`, or the same ones as in your other runs.

For career arcs, draft value, and what happens to teams over time:

    node analysis/game-sim-basketball/scorecard.ts careers

That plays 4 random players leagues for 50 seasons each, with drafts, contracts, trades, and injuries. With 5 or more CPU cores, it takes about 20 minutes and 4 GB of memory, so it's not included by default. Use `all` for that and everything else. `--save` and `--compare` work here too, including for the charts.

It runs the actual code in src, so there is nothing to build. Use `--help` to see all the options. Some useful ones:

- List sections to only run those, like `scorecard.ts league playoffs`
- `--scale 0.2` for a quick look, or `--scale 4` for less noise
- `--seed 2` for different random players

The random numbers are seeded, so running it twice gives the same results. If you only change game sim, both runs have the same random players.

## Player and team ovr

    node analysis/game-sim-basketball/ovr.ts

This sims about 900,000 games to find the player and team ovr formulas that best predict who wins, and prints the numbers to put in `src/worker/core/player/ovrFormula.basketball.ts` and `src/worker/core/team/ovr.basketball.ts`. It takes about 5 minutes with 8 CPU cores. Run it again after any change that affects how valuable ratings are. This replaces `analysis/player-ovr-basketball` and `analysis/team-ovr-basketball`.

The weight of `tp` in player ovr gets multiplied by the 3 point tendency setting, up to 1. That matched the best weight when running this with different `--settings`, and all the other weights stayed about the same.

## Tendencies

    node analysis/game-sim-basketball/tendencies.ts --real
    node analysis/game-sim-basketball/tendencies.ts

This finds the tendency settings for every NBA season, by changing them until the league averages are the same as in the NBA. There are two versions, because the same settings don't work for both. For example, players in the 1950s were 2 inches shorter than random players, so they get fewer blocks and free throws. Each one takes about 5 minutes with 8 CPU cores.

- `--real` is for real players leagues. It sims each season with its real players, who miss about as many games as they do in the game, and writes `../bbgm-rosters/manual/play-style-adjustments.csv`. Then run the scripts in bbgm-rosters to update the files in the `data` folder.
- `--real` also writes the settings of the newest season to `src/common/defaultTendencies.basketball.ts`. Those are the default settings, so a new random players league plays like a real players league from the current season.
- The second command is for random players leagues in older seasons. It writes `src/ui/views/Settings/gameSimPresets.ts`, which users can pick from in the settings.

- Run it again for all seasons after any change that affects league averages.
- After a new season ends, like 2027, add how many mid-range shots there were to `MID_RANGE_PERCENT`. Then run `tendencies.ts --real 2027`, and `tendencies.ts 2026` because that season isn't the newest one anymore.
- `--real` uses the real player ratings from the `data` folder, so run it again when those change.
- Shot locations are only available since 1998, so before that it assumes teams took as many mid-range shots as in 1998-2007.
- The NBA didn't count turnovers before 1971, or steals, blocks, and offensive rebounds before 1974. For those it uses the settings from the first 3 seasons that have them.
- `fatigueFactor` matches the minutes per game of the players who play the most, one for every 3 teams. Starters played more in the past, so it's lower for old seasons. That needs nearly full seasons, so it's only found with `--real`, and random players leagues use the same values. So run `--real` first. The NBA didn't record minutes before 1952.
- Free throws are matched, but not fouls. From 1973 to 1985 there were about 2-4.5 more fouls per game in the NBA.

## Player value

    node analysis/game-sim-basketball/value.ts

This plays 6 random players leagues for 30 seasons each, to find out what players are worth over the next 4 seasons, depending on their ovr, pot, and age. It prints the numbers to put in `src/worker/core/player/valueCombineOvrPot.basketball.ts` and `src/worker/core/player/adjustOvrForStats.basketball.ts`. It takes about 8 minutes with 6 threads. Run it again after any change to progs, draft prospects, or ovr. Then also update the tables in `src/worker/core/realRosters/setDraftProspectRatings.ts`, see the comments there.

PER only counts a little on purpose. At the same ovr, players with a higher PER don't help a new team win more.

## How to read the scorecard

- "±" is one standard error. Ignore differences smaller than about 2 of those.
- When comparing with the NBA, each row of the chart has its own scale, so that the range of NBA seasons is always in the same place. If the dot is in the gray band, it's good.
- "Closer" and "further" are only shown for changes that are bigger than 2 standard errors, and not if both runs are in the NBA range.
- NBA numbers are calculated from the files in `data`, with the same code as the sim numbers. Advanced stats like BPM are from Basketball Reference for the NBA, and from the game's own `advStats` for the sim.
- "Master" and "Before" are the same numbers from saved runs. Lists like the best players and teams are the ones from the current run, so a blank number means that player wasn't in the top 2000 there.
- Advanced stats are always calculated with the current `advStats.basketball.ts`, also for `--branch`. Master's version has a bug that makes the BPM of high usage guards too high, which would make players look more different than they are.
- A blank NBA number means that stat wasn't recorded back then.
- Except in the careers sections, there are no injuries, and random players leagues are always newly generated.
- In the careers sections, NBA numbers are from players drafted from 1989 to 2008, so their careers are basically over, or from the last 20 seasons. Some numbers are for 5 drafts or 10 seasons at a time, and then the NBA range is too.
- Careers are random, so even with 4 leagues the lines in the charts are a bit bumpy. For the NBA they are even more bumpy, like there are only 20 #1 picks.
- In the real section, players are on the team they played the most for, and they miss as many games as in real life (except for league averages, where it's as many as in the game). Real results include luck, so the best real teams should look a bit worse in the game.
- Each real season is simmed for 164 games per team. The luck that's left has an SD of 0.6 for the BPM of a regular, and 1.1 for the MOV of a team.
- In the real section, ratings are made by `src/3-model/ratings` in bbgm-rosters. After changing game sim or ovr they have to be made again, otherwise real players are still rated for the old sim.

## Files

- `scorecard.ts`: starts everything, and decides what goes in the results
- `league.ts`, `real.ts`, `careers.ts`: the sections for each of the three parts. A few small ones are in `scorecard.ts`
- `metrics.ts`: calculations that are used in multiple sections
- `section.ts`: what a section is made of, and the data for saved runs
- `report.ts`: makes the HTML
- `charts.ts`: draws the big charts
- `ovr.ts`: finds the ovr formulas
- `tendencies.ts`: finds the settings for each NBA season
- `tendencyFiles.ts`: reads and writes the files with those settings
- `value.ts`: finds how much ovr, pot, age, and PER matter for player value
- `pool.ts`: starts the threads
- `bundle.ts`: bundles the code from src
- `branch.ts`: gets the code and data of another git branch
- `worker.ts`: sims games, in multiple threads
- `advancedStats.ts`: BPM, PER, and other advanced stats for simmed games
- `simTeams.ts`: makes teams and sims games between them. This and `pool.ts` are also used in bbgm-rosters, to make ratings for real players (see `src/3-model/ratings` there)

## Not done yet

- Finding the best possible ratings for real stars, to see which ones the sim can't represent
- How much each synergy separates teams
