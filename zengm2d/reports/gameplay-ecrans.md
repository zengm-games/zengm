# Écran sans ballon dans le moteur (2026-09-25)

Quatrième pièce de la série gameplay 2D : `gameplay-ai.md` (le décideur),
`gameplay-animation.md` (la lecture), `gameplay-mouvement.md` (les coupes), ce
rapport-ci (l'écran). Chiffres de calibration dans `calibration-ecrans.md`.

## 1. Choix de représentation : pas une action discrète

`features.ACTIONS` contient déjà `"SCREEN"`, `"CUT"`, `"SPOT_UP"`, mais le masque
d'actions ne les active jamais (`simulation.ts:958-973` n'ouvre que PASS,
DRIBBLE_TO, HOLD et les tirs) : l'heuristique ne les émet pas, et le modèle
entraîné a été étiqueté dessus. Ajouter une action aurait donc élargi le schéma de
features et invalidé une deuxième fois le contrat du modèle.

L'écran est donc, comme la coupe, une **coordination planifiée dans la couche
mouvement** (`engine/src/policy/movement.ts`) : déterministe, sans RNG, lisible par
les deux politiques. Le masque et le schéma de features sont intacts.

## 2. Le comportement

Une possession peut contenir **un** écran :

| Étape     | Instant (s de possession) | Ce qui se passe                                                                                     |
| --------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| rejoindre | 2,6 → 3,6                 | le poseur (le plus grand non-porteur) traverse vers son point d'écran                               |
| établir   | 3,6                       | il arrive et **s'immobilise** : plus aucune oscillation                                             |
| courir    | 3,95                      | le coureur (le plus vif **à portée**, ≤ 5,5 m) démarre                                              |
| doubler   | 3,95 → 4,95               | première jambe de route vers le **coude**, à 1,6 m de la ligne directe, du côté opposé au défenseur |
| plonger   | → raquette                | deuxième jambe vers le cercle, via la machinery de coupe existante                                  |
| relâcher  | 5,1 (+2,5 de retour)      | le poseur regagne son spot                                                                          |

Garde-fous, tous testés :

- **Un écran ne bouge pas.** Le point d'écran est calculé sur les **spots** de la
  possession, jamais sur la position courante du défenseur — sinon le poseur le
  poursuivrait, ce qui est une faute (écran mobile) et rendrait le comportement
  non reproductible d'une image à l'autre. La position attendue du défenseur vient
  de la même règle que sa cible (entre son homme et son panier).
- **Plan stable.** L'appariement (qui pose, qui court) ne dépend que de données
  stables : s'il dépendait de l'instant, le roster des coupeurs changerait en cours
  de possession. C'est exactement le bug qu'un test a attrapé (`deux coupeurs par
possession au plus, vu 3`).
- **Légalité.** ≥ 0,95 m du défenseur à l'établissement, ≥ 3 m du cercle (pas
  d'écran dans la raquette), ≤ 5,5 m de portée, jamais sur le porteur, possession
  assez longue pour loger la fenêtre entière, et un seul écran.
- **Attributs.** Le poseur est choisi sur `height`, le coureur sur
  `speed + 0,5 × offenseIQ` : le lien attribut → comportement est conservé, un
  pivot pose, un garde court.

## 3. Ce que l'écran change réellement en jeu

Le défenseur du coureur est **physiquement** gêné : `separateBodies`
(`physics.MIN_BODY_DISTANCE = 0,6 m`) ne peut pas le traverser, il doit contourner
le corps immobile. Il arrive en retard, la contestation baisse, le tir est meilleur.
Aucune règle ne dit « l'écran a réussi » : c'est une conséquence géométrique, ce
qui est la seule manière honnête de le faire dans un moteur déterministe.

Dans le rejeu de la démo (21 820 frames × 10 joueurs) : `SCREEN` 0,93 % des images,
`CUT` 3,30 %, `TRAIL` 2,72 %, `HELP` 24,87 %. Moins de 1 % peut sembler faible :
c'est un corps immobile pendant ~1,5 s sur des possessions de ~14 s, et beaucoup de
possessions sont trop courtes ou n'ont pas de paire à portée — le reste est
constitué de contre-attaques et de ballons morts.

## 4. Réutilisation immédiate pour le tableau tactique

Les écrans **dessinés** par l'utilisateur arrivent dans la vue de politique
(`view.tactic.screens`, segment `from → to`) mais **rien ne les lit** — seul
`tactic.passes` est consommé (`heuristic.ts:113`), et les zones via
`inAttackZone`. C'est l'item « parsés, non appliqués » de DELIVERABLES. La
machinerie étant écrite (établissement, tenue, coude, relâchement, tests), le
branchement consistent à préférer un segment dessiné à l'appariement automatique
se joue en une vingtaine de lignes.

## 5. Défaut adjacent trouvé, mesuré, NON corrigé ici

En faisant tourner la suite de l'app, `zengm2dPlayByPlay.basketball.test.ts`
(« le box score live correspond exactement au box score du moteur 2D ») est passé
au rouge sur le +/- d'un joueur (UI 26, moteur 24). Investigation :

- le `plusMinus` du **moteur** est cohérent avec le cinq réellement sur le terrain
  (vérifié en rejouant des matchs avec `recordTrajectory: "full"`, qui ne contient
  que les joueurs en jeu) ;
- la règle de reconstruction de l'app (drapeau `inGame` allumé par les titulaires,
  éteint par les événements `SUBSTITUTION`, +/- crédité à cet ensemble) diverge du
  moteur sur **10 matchs sur 40**;
- et **10/40 également avec les écrans désactivés** : le défaut est **antérieur et
  étranger** à ce chantier. Les écrans ont seulement déplacé la graine du test sur
  un match où il se manifeste.

Caractère du défaut : ±2 points sur le +/- individuel de deux joueurs, jamais sur
les totaux d'équipe ni sur aucune autre stat (38 des 39 tests de la vue live
passent, toutes les colonnes de stats collent au pixel près). Cause probable :
l'ordre des événements **à même tick** — le moteur crédite les points aux étapes
5-6 de la boucle, puis substitue à l'étape 8, alors qu'une frame de trajectoire est
enregistrée à l'étape 9, donc après. La reconstruction depuis le flux peut alors
saisir le cinq d'après pour un panier des étapes d'avant.

C'est un chantier à part (il touche la sémantique temporelle du moteur et son flux
d'événements, donc sa calibration), pas une constante à tordre. **Laissé ouvert
exprès, avec le reproduit ci-dessus.**
