# Calibration après la loi de passe multiplicative (2026-09-26)

Troisième chantier de la série ouverte par `calibration-talent-rebond.md` §8,
point 2 de la liste : `pss` (passe) était **le rating le plus puissant du moteur**.
Même protocole, même instrument (`engine/tools/sensitivity.mjs`), moteur **1.5.0**.

## 1. Décomposition : d'où venaient les −93 %

La mesure précédente donnait un étalage de `tov %` de **2,31×** entre un cinq
entier à 20 et un cinq entier à 90 en `pss` (les autres ratings ne dépassent pas
1,4×). Pour comprendre, le harnais décompose maintenant les événements :

| `pss`         | passes/match | échecs/passe | balles perdues/match | TO%     |
| ------------- | ------------ | ------------ | -------------------- | ------- |
| 20            | 211          | **8,39 %**   | 26,33                | 24,40 % |
| 60 (baseline) | 213          | 2,51 %       | 15,75                | 15,33 % |
| 90            | 212          | **0,69 %**   | 10,75                | 10,55 % |

Le nombre de passes ne bouge pas (211 / 213 / 212) : **tout** est dans le taux
d'échec par passe, soit un ratio de **12,1×**. Et la cause est double :

```
pComplete = 0,966 + (passing - 50)/700 - pression*0,06 - (lointaine ? 0,05 : 0)
```

1. un terme **additif** en points absolus, composé sur ~210 essais par match ;
2. le `Math.min(0,995, …)` qui **aplatit le haut de l'échelle** : au-delà de
   `pss` ≈ 90, passer mieux ne sert plus à rien, alors qu'en bas la pente
   continue. Une loi calibrée « ±7 points de pourcentage » devient donc un
   facteur 12 de risque.

À `pss` 20, les passes manquées faisaient **68 %** des balles perdues de l'équipe.

## 2. Changement

`passFailProbability(passing, pressure, dist)` (extraite, donc testable seule)
déplace le **taux d'échec lui-même** au lieu d'ajouter des points absolus :

```
echec = passFailBase(0,0165) × (1 + passFailSkill(1) × (50 - passing)/50)
      + pression × passPressureCost(0,06) + (lointaine ? 0,05 : 0)
```

`passFailBase` est calé sur le 2,5 % mesuré à overall 60, donc **le niveau de
ligue est conservé par construction** ; seule la pente change. Plancher 0,2 % /
plafond 25 % : la loi ne s'aplatit plus en haut par un clamp, et une passe à 100
en pression maximale rate encore moins de 1 fois sur 4.

## 3. Effet mesuré

| configuration                 | échec/passe 20 / 60 / 90 | TO/match 20 / 60 / 90 | ratio TO% | ratio points |
| ----------------------------- | ------------------------ | --------------------- | --------- | ------------ |
| avant (additive)              | 8,39 % / 2,51 % / 0,69 % | 26,33 / 15,75 / 10,75 | **2,31×** | 1,14×        |
| après (multiplicative)        | 3,52 % / 2,21 % / 1,14 % | 16,29 / 14,46 / 12,42 | **1,31×** | 1,11×        |
| après, écart réaliste 45 ↔ 75 | 2,75 % / 2,21 % / 1,65 % | 15,38 / 14,46 / 13,63 | **1,12×** | 1,05×        |

Pour situer : les équipes NBA réelles s'étalent de 11,5 % à 16 % de balles
perdues, soit ~1,39× sur un écart de talent **beaucoup plus resserré** qu'un 20
contre un 90 sur dix joueurs. 1,31× à l'extrême fantaisie et 1,12× à l'écart
réaliste sont dans la bande, sans ramener `pss` à un rating décoratif (le test e2e
ci-dessous échoue si le ratio retombe sous 1,1).

Une limite assumée : **le terme de talent seul, sans aucune pression, reste raide**
(8× entre 20 et 90). Ce n'est pas la quantité qui joue — la pression moyenne en
match vaut ~0,9 point de pourcentage, ajoutée des deux côtés, ce qui ramène le
ratio en jeu à ~2,6. Le garde-fou est donc mesuré **en jeu** (test e2e sur le
ratio de balles perdues), pas sur la formule nue.

## 4. Calibration 200 matchs, les deux politiques

**`heuristic-v1` : 0/17 hors ±10 %, pire écart 4,4 % (`drb`).** Non seulement rien
ne sort, mais plusieurs stats se resserrent : `tpPct` 5,73 % → 3,61 %, `fgPct`
3,23 % → 2,71 %, `eFgPct` 3,82 % → 3,17 %, `pts` 0,82 % → 0,49 %. `tov` 13,85 →
13,91 (écart 2,61 % → 3,0 %), `stl` 7,54 → 7,70, `orb` 10,57 → 10,31 — tous très
largement dans la bande. Snapshots `calibration-heuristic-post-passe.json` (et
`calibration.json` régénéré). 404 ms par match en médiane, 0 repli de politique ;
la reprise propre du neural (4/17, 701 ms) a confirmé les memes valeurs a
1e-9 pres, seul le timing differedes mesures menees en parallel.

**`neural-policy-v1` : 5/17 → 4/17.** Deux sorties de bande refermées ici :
`stl` 10,63 % → **4,20 %** et `eFgPct` 10,05 % → **9,88 %**, plus `tov` 7,09 % →
2,78 %. Restent hors bande `blk` +44 %, `drb` +14 %, `fta` +12 %, `pf` +10 % — le
fossé connu entre le jeu appris (ancien mouvement) et le jeu joué. Lecture
honnête : la loi de passe n'a pas « réparé » le modèle par magie, elle a supprimé
une source de variance que le modèle n'avait pas apprise.

## 5. Vérifications

| Contrôle                                            | Résultat                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/engine` : `node --test`                    | **108/108**, dont 2 nouveaux tests dans `tests/skillAttribution.test.ts` : la loi nue (niveau à `passing` 50, monotonie stricte entre 10 et 90, effet de la pression et de la distance additifs, bornes à 0 et 100) et le ratio de balles perdues **en jeu** sur 48 matchs appariés, borné dans [1,1 ; 1,7] |
| `npx tsc --build zengm2d/tsconfig.json --force`     | 0 erreur                                                                                                                                                                                                                                                                                                    |
| Contrat `tests/policyCalibration.test.ts`           | passe avec la bande `eFgPct: 0.15` ajoutée au chantier précédent (mesuré 9,88 %)                                                                                                                                                                                                                            |
| `zengm2d/render` : `node --test`                    | 39/39                                                                                                                                                                                                                                                                                                       |
| `zengm2d/integration` : `node --test`               | 8/8                                                                                                                                                                                                                                                                                                         |
| `vitest --project basketball` (pont + play-by-play) | 12/13 — le 13ᵉ est toujours le défaut **préexistant** de lecture du +/- dans l'UI, rejoué sur une autre rencontre (`joueur 3 : pm UI=16 moteur=14`) comme annoncé ; attribution faite à `calibration-talent-rebond.md` §6 par A/B sur le code d'avant                                                       |

## 6. Reste ouvert

Par effet mesuré : `endu` et `drb` à 0,0 % (aucun consommateur côté heuristique) ;
`tp` qui fait monter les points **encaissés** de 14,6 % ; contres qui viennent de
`jmp` (+68 %) avant `hgt` (+32 %) ; dispersion de scoring insensible sauf à `tp` ;
et, nouveau constat de ce chantier, **la rotation est déjà un levier de talent
beaucoup plus fort que n'importe quelle formule** (28,1 min/match à `diq` 95
contre 9,4 à 60).
