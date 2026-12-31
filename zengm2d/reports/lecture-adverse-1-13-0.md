# L'attaque lit la defense (moteur 1.13.0)

1.12.1 fermait la boucle cote defense. Le profil adverse etait mesure, journalise,
plafonne, teste — et **ignore par l'attaque** : la defense s'adaptait a l'attaque sans
que l'attaque lise la defense. Ce palier referme le circuit dans l'autre sens avec
**un seul terme nouveau**, et rien d'autre.

## 1. La loi

`simulation.ts:zoneLogFactors`, consomme par `pickZoneWithPlan` :

```
biais(zone) = clip( (ancre_du_plan − ce_que_cette_defense_concede_ici) / 0,35 , ±0,18 )
              × n/(n+8)
```

- l'ancre est **par plan** (trois points 1,031 / cercle 1,122 / poste bas 1,045 / mi-distance
  0,909 pt concades par possession) : comparer une zone au melange global la favorise
  mecaniquement de +2,9 pt — erreur deja commise deux fois dans ce projet ;
- credit `n/(n+8)` : deux possessions ne fondent pas un scouting, un profil vierge ne
  deplace rien ;
- ±0,18 de log = ×1,20 au grand max sur une zone ;
- mouvement, ecrans, couvertures et nombre de tirages RNG par possession sont intacts.
  Le degre de liberte nouveau est la **part du plan**, pas son execution.

## 2. Le plafond vient d'une mesure, pas d'un gout

0,30 etait la valeur intuitive. Elle rouge sur les deux garde-fous existants — mesures
rejouees a l'etat final du moteur, en ne changeant que le plafond :

| `MATCHUP_CLIP` | `pts`, calibration 60 matchs    | `stl`, test realisme (60 matchs)                                | statut   |
| -------------- | ------------------------------- | --------------------------------------------------------------- | -------- |
| 0,30           | **123,5 — +10,26 % HORS ±10 %** | **8,325 contre 7,5 = 11,0 % — KO** (seul indicateur hors bande) | rouge    |
| **0,18**       | 120,1 — +7,25 % OK              | dans la bande                                                   | **vert** |

Meme discipline qu'a 1.12.1 : **on descend l'autorite de la loi neuve, pas les
planchers des proprietes anciennes.** Une attaque qui lirait trop bien la defense
deviendrait une loterie a un seul pli — et de toute facon le moteur n'a pas le droit
de faire deraper le niveau de ligue.

## 3. Le test qui a rougi n'accusait pas juste

Premier reflexe a lire `interception : le specialist vole plus par minute...` rouge
(1,40 contre un plancher de 1,5) : abaisser encore le plafond. Mesure faite, c'etait
le test qui parlait faux, pas la loi :

| echantillon   | ratio 1.13.0 | IC95              | ratio 1.12.1 | IC95              |
| ------------- | ------------ | ----------------- | ------------ | ----------------- |
| 20 matchs     | 1,40         | [0,80 ; 3,51]     | 1,75         | —                 |
| **60 matchs** | **2,29**     | **[1,51 ; 4,18]** | **1,81**     | **[1,18 ; 3,39]** |

A 20 matchs, l'intervalle de confiance couvre la borne : n'importe quelle loi de jeu
fait osciller le test pour du bruit de graines (moteur mesure, le meme ratio passe de
1,14 a 1,40 en changeant seulement le plafond de 0,09 a 0,18). A 60, la borne basse de
l'IC est au-dessus de 1,5 et les deux intervalles 1.12.1 / 1.13.0 se recouvrent —
**aucune degradation du filtre n'est demontrable**, ce qui est exactement ce que le test
doit garantir. L'echantillon passe donc de 20 a 60 matchs et **la borne reste a 1,5**.
L'outil qui produit ces chiffres est dans `tools/steal-attribution.mjs`, pour que la
prochaine loi neuve ne rejoue pas l'enquete.

L'autre rouge etait `minutes : 240 par equipe` : la graine de test finissait desormais
en prolongation (265 minutes). Ce que le test garantit est la comptabilite des minutes,
pas la chance d'une graine — il lit maintenant `result.overtimes` et attend
`5 × (48 + 5 × prolongations)`.

## 4. Le terme n'est pas decoratif : preuve par mutation

