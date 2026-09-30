# Calibration après le talent de rebond et d'interception (2026-09-26)

Même protocole que `calibration-ecrans.md`, pour une raison différente : ce
changement ne touche pas le mouvement, il touche **ce que valent les attributs**.
L'instrument est nouveau (`engine/tools/sensitivity.mjs`, voir §1).

## 1. Ce qui était mesuré faux

La référence de calibration compare des moyennes de ligue à **un seul roster**
(synthétique, overall 60). Elle est donc aveugle à une question pourtant
centrale en mode GM : est-ce qu'un joueur à 90 et un joueur à 20 produisent des
matchs différents ? Le harnais de sensibilité y répond : un rating forcé à 20 puis
à 90 sur les dix joueurs domicile, 24 matchs appariés par config, delta contre le
même roster inchangé.

Résultat avant changement, étalage 20 → 90 en % de la baseline :

| rating | ce qui bougeait                                                                                                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `endu` | **rien du tout** (0,0 % sur les 12 indicateurs) — la fatigue se calcule (`staminaNow`) et n'est consommée par personne                                                                                       |
| `drb`  | **rien du tout** — il n'aboutit qu'à `defense` et `stealing`, que `heuristic-v1` ne lit pas                                                                                                                  |
| `reb`  | orb −1,2 % et drb +0,0 %, tous deux dans le bruit : le côté qui capte le rebond se tirait au constant `offensiveReboundBase`, et à l'intérieur d'un camp le choix est écrasé par la distance au ballon (×22) |
| `stl`  | aucun des 15 ratings ne déplaçait les interceptions de façon significative : le crédit allait systématiquement au défenseur le plus proche                                                                   |
| `pss`  | tov % **−93 %** (sur-couplage, non traité ici)                                                                                                                                                               |
| `tp`   | pts +26 %, tpa +42,6 % — et points **encaissés** +14,6 %                                                                                                                                                     |

## 2. Changements (moteur 1.4.0)

**Rebond.** `reboundOffensiveRate(off, def)` remplace le tirage à constante :
`0,229 × (1 + 0,35 × écart/100)`, encadré en [0,12 ; 0,40]. À equipage égal on
retombe **exactement** sur l'ancre calibrée, donc la moyenne de ligue ne bouge pas
— c'est ce qui rend le changement sans risque pour la calibration. Le levier est
choisi sur la bande réelle des OR% d'équipe (~0,18 à ~0,27), pas au juger.

**Interception.** `pickStealer(defenders, x, y, rng)` : parmi les défenseurs à
portée (`stealRadius` 2,4 m), score = proximite × (0,4 + 0,6 × `stealing`/100).
La proximité reste dominante (un bras à 2,3 m ne bat pas un joueur collé au
porteur), le talent arbitre entre deux corps au même endroit. Personne à portée →
le plus proche, comme avant : **cette fonction répartit les interceptions, elle
n'en crée pas**, ce qui est vérifié par la stabilité du total d'équipe (§4).

Aucune trajectoire n'est modifiée : les deux changements consistent à remplacer
un tirage par un autre dans des canaux dédiés (`rng.channel` ne consomme pas le
parent), et à faire dépendre une probabilité déjà existante des cinq en jeu.

## 3. Effet mesuré après changement

Rebond, mêmes graines, même protocole (`reb` 20 → 90 sur les dix joueurs) :

|                                           | avant                       | après                      |
| ----------------------------------------- | --------------------------- | -------------------------- |
| orb, étalage 20 → 90                      | −1,2 % (bruit)              | **+22,0 % (significatif)** |
| orb par match à `reb` = 90 / 60 / 20      | 10,34 / 10,21 / 10,16       | **12,29 / 10,21 / 10,04**  |
| OR% implicite (orb / (orb + drb adverse)) | ~24 % pour tous les rosters | 22,9 % → **27,6 %**        |

Interception, un seul joueur à `diq` 95 dans un cinq à 25, taux normalisé par
temps de jeu sur 20 matchs : **3,38 interceptions/100 min contre 1,59** dans un
cinq uniforme (×2,13). Total d'équipe inchangé : 7,51 → 7,54 interceptions/match
à 200 matchs (voir §4).

Constat fait au passage, à ne pas mélanger avec l'attribution : la rotation
donne déjà **9,4 min/match** à un joueur moyen contre **28,1** au même quand son
`diq` passe à 95 (le classement des partants à `simulation.ts` utilise
`defense`). Le temps de jeu est donc un levier de talent beaucoup plus fort que
le bras ; il mérite sa propre mesure.

