# Calibration après activation de la fatigue (2026-09-26)

Quatrième chantier de la série ouverte par `calibration-talent-rebond.md` §8.
Cible : `endu`, qui mesurait **0,00 % d'effet sur les douze indicateurs** — la
stamina se vidait tick par tick depuis la version 1.0 sans jamais être lue, et ne
remontait jamais. Moteur **1.6.0**.

## 1. Ce que la mesure a décidé avant le code

Deux mesures ont réglé le dessin, et sans elles le changement aurait été faux :

**La vitesse de pointe ne sature pas.** `maxPlayerSpeed` ne borne rien en pratique
: vitesse maximale observée **4,79 m/s** pour un plafond à 6,94 (et 8,00 au sommet
du barème). Ce qui fait la vitesse utile, c'est `aMax · dt · k / (1 − k)` avec le
frottement `k = 0,97` — c'est déjà documenté dans `physics.ts`. **Écrire une
fatigue qui mutilerait `maxPlayerSpeed` n'aurait donc strictement aucun effet.**
La pénalité est appliquée à l'accélération, seule grandeur qui mord.

**La fatigue ne touchera pas la marche, seulement la course.** La vitesse médiane
mesurée est 1,15 m/s, collée au plancher d'approche `ARRIVAL_MIN_SPEED_MPS`
(1,20 m/s) : plus de la moitié des ticks sont du réglage d'appuis, plafonné par
cette valeur et indépendante de `aMax`. Le p90 est à 3,83 m/s, là le frein
d'arrivée vaut `sqrt(2·aMax·dist)` et il suit l'accélération. En coût mesuré, ça
donne, pour une course de 6 m depuis l'arrêt, à stamina 8 contre stamina 100 :

| durée de course | distance parcourue frais | vidé   | perte   |
| --------------- | ------------------------ | ------ | ------- |
| 0,5 s           | 1,31 m                   | 1,10 m | −15,8 % |
| 1,0 s           | 2,81 m                   | 2,10 m | −25,2 % |
| 1,5 s           | 4,61 m                   | 3,36 m | −27,1 % |
| 2,5 s (arrivée) | 6,14 m                   | 5,68 m | −7,4 %  |

C'est le comportement voulu : un joueur vidé perd ses deux premiers appuis, il ne
se déplace pas au pas de course plus lentement.

## 2. Changement

- `physics.fatigueMultiplier(staminaNow)` = `1 − 0,35 × (100 − stamina)/100`,
  appliqué à `aMax` dans `steerPlayer`. Plafond de perte 35 %, jamais négatif.
- `staminaDrain(p)` (inchangé de valeur : `0,055 − 0,0003 × endu`) et, côté banc,
  `staminaRecovery(p) = 0,03 + 0,0002 × endu` par seconde. Le sens importe : la
  récupération **croît** avec l'endurance (un joueur peu enduranti ne doit pas
  récupérer plus vite), alors que le drain décroît.
- `endu` devient donc un rating à trois consommateurs : la pente du drain, la
  vitesse de récupération, et l'exposition à la pénalité.

Arc mesuré après changement (40 matchs par niveau, moyenne de fin de match) :

| `endu` | rang 1 | rang 2 | rang 3 | rang 4 | rang 5 | minimum |
| ------ | ------ | ------ | ------ | ------ | ------ | ------- |
| 20     | **13** | 19     | 23     | 52     | 48     | 0       |
| 50     | 26     | 42     | 40     | 67     | 64     | 11      |
| 90     | **58** | 72     | 57     | 77     | 76     | 42      |

Avant : 14,8 pour le premier rang, quelle que soit l'endurance, et zéro
récupération. Maintenant l'état répond fortement et monotone au rating.

## 3. Sensibilité agrégat : la variable répond, la boite de stats non

`tools/sensitivity.mjs --rating endu --games 60`, étalage 20 → 90 sur les dix
joueurs, en % de la baseline :

```
pts +2,3% | fga +0,6% | tpa +2,6% | fta -0,9% | orb -7,0% | drb +0,8% | ast +3,0%
stl +2,0% | blk -5,6% | tov -3,8% | poss +0,6% | dispersion +6,8%
```

**Aucun de ces écarts ne passe le seuil des 2 EC** sur 60 matchs appariés. La
sonde dédiée aux déplacements (`tools/fatigue-movement.mjs`, distance cumulée par
période sur trajectoire échantillonnée) ne sort pas davantage de gradient : P4 à
endu 20 = +2,2 %, P4 à endu 90 = +2,4 %, c'est-à-dire du bruit dans les deux sens.

