# Direct 2D : tempo constant en temps de jeu + animations de tir / lancer franc — moteur 1.27.0

Date : 2026-12-31. Suite des axes releves sur la vue live (sauts de temps et
accelerations « pour rattraper », animations de layup / lancer franc / jumper /
dribble).

## 1. Diagnostic rappele (mesure avant)

- Le play-by-play texte avancait a cadence murale **fixe** (1 116 ms par arret a
  la vitesse 7) alors que le temps de jeu couvert par un arret va de **0,5 s a
  22,4 s** (p25 0,5 s, mediane 1 s, p75 7-8 s ; 143 trous > 10 s par match).
- `PlaybackClock` absorbait l'ecart en modulant sa vitesse entre **0,45x et
  1,6x** : 16-17 % des images au rattrapage max, 26-29 % au ralenti, 41-43 % des
  images a plus de 4x le temps de jeu ; le curseur etait en avance sur le play 58-60 %
  du temps (jusqu'a +8 s), en retard 35 % (jusqu'a -11 s). D'ou les sprints et
  ralentissements des joueurs et les deux horloges qui se contredisent.
- Au-dela de 20 s d'ecart, `setTargetTick` faisait un `seek` teleporte (0-2 par
  match) ; un temps-mort ou un changement de tactiques declenchait une
  reconstruction complete du match (`resyncKey`) et un rejeu depuis le tick 0
  (gel 0,4-1 s + rembobinage visuel), car le tick de la commande venait du
  dernier play texte alors que la 2D etait en avance.
