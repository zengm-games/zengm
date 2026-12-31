# Verification GM (laya-mlx) — preuves

## Environnement cible

- Python 3.14 + laya-mlx 0.1.0 + mlx 0.32.2 (Apple Silicon), venv racine du projet.
- Modele `aac6fef/laya-multilingual-mlx` (12 fichiers, 100 % telecharges).
- Blocage reseau du stockage Xet leve par `HF_HUB_DISABLE_XET=1`.

## Mesures reelles (venv racine, modele charge une seule fois)

| Scenario              | Source  | Latence | Decision retenue                             |
| --------------------- | ------- | ------- | -------------------------------------------- |
| contender_riche       | guarded | 245 ms  | contend / star / extend_core / win_now       |
| contender_pauvre      | laya    | 120 ms  | contend / none / stand_pat / win_now         |
| reconstruction_jeune  | laya    | 125 ms  | rebuild / none / extend_core / win_now       |
| effectif_decime       | guarded | 124 ms  | retool / depth / extend_core / develop_youth |
| fin_de_saison_mediane | laya    | 120 ms  | contend / none / extend_core / win_now       |

- Chargement du modele : 2.56 s. Latence mediane par decision : ~124 ms (seuil 1000 ms).
- Empreinte : 712 Mo RSS (modele charge). Decisions distinctes : **5/5**.
- Backend regles (repli) : 0.01 ms, 24.5 Mo RSS, 5/5 decisions distinctes, 0 violation.
- Tests : 15/15 (`python3 -m unittest discover -s tests -v`).

## Corrections apportees pendant la verification

1. **Format de reponse laya** : le modele renvoie `{"choice": ..., "confidence": ..., "probabilities": {...}}` ; le contrat acceptait une chaine plate, donc toutes les sorties etaient rejetees. `extract_answer()` normalise les deux formats et capture la confiance.
2. **Instructions de decision** : passees de libelles generiques a des regles interpretables (seuils de winPct, coreAge, blessures, taxe) -> sensibilite au contexte portee de 2/5 a 5/5.
3. **Garde-fou metier** : `business_violations()` (le modele propose, la regle dispose) ; applique dans `policy.decide()` avec `source="guarded"`. A intercepte 2 propositions destructrices sur 5.

---

## Contre-verification du 2026-09-21 18:10 (AutoCoder)

Re-execution independante du bloc « Verification » ci-dessus, sur la machine cible,
depuis `zengm2d/gm`. Objectif : confirmer que l'installation et le chemin d'inference
laya sont reellement fonctionnels, pas seulement declares.

### Commandes et resultats observes

| Commande                                                                          | Resultat                                                                                                              |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `python3 -m unittest discover -s tests`                                           | 15 tests, OK (0.16 s)                                                                                                 |
| `.venv/bin/python decide.py --self-test` (py3.13)                                 | `backend=laya`, `modelVersion=aac6fef/laya-multilingual-mlx`, `loadError=null`                                        |
| `/Users/mac/projects/games/zengm/.venv/bin/python decide.py --self-test` (py3.14) | `backend=laya`, idem, `loadError=null`                                                                                |
| `python3 decide.py --self-test` (interpreteur systeme)                            | `backend=rules`, `loadError="laya_mlx indisponible (No module named 'laya_mlx')"` → repli trace, comportement attendu |
| `.venv/bin/python evaluate.py --backend laya --json ../reports/gm-eval.json`      | `conforme`, 5/5 decisions distinctes, reproductible, 0 violation                                                      |
| `python3 evaluate.py --backend rules`                                             | `conforme`, 5/5 distinctes, latence 0.01 ms, RSS 24.7 Mo                                                              |
| `decide.py --state state.json --backend auto`                                     | decision laya validee + confidences par champ                                                                         |
| `decide.py --state bad.json`                                                      | sortie 2, message `Contexte incomplet : abbrev, wins, losses.`                                                        |
| 3 passes `evaluate.py --backend laya` dans 3 processus                            | decisions identiques (deterministe)                                                                                   |
| Journal `data/gm-decisions.jsonl`                                                 | entrees horodatees avec `context`, `decision`, `versions{model,adapter}`                                              |

### Anomalie trouvee puis corrigee : modele par defaut != modele documente

- **Observe** : `policy.DEFAULT_MODEL` et `decide.py --model` valaient `aac6fef/laya-mlx`
  (variante anglaise), alors que ce document et `reports/gm-laya-bench.json` decrivent
  `aac6fef/laya-multilingual-mlx`.
- **Reproduit** : avec le modele par defaut, `evaluate.py --backend laya` ne produit que
  **4/5 decisions distinctes** (contender_riche et contender_pauvre identiques,
  latence 333-432 ms) ; avec le modele multilingue, **5/5** et 128-159 ms.
- **Contre-epreuve** : le modele multilingue reproduit ligne pour ligne
  `reports/gm-laya-bench.json` (source et decision des 5 scenarios) ; le modele anglais non.
- **Correction** : `policy.py:32` et `decide.py:32` pointent vers
  `aac6fef/laya-multilingual-mlx`. Un seul identifiant de modele a change, aucun
  changement de contrat ni de logique ; retour arriere = reecrire `aac6fef/laya-mlx`
  (ou passer `--model aac6fef/laya-mlx`).

### Mesures apres correction (modele multilingue, chemin par defaut)

| Scenario              | Source  | Latence | Decision                                     |
| --------------------- | ------- | ------- | -------------------------------------------- |
| contender_riche       | guarded | 159 ms  | contend / star / extend_core / win_now       |
| contender_pauvre      | laya    | 135 ms  | contend / none / stand_pat / win_now         |
| reconstruction_jeune  | laya    | 125 ms  | rebuild / none / extend_core / win_now       |
| effectif_decime       | guarded | 128 ms  | retool / depth / extend_core / develop_youth |
| fin_de_saison_mediane | laya    | 126 ms  | contend / none / extend_core / win_now       |

Latence mediane 128 ms (budget 1000 ms), 0 violation metier, 5/5 distinctes, reproductible.
`reports/gm-eval.json` a ete regenere avec `--backend laya` (il ne contenait qu'une passe
`--backend rules`).

### Points ouverts (non bloquants)

1. `~/.cache/huggingface/hub/models--aac6fef--laya-mlx/blobs/*.incomplete` : reliquat
   de 0 octet d'un telechargement interrompu ; le blob complet existe, le modele se charge.
   Nettoyage possible sans risque.
2. Empreinte RSS mesuree 1109 Mo pour le modele multilingue contre 712 Mo annonces
   ci-dessus : la mesure depend de l'ordre de chargement et de l'encodeur ; a
   re-mesurer si un budget memoire est contractuel.
3. Le repli par delai a ete observe en conditions reelles (`TimeoutError 2197 ms > 1000 ms`,
   journal du 17:45) : le garde-fou fonctionne, mais il faut garder `--timeout` a 1 s
   seulement si la machine n'est pas chargee ; sinon prevoir 2 s.
