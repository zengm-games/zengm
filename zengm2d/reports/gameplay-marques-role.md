# Marques de role a l'ecran (2026-09-26)

Suite de `calibration-fatigue.md` §7, point 2 de la liste : le moteur publie deja
ce que fait chaque joueur (`state` dans chaque frame), le rendu ne le lisait pas.
Un poseur d'ecran, une coupe et un defenseur qui talonnent se dessinaient
pareil. Changement purement descendant : aucun levier statistique, aucun `simHash` touche.

## 1. Une seule grammaire, trois consumers

`render/src/avatar.ts` porte la table (`roleVisual`), consommee par le repli
Canvas (`playersLayer.drawPlayers`), le renderer Pixi (`pixiRenderer`) et la demo
Pixi (`engine2d.updateAvatar`) : la grammaire ne peut pas diverger d'une voie a
l'autre.

| role                               | marque                                                              | valeur    |
| ---------------------------------- | ------------------------------------------------------------------- | --------- |
| `CONTEST`                          | anneau de pression                                                  | outline 1 |
| `DENY`                             | —                                                                   | 0,62      |
| `TRAIL`                            | —                                                                   | 0,38      |
| `HELP`                             | —                                                                   | 0,22      |
| `SCREEN`                           | halo plein (disque + liseré)                                        | halo      |
| `CUT`                              | trainee de 3 marques dans le dos du cap                             | trail 1   |
| `SPOT`, `HANDLER`, `IDLE`, inconnu | rien (le porteur a deja son anneau de possession, propre au Canvas) | neutre    |

Decors ajustes apres la premiere capture (voir §3) : la trainee était peinte en
couleur d'equipe, invisible sur le parquet a l'echelle du terrain — elle est
claire (`THEME.text`) et ses marques ont ete agrandies, a la meme geometrie dans
les deux voies.

## 2. Ce que les roles pèsent vraiment

Mesure sur la trajectoire de demonstration (21 760 frames, 217 600 slots
joueur-frame) :

| role    | occupation | duree moyenne d'un passage |
| ------- | ---------- | -------------------------- |
| SPOT    | 35,3 %     | 46,0 frames                |
| HELP    | 22,2 %     | 26,1 frames                |
| DENY    | 14,7 %     | 18,8 frames                |
| CONTEST | 10,0 %     | 34,9 frames                |
| HANDLER | 10,0 %     | 35,1 frames                |
| CUT     | 3,7 %      | **18,4 frames**            |
| TRAIL   | 3,1 %      | 16,7 frames                |
| SCREEN  | 1,0 %      | 13,9 frames                |

Une frame = 0,133 s de temps de jeu : une coupe visible dure environ 2,5 s, un
ecran 1,9 s. Les marques sont donc lisibles dans le temps, pas clignotantes.

Premiere lecture que j'ai corrigee en mesurant : j'avais conclu a un etat `CUT`
ephemere parce que le tick 2600 ne portait qu'une seule frame de coupe. C'etait
un cas particulier (coupe resolue immediatement), pas la regle.

## 3. Verification

| Controle                      | Resultat                                                                                                                                                                                                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `roleVisual` (table)          | test dedie : chaque role a sa marque, les roles deplacement restent neutres, un role inconnu ou absent ne dessine rien                                                                                                                                                                                                  |
| Repli Canvas, rendu reel      | test sur contexte enregistreur : `SCREEN` ajoute un arc de rayon superieur (>1,3x le joueur), `CUT` ajoute exactement 3 arcs **derriere** le joueur et sur son axe (les appuis, eux, sont decales de part et d'autre — premier jet de test qui les confondait), `CONTEST` peint un anneau blanc que `SPOT` ne peint pas |
| Demo Pixi, dans le navigateur | la sonde `probeSprite` renvoie desormais `halo` / `trail` / `outline`. A l'instant capture (tick 169496) : outlines 1 / 0,62 ×3 / 0,22, halo 1 sur le poseur, trail 1 sur le coupeur — les valeurs exactes de la table                                                                                                  |
| Suites                        | render **46/46** (etait 43), engine **116/116**, `tsc --build zengm2d` 0 erreur, `verify-pixi --gpu` nominal conforme a 59,9 fps                                                                                                                                                                                        |

## 4. Le harnais ne voyait jamais la fin de match

`verify-pixi` ne capturait qu'en debut de premier quart-temps (tick ~1 100), la
ou personne n'est fatigue et ou rarement un ecran est pose. J'ai ajoute
`--tick=N`, avec le seek re-emi **juste avant la capture** : place avant la
mesure de fps, il derivait de ~1 500 ticks (26 s de jeu) et la photo ne
correspondait plus a la demande.

Cela a expose un defaut **preexistant** : a n'importe quel tick tardif,
`feetFrozen` tombe a 1-3 et la conclusion passe a « non conforme ». Verifie par
A/B sur l'ancienne trajectoire (1.6.0, fatigue non consommee, sans champ
`stamina`) : meme tick, meme echec — 1 a tick 169496, **3** a tick 160000. Ce
n'est donc ni la fatigue ni les marques de role.