- Animations : le ballon de tir partait de z = 1,05 (hauteur du ballon porte)
  alors que la vitesse etait resolue pour `RELEASE_Z = 0,32` -> arc sureleve de
  0,73 m, arrivee a z 0,76-0,87 puis saut a 0,18/0,25 ; les LF n'avaient ni vol
  ni geste (ballon fige a z 1,2, resultat applique d'un coup) ; le dribble
  synthetique montait a 1,06 m a 2,5 Hz (`|sin|`) sans lien avec la course ; les
  relocalisations du ballon faisaient un arc jusqu'a 2,2 m de haut.

## 2. Correctifs

### 2.1 Tempo constant (rendu / UI, aucune recalibration)

| Element                                        | Changement                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/ui/util/liveGamePace.ts`                  | `scheduleSpan`, `paceFromSpan`, `nextPlayTick`, `playDelayMs` : le rythme est deduit du calendrier (`spanTicks / (gaps x duree d'un arret)`), chaque play est planifie quand le curseur atteint son tick. `PaceEstimator` n'est plus utilise par le direct.                                                                             |
| `src/ui/views/LiveGame/index.tsx`              | Horloge = rythme constant du calendrier (accumule par segment V2) ; plus de minuteur mural fixe. `handleTimeout` envoie le **tick du curseur 2D** (pas le dernier play texte). Pause/reprise, vitesse, temps-mort, quarts : tout repasse par `scheduleNextPlay` (temps de jeu restant).                                                 |
| `zengm2d/render/src/clock.ts`                  | En lecture synchronisee, le curseur avance au rythme `pace` et **ne ralentit plus** quand il est en avance sur le dernier play (c'est normal entre deux arrets). Seul un retard (hoquet) est rattrape, borne a 1,6x, zone morte 0,25 s de jeu. `seek` sur rembobinage (tick qui recule), saut > 20 s ou cible loin derriere le curseur. |
| `zengm2d/render/src/playback.ts`               | `advanceTo` ne materialise plus les frames sautees (seul le dernier tampon de 60 sert) : une reprise ou un seek ne cree plus des milliers de frames.                                                                                                                                                                                    |
| `src/ui/views/LiveGame/Match2D.basketball.tsx` | Accesseur `tickAccessorRef` vers le curseur du renderer ; `seekTick` a la reprise d'une sauvegarde.                                                                                                                                                                                                                                     |

### 2.2 Resync coaching sans gel (rendu / UI)

- `LivePlayback` prend un snapshot moteur toutes les 5 s de jeu (24 conserves =
  2 min). `resyncCoaching(timeline, commandTick)` restaure le dernier snapshot
  <= tick de la commande, rejoue la timeline complete jusqu'au curseur courant
  (etat identique au rejeu complet, teste) : ~15 ms au pire, **sans** detruire le
  renderer ni rembobiner l'image.
- `MatchSimulation.setCoachingQueue(commands)` (additif, aucune decision ni RNG
  touche) remplace la file de coaching apres restauration.
- `Match2D.syncCoaching` utilise ce chemin ; la reconstruction complete
  (`resyncKey`) ne reste qu'en repli si aucun snapshot n'est disponible.
- `handleTimeout` envoie le tick du curseur 2D (pas le dernier play texte) : le
  temps-mort s'applique la ou le spectateur voit le match et la timeline
  re-simulee ne rembobine plus l'image.
- **Bug corrige au passage (trouve en validant le temps-mort en Q1)** :
  `liveSession.resimulateCurrentSegment` traduisait le 1er segment sans `init`
  (le snapshot du traducteur pris avant la traduction initiale est vide) ->
  aucun event `stat` dans le delta, index `consumedPlays` decale et flux de
  plays fige apres le temps-mort. Le 1er segment est maintenant retraduit avec
  `init: baseEventIndex === 0` (test de regression
  `zengm2dPlayByPlay.basketball.test.ts`).
- Horloge du bandeau live : quand la 2D tourne, elle lit le chrono du curseur
  (`liveFrame.gameClock`) au lieu du dernier play texte, qui restait fige entre
  deux plays ; au moment ou un play s'affiche, les deux coincident.

### 2.3 Trajectoire du ballon et telemetrie (moteur 1.27.0)

Changements de **trajectoire visuelle uniquement** : aucune decision ne lit la
hauteur du ballon hors `ballMode === "held"` (inchangee), le RNG n'est pas
touche. Preuve : `simHash` identique a la 1.26.0 sur les graines 7, 21 et 99
(memes evenements, meme box score).

| Element                                                        | Changement                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `executeShot`                                                  | Le ballon part a `RELEASE_Z` (0,32) : l'arc n'est plus sureleve de 0,73 m, arrive au cerceau peint (z = 0) et ne retombe plus d'un coup.                                                                                                                                     |
| `executePass`                                                  | Arc resolu de 1,05 a 1,10 (hauteurs reelles du ballon porte et d'arrivee) ; plus de saut de 0,45 m a la reception.                                                                                                                                                           |
| `setupFreeThrows` / `updateFreeThrows` / `updateFreeThrowBall` | Le ballon monte dans la main du tireur (z 1,45), decrit un arc balistique jusqu'au cerceau (`FT_FLIGHT_TICKS = 24`, arrivee au tick du lancer, meme tick et meme RNG qu'avant) ; entre deux tentatives il revient du cerceau vers la main. Resultat et evenements inchanges. |
| `currentFrame`                                                 | `action: "FREE_THROW"` pour le tireur (`actionProgress` 0 -> 1 sur le vol), `shotType` pendant `SHOOT`, saut du tireur ramene au lacher (fin a 45 % du vol au lieu de tout le vol). Types dans `types.ts` (schema additif hors `simHash`).                                   |

### 2.4 Rendu (animations)

| Element           | Changement                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `avatar.ts`       | Dribble : rebond bas 0,05 -> 0,78 m, parabole (contact net), cadence liee a la course (1,05 Hz a l'arret, ~2 Hz en sprint), ballon a cote du jeton (0,62 m) ; geste `freeThrow`.                             |
| `pixiRenderer.ts` | Relocalisation du ballon : fondu sortie/entree (110/140 ms) au lieu d'un arc au-dessus du terrain ; le passage main <-> dribble (reception, lacher) est raccorde par un lissage court au lieu d'un saut sec. |
| `engine2d.ts`     | Saut : le jeton monte (au lieu de grossir de 12 %) ; mise a l'echelle reduite a 7 %.                                                                                                                         |

## 3. Preuves

### `node zengm2d/tools/clock-probe.mjs` (3 graines, vitesse 7, 60 i/s)

| Graine | Arrets | Rythme (ticks/s) | Images figees AVANT | Images figees APRES | Vitesse min/med/max APRES | Seeks APRES |
| ------ | ------ | ---------------- | ------------------- | ------------------- | ------------------------- | ----------- |
| 7      | 751    | 237              | 43,3 %              | 0 %                 | 1,00 / 1,00 / 1,00        | 0           |
| 21     | 691    | 256              | 38,9 %              | 0 %                 | 1,00 / 1,00 / 1,00        | 0           |
| 99     | 650    | 250              | 40,4 %              | 0 %                 | 1,00 / 1,00 / 1,00        | 0           |

Duree murale du match inchangee (837 / 771 / 725 s, comme avant). Plus aucune
modulation de vitesse, plus aucun saut.

### Determinisme / identite de simulation

- `simHash` 1.26.0 == 1.27.0 sur les graines 7, 21, 99 (meme evenements, meme box
  score, memes scores).
- Porte cinematique : `ml/tracking/ingest.py gate` -> **15/15 clauses OK**
  (positions inchangees).
- `calibrate --games 200 --policy heuristic` : **0/17 hors +/-10 %** (ecart max
  `poss` 8,09 %).
- `calibrate --games 200 --policy neural` : **0/17 hors +/-10 %** (ecart max
  `blk` 7,95 %).

### Tests

- `zengm2d/engine` : 210/210 (nouveaux : `BALL-TRAJ-01`, `FT-ARC-01`).
- `zengm2d/render` : 66/66 (nouveaux : tempo constant, rattrapage borne,
  `resyncCoaching` deterministe).
- `src/ui/util/liveGamePace.test.ts` + direct : 58 tests app (8 fichiers) OK en
  `--maxWorkers=1` (nouveau : re-simulation Q1 avec temps-mort, `init` + stats).
- `npx tsc --build --force` : OK. `eslint` sur les fichiers touches : OK (hors
  deux regex preexistantes de `LiveGame/index.tsx`).
- Build app `2026.12.31.0889` ; verification navigateur (IAB, ligue 1) : match
  2D rendu, horloge du bandeau continue, temps-mort + reprise a ×7 sans gel ni
  rembobinage, aucune erreur console.

### Reproduction

```bash
node zengm2d/tools/clock-probe.mjs
cd zengm2d/engine && node --test
cd zengm2d/render && node --test
node tools/calibrate.mjs --games 200 --policy heuristic
node tools/calibrate.mjs --games 200 --policy neural
cd zengm2d/ml && .venv/bin/python tracking/ingest.py gate \
  --real ../reports/kinematique-reel.json --engine ../reports/kinematique-moteur.json
```

## 4. Reste ouvert (non fait ici)

- Les joueurs sont toujours des jetons (pastille + numero) : `lean`, `stance`,
  `handL/handR`, `gesture` restent calcules mais non dessines. Rendre un geste
  lisible demande une silhouette minimale (tete/torse/bras/jambes).
- Les paniers avec faute (and-one) creditent le panier sans vol de ballon (le
  ballon saute directement au lancer franc).
- Les tirs de champ n'ont pas d'animation de rassemble/relache distincte par
  type au-dela de la detente et du type transmis.
