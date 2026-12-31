# La defense choisit sa couverture (moteur 1.12.0)

Palier precedent : la memoire de possession (v1.11.0) puis le capteur de profil adverse
(v1.11.1, observation seule). Celui-ci est le premier ou la **defense** prend une
decision : `drop`, `switch` ou `glace` sur l'ecran sur ballon. C'est la marche qui rend
le profil utile — sans choix, `switch` et `ice` restaient a zero possession, et un profil
qui aurait pretendu mesurer un taux de changement mesurait du vide.

## 1. La loi

`defensiveProfile.ts: pickCoverage` + `coverageLegalForGeometry`, appeles dans
`simulation.ts:planPossession` :

```
couverture = prior x exp(tilt d'identite par franchise)   [tirage]
             puis glace -> drop si l'ecran n'est pas lateral
```

- **priors `{ drop: 0.68, switch: 0.20, ice: 0.12 }`** — un **choix de conception, pas
  une mesure** : le moteur ne connaissait qu'une couverture (6 520 possessions observees
  sous drop, switch et ice a zero, `defensive-profile-capteur.md`). Ce qui se mesure,
  c'est le volume reel produit et le points/possession concède par couverture (§3).
- **tilt d'identite ±0,22 de log**, graine `zengm2d:coverage-identity:<tid>` — distincte
  de l'identite offensive, donc une equipe peut glacer et jouer le trois points sans que
  les deux soient lies par construction.
- **legalite geometrique** : `ICE_MIN_OFF_AXIS_M = 2,2 m`. On ne glace pas un pick
  central — un porteur axe sur le panier n'a pas de ligne de fond vers laquelle etre
  renvoye. Cette regle n'est pas un seuil esthetique : c'est la correction d'un defaut
  trouve par test (§4).
- **un seul tirage RNG par possession, consomme meme sans ecran**, pour que la
  consommation reste uniforme et la comparaison avant/apres lisible.

## 2. Les trois geometries (`movement.ts`)

Elles partagent le meme plan d'ecran (point d'etabli, coude du porteur, roll, drop) ;
seul le placement des deux defenseurs change.

- **DROP** (comportement historique, reste le defaut) : le defenseur du porteur coule
  derriere l'ecran, sur la ligne de drive ; le poseur est contenu par le deny de son
  homme. Le porteur garde un instant libre.
- **SWITCH** : echange des hommes **quand l'ecran est pose et vivant** (`hold`/`after`).
  Le grand sort sur le porteur (mismatch exterieur assume — c'est exactement ce qu'un
  profil adverse exploitera en v1.13.0), le petit herite du roll.
- **ICE** : le defenseur du porteur se place **cote axe** (denial du milieu) et renvoie
  le drive vers la ligne de fond ; le grand **serre le roll** (`TAG`) pour remplacer
  l'aide axiale qu'on a refusee.

Rendu : les quatre etats ont leur grade dans la grammaire des roles
(`render/src/avatar.ts` : DROP 0,50 / SWITCH 0,78 / ICE 0,70 / TAG 0,45, sous CONTEST
qui reste le maximum). Sans cela la decision defensive serait invisible a l'oeil, et les
trois voies de rendu ne consomment que cette grammaire.

## 3. Ce que la mesure dit (60 matchs, 3 726 possessions ecrannees)

| couverture | volume         | pts concédés / possession |
| ---------- | -------------- | ------------------------- |
| drop       | 2 692 (72,3 %) | 1,087                     |
| switch     | 891 (23,9 %)   | 1,091                     |
| ice        | 143 (3,8 %)    | 1,175                     |