Lecture honnête : avec la pénalité à 0,35, une récupération à 2× le drain, et un
rouleau qui finit à 40 de 100, la fatigue coûte cher **sur la séquence qui la
provoque** (−25 % sur une accélération d'une seconde) mais ne déplace aucun total
de match. Le levier est donc branché et visible dans le jeu, pas dans les stats.
C'est un choix réglable, pas une limite du dispositif : la pente est dans
`FATIGUE_ACCEL_PENALTY`, `staminaDrain*` et `staminaRecovery*`.

## 4. Calibration 200 matchs

**`heuristic-v1` (décideur par défaut) : 0/17 hors ±10 %**, pire écart 6,11 %
(`drb`). Dérive maximale induite par le changement : `stl` −2,99 %, `blk` −1,61 %,
`drb` +1,64 %, `tov` −1,35 % — tous les autres sous 1 %. Le niveau de ligue n'est
pas cassé par l'activation de la fatigue.

**`neural-policy-v1` (option) : 4/17 → 2/17.** `fta` sort de la bande en rentrant
(11,9 % → 9,84 %) et `pf` aussi (10,3 % → 8,57 %), grace a ~1,5-1,8 % de
mouvement. Restent hors bande `drb` +12,79 % et `blk` +42,6 %, le fossé connu
entre le jeu appris (ancien mouvement) et le jeu joué. A lire sans se vanter : ce
n'est pas la fidelite du modele qui remonte (il imite toujours un contexte plus
ancien), ce sont deux stats qui frôlaient la bande et que le changement de
mouvement a fait basculer du bon cote. Snapshots
`calibration-heuristic-post-fatigue.json` et `calibration-neural-post-fatigue.json`
(685 ms/match en neural, 0 repli).

## 5. Vérifications