### Mon premier diagnostic etait faux, et la mesure l'a corrige

J'ai d'abord accuse le **declencheur** de la clause : `moved` s'allume sur un seul
echantillon a `speed > 1` alors que l'excursion des appuis se cumule sur toute la
fenetre — un rampeur a une saillance ponctuelle parait donc fige. J'ai corrige le
declencheur (juger uniquement les echantillons en course, en exiger au moins deux)
et **rien n'a change** : toujours 1 a 3 joueurs signales, 9 juges. Le declencheur
n'etait pas le probleme.

Le diagnostic juste est venu du diagnostic que j'ai ajoute a la clause (qui est
signale, et sur quels echantillons) : pid 7, 10, 102, avec `runSamples` = 151 sur
151, `speedMax` jusqu'a 3,34 m/s, mais `strideRange` = 0 et `cycles` = 0. Leurs
poses n'etaient plus recalculees du tout. Ces trois-la sont les **partants devenus
absents** a ce tick : ils etaient sortis du terrain.

### Le vrai defaut : le jeu de sprites fige sur la premiere frame

Les deux voies Pixi construisaient leurs avatars une seule fois (`buildPlayers`
sur `frames[0]` dans la demo, `if (!this.playersBuilt)` dans la vue live ZenGM).
Des la premiere substitution, donc :

- les **sortants restent peints, figes en pleine foulee** (leur derniere pose
  persiste dans la carte des poses) ;
- les **entrants ne sont jamais dessines** — `byPid.get(pid)` est vide pour eux,
  la boucle les saute.

A tick 160000, le parquet affichait 6 des 10 vrais joueurs et 4 fantomes. Le repli
Canvas n'a pas le defaut (il redessine `frame.players` a chaque image), ce qui
explique qu'aucun test ne l'ait vu : la clause rouge ne se declenche qu'apres la
premiere substitution, et le harnais ne capturait jamais que les premieres secondes.

Corrige par `buildAvatar` (un joueur) + `syncAvatars` (aligner le jeu sur la frame
courante : construire a l'arrivee, masquer au depart, purger la pose des sortants),
branches sur les deux voies Pixi. Le type de frame de la demo vient desormais du
moteur (`TrajectoryPlayer`) au lieu d'une copie locale — c'est exactement ainsi que
`stamina` avait failli ne jamais parvenir au rendu.

Mesure apres correction, aux trois ticks qui etaient rouges :

| tick   | avant                           | apres                   |
| ------ | ------------------------------- | ----------------------- |
| 120000 | feetFrozen 2, animatedPlayers 8 | **0**, **10**, juges 10 |
| 160000 | feetFrozen 3, animatedPlayers 6 | **0**, **10**, juges 10 |
| 169496 | feetFrozen 1, animatedPlayers 8 | **0**, **10**, juges 10 |

`animatedPlayers` passe a 10 partout : le harnais ne sonde plus des fantomes, il
sonde les dix joueurs reellement sur le parquet.

### La clause garde sa dent

Le declencheur ameliore est conserve (juger sur les echantillons en course, minimum
deux), mais avec une garde anti-creux dans la porte : `feetJudgedPlayers >= 3`,
sans quoi `feetFrozen === 0` ne voudrait rien dire si personne n'etait juge. La
logique des clauses est sortie dans `render/src/animationAudit.ts`, hors
navigateur, et 9 tests la pincent — dont le cas qui **doit** rester rouge : un
joueur a 4,2 m/s dont l'appui ne parcourt rien est signale. Verification que le
test de substitution pince bien : desactive la synchro des sprites, il echoue
(« expected 2 to be 3 », l'entrant jamais construit) ; restaure, il passe.