Lecture honnete : **drop et switch sont indistinguables** (1,087 contre 1,091 ; erreur
type d'une moyenne a 891 observations ≈ 0,037, soit ±3,4 %). Glace parait defavorable
(+8 %) mais a 143 possessions son erreur type est ~0,09 : c'est un ordre de grandeur,
pas un resultat — l'outil affiche d'ailleurs cette reserve au lieu d'un verdict. Et tout
cela a ete mesure **avec un seul type de cinq** (rosters synthetiques a 60) : la
hierarchie entre couvertures depend du talent des hommes impliques, et ne deviendra une
loi que mesuree sur des cinqs differents.

## 4. Deux defauts trouves par les tests, pas par la relecture

1. **Glace au centre = placement sans signification.** Premier essai : le defenseur glacé
   se retrouvait a 1,16 m **du milieu** alors que son homme y etait deja — il etait pousse
   vers l'axe qu'il devait nier. Correction dans la DECISION (regle de legalite), pas dans
   un coefficient de placement.
2. **Le test de switch ne discriminait rien.** J'affirmais « l'homme du poseur est plus
   pres du porteur que du poseur » ; comme l'ecran se pose a 1,7 m du porteur, les deux
   distances etaient comparables et l'assertion tombait. Remplace par un epinglage de
   **cible** (a 1,2 m du porteur, a 1,6 m du poseur, tolerance de jeu de pieds 0,6 m) —
   et les volumes fins sont desormais juges par la **loi au tirage** (20 000 tirages,
   ±0,35 pt) plutot que dans un match de 175 ecrans, ou l'echantillon ne porte pas ces
   bornes.

## 5. Calibration — protocole complet, 200 matchs, deux politiques

La decision defensive consomme un tirage de plus et deplace deux defenseurs : les matchs
divergent, donc `ENGINE_VERSION` passe a **1.12.0** (un rejeu est une re-simulation).

| indicateur     | 1.11.1 (sans choix) | 1.12.0 premier reglage (priors 0,60/0,27/0,13) | 1.12.0 final |
| -------------- | ------------------- | ---------------------------------------------- | ------------ |
| pts            | +8,38 %             | +9,41 %                                        | **+6,21 %**  |
| poss           | +8,72 %             | +9,50 %                                        | +7,48 %      |
| tpa            | −6,29 %             | +6,14 %                                        | +5,03 %      |
| blk            | +2,40 %             | +0,65 %                                        | +0,55 %      |
| stl            | +1,67 %             | +3,30 %                                        | +5,00 %      |
| hors tolerance | **0/17**            | 0/17                                           | **0/17**     |

**Ce qui a ete touche pour tenir** (leviers statistiques, jamais le mouvement) :

1. les priors de couverture ont ete moderés de 0,60/0,27/0,13 a 0,68/0,20/0,12 — le
   premier reglage coutait ~+1 pt sur `pts` et `poss`, deja presses contre le plafond ;
2. `possessionShotAt.mean` 15,4 → 15,7 s (possession legerement plus longue) ;
3. `zonePriors` 0,39/0,34/0,10/0,17 → 0,41/0,33/0,095/0,165 : le lever (2) avait
   rapproche `pts`/`poss` du plafond mais fait glisser `tpa` a −9,6 % sur les graines de
   60 matchs ; retablir la part d'exterieur dans le plan est exactement le levier deja
   utilise quand le jeu de passe s'est ouvert (commentaire `TUNING.zonePriors`).

**Resultat** : 0/17 hors ±10 % aux deux politiques, et — pour la premiere fois de la
serie — aucun indicateur a moins de 2 points du plafond du cote heuristic : le pire est
`poss` +7,48 %, puis `pts` +6,21 %, `tov` +5,28 % et `stl` +5,00 %. Les seuils du contrat neuronal
(`policyCalibration.test.ts`) ont ete **restitues sur les valeurs mesurees** (convention
explicitee dans le fichier : max des mesures 200 matchs et 30 graines du test, +3 pt de
bruit) : `stl` 0,33, `tov` 0,19, `blk` 0,33, `drb` **resserre** 0,18 → 0,14, `fta` 0,15,
`pf` 0,15.

### 5.1 Modele entraine sous 1.12.0

4 indicateurs hors bande (comme sous 1.11.0/1.11.1, mais deplaces) : `stl` −29,9 %,
`tov` −16,8 %, `blk` +20,3 %, `drb` +10,4 %. Lecture : chaque loi defensive nouvelle
remue le panier des stats du modele sans le rapprocher ni l'eloigner franchement — c'est
le motif pour lequel il reste opt-in et non re-entraine a ce palier.

## 6. Ce que ce palier ne fait pas

- **Pas d'adaptation defensive pilote par la memoire** : la couverture est tiree sur
  priors x identite, pas encore sur « ce que cette couverture m'a concède contre CETTE
  attaque ». C'est le palier 1.12.1, et le capteur est deja la pour le supporter
  (`concedeParCouverture`, ancre par couverture mesuree).
- **Pas de consommation offensive du profil** : `matchupBias` et `transitionBias` sont
  calculés et testes, jamais branches sur la selection de plan (v1.13.0), pour que la
  prochaine recalibration n'impute qu'une loi.
- Rien du cote transition, bibliotheque de systemes, ni RL.

## 7. Reproduction

```bash
cd zengm2d/engine
node tools/defensive-profile.mjs --games 60            # volumes et pts concades par couverture
node tools/calibrate.mjs --games 200 --policy heuristic
node tools/calibrate.mjs --games 200 --policy neural
node --test                                            # 144 tests
```
