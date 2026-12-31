# Rapport de validation statistique — moteur zengm2d

- **Date** : 2026-09-20
- **Moteur** : `zengm2d-engine 1.0.0` (politique de référence `heuristic-v1`)
- **Machine de référence** : Apple M1 (arm64), 16 Go, macOS, Node v24.3.0
- **Protocole** : 100 matchs simulés (`zengm2d:1000:0…99`), 2 équipes par match
  → 200 observations ; comparaison aux distributions de référence
  [`references/league-references.json`](../references/league-references.json)
  (moyennes de ligue génériques, ordres de grandeur publics NBA contemporains) ;
  tolérance ±10 % sur la moyenne.
- **Reproduction** : `cd zengm2d/engine && node tools/calibrate.mjs --games 100`
  (données brutes : [`reports/calibration.json`](calibration.json)).

## Résultat global

**17 / 17 statistiques dans la tolérance** (0 échec), médiane de simulation
**329.9 ms par match** (budget : 3 000 ms).

| Statistique (par équipe et par match) | Moteur | Référence | Écart | État |
|---|---:|---:|---:|---|
| Points | 111.43 | 112 | 0.51 % | OK |
| Tirs tentés (FGA) | 88.88 | 89 | 0.14 % | OK |
| % de tir (FG%) | 0.466 | 0.475 | 1.91 % | OK |
| Tirs à 3 points tentés | 32.97 | 35 | 5.80 % | OK |
| % à 3 points | 0.350 | 0.360 | 2.77 % | OK |
| Lancers francs tentés | 22.55 | 22 | 2.48 % | OK |
| % de lancer franc | 0.759 | 0.780 | 2.76 % | OK |
| Rebonds offensifs | 10.68 | 10.5 | 1.67 % | OK |
| Rebonds défensifs | 33.99 | 33.5 | 1.46 % | OK |
| Passes décisives | 24.69 | 26 | 5.06 % | OK |
| Interceptions | 8.02 | 7.5 | 6.93 % | OK |
| Contres | 4.51 | 5 | 9.90 % | OK |
| Pertes de balle | 13.24 | 13.5 | 1.96 % | OK |
| Fautes | 21.01 | 20 | 5.02 % | OK |
| Possessions | 101.35 | 99 | 2.38 % | OK |
| TS% | 0.564 | 0.580 | 2.81 % | OK |
| eFG% | 0.531 | 0.545 | 2.55 % | OK |

Lecture : le moteur produit un basket contemporain crédible — rythme ~101
possessions, ~35 % des tirs derrière l'arc, ~58 % de TS%, répartition
rebonds/fautes/pertes de balle conforme aux ordres de grandeur de ligue.

## Effet du modèle entraîné (T1)

Le modèle `policy-v1` (entrainé par le repli sans TensorFlow, voir
[`ml/models/policy-v1/metrics.json`](../ml/models/policy-v1/metrics.json))
remplace la politique heuristique pour le choix d'action. Sur 30 matchs
([`reports/neural-policy-stats.json`](neural-policy-stats.json)) :

| Statistique | Politique heuristique | Politique neuronale | Écart |
|---|---:|---:|---|
| Points | 111.4 | 121.0 | +8.6 % |
| Tirs tentés | 88.9 | 99.0 | +11.4 % |
| Possessions | 101.4 | 114.9 | +13.3 % |
| Pertes de balle | 13.2 | 16.3 | +22.8 % |

**Conclusion honnête** : le modèle accélère le jeu (il tire un peu plus tôt que
son professeur). Un garde-fou de rythme a été ajouté (`NeuralPolicy` délègue les
décisions de tir prématurées à l'heuristique, décision J6 de la spécification) :
les scores passent alors de ~150 à ~121 points. Le chemin **calibré** reste la
politique heuristique ; le chemin neuronal est jouable et documenté, avec un
biais de rythme connu de +8 à +13 %. Une itération d'entrainement sur un dataset
« décisions de fin de possession » réduirait ce biais (travaux futurs).

## Vérifications complémentaires

| Vérification | Résultat |
|---|---|
| Déterminisme (même graine ×2, 20 matchs, bit à bit) | identique (`simHash` égaux) |
| Déterminisme dans le navigateur (Chromium) | identique |
| Graines différentes | 20/20 hash distincts |
| Sommes box score (joueurs = équipe) | exactes |
| Points = 2·(FG−3P) + 3·3P + LF | exactes |
| Minutes par équipe (temps réglementaire) | 240 ± 1 |
| Violations de shot clock | rares et tracées |
| Prolongations | périodes de 5 min, rupture d'égalité garantie |
| Faute éliminatoire sans banc | règle de repli (joueur maintenu, faute comptée à l'équipe) |
| Effectif < 5 joueurs | `InsufficientRosterError`, aucune écriture |

## Limites

1. Les références sont des **ordres de grandeur publics**, pas des données
   officielles : la validation porte sur la vraisemblance, pas sur une
   reproduction exacte d'une saison réelle.
2. Les distributions sont calibrées pour des équipes homogènes (overall 60) ;
   des écarts d'effectif plus marqués déplaceraient les moyennes.
3. La variance individuelle (sigma) est mesurée mais non contrainte par les
   tests (tolérance ±40 % non bloquante) — voir `calibration.json`.
4. Le modèle entraîné reste un imitateur de la politique heuristique : il ne
   dépasse pas son professeur (voir effet ci-dessus).