| Contrôle                                                        | Résultat                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `zengm2d/engine` : `node --test`                                | **112/112**, dont 4 nouveaux tests dans `tests/stamina.test.ts` : multiplicateur borné/monotone/hors-intervalle, joueur vidé qui parcourt mesurablement moins de terrain, arc dans un vrai match (gros rouleau < 60, banc > 90, jamais hors [0..100]), et cohérence à graine égale |
| `zengm2d/render` : `node --test`                                | **40/40**, `zengm2d/integration` **8/8**                                                                                                                                                                                                                                           |
| `npx tsc --build zengm2d/tsconfig.json --force`                 | 0 erreur (note : la config du sous-projet n'inclut **pas** `engine/tests`, donc `tsc` ne typecheck pas les tests — c'est `node --test` qui les exécute)                                                                                                                            |
| Suite ZenGM `vitest --project basketball` (pont + play-by-play) | non relancée à cette étape ; le défaut de lecture du +/- est attribué et reproductible voir `calibration-talent-rebond.md` §6 (A/B sur le code d'avant)                                                                                                                            |

Un point de comptabilite signale sans etre explique : `calibration-passe.md`
annonçait la serie render a **39/39**, elle est a **40/40** ici, et `grep` compte
40 declarations de tests dans `render/tests/` sans aucun test conditionnel ni
saute. Les deux series etaient vertes (0 fail) dans les deux cas ; le nombre
annonce avant sous-comptait donc un test, ce n'etait pas un test passe sous
silence. A revérifier a la prochaine serie.

## 6. Amendement du même jour — moteur 1.7.0

La loi de la section 2 etait **lineaire** : perdre 10 points de stamina coutait le
meme prix a un joueur a 95 qui recule a 85 et a un joueur a 35 qui recule a 25.
C'est faux dans les deux sens, et surtout invisible. Remplacée par une loi
convexe (`attributes.FATIGUE_CURVATURE = 2`, partagee par l'acceleration et
l'adresse), reglee pour que la perte a stamina 40 reste celle de l'ancienne loi
(≈ 20 %), sans quoi raider le bas aurait simplement **affaibli** la fatigue :

| stamina                            | 95→85 | 85→75 | 65→55 | 45→35 | 25→15 | 15→5   |
| ---------------------------------- | ----- | ----- | ----- | ----- | ----- | ------ |
| cout d'un cran (ancienne lineaire) | 3,5 % | 3,5 % | 3,5 % | 3,5 % | 3,5 % | 3,5 %  |
| cout d'un cran (convexe 0,55)      | 0,5 % | 1,7 % | 3,9 % | 6,0 % | 8,3 % | 10,5 % |

### Ce que la premiere moitie du changement a revele

Avec la seule acceleration en loi convexe (penalite 0,55, pas de terme d'adresse),
mesure a 60 matchs apparies : une equipe a `endu` 20 marquait **plus** de points
qu'une equipe a `endu` 90 (**+4,8 %, significatif**), a volumes de tirs identiques.
Les bruts donnent le mecanisme : `tpa` 35,6 et `tpPct` 37,0 % contre 34,0 et
32,4 %. Autrement dit **ralentir une attaque sans la rendre moins efficace est un
gain** dans ce moteur, parce que la policy est un maximisateur d'esperance : tout
handicap sur un joueur releve le seuil de qualite des tirs qu'il accepte, et le
deplacement du mix (vers le tir exterieur, qui paie mieux que l'interieur
contesté) rembourse plus que le handicap ne coute.

### Correction

La fatigue cote aussi l'adresse : `shooting.FATIGUE_SHOOT_PENALTY = 0,08` (jusqu'à
8 points de pourcentage de probabilite de reussite a plat, meme courbure), applique
aux tirs champs **et** aux lancers. Et surtout, la decision voit la meme verite que
la resolution : `PolicyPlayerView` transporte `stamina`, et
`shotMakeProbability` / `freeThrowProbability` recoivent `staminaNow` en argument
obligatoire — une policy qui evaluerait un joueur vide comme un joueur frais
reproduirait exactement l'artefact ci-dessus.

Effet a 60 matchs apparies, `endu` 20 → 90 (tous sous 2 EC, donc non significatifs) :

```
pts -3,2% (t=1,5) | fgPct -3,8% | tpPct -7,2% | orb +9,4% | blk +9,8% | tov -1,6%
points encaisses : 110,4 (endu 20) / 109,1 (60) / 108,4 (90)
```

Les directions sont maintenant coherentes — une equipe endurante encaisse moins,
capte plus de rebonds offensifs, contre plus — et le residu « l'eququipe fatiguee
marque un peu plus » n'est plus qu'un bruit non significatif.

### Calibration et verification a 1.7.0

- `heuristic-v1` 200 matchs : **0/17**, pire ecart 6,95 % (`tpPct`). Niveau de
  points descendu a 107,8 (−4 pts vs 1.6.0) : toute la ligue fatigue desormais.
- `neural-policy-v1` 200 matchs : **2/17 → 5/17** (`blk` +40 %, `drb` +16 %,
  `fta` +12 %, `pf` +11 %, `eFgPct` +11 %). Le modele est **structurellement aveugle
  a la fatigue** : sa 12e feature par joueur est la rating statique `endurance`
  (la spec section 12.2 appelle encore cette case `stamina`). Lui donner la
  stamina releve de `feature-schema.v3` et d'un reentrainement, pas d'un correctif.
- `zengm2d/engine` : `node --test` **114/114** (etait 112 a 1.6.0) dont 6 tests stamina (convexite de la
  penalite d'acceleration, convexite de la perte d'adresse, lanceur vide moins
  admissible, coherence a graine egale) ; render 40/40 ; integration 8/8 ;
  `tsc --build zengm2d` 0 erreur.
- Cote ZenGM, deux tests restent rouges : « le +/- de l'UI egale celui du moteur
  sur 40 matchs » (**11 matchs sur 40 en divergence, bandeau admis 5, defaut
  ouvert**) et « un blesse quitte le terrain pour le calcul du +/- ». **Etrangers
  a ce chantier**, montre par A/B : penalites fatigue remises a 0, les deux
  testent echouent de la meme facon ; constantes restaurées a l'octet pres.
  La section 6 de `calibration-talent-rebond.md` documente deja l'attribution.

### Regle a retenir

Dans un moteur ou la policy maximise l'esperance du tir, **un handicap qui ne
touche que la vitesse peut etre un gain net** : il deplace la selection vers les
tirs que le handicap rend « acceptables ». Toute future penalite (blessure,
fautes, contre-attaque) doit mordre sur l'efficacite, ou alors etre mesuree en
mix de tirs et pas seulement en volume.

## 7. La fatigue passe a l'ecran (meme jour)

Jusqu'ici le rendu ne pouvait pas la montrer : `TrajectoryPlayer` ne publiait que
position, vitesse, numero et role, et `render/` ne contenait **aucune** occurrence
de `stamina`. Un joueur a 15 de reserve se dessinait comme un joueur a 95.

- `TrajectoryPlayer` publie `stamina` (arrondie a l'unite, pour ne pas enfler les
  21 760 frames d'un match).
- `render/src/avatar.ts` la traduit en pose, avec **la meme courbe que le moteur**
  (`attributes.fatigueDepletion`, importee) pour que l'oeil et le match racontent
  la meme histoire : appuis plus courts (−30 % d'amplitude a plat) et plus lents
  (−22 % de frequence), monte-du-corps amorti (−55 %), torse tasse vers l'avant
  (+0,3 de `lean`), et respiration accentuee **quand le joueur est plante**
  (amplitude ×7,6 et cadence ×2,8 a plat). Les trois renderers (Canvas, Pixi
  embarque, demo Pixi) heritent du resultat sans qu'une ligne de leur code de
  dessin change : la fatigue module des grandeurs deja consommees.
- `PoseSample.stamina` est **optionnelle** : une trajectoire enregistree avant ce
  champ se dessine fraiche, jamais cassee (test dedie).

Mesure sur le match regenere (graine 777, 117‑99), en pilotant l'animateur hors
ligne sur les frames reelles :

| joueur                 | stamina P1 → P4 | amplitude de foulee | monte-du-corps |
| ---------------------- | --------------- | ------------------- | -------------- |
| 1/103                  | 87 → 19         | **−29,0 %**         | +31 %          |
| 0/10                   | 87 → 20         | **−22,9 %**         | −7,0 %         |
| 0/5                    | 97 → 51         | −12,1 %             | +3,3 %         |
| mediane des 20 joueurs | —               | **−5,0 %**          | —              |

Le `+31 %` n'est pas une contradiction : la moyenne melange le bob de deplacement
(amorti par la fatigue) et la respiration au repos (accentuee), et le joueur le
plus vide passe beaucoup de temps plante. A separer en deux indicateurs si on
veut une lecture unique.

**Pas de bump de version, et c'est verifie** : `simHash` ne couvre que
`events / boxScore / score / overtimes / policy`, pas la trajectoire. Le match
regenere donne `sha256:0fcc3fe9c94bbc6…`, **identique au run precedent**, score
compris. Un bump d'`ENGINE_VERSION` aurait rendu non rejouables les matchs deja
enregistres, pour un champ purement descendant : le cout etait reel, le besoin nul.

Verification : engine **114/114**, render **43/43** (3 tests d'animateur ajoutes :
foulee/monte-du-corps/tassement chez un joueur vide, respiration au repos, frame
sans stamina dessinee fraiche), integration 8/8, `tsc --build zengm2d` 0 erreur,
`verify-pixi --gpu` conforme a 59,9 fps avec `feetFrozen: 0`, `nonFinite: 0`,
`poseNotApplied: 0`. Les 3 erreurs 404 de la console sont preexistantes (sprites
optionnels absents de `demo/sprites/`).

Au passage, le doute de comptage signale dans `calibration-passe.md` et
`calibration-talent-rebond.md` est resolu : la serie render comptait bien 40
declarations, mes 3 tests la portent a 43 ; le « 39/39 » annonce plus tot venait
d'un tronquage de mon cote, aucun test n'a jamais saute.

## 8. Décision laissée ouverte

Montant de la pénalité. Aiguilles disponibles, mesurés ci-dessus : `FATIGUE_ACCEL_PENALTY`
(0,55 depuis 1.7.0), `FATIGUE_SHOOT_PENALTY` (0,08), la récupération
(`staminaRecoveryBase` 0,03 → 0,02 serait le réglage qui rend la fatigue visible
sans toucher à ce que le rendu montre déjà), ou la pente du drain. Chacun se
re-mesure de la même façon : arc de stamina, sensibilité `endu` à 60 matchs,
calibration 200 matchs, et le sweep `endu` qui doit rester sous le seuil de
signification en points. Aucun de ces réglages n'est gratuit : plus la fatigue
compte, plus elle pousse les totaux de match hors de la bande calibrée — à 1.7.0,
`neural` est déjà passé de 2 à 5 stats hors bande parce que le niveau général a
baissé de 4 points.