## 4. Calibration 200 matchs, les deux politiques

**`heuristic-v1` (décideur par défaut) : 0/17 hors ±10 %, pire écart 5,73 % (`tpPct`).**

```
pts 0,8% | fga 1,5% | fgPct 3,2% | tpa 2,4% | tpPct 5,7% | fta 1,5% | ftPct 3,2%
orb 0,6% | drb 4,3% | ast 2,9% | stl 0,5% | blk 0,1% | tov 2,6% | pf 4,5%
poss 4,2% | tsPct 4,1% | eFgPct 3,8%
```

Les deux stats visées ne bougent pas en niveau, seulement en répartition :
orb 10,4875 → 10,5675 (+0,8 %), drb 35,0875 → 34,9275 (−0,5 %), stl 7,51 → 7,5375
(+0,4 %), tov 13,8 → 13,8525, blk 4,985 → 4,995. C'était l'objectif : un partage
relatif est conservatif quand les deux équipes sont équivalentes.
Snapshots : `calibration-heuristic-post-talent.json` (et `calibration.json`
régénéré). 0 repli de politique, 385 ms par match en médiane.

**`neural-policy-v1` (option) : 4/17 → 5/17** — `blk` +45 %, `drb` +15 %,
`stl` +11 %, `pf` +11 %, et `eFgPct` qui passe de 9,89 % à **10,05 %**, soit
0,16 point de pourcentage. Le modèle était assis sur la bande ; le changement ne
l'a pas dégradé, il l'a fait basculer. Snapshot `calibration-neural-post-talent.json`.

## 5. Contrat de non-régression : un trou bouché au passage

`policyCalibration.test.ts` bornait 12 stats et **pas `eFgPct`** — exactement le
type de trou signalé dans `calibration-ecrans.md` §4 (`pf` n'était pas borné).
Bande `eFgPct: 0.15` ajoutée, en-tête réécrit aux chiffres 200 matchs actuels.

## 6. Vérifications

| Contrôle                                            | Résultat                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/engine` : `node --test`                    | **106/106**, dont 7 nouveaux tests dans `tests/skillAttribution.test.ts` : ancre exacte à equipage égal, monotonie et bornes du partage au rebond, voleur crédité à distance égale (500/500), proximité qui prime sur le talent, repli « plus proche » quand personne n'est à portée, cinq adroit qui capte plus d'orb qu'un cinq maladroit (24 matchs appariés), et taux d'interceptions par minute du spécialiste (20 matchs)                                        |
| `zengm2d/render` : `node --test`                    | 39/39                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `zengm2d/integration` : `node --test`               | 8/8                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npx tsc --build zengm2d/tsconfig.json --force`     | 0 erreur                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `vitest --project basketball` (pont + play-by-play) | 12/13 — le 13ᵉ est le défaut **préexistant** de reconstruction du +/- dans l'UI (`joueur 3 : pm UI=1 moteur=-1`). Vérifié par A/B : les trois sites modifiés remis à leur comportement d'origine (constante au rebond, `nearestDefender` aux interceptions), le même test échoue toujours (`pm UI=-6 moteur=-8`), donc sur une autre rencontre mais pour la même raison. Le moteur n'est pas en cause ; la lecture UI du +/- non plus n'a rien à voir avec ce chantier |

## 7. Effet vérifié sur le pont ZenGM

`zengm2dBridge.basketball.test.ts` : 10/10. Les ratings du moteur continuent
d'arriver par `playerToRatings` et la boîte de stats native est remplie sans
clé manquante ; `engineVersion` monté à 1.4.0 rend les rejeux enregistrés sous
1.3.0 non rejouables, ce qui est le comportement voulu (un rejeu est une
re-simulation).

## 8. Ce qui reste ouvert, par effet mesuré

1. `endu` et `drb` à 0,0 % d'effet : soit consommer `staminaNow`, soit les supprimer.
2. `pss` à −93 % sur les balles perdues : sur-couplage composite (une petite
   différence de complétion par passe se multiplie sur ~200 passes).
3. `tp` qui fait monter les points **encaissés** de 14,6 % : fuite de rythme par
   le rebond défensif, à confirmer comme artefact ou à assumer.
4. Contres qui viennent de `jmp` (+68 %) et `spd` (+45 %) avant `hgt` (+32 %) :
   le bloc est un geste de taille et de position, pas seulement de bond.
5. Dispersion de scoring : seul `tp` la déplace significativement — le moteur ne
   fabrique pas de stars, ce qui est le point le plus visible en mode GM.
