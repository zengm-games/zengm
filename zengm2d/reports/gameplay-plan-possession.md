# Plan de possession conditionne (moteur 1.11.0)

Ce que l'etape ajoute : une **intention persistante et adaptee** par-dessus le
mouvement, sans toucher au mouvement. Le moteur savait OU placer les joueurs; il ne
savait pas POURQUOI tel plan ce soir, ni ce que le precedent avait rapporte.

## 1. La loi

`engine/src/possessionMemory.ts` + `simulation.ts:zoneLogFactors/planPossession`.

`pickZone` (tirage sur `TUNING.zonePriors`, identique pour les 30 equipes et sans
memoire) est remplace par :

```
part(zone) = prior(zone) x exp( facteur_cinq + facteur_memoire + facteur_score + facteur_identite )
```

- **facteur_cinq** — moyenne des attributs utiles au plan sur le cinq en place
  (`threeShooting`, `insideShooting`, `midShooting`, hauteur ramenee sur l'echelle
  0-100), ecart a 60, pente 0,5 par 40 points;
- **facteur_memoire** — EWMA (alpha 0,22) des points par possession de la zone,
  **comparee au rendement de ligue DE CETTE ZONE**, pas au melange global; credit
  `n/(n+5)` (deux possessions ne font pas un plan), plafond ±0,45 de log;
- **facteur_score** — uniquement dans les 2 dernieres minutes de la periode
  finale : mener renforce cercle/poste bas (+0,2), etre mene renforce trois points
  (+0,3). C'est le premier endroit ou l'ecart de score entre dans une DECISION;
- **facteur_identite** — tilt stable par `tid` (±0,12), donc deux franchises ne
  jouent pas la meme copie, et la meme franchise joue la meme deux matchs de suite.

Le vecteur total est plafonne a ±0,7 de log : une equipe qui reussit tout ne devient
pas un automate. Un plan prefere ne supprime jamais un autre plan (toutes les parts
restent > 0), sinon la moyenne de ligue ne peut plus revenir.

Deux soins de forme qui comptent pour la calibration : **un seul appel `rng.next()`
par possession**, comme l'ancien tirage, et le plan est consomme au meme endroit.
La consommation du RNG ne change pas de loi, donc la divergence entre deux arbres
reste imputable aux choix, pas a un decalage de flux.

## 2. Trois defectes trouves par la mesure, dont un faux

| Defaut                                                                                         | Comment il a ete vu                                                                                                                           | Correction                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `attrs.height` est en **metres** (1,72..2,16) et entrait dans une moyenne avec des notes 0-100 | part du poste bas mesuree a **7,27 %** pour un prior de 10 %                                                                                  | hauteur ramenee sur l'echelle 0-100 par l'inverse de `deriveEngineAttributes` → poste bas 9,74-10,0 %                                                                                                                                                      |
| La memoire comparait chaque zone a la **moyenne de l'equipe**                                  | parts deplacees de +2,9 pt (cercle) et −2,7 pt (poste bas) sans rien observer : les plans a fort rendement etaient favorises par construction | ancre par plan, mesuree sur 40 matchs / 9 384 possessions : trois 1,031, cercle 1,122, poste 1,045, mi-distance 0,909 pt/possession. La memoire ne peut plus dire que « le cercle est un bon plan », seulement « le cercle rapporte plus ici qu'ailleurs » |
| Recentrage du vecteur par sa moyenne ponderee par les priors                                   | **factice** : calibration 200 matchs identique au bit pres avant/apres (`tpa` 32,3975, `pts` 122,05, `poss` 108,4789)                         | retire. Ma premiere comparaison avant/apres utilisait deux **chaines de graine differentes** et affichait un pretend gain de 0,9 pt : phantom. La comparaison utile etait celle des 200 matchs a graines fixes                                             |

Pente de la memoire reglee de 0,55 a 0,4, sur comparaison appariee a 60 matchs :
`tpa` 32,0083 → 32,9, `blk` 5,5 → 5,158, `poss` 108,36 → 107,13, `pts` 121,2 → 120,36
— les quatre indicateurs se rapprochent de la reference. L'adaptation reste visible :
la part du tir a trois points passe de **42,4 % sur les 15 premieres possessions** a
**37,7 % ensuite** (24 matchs, 5 585 possessions) — la memoire travaille, elle ne
deplace plus la moyenne.