Rendre `MATCHUP_CLIP = 0` (le terme s'annule pour toute zone et tout profil) ramene la
calibration **au bit pres** a celle de 1.12.1, a deux echelles differentes :

| indicateur | 1.12.1 (journalise) | 1.13.0 a clip 0 | 1.13.0 a clip 0,18 |
| ---------- | ------------------- | --------------- | ------------------ |
| `pts`, 60  | +6,28 %             | +6,28 %         | +7,25 %            |
| `poss`, 60 | +7,71 %             | +7,71 %         | +7,87 %            |
| `stl`, 60  | +4,56 %             | +4,56 %         | +5,78 %            |
| `tov`, 60  | +7,28 %             | +7,28 %         | +4,63 %            |
| `pts`, 200 | +5,93 %             | +5,93 %         | +7,12 %            |
| `tov`, 200 | +6,46 %             | +6,46 %         | +4,70 %            |

Le terme atteint le comportement, et son effet est mesure. Un harnais qui ne peut pas
echouer ne prouve rien.

## 5. Calibration 200 matchs : 1.12.1 → 1.13.0

**0/17 indicateurs hors ±10 %.** Ce que la lecture du profil deplace, en ecart a la
reference de ligue (signe = ecart, pas effet net) :

| indicateur | 1.12.1  | 1.13.0      | mouvement                                   |
| ---------- | ------- | ----------- | ------------------------------------------- |
| `tov`      | +6,46 % | **+4,70 %** | −1,76 pt vers la reference                  |
| `tpa`      | +5,39 % | **+4,08 %** | −1,31 pt vers la reference                  |
| `drb`      | +3,48 % | +2,97 %     | −0,51 pt                                    |
| `stl`      | +5,83 % | +5,47 %     | −0,36 pt                                    |
| `fta`      | +1,56 % | +1,15 %     | −0,41 pt                                    |
| `pts`      | +5,93 % | +7,12 %     | +1,19 pt **contre**                         |
| `blk`      | +1,65 % | +3,35 %     | +1,70 pt contre                             |
| `pf`       | +3,24 % | +3,98 %     | +0,74 pt contre                             |
| `poss`     | +7,61 % | +7,84 %     | +0,23 pt (pire ecart, etranger a ce palier) |

Quatre ecarts se referment, trois se creusent, aucun ne sort de la bande. Aucun levier
statistique n'a ete touche pour ce palier : le seul reglage est le plafond de la loi
neuve (§2). Le volume de points supplementaire (+1,1 % de pts marques entre les deux
tables) vient de l'attaque qui vise ou la defense observee cede — c'est l'effet desire,
et il reste a portee de la bande de calibration.

## 6. Modele entraine : le contrat passe sans retouche

200 matchs, `neural-policy-v1` installe (les candidats A/B restent non installes) :

| indicateur | ecart 1.12.1 | ecart 1.13.0 | bande restituee | statut |
| ---------- | ------------ | ------------ | --------------- | ------ |
| `stl`      | −28,6 %      | −29,9 %      | ±33 %           | OK     |
| `tov`      | −16,5 %      | −13,9 %      | ±19 %           | OK     |
| `blk`      | +17,4 %      | +21,9 %      | ±33 %           | OK     |
| `drb`      | +10,5 %      | +10,2 %      | ±14 %           | OK     |

Toujours quatre indicateurs hors ±10 %, tous dans les bandes restituees a 1.12.0 :
**aucun seuil neuronal n'a ete bouge au passage**, ce qui etait la condition du palier.
Le derapage neuronal ne change pas de nature, seulement de degre : meme sens que
l'heuristique sur `tov` et `drb`, sens oppose sur `blk` et `stl`.

## 7. Tests

Suite moteur **148/148** (etais 147 → 148). Ajouts :

- `profil lu par l'attaque : la part du plan suit la valeur analytique` — 20 000 tirages
  compares a `prior × exp(biais)` normalise, a ±0,01 pres (3 σ d'echantillon), **et** une
  defense qui tient ses ancres ne deplace rien : la loi est prouvee par sa composition,
  pas par une borne « a l'oeil » ;
- la loi de couverture retombe sur ses priors, le journal porte la couverture decidee,
  la memoire juge chaque couverture sur sa propre ancre (12 tests dans
  `defensiveProfile.test.ts`) ;
- `boxscore` : comptabilite des minutes reliee aux prolongations jouees ;
- `skillAttribution` : echantillon d'interception porte a 60 matchs.

## 8. Reste ferme volontairement

- **Transition** : `transitionBias()` est calcule, teste, journalise — toujours non
  consomme. C'est le palier suivant, et lui seul.
- **Credit au tir** (juger une couverture ou un plan seulement sur les possessions
  finies par un tir) : garde comme **experience isolee 1.13.1**, pas comme
  prerequis — melanger les deux rendrait la mesure inattribuable.
- Bibliotheque de systemes, porte cinematique, RL : plus tard, dans cet ordre.

## 9. Reproduction

```bash
cd zengm2d/engine
node --test                                    # 148
node tools/calibrate.mjs --games 200 --policy heuristic
node tools/calibrate.mjs --games 200 --policy neural   # 4 HORS ±10 %, tous dans les bandes
node tools/steal-attribution.mjs 60            # le plancher d'attribution et son IC
# preuve de mutation : MATCHUP_CLIP = 0 dans src/defensiveProfile.ts, puis relancer
```
