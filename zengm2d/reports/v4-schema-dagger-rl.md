# policy-v4 : schema v3, DAgger, RL dense (2026-09-26)

Suite de `calibration-mouvement.md` : l'objectif etait de lever le plafond
structurel de la politique neuronale et de lui donner un chemin pour DEPASSER
l'heuristique, pas seulement l'imiter.

## 1. Plafonds structurels leves (moteur, schema v3)

| Changer               | Avant                                                                                                                                                            | Apres                                                                                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Destinataire de passe | `PASS` global, destinataire choisi par une regle fixe hors modele (« plus proche du panier ») — le reseau ne pouvait jamais surpasser l'heuristique sur la passe | `PASS_TO_0..3` (13 actions) : le slot designe le coequipier dans `passTargets` (pid croissant, porteur exclu), indexage partage par le masque (`simulation.computeActionMask`), l'heuristique, le neuronal et l'export dataset |
| Fatigue               | seule l'`endurance` statique entrait dans le vecteur                                                                                                             | 13e feature joueur : `stamina` courante [0..1] (144 = 10x13 + 14)                                                                                                                                                              |
| Banc d'essai          | une seule politique par match                                                                                                                                    | `MatchOptions.policyHome/policyAway` : head-to-head reel, adversaire gelee pour l'entrainement                                                                                                                                 |

`FEATURE_SCHEMA` = `zengm2d.feature-schema.v3`. La garde de `selection.ts`
rejette les poids v2/v3 au chargement (comportement voulu, teste) ; le repli
heuristique reste le filet de securite. Version moteur **1.9.0** : le journal
change (l'evenement SHOT porte enfin `shooterRatingFor(shotType)` au lieu de
`midShooting` pour tous les tirs), le deroulement heuristique est identique
(les tests de determinisme et le test +/- app sur 40 matchs passent sans
retouche).

L'heuristique emet desormais `PASS_TO_<slot>` avec le meme destinataire
qu'avant : memes decisions, memes evenements, meme `simHash` — verifie par les
20 matchs rejoues de `determinism.test.ts`.

## 2. Bug de recompense trouve et corrige (datasets v1..v3 affectes)

`possessionSegments` (CLI generate-dataset) fermait une possession au TICK du
prochain INBOUND avec rupture `tick >= end` : le panier marque au tick de
remise en jeu etait exclu -> la possession qui marquait valait 0, et ~90 % des
echantillons portaient une valeur nulle. Mesure apres correction sur 1 match :
moyenne 1,048 point/possession (43 % de decisions en possession marquante),
contre 0,154 avant. C'est ce qui expliquait le MAE de T2 au niveau de sa
baseline (1,067 vs 1,086 en v3 : etiquettes vides). MAE T2 v4 recalibree
honnetement : 1,157 vs baseline 1,162 — la valeur de possession est mal
predite par un seul etat, l'avantage RL doit s'en accommoder (variance).

## 3. DAgger — pipeline et premier round

`ml/train/dagger.py` : le modele courant conduit les matchs (rollout neural),
l'heuristique etiquete les etats VISITES (canal rng clone pre-decision pour
que l'etiquette voie le meme flux qu'un appel unique), aggregation sans fuite
par cle composee (round, match, variante), re-entrainement, evaluation
head-to-head, garde-feu (un round qui recule de > 5 points de win rate n'est
pas installe).

Round 1 mesure (20 matchs supplements, dataset aggrege 43,4k echantillons) :
win rate 5/24 = **20,8 % vs heuristique** (marge -8,1). En dessous de la
parite : l'espace a 13 classes est plus difficile a imiter (le reseau choisit
aussi LE destinataire, exactitude T1 0,628 vs baseline 0,252 — non comparable
au 0,789 de v3 qui ne choisissait jamais le destinataire). Les rounds 2+
continuent d'augmenter le dataset ; la courbe est a suivre avec
`--rounds 3 --games-per-round 30`.

## 4. RL dense — recompense possessionnelle + critic

`ml/train/reinforce_selfplay.py` reecrit (acteur-critique PPO-clip, numpy) :

- recompense par possession (`possessionPoints` du cote decidant, corrige §2) +
  part de la marge terminale sur la derniere decision (`--margin-weight`) ;