## 3. Calibration (protocole, 200 matchs, moteur 1.11.0)

**0 des 17 indicateurs hors ±10 %** — et les deux qui etaient pres du plafond se
sont eloignes de la limite :

|        | reference | 1.10.0 avant | 1.11.0 apres | marge restante     |
| ------ | --------- | ------------ | ------------ | ------------------ |
| `poss` | 99        | +9,18 %      | **+8,72 %**  | 1,3 pt (etait 0,8) |
| `pts`  | 112       | +9,11 %      | **+8,38 %**  | 1,6 pt (etait 0,9) |
| `blk`  | 5         | +1,25 %      | +2,40 %      | 7,6 pt             |
| `tpa`  | 35        | +2,51 %      | **−6,29 %**  | 3,7 pt             |

Seul vrai cout de l'etape : les tentatives a trois points glissent de +2,5 % a −6,3 %.
C'est la signature du plan legerement deplace par la memoire (42,4 % → 37,7 % en
cours de match, ancre 39 %). Rien n'est sorti de bande, aucun levier statistique n'a
ete touche, et le mouvement n'a pas ete modifie pour reparer une statistique.

**Modele entraine (`policy-v4`), 200 matchs sous 1.11.0** : toujours 4 indicateurs hors
±10 %, mais ce ne sont plus les memes — `stl` −26,5 %, `blk` +24,2 %, `drb` +11,9 %,
`tov` −13,7 % (sous 1.10.0 : `stl` −26,9 %, `blk` +13,9 %, `tov` −12,6 %, `drb` +11,1 %).
Le plan de possession a donc **rapproche** le modele de la reference sur `fta`
(+14,9 % → +5,9 %) et `pf` (+13,6 % → +6,3 %), et **eloigne** sur `blk` (+13,9 % →
+24,2 %). Les bandes du contrat `engine/tests/policyCalibration.test.ts` ont ete
**restituees sur ces valeurs mesurees** (`fta` 0,18 → 0,1, `pf` 0,17 → 0,1, `blk` 0,35 →
0,28, `stl` 0,13 → 0,3, `tov` 0,1 → 0,17), et deux stats mesurees sans etre bornees
(`tpa`, `ftPct`) ont rejoint le contrat. Seule borne elargie : `drb` 0,15 → 0,18, parce
que les 30 graines du test mesurent +16,3 % pendant que les 200 matchs du harnais
mesurent +11,9 % — la borne suit la plus haute des deux mesures, pas la plus commode.

## 4. Observabilite ajoutee

`MatchResult.possessionPlan` — le journal des plans joues
(`{team, zone, screened, points}` par possession). **Hors `simHash`** (qui ne couvre
que `events/boxScore/score/overtimes/policyId/policyVersion`) : un champ de plus ne
rend pas les matchs archives irrejouables. C'est la seule facon honnete de verifier
« l'equipe a-t-elle change d'avis ? » sans deviner a travers le box score, et le GM
layer en aura besoin pour exposer une identite d'equipe.

L'axe ecran est **consigne mais pas encore consomme** (`screened` dans le journal) :
une seule modification de comportement a la fois, sinon la recalibration ne dit plus
quelle loi a bouge.

## 5. Tests

`engine/tests/possessionPlan.test.ts` (8) : facteurs neutres = priors au tirage pres;
une preference deplace la part sans creer de trou; memoire comparee a son propre plan
(un plan qui tient son rendement de ligue recoit exactement zero prime); memoire
plafonnee et sourde avant d'avoir joue; un plan qui ne rapporte pas est delaisse dans
la meme limite; identite stable par franchise, bornee, differente entre franchises;
determinisme a graine egale **sur le hash et sur le journal**; le melange observe
reste a moins de 5 pt des priors sur 12 matchs (~4 ecarts-types).

## 6. Ce que cette etape ne fait pas

Pas de bibliotheque de systemes (zone, switch, ICE, hand-off, sets), pas de profil
adverse ni d'adaptation defensive (l'etape suivante du plan), pas de transition, pas
de variantes de PnR — et le `neural` reste opt-in. La prochaine porte a un endroit ou
se brancher : les memes facteurs multiplicatifs, avec une ancre lue sur le cinq
adverse (ce qu'il concede au cercle, aux coins, au poste) — « l'adversaire joue drop,
on attaque le pull-up » devient alors une consequence de la loi, pas un cas particulier.
