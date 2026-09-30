# GM intelligents — adaptateur laya-mlx (zengm2d/gm)

Des GM qui **decident selon le contexte de leur franchise** (bilan, finances, age du
noyau, blessures, calendrier, choix de draft) et non selon une heuristique fixe.
Inférence **locale** via [laya-mlx](https://github.com/mizorewww/laya-mlx) (MLX,
Apple Silicon, decisions typees ; latence mesuree ~128 ms de mediane) ; **repli deterministe** garanti.

## Installation

**Reseau** : le stockage Xet du Hub peut rester bloque a 0 % sur certains reseaux
(constate ici : 4 Mo puis plus aucune progression). Desactiver Xet debloque :

```bash
export HF_HUB_DISABLE_XET=1     # obligatoire sur ce reseau, telechargement ~600 Mo
```

```bash
# Environnement dedie (separe du venv TensorFlow : pas de conflit de dependances)
uv venv zengm2d/gm/.venv --python /opt/homebrew/bin/python3.13
uv pip install --python zengm2d/gm/.venv/bin/python --index-url https://pypi.org/simple/ laya-mlx
# (le miroir Aliyun ne publie pas laya-mlx : PyPI direct ou GitHub)
```

Modele par defaut : `aac6fef/laya-multilingual-mlx` (multilingue, latence mediane mesuree
128 ms, 5/5 decisions distinctes). Surchargeable par `--model` sur `decide.py`.

## Utilisation

```bash
cd zengm2d/gm

# Decision pour un etat de franchise
.venv/bin/python decide.py --state etat.json            # backend auto (laya, sinon regles)
.venv/bin/python decide.py --state etat.json --backend rules
.venv/bin/python decide.py --self-test                  # backend actif + version du modele
.venv/bin/python decide.py --journal                    # journal des decisions (20 dernieres)

# Recette complete (tests + scenarios contrastes)
python3 -m unittest discover -s tests -v
python3 evaluate.py --json ../reports/gm-eval.json
```

## Serveur GM local (mode batch — utilise par le jeu)

Le worker ZenGM tourne **dans le navigateur** : il ne peut pas lancer de processus.
Le jeu communique donc avec un **serveur HTTP localhost** qui charge le modele une
seule fois et traite les requetes en **batch cross-etats** (inference mutualisee) :

```bash
cd zengm2d/gm
.venv/bin/python serve.py                # ecoute sur http://127.0.0.1:7420
```

| Endpoint       | Role                                                         |
| -------------- | ------------------------------------------------------------ |
| `GET /ping`    | sonde de disponibilite (worker, une fois par session)        |
| `POST /decide` | decisions GM en batch (`{contexts: [...], outcome}`, max 32) |
| `POST /score`  | scoring narratif brut (`{states: [{id, text}], questions}`)  |

Mesures (bench `bench_batch.py`, Apple Silicon) : chargement 1,7-2,5 s, batch de
**30 decisions en ~3,9 s** (`reports/gm-laya-batch-bench.json`), deterministe
(3 passes identiques). Le cout encodeur est par item (~34 ms x 4 questions) : le batch
amortit la tokenisation, les prefixes de questions et un seul aller-retour HTTP.

## Contrat (stable, versionne)

| Sens   | Schema                   | Contenu                                                                                                                                                                                                 |
| ------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entree | `zengm2d.gm-context.v1`  | `teamId, abbrev, record, winPct, gamesLeft, finances{capSpace, payroll, luxuryTaxLine, overTax}, roster{size, avgAge, coreAge, starOvr, injuredCount, draftPicksNext}, phase`                           |
| Sortie | `zengm2d.gm-decision.v1` | `decision{strategy: contend\|retool\|rebuild, tradeFocus: star\|depth\|picks\|none, capMove: extend_core\|clear_space\|stand_pat, rotation: win_now\|develop_youth}, source, latencyMs, adapterVersion` |

Toute sortie hors contrat est **rejetee** (`InvalidDecisionError`) et remplacee par
la decision des regles : le moteur de jeu ne recoit jamais une decision invalide.
Le port TypeScript (`src/worker/core/gm/rules.basketball.ts`) reproduit les regles a
l'identique — parite verifiee par fixture sur les 5 scenarios d'evaluation.

## Garde-fous

| Cas                                     | Comportement                                                               |
| --------------------------------------- | -------------------------------------------------------------------------- |
| Modele indisponible                     | repli regles, `source="fallback"`, cause journalisee                       |
| Delai depasse (`--timeout`, defaut 1 s) | repli regles, cause journalisee                                            |
| Sortie malformee / hors choix           | rejet + repli regles                                                       |
| Memoire insuffisante                    | repli regles (exception capturee)                                          |
| Journal inaccessible                    | la decision est rendue quand meme (le journal ne bloque pas la simulation) |
| Serveur absent pendant une partie       | comportement natif preserve, aucune erreur visible                         |

## Branchement dans ZenGM (fait)

Le reglage **laya** (Settings > General, basket uniquement, `off` par defaut) active
la couche. Le worker appelle le serveur via `src/worker/core/gm/` :

| Fichier                                                        | Role                                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layaBridge.ts`                                                | dispatch `bySport` (autres sports : non embarque)                                                                                                 |
| `runGmDay.basketball.ts`                                       | hook journalier `play.ts` (dayOver) : contexte par equipe IA, batch `/decide` tous les 7 jours simules, application des decisions                 |
| `franchiseContext.basketball.ts`                               | construction du contexte v1 depuis la ligue                                                                                                       |
| `layaServer.ts`                                                | client HTTP (sonde, timeouts, repli)                                                                                                              |
| `narrative.basketball.ts` + `narrativeTemplates.basketball.ts` | fil narratif : detection deterministe des evenements notables, scoring laya (`/score`), articles templates en anglais via `logEvent` type `story` |

Effets gameplay reels : `strategy` ecrit `team.strategy` (lu par l'agence libre, la
valeur d'echanges et updateStrategies) ; `tradeFocus`/`capMove` biaisent les echanges
IA ; `rotation` cible les jeunes a l'agence libre. Chaque decision passe le garde-fou
metier **des deux cotes** (serveur Python + moteur TS). Le fil narratif publie dans
News/Headlines (jusqu'a 3 articles/journee, hype >= 8 -> notification).

## Desactivation / retour arriere

- Reglage **laya = Off** : no-op total, zero appel reseau.
- Arreter `serve.py` en cours de partie : le jeu continue en comportement natif.
- `--backend rules` : le serveur tourne sans modele (baseline deterministe).
- Retirer le hook `layaBridge` de `play.ts` : retour immediat au comportement natif.
- Le journal (`data/gm-decisions.jsonl`) est un fichier texte : consultable,
  archivable, ou supprimable sans effet sur le jeu.

## Lancer une partie IA en ligne de commande

```bash
cd zengm2d/engine
node cli.ts simulate --games 5 --policy neural --json
```