- critic = tete de valeur (warm-start depuis `value-weights.json` de
  l'imitation), avantage standardise par episode ;
- correction de signe du gradient (le socle REINFORCE initial poussait les
  probabilites a l'ENVERSE de l'avantage) + tests unitaires
  (`ml/tests/test_rl.py`, dont le test de direction) ;
- politique par camp : apprenant ne vs heuristique gelee, graines miroir ;
- evaluation miroir periodique (win rate + marge), checkpoints versionnes.

Run de 12 episodes (4 matchs x miroir chacun, ~38k decisions/episode) :
meanPossessionPoints 0,96 Stable ; win rate evaluation 0,50 (ep. 6) puis 0,45
(ep. 12), marge -2,75 -> **-2,05** ; KL approchee ~1e-3 (steps prudents).
Run long de 312 episodes termine depuis : voir §6b pour l'evaluation finale
hors-seeds et le verdict.

## 5. Evaluation reelle (evaluate_policies v2)

L'ancienne evaluation simulait la meme graine avec chaque politique decidant
POUR LES DEUX EQUIPES puis comparait les scores « a domicile » : c'etait une
comparaison d'efficacite, pas un affrontement. v2 : politique par camp, chaque
graine jouee en miroir, win rate + marge + replis. `fallbacks: 0` sur tous les
matchs evalues (le repli se voit, il n'a pas ete utilise).

## 6. Calibration mesuree (60 matchs, graines 4242, moteur 1.9.0)

| politique                    | stats hors tolerance (17)                           | note                                                                                                              |
| ---------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| heuristic-v1                 | **0/17**                                            | inchangee en v3 (contrat conserve)                                                                                |
| neural policy-v4 (imitation) | 9/17 dont pf +14,5 %, tsPct +10,1 %, eFgPct +12,1 % | tache 13 classes plus dure = erreur d'imitation plus visible ; `heuristic` reste le defaut, `neural` reste opt-in |

A faire avant toute promotion du neuronal : re-mesurer sur 200 matchs et
resserrer les bornes de `engine/tests/policyCalibration.test.ts` sur les
valeurs constatees du modele retenu (la pratique documentee).

## 6b. Evaluation finale hors-seeds (2026-09-26, run long de 312 episodes)

Run long RL complete (312 episodes, ~40 jours de matchs simules). Courbe
d'evaluation miroir (32 confrontations par point) : oscillation 0,28-0,53 sans
tendance monotone nette ; le maximum (0,5312 a l'episode 300) est du bruit de
selection (sigma ~0,09 a n=32) — d'ou la mesure finale hors-seeds (graines
60000/61000, jamais vues a l'entrainement), 200 confrontations miroir chacune :

| confrontation                                       | win rate   | marge moyenne | replis |
| --------------------------------------------------- | ---------- | ------------- | ------ |
| RL episode 300 vs heuristic-v1                      | **38,5 %** | -4,84         | 0      |
| imitation policy-v4 vs heuristic-v1                 | **37,0 %** | -5,36         | 0      |
| RL episode 300 vs imitation policy-v4 (duel direct) | 46,0 %     | -0,99         | 0      |

**Verdict honnete** : apres 312 episodes, le RL dense tourne au niveau de son
point de depart (imitation) — legerement meilleur en marge (+0,5 pt),
statistiquement indistinguable en duel direct (ecart 4 % < sigma 3,5 % * 2).
**Le modele ne depasse PAS l'heuristique** ; `policy-v4` (imitation) reste le
modèle embarque et `heuristic` reste le defaut — aucune installation faite.

Ce qui est acquis, et durable : les plafonds structurels (destinataire de
passe, fatigue), la recompense possessionnelle corrigee, le gradient signe,
l'evaluation reelle en miroir, et un pipeline qui se mesure lui-meme — la
question n'est plus « comment instrumenter » mais « quel budget/reglages ».
Pistes documentees pour aller au-dela : lr schedule avec plus de matchs par
episode (le KL ~1e-3/episode est tres prudent), critic conditionne par action
(la regression ridge du reference_trainer reste la reference), ligue
d'adversaires passes, et **la tension a traiter franchement** : les portes de
calibration exigent les stats de la LIGUE DE REFERENCE dont l'heuristique est
le centre — un modele significativement plus fort en offense deplacera ces
stats hors des bandes. La promotion devra trancher si les bandes doivent etre
re-centrees sur le nouveau niveau de jeu ou servir de contrainte dure.

## 6c. Integration jouable des deux modeles (2026-09-26)

Le reglage `zengm2dPolicy` expose desormais TROIS choix (Settings > General,
basket) : `heuristic` (defaut), `neural` (policy-v4, imitation) et
`neural-rl` (policy-rl-v4, renforcement dense — 38,5 % mesure contre
l'heuristique, non promu mais jouable). Chaque modele a son chunk de poids
paresseux dedie (`weights.ts`), la garde de schema s'applique aux deux, et
`policyId = neural-rl-v1` est consigne dans le descripteur de rejeu : la
visionneuse 2D rejoue exactement le modele qui a simule le match
(`Zengm2dPolicySelection` etendu, `createPolicy` couvre les trois selections).
Tests : moteur 120/120 (dont le test d'identite/determinisme neural-rl), app
vitest zengm2d 19/19, tsc racine 0 erreur, eslint vert.

## 7. Preuves & etat

- moteur `node --test` : **119/119** (3 nouveaux tests PASS_TO slots/repli ;
  determinisme inchange) ;
- render `node --test` : 55/55 ; pipeline python : test_pipeline + test_rl OK ;
- app vitest zengm2d : 20/20 (pont, play-by-play, visionneuse, +/- 40 matchs) ;
- `tsc --build` racine : 0 erreur (tsconfig zengm2d : poids policy-v4 declares) ;
- couts mesures : generation ~0,5 s/match + features ; entrainement TF 40
  epochs sur 43k x 144 : ~1 min (M-series) ; rollout RL 4 matchs miroir ~
  38k decisions : ~2 min par episode.
- modeles produits : `ml/models/policy-v4` (embarque), `policy-v4-dag1`, et
  `policy-rl-v4` (weights.json + checkpoints/ + rl-metrics.json).

```


## 8. Corrections de rendu apres analyse navigateur (2026-09-26)

Analyse visuelle de la demo (Pixi + repli Canvas, trajectoires regenerees sous
moteur 1.9.0, appariement meme graine/equipes entre politiques). Trois
defauts corriges :

1. **Recouvrement du terrain par le scoreboard** : un joueur longeant le haut
   de la raquette passait sous le panneau HUD. `courtTransform` gagne un
   `topPad` (`HUD_BAND` = 126 px, engine2d.ts) reserve au scoreboard — applique
   a la demo ET au renderer broadcast de l'app (`pixiRenderer.ts`, la hauteur du
   canvas devient ratio + bande). Verifie : plus aucun joueur masque a Q4 4:41
   (le cas constate), 60 fps conserves.
2. **Trajectoire figee sans garde** : la demo servait un enregistrement du
   moteur 1.8.0 pour un moteur 1.9.0. Double garde : `tools/build-pixi.mjs`
   regenere toute trajectoire dont le `*.meta.json` declare une autre version
   (preuve involontaire : un meta falsifie en 1.8.0 a ete detecte et regenere
   au build), et la page affiche un avertissement persistant si le meta
   embarque diverge du moteur courant. Metas par trajectoire : engineVersion,
   policyId, seedBase, decimation.
3. **Pas de selecteur de politique** : la demo expose desormais un selecteur
   « IA » — Regles / Modele entraine (policy-v4) / RL (policy-rl-v4) — qui
   recharge la trajectoire correspondante (`RecordedSource.setFrames`), avec
   status affichant la politique et la version du moteur d'enregistrement.
   Les trois trajectoires sont apparies (meme graine 424242, memes equipes) :
   la comparaison visuelle est a variables egales.

Tests : render 55/55, moteur 120/120, vitest Match2D 6/6, `tsc --build` 0
erreur. Au passage : chemin d'import du moteur corrige dans la demo
(`../../../engine/src/simulation.ts` — le graphe ne se resoluvait pas dans le
paquet build), couvert desormais par un test de resolution manuel documente
(les modules transformes passent `node --check`).


## 9. Le fix defensif et la chute filet (moteur 1.10.0, 2026-09-26)

Analyse visuelle de la demo par l'utilisateur : « aucune defense » et « le ballon
tombe a cote du panier ». Verdict de la mesure : les deux etaient VRAIS, et bien
plus profonds qu'un probleme de rendu.

### 9.1 La defense jouait a l'envers (95 % du mauvais cote)

`policy/movement.ts` positionnait chaque defenseur « entre son homme et
`view.ownHoop` » — or `ownHoop` est le panier que l'ATTAQUE defend, a l'autre
bout du terrain. Le defenseur se plaçait donc systematiquement du mauvais cote
de son homme, tourné vers son propre camp : c'est exactement ce que l'oeil
voyait (« les verts marquent dans leur camp »). Mesure sur l'axe
homme -> panier attaque (possession installee, shot clock < 17 s) :

| trajectoire | cote panier attaque | cote oppose | mediane |
|---|---|---|---|
| moteur 1.8.0 (commitee) | **5,1 %** | 94,9 % | -1,06 m |
| moteur 1.10.0 (corrige, `view.hoop`) | **85,5 %** | 14,5 % | +1,19 m |

(Premiere metrique fausse ecartee en route : « % dans la moitie attaquee »
donnait ~50 % partout — les equipes changent de cote a la mi-temps
(`attackHoopIndex`), la moitie des frames etaient mesurees a l'envers.)

Corrige partout ou `ownHoop` servait de cible defensive : deny/contest/trail,
point d'aide, repli sans homme, ET la position attendue du defenseur qui sert
a poser les ecrans (`screenPlan`) — les ecrans restaient coherents avec la
regle deny, desormais du bon cote.

### 9.2 Le ballon ne franchissait jamais l'arceau

Sur un panier marque, `resolveShot` appliquait les points puis appelait
`changePossession()` : le ballon teleportait chez l'engageur adverse a
l'arrivee du vol. Le spectateur voyait l'arc s'arreter au plan de l'arceau
(la projection pseudo-3D le dessine ~2,6 m au-dessus du cercle) puis le
ballon reapparaitre 25 m plus loin : « il tombe a cote ». Les manques etaient
sains (vol vers rim-out ± 25 cm, rebond resolu pres de l'arceau) ; la donnee
des tirs reussis visait exactement le centre de l'arceau.

Correctif : phase de **chute filet** (mode `drop`, `TUNING.madeDropTicks` =
33 ticks) — le ballon continue sa physique depuis l'arceau, traverse le plan
du filet, rebondit sous le panier, l'horloge etant arretee comme toute balle
morte ; la remise en jeu adverse n'intervient qu'ensuite. Le buzzer-beater
garde sa chute (fin de periere attend la fin du drop).

### 9.3 Recalibration (le protocole a joue son role)

Defense goal-side = pressions et contestations REELLES : la premiere mesure
donnait stl +69 %, tov +41 %, blk +17 %, ast -16 %, pts -10 % (les defenseurs
sont enfin dans les lignes de passe). Leviers recales par A/B sur graines
fixes : `passPressureCost` 0,06 -> 0,018, `passFailSkill` 1 -> 0,7 (ratio
d'echec par passe ~2,6x preserve), `stealCreditRate` 0,47 -> 0,39, base des
contres x0,85, `CONTEST_WEIGHT` x0,7.

**Resultat : 17/17 stats dans ±10 %, pire ecart 8,5 % (ast), 0 echec sur
200 matchs** — le contrat heuristic 0/17 est preserve.

### 9.4 Consequences sur le modele entraine

`policy-v4` reentraine sur basket-v5 (25 matchs, moteur 1.10.0) :
calibration 4/17 hors tolerance (blk +29,6 %, fta +14,9 %, pf +13,6 %,
drb +11,2 %) — bornes du contrat `policyCalibration.test.ts` resserrees sur
ces valeurs mesurees. Et le fait saillant : **51 % de win rate en miroir
contre l'heuristique (102/200, marge +1,25)** — contre 37 % sous l'ancien
moteur. L'imitation beneficie des contestations reelles ; la parite est
atteinte. Le neuronal reste opt-in (derive de calibration), l'heuristique
reste le defaut.

### 9.5 Verifications

moteur `node --test` : **120/120** (movement 16/16 dont 3 assertions
defensives re-ecrites vers la geometrie corrigee, fixture ecran recalee,
pin de la loi de passe mis a jour) ; realism 60 matchs OK ; calibrate 200
matchs 0 echec ; app vitest zengm2d 19/19 ; tsc racine 0 erreur ; trajectoires
demo regenerees automatiquement par la garde de version du build (metas
1.10.0), verifiees visuellement : ballon capture en chute filet sous l'arceau,
defense goal-side en possession installee.
```
