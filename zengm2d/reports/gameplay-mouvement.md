# Gameplay 2D : coupes sans ballon et jeu de pieds défensif (2026-09-25)

Séance de suite de `reports/gameplay-animation.md` (l'animation, couche rendu) et de
`reports/gameplay-ai.md` (le décideur). Cette fois le comportement demandé —
« des mouvements réalistes » — ne pouvait **pas** être obtenu dans le rendu : une
coupe, un talonnage défensif ou une aide côté faible sont des _positions_, donc des
décisions du moteur. C'est la limite n° 2 du rapport précédent, la coûteuse.

## 1. Ce qui a été fait dans `engine/src/policy/movement.ts`

Avant : chaque attaquant rejoignait son spot de spacing et y oscillait (sinusoïde
déterministe), chaque défenseur se plaçait entre son homme et son panier. D'où un
mouvement lisible mais faux : personne ne va jamais au panier sans ballon.

Maintenant, en plus, et toujours **sans aucun appel au RNG** :

| Comportement                  | Règle encodée                                                                                                                                                             | Garde-fou                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Coupe au panier** (`CUT`)   | un non-porteur, à une fenêtre déterministe de la possession, quitte son spot vers un point de raquette côté faible, marque un arrêt (il présente une cible), puis revient | 2 coupeurs par possession au plus ; aucune coupe si déjà 2 corps dans un rayon de 2,6 m du cercle ; aucune coupe quand le plan de tir est à moins de 1,5 s ; le porteur ne se coupe jamais |
| **Talonnage** (`TRAIL`)       | le défenseur de celui qui coupe se place entre son homme et **le cercle**, à une profondeur qui dépend de son `defenseIQ` (un bon défenseur reste au contact)             | —                                                                                                                                                                                          |
| **Aide côté faible** (`HELP`) | le défenseur dont l'homme est à plus de 4,5 m du ballon rentre vers la raquette au lieu de coller la ligne de fond                                                        | déplacement **plafonné à 2,6 m** : un aide, pas un replacement à mi-terrain (le premier réglage, non plafonné, envoyait le défenseur à 11 m de son homme)                                  |
| **Jeu de pieds**              | les défenseurs gardent une oscillation (plus forte hors pression du porteur) : personne ne se fige                                                                        | amplitude héritée de `jitter`, inchangée pour l'attaque                                                                                                                                    |

Le choix des coupeurs utilise les attributs (`speed`, `offenseIQ`) : ce sont les
joueurs vifs et intelligents offensivement qui prennent l'initiative, donc le lien
attribut → déplacement est conservé et un roster de meneurs athlétiques se coupe
plus qu'une équipe de grandeurs statiques.

L'ensemble reste une fonction pure de la géométrie et de l'avancement de la
possession : `tests/movement.test.ts` échoue si le moindre `rng.channel(...)` ou le
moindre `Math.random()` est appelé pendant `computeMoveIntents`.

## 2. Le coût, et pourquoi il est structurel

Changer les positions change les distances, donc les décisions, donc la **consommation
du RNG** : tout le match diverge à partir de la première coupe. C'est ce qui avait déjà
fait sauter la calibration lors de la tentative précédente (8 stats hors tolérance,
`reports/live-view-fix.md` §5). La différence cette fois : la dérive a été **mesurée
avant d'être corrigée**, et corrigée sur les leviers statistiques, pas sur le
mouvement. Détail complet des chiffres et du tâtonnement dans
`reports/calibration-mouvement.md` :

- après le seul changement de mouvement : 4 stats hors ±10 % (`orb` +13 %, `tov` -13 %,
  `stl` -15 %, `blk` -17 %) ;
- après re-calibration de 4 constantes (`turnoverPerDecision`, `stealCreditRate`,
  `offensiveReboundBase`, base de `blockProbability`) : **0/17, pire écart 5,5 %** sur
  200 matchs — un meilleur score qu'avant la séance.

Version du moteur portée à **1.1.0** : un rejeu est une re-simulation, donc un match
enregistré sous 1.0.0 ne peut plus se rejouer fidèlement ; `checkReplayable` le dit
maintenant au lieu de laisser diverger.

## 3. Ce que ça change à l'écran

`render/pixi/demo/trajectory.json` régénéré avec le moteur 1.1.0 (21 805 frames,
10 joueurs) : 2,83 % des images en `CUT`, 2,95 % en `TRAIL`, 25,5 % en `HELP` —
0 % auparavant. L'animation de la séance précédente (cap, foulée, dribble) trouvait
déjà `state` dans la trajectoire : les nouveaux états sont donc visibles sans
touchement au rendu, et la vérification navigateur repasse **conforme à 59,9 fps**
sur la nouvelle trajectoire.

## 4. Ce qui reste de cette limite

- **Pas d'écrans.** Un écran est un attaquant qui se place sur la trajectoire
  d'un défenseur puis relâche — cela suppose que le moteur sache qu'un écran est
  « en train » (durée, légalité, contact). C'est un état de possession
  supplémentaire dans `simulation.ts`, pas une cible de plus dans `movement.ts`.
- **Pas de drives courbes.** Le porteur va vers la zone de tir planifiée en ligne
  utile ; l'`urgency` de fin de shot clock accélère le porteur mais ne courbe pas sa
  trajectoire.
- **`neural-policy-v1` est périmé** : ses étiquettes imitent l'ancien mouvement
  (`blk` +38 % mesuré). Un reentrainement sur un dataset régénéré est requis avant
  toute nouvelle tentative d'en faire le défaut.
- **Le repli Canvas est animé depuis** (`reports/gameplay-canvas-repli.md`) : la pose
  est partagée, les deux voies montrent les mêmes avatars.
