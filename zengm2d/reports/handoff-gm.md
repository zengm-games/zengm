# Remise — GM intelligents (adaptateur laya-mlx)

## 1. Ce qui existe

| Chemin                                  | Role                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `zengm2d/gm/contract.py`                | Contrats `zengm2d.gm-context.v1` / `zengm2d.gm-decision.v1`, validation stricte                        |
| `zengm2d/gm/policy.py`                  | `GmPolicy` : tente laya, mesure, replie, journalise                                                    |
| `zengm2d/gm/rules.py`                   | Backend deterministe (baseline + repli)                                                                |
| `zengm2d/gm/journal.py`                 | Journal JSONL persistant                                                                               |
| `zengm2d/gm/decide.py`                  | CLI (contrat d'integration avec le moteur de jeu)                                                      |
| `zengm2d/gm/evaluate.py`                | Scenarios contrastes + criteres metier + mesures                                                       |
| `zengm2d/gm/tests/test_gm.py`           | 15 tests (contrat, regles, repli, journal, CLI)                                                        |
| `zengm2d/gm/README.md`                  | Installation, contrat, branchement, rollback                                                           |
| `src/worker/core/gm/layaLog.ts`         | Journal des decisions cote jeu (passes, replis `rules`, incidents) — visible dans **Tools > God Mode** |
| `src/worker/core/gm/layaGm.test.ts`     | 10 tests TS (runGmDay, journal, narratif, contrat de contexte)                                         |
| `src/worker/core/gm/layaLog.test.ts`    | 6 tests TS (bornes memoire, dedoublonnage des incidents)                                               |
| `src/worker/core/gm/layaBridge.test.ts` | 2 tests TS (pont worker + `api.main.getLayaGmLog` consomme par l'UI)                                   |

## 2. Installation

```bash
uv venv zengm2d/gm/.venv --python /opt/homebrew/bin/python3.13
uv pip install --python zengm2d/gm/.venv/bin/python --index-url https://pypi.org/simple/ laya-mlx
```

Le miroir Aliyun ne publie pas `laya-mlx` : utiliser PyPI direct. L'environnement est
**separe** du venv TensorFlow (`ml/.venv`) pour eviter tout conflit de dependances.

## 3. Verification (une commande par bloc)

```bash
cd zengm2d/gm
python3 -m unittest discover -s tests -v        # 15/15
python3 evaluate.py --json ../reports/gm-eval.json
.venv/bin/python decide.py --self-test          # backend + version du modele
```

Resultat mesure (backend rules, machine cible) : 5 decisions distinctes pour 5 contextes,
reproductible, 0 violation metier, latence mediane 0.01 ms, RSS 24.5 Mo.

Cote jeu (le journal est en memoire du worker, une passe toutes les 7 journees) :

```bash
npx vitest --run --project basketball src/worker/core/gm   # 24 tests GM/laya
# puis dans l'app : Tools > God Mode -> carte « Laya GM Decisions »
# (source laya/rules par equipe, strategie, tradeFocus, capMove, rotation, motif du repli)
```

## 4. Branchement ZenGM

```ts
const state = buildFranchiseState(league, tid); // -> zengm2d.gm-context.v1
const decision = await runGmAdapter(state); // spawn decide.py --state - --json
applyGmDecision(league, tid, decision.decision); // strategy / tradeFocus / capMove / rotation
```

Points d'accroche : agence libre, echanges, draft, rotations. Le contrat restant
identique, ajouter un point d'accroche ne demande que l'appel.

## 5. Desactivation / rollback

1. Retirer l'appel `runGmAdapter` : retour immediat au comportement natif.
2. `--backend rules` : l'adaptateur tourne sans modele (baseline deterministe).
3. Supprimer `data/gm-decisions.jsonl` : sans effet sur le jeu.
4. Aucun fichier du moteur ZenGM n'est modifie par cet adaptateur.
