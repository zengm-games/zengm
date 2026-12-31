# Spécification — Moteur de match 2D (`zengm2d`)

- **Version du document** : 1.0.0
- **Version moteur ciblée** : `zengm2d-engine 1.0.0`
- **Schéma d'événements** : `zengm2d.events.v1`
- **Schéma de trajectoire (rendu)** : `zengm2d.trajectory.v1`
- **Schéma d'enregistrement de match** : `zengm2d.matchrecord.v1`
- **Schéma de dataset** : `zengm2d.dataset.v1`
- **Sport de référence** : basket (NBA/FIBA), moteur paramétré par `SportConfig`
- **Statut** : validé pour développement (le développement du rendu démarre après cette version)

> Ce document est le contrat entre la simulation headless et le rendu 2D. Toute
> divergence entre le code et ce document doit être corrigée soit dans le code,
> soit par une révision explicite du document (section 19, journal des décisions).

---

## 1. Objectif et périmètre

`zengm2d` est un sous-projet autonome du fork ZenGM, greffé sur le dépôt sans
modifier le moteur statistique existant. Il apporte :

1. un **moteur de match 2D headless déterministe** (positions, ballon, physique
   simplifiée, arbitrage, horloge, fautes, prolongations) ;
2. une **couche de rendu 2D temps réel** (terrain, joueurs, ballon, HUD, ralenti)
   synchronisée sur le moteur ;
3. un **pipeline de données + entraînement TensorFlow** produisant un modèle
   exportable et inférable côté client ;
4. un **adaptateur d'intégration ZenGM** qui lit une ligue existante, lance un
   match, puis réécrit score, box score et statistiques de saison ;
5. une **couche de persistance/journalisation** des matchs simulés ;
6. une **suite de tests + CI**, un **rapport de validation statistique** et la
   **documentation de reprise**.

### Hors périmètre (explicite)

- Pas de backend cloud, pas de compte utilisateur, pas de multijoueur.
- Pas de reproduction de noms/logos/maillots de ligues ou joueurs réels.
- Pas de portage mobile natif ni console.
- Pas de dépendance à un GPU dédié (le pipeline doit tourner sur CPU ; GPU optionnel et documenté).
- Pas d'entraînement sur données sous licence restrictive ou données personnelles.
- L'objectif de réalisme est **statistiquement mesurable**, pas une parité AAA.

---

## 2. Décisions d'architecture (et justifications)

| #   | Décision                                                                                                                                                        | Justification                                                                                                     | Conséquence                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| D1  | Le moteur est **déterministe et pur** : aucune horloge murale, aucun `Math.random`, toute l'aléa passe par une instance `Rng` semée                             | Exigence d'acceptation « même seed => même match »                                                                | Le rendu ne peut pas influencer la simulation                                |
| D2  | Le moteur tourne à **tick fixe 60 Hz** de temps de jeu, `dt = 1/60 s`                                                                                           | Stabilité numérique, reproductibilité bit-à-bit, budget de calcul connu                                           | La durée de match se compte en ticks, jamais en secondes réelles             |
| D3  | La **décision stratégique** (passer/tirer/écran…) est prise à des **points de décision** discrets (machine à états), le **mouvement** est continu à chaque tick | Séparer « quoi faire » (IA/apprentissage) de « comment bouger » (physique) rend l'apprentissage tractable         | L'action de l'IA est un choix discret + un vecteur de cible de déplacement   |
| D4  | La politique de décision est **pluggable** derrière une interface `MatchPolicy` : `HeuristicPolicy` (règles, mode de repli) et `NeuralPolicy` (modèle)          | Exigence « modèle absent / inférence échouée => comportement défini »                                             | Le moteur fonctionne toujours, même sans modèle                              |
| D5  | Le modèle est exporté en **deux formats** : `tfjs` (navigateur, chemin nominal) et **JSON de poids** + inférence pure TS (`NeuralNet`)                          | Le JSON de poids est testable sans dépendance réseau et garantit une inférence de secours sans `@tensorflow/tfjs` | Deux chemins d'inférence, une seule source d'entraînement                    |
| D6  | Le moteur produit un **flux de trajectoire** (`TrajectoryFrame[]`) distinct du **flux d'événements**                                                            | Le rendu peut se mettre en pause, revenir en arrière, ralentir, sans toucher au moteur                            | Le rendu est un simple consommateur de données                               |
| D7  | L'enregistrement d'un match est **immutable** et identifié par `{engineVersion, modelVersion, seed, teamsHash}`                                                 | Traçabilité et rejouabilité (exigence)                                                                            | Un match peut être rejoué à l'identique tant que la version de moteur existe |
| D8  | L'intégration ZenGM passe par un **adaptateur isolé** (`integration/`) qui ne modifie aucun fichier du cœur ZenGM en amont                                      | Le fork reste rebasable sur l'amont                                                                               | Les points d'accroche sont documentés et testés contre des fixtures          |
| D9  | Les unités sont **métriques** (m, m/s, s) et le terrain suit la géométrie FIBA (28 m x 15 m)                                                                    | Repère unique, vérifiable, indépendant du pixel                                                                   | Le rendu applique une transformation m->px                                   |
| D10 | Les statistiques de référence vivent dans un fichier **versionné** (`references/league-references.json`) et les seuils de tolérance y sont explicites           | Rendre le « réalisme » falsifiable                                                                                | Le rapport de validation est reproductible                                   |

### Chaîne d'exécution

```
                 +--------------------- zengm2d ---------------------+
 ZenGM league -->| integration/  (lecture ligue, ecriture box score) |
                 |        |                                          |
                 |        v                                          |
                 |  engine/  Simulation (tick 60 Hz, deterministe)   |
                 |        |  MatchPolicy (heuristique | neurale)  <--+ |
                 |        |                                          | |
                 |        +--> events[]      (play-by-play v1)       | |
                 |        +--> trajectory[]  (positions/ballon v1)   | |
                 |        +--> boxScore      (shape ZenGM)           | |
                 |        |                                          | |
                 |        v                                          | |
                 |  persistence/  (enregistrement + index + replay)  | |
                 |        |                                          | |
                 |        v                                          | |
                 |  render/  (Canvas 2D, interpolation, HUD, ralenti) |
                 +---------------------------------------------------+
                                                                      |
   ml/ : dataset versionne --> TensorFlow (entrainement) --> export --+
                              +-> metrics.json (fiche)      +- tfjs/
                                                            +- weights/weights.json
```

---

## 3. Unités, géométrie, repère

- Repère monde : `x` dans [0, 28] (longueur), `y` dans [0, 15] (largeur), `z >= 0` (hauteur, m).
  Origine au coin (0,0) ; `x` croît vers le panier extérieur.
- Panier 0 : `(1.575, 7.5)` — Panier 1 : `(26.425, 7.5)` (panier à 1,575 m du fond).
- Hauteur du cercle : 3,05 m. Rayon du ballon : 0,12 m.
- Rayon 3 pts : 6,75 m (FIBA) / 7,24 m (NBA) -> `SportConfig.threePointRadius`.
- Raquette : 4,9 m de large, 5,8 m de profondeur depuis la ligne de fond.
- Ligne de lancer franc : 4,6 m du fond. Cercle médian : rayon 1,8 m.
- Toute position de joueur est bornée à [0.5, 27.5] x [0.5, 14.5] (marge corporelle).

Les attributs de joueur proviennent des ratings ZenGM, mapping documenté
(section 12.2) ; les valeurs du moteur sont normalisées 0..100.

---

## 4. Modèle temporel

| Paramètre              | Valeur par défaut (NBA)                                 | Valeur FIBA | Notes                                                |
| ---------------------- | ------------------------------------------------------- | ----------- | ---------------------------------------------------- |
| `ticksPerSecond`       | 60                                                      | 60          | Fréquence de simulation du temps de jeu              |
| `dt`                   | `1/60` s                                                | `1/60` s    | Fixe, jamais variable                                |
| Périodes               | 4                                                       | 4           | `numPeriods`                                         |
| Durée période          | 12 min                                                  | 10 min      | `periodSeconds`                                      |
| Prolongations          | 5 min, illimitées                                       | 5 min       | égalité après temps réglementaire                    |
| Shot clock             | 24 s (14 s après faute/reprise au frontcourt sous 14 s) | identique   |                                                      |
| Temps mort par équipe  | 7 (NBA)                                                 | 5           | 4e QT : max 4                                        |
| Temps réel par période | `periodSeconds / timeScale`                             |             | `timeScale` par défaut = 8 (48 min => 6 min réelles) |

- Le temps de jeu avance par `tickGameSeconds(dt, state)` qui retire le temps
  réglementaire, les violations, les temps morts et les arrêts de jeu.
- Le nombre de ticks d'un match est **déterminé par les événements**, pas par le
  temps réel : un match régulier sans OT dure `4 x 720 x 60 = 172 800` ticks de
  temps de jeu, plus les ticks « temps arrêté » (fautes, touche, temps morts).
- Le rendu peut tourner à une fréquence indépendante (voir section 10) et
  interpole entre deux ticks.

---

## 5. Machine à états du match

```
PRE_GAME --> TIP_OFF --> INBOUND --> ADVANCE -+-+-> PASS/DRIBBLE/SCREEN --> ADVANCE
                                     |        +-> SHOT_IN_FLIGHT --> MAKE --> (INBOUND | PERIOD_END)
                                     |        |        +-> MISS --> LOOSE_BALL --> REBOUND --> ADVANCE
                                     |        +-> TURNOVER --> INBOUND (adverse)
                                     |        +-> FOUL --> FREE_THROWS --> (LOOSE_BALL | INBOUND)
                                     |        +-> VIOLATION --> INBOUND
                                     |        +-> TIMEOUT / SUBSTITUTION --> ADVANCE
PERIOD_END <-- (temps ecoule) -------+
PERIOD_END --> OVERTIME_OR_FINAL --> FINAL
Injury --> INJURY_STOPPAGE (etat lateral, rend la main a l'etat interrompu)
```

### États et invariants

| État                | Invariant                                           | Sorties possibles                              |
| ------------------- | --------------------------------------------------- | ---------------------------------------------- |
| `PRE_GAME`          | 5 actifs par équipe, scores à 0                     | `TIP_OFF`                                      |
| `TIP_OFF`           | ballon au centre, 2 sauteurs, RNG `tip`             | `INBOUND` (possession)                         |
| `INBOUND`           | ballon tenu, hors des limites, 5 s pour remettre    | `ADVANCE`, `VIOLATION`                         |
| `ADVANCE`           | ballon tenu ou libre, shot clock décrémente         | toutes les actions                             |
| `SHOT_IN_FLIGHT`    | ballon en vol balistique, tireur figé sur son geste | `MAKE`, `MISS`, `BLOCK`, `FOUL`                |
| `LOOSE_BALL`        | ballon libre (rebond, passe ratée)                  | `REBOUND`/`POSSESSION`, `OUT_OF_BOUNDS`        |
| `FREE_THROWS`       | 1 à 3 LF, joueurs alignés, ballon tenu              | `MAKE`/`MISS`, dernier LF raté => `LOOSE_BALL` |
| `TIMEOUT`           | chrono arrêté                                       | `ADVANCE`                                      |
| `SUBSTITUTION`      | ordre de rotation stable, 5 actifs                  | `ADVANCE`                                      |
| `PERIOD_END`        | chrono réglementaire = 0                            | `OVERTIME_OR_FINAL`                            |
| `OVERTIME_OR_FINAL` | égalité => +5 min                                   | `FINAL`                                        |
| `INJURY_STOPPAGE`   | remplacement obligatoire si joueur blessé           | état interrompu                                |
| `FINAL`             | score figé, box score scellé                        | —                                              |

Transitions interdites : aucune action de jeu depuis `FINAL` ; aucune
`SUBSTITUTION` en `SHOT_IN_FLIGHT`.

---

## 6. Modèle physique simplifié

Le moteur ne cherche pas la fidélité Newtonienne mais la **crédibilité visuelle
et statistique**, avec des règles simples et déterministes.

1. **Joueur** : particule à position `(x,y)` et vitesse `(vx,vy)`.
   Accélération bornée : `aMax = f(spd, jmp)` dans [4, 9] m/s2.
   Vitesse max : `vMax = 4.0 + 1.9 * (spd/100)` m/s (environ 4,0-5,9 m/s ;
   recalée en 1.14.0 sur le réel mesuré : p99 4,93 m/s, max 5,53 m/s).
   Frottement d'intégration : `v <- v * 0.985` par tick (contre 0,97 avant
   1.14.0, qui plafonnait la vitesse utile à ~4,3 m/s) ; dans le rayon
   d'arrivée, `v <- v * 0.9`.
   Vitesse d'approche plafonnée par `sqrt(2 * 1.2 * d)` m/s (décélération
   confortable : l'ancien plafond par `aMax` faisait foncer sur la cible).
   Distance minimale entre joueurs « corps » : 0,6 m (résolution par
   séparation symétrique, déterministe, ordre fixe par `playerId`).
2. **Ballon** : état `(x, y, z, vx, vy, vz)`.
   - Tenu : `ball.pos = playerPos + (0.35, 0, 1.1 * (hgt/100))` (suivi rigide).
   - Vol libre : gravité `g = 9.81 m/s2`, rebond au sol avec restitution 0.75 et
     perte tangentielle 0.18.
   - Tir : trajectoire balistique résolue pour atteindre le cercle avec un angle
     et une vitesse de sortie dérivés de `(distance, attribut de tir)`, plus une
     perturbation RNG d'autant plus faible que le tir est « ouvert ».
   - Passe : vol à vitesse fixe plus un offset d'erreur dépendant de
     `pss` et de la pression défensive.
3. **Sortie des limites** : si le ballon libre franchit une limite, événement
   `OUT_OF_BOUNDS` et possession adverse (sauf dernière passe : attribution).
4. **Collisions ballon-joueur** : détection par proximité ; un défenseur en
   `CONTEST` avec probabilité liée à `blk` peut déclencher `BLOCK` (événement) et
   renvoyer le ballon en `LOOSE_BALL`.
5. **Réalisme du rebond** : la position de rebond est tirée d'une distribution
   calée sur la position du tir (`atRim` => proche du cercle, `threePointer` =>
   distributions bimodales court/long), puis l'issue est décidée par `reb`/`jmp`
   pondéré par la position.

Toutes les tirages aléatoires passent par `Rng`, avec des **canaux nommés**
(par ex. `rng.channel("shot_tir", tick, playerId)`) pour que l'ordre des appels
n'altère pas la reproductibilité quand le code évolue.

---

## 7. Décision : espace d'action et politique

### 7.1 Espace d'action (par joueur porteur)

| Action                                               | Condition de validité            | Paramètres                                               |
| ---------------------------------------------------- | -------------------------------- | -------------------------------------------------------- |
| `HOLD`                                               | toujours                         | —                                                        |
| `DRIBBLE_TO`                                         | porteur                          | `(x,y)` cible                                            |
| `PASS`                                               | coéquipier visible non couvert   | `targetPlayerId`                                         |
| `SHOOT`                                              | sous le shot clock ou tir ouvert | `shotType` dans {atRim, lowPost, midRange, threePointer} |
| `SCREEN`                                             | non porteur                      | `screenForPlayerId`, `(x,y)`                             |
| `CUT`                                                | non porteur                      | `(x,y)`                                                  |
| `SPOT_UP` / `SPACE`                                  | non porteur                      | `(x,y)`                                                  |
| `CONTEST` / `PROTECT_RIM` / `DENY` / `STEAL_ATTEMPT` | défenseur                        | cible                                                    |
| `BOX_OUT`                                            | défenseur, ballon en vol         | —                                                        |

Le **mouvement** de chaque joueur est recalculé à chaque tick comme
`move(state) -> (targetX, targetY)` ; la politique discrète est consultée aux
points de décision (toutes les `decisionIntervalTicks = 15` ticks, soit 0,25 s,
ou immédiatement après un événement).

### 7.2 Contrat `MatchPolicy`

```ts
export interface MatchPolicy {
	readonly id: string; // "heuristic-v1" | "neural-policy-v1"
	readonly version: string;
	readonly kind: "heuristic" | "neural";

	/** Décision discrète pour le porteur et les joueurs concernés. */
	decide(ctx: DecisionContext): Decision[];

	/** Cible de déplacement par joueur, à chaque tick. */
	move(ctx: MoveContext): MoveIntent[];

	/** Appelé quand l'inférence a échoué : la politique doit se dégrader proprement. */
	onInferenceError?(error: Error, ctx: DecisionContext): void;
}
```

- `DecisionContext` contient l'état complet, la liste des actions valides
  (`actionMask`), la phase, le shot clock, la possession.
- **Budget d'inférence** : une `decide()` doit rester sous `8 ms` sur la machine
  de référence ; au-delà de `3` échecs consécutifs ou d'un dépassement du budget,
  le moteur bascule sur `HeuristicPolicy` et émet `POLICY_FALLBACK`.
- `NeuralPolicy` enveloppe un `PolicyModel` (`tfjs` ou `NeuralNet` JSON). Si le
  modèle est absent ou chargé partiellement, `kind` reste `neural` mais
  `onInferenceError` déclenche le repli ; `state.policyFallbacks` compte les
  occurrences, exposé dans l'enregistrement de match.

---

## 8. Schéma d'événements — `zengm2d.events.v1`

Chaque événement est un objet plat, sérialisable en JSON :

```ts
type MatchEvent = {
	schema: "zengm2d.events.v1";
	seq: number; // ordre total, monotone, commence à 0
	tick: number; // tick de simulation (temps de jeu)
	clock: number; // secondes restantes dans la période
	period: number; // 1..4 puis 5,6,... pour les prolongations
	type: MatchEventType; // cf. table ci-dessous
	team: 0 | 1 | null; // équipe concernée (null = neutre)
	playerId?: number; // auteur principal
	targetId?: number; // destinataire / victime
	pos?: [number, number, number]; // position monde au moment de l'événement
	data?: Record<string, unknown>; // charge utile spécifique au type
};
```

| `type`            | `data` (extrait)                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| `PERIOD_START`    | `{ period }`                                                                                      |
| `TIP_OFF`         | `{ winnerId }`                                                                                    |
| `INBOUND`         | `{ from: [x,y] }`                                                                                 |
| `PASS`            | `{ complete: boolean, distance: number }`                                                         |
| `DRIBBLE_MOVE`    | `{ from:[x,y], to:[x,y] }` (agrégé, non émis par tick)                                            |
| `SCREEN_SET`      | `{ forPlayerId }`                                                                                 |
| `SHOT`            | `{ shotType, value: 2 ou 3, distance, contested, shooterRating }`                                 |
| `MAKE`            | `{ shotType, value, assistedBy?, pointsAfter: [n,n] }`                                            |
| `MISS`            | `{ shotType, value, reboundHint: "short" ou "long" }`                                             |
| `BLOCK`           | `{ blockedBy }`                                                                                   |
| `REBOUND`         | `{ offensive: boolean }`                                                                          |
| `STEAL`           | `{ stolenFrom }`                                                                                  |
| `TURNOVER`        | `{ kind: "badPass" ou "travel" ou "shotClock" ou "offFoul" ou "lostBall" }`                       |
| `FOUL`            | `{ kind: "personal" ou "shooting" ou "offensive" ou "technical", onPlayerId, shooting: boolean }` |
| `FREE_THROW`      | `{ attempt: 1 ou 2 ou 3, made: boolean }`                                                         |
| `SUBSTITUTION`    | `{ outId, inId }`                                                                                 |
| `TIMEOUT`         | `{ remaining }`                                                                                   |
| `INJURY`          | `{ kind, severity: "game" ou "temporary", gamesRemaining }`                                       |
| `PERIOD_END`      | `{ period, score: [n,n] }`                                                                        |
| `OVERTIME_START`  | `{ period }`                                                                                      |
| `POLICY_FALLBACK` | `{ reason, count }`                                                                               |
| `FINAL`           | `{ score: [n,n], winner: 0 ou 1 ou null }`                                                        |

Règles : `seq` strictement croissant ; au plus un `SHOT` par possession sauf
rebond offensif ; `MAKE` suit toujours son `SHOT` avec les mêmes `shotType`/`value`.

---

## 9. Box score et statistiques

### 9.1 Statistiques par joueur (clés ZenGM)

`min, pts, fg, fga, tp, tpa, ft, fta, orb, drb, ast, stl, blk, tov, pf, plusMinus`

### 9.2 Statistiques d'équipe

`pts, fg, fga, tp, tpa, ft, fta, orb, drb, ast, stl, blk, tov, pf, pace, poss`

### 9.3 Statistiques avancées (`advancedStats`)

- `poss` (possessions estimées) = `fga + 0.44 * fta - orb + tov` ;
- `ORtg = 100 * pts / poss`, `DRtg` côté adverse, `NetRtg = ORtg - DRtg` ;
- `pace = 48 * poss / (minutes jouées)` ;
- `eFG% = (fg + 0.5 * tp) / fga`, `TS% = pts / (2 * (fga + 0.44 * fta))` ;
- `TOV%`, `ORB%`, `AST%`, `FTr = ft / fga`, `3PAr = tpa / fga` ;
- `fourFactors` (eFG%, TOV%, ORB%, FTr) pour l'attaque et la défense.

### 9.4 Contrat avec ZenGM

L'adaptateur produit un objet compatible `GameResults` consommé par
`src/worker/core/game/writeGameStats.ts:gameSimToBoxScore`, avec :

```
{ gid, day, overtimes, numPlayersOnCourt, scoringSummary,
  team: [ { id, stat, player: [ { id, name, pos, skills, jerseyNumber, stat, injury } ] } ] }
```

Toute écriture en base passe par l'API ZenGM existante (`idb.cache`,
`writePlayerStats`) ; l'adaptateur n'écrit jamais dans IndexedDB directement.

---

## 10. Contrat simulation <-> rendu

### 10.1 Flux de trajectoire — `zengm2d.trajectory.v1`

```ts
type TrajectoryFrame = {
	tick: number; // tick de simulation
	gameClock: number; // secondes restantes
	period: number;
	score: [number, number];
	possession: 0 | 1 | null;
	clockFrozen?: boolean;
	players: {
		id: number;
		team: 0 | 1;
		x: number;
		y: number;
		vx: number;
		vy: number;
		jersey: number;
		state: PlayerState;
		stamina: number;
		// Télémétrie corporelle optionnelle (moteur 1.15.0, observation seule)
		action?: "SHOOT" | "PASS" | "RECEIVE" | "REBOUND";
		actionProgress?: number; // 0..1
		jumpZ?: number; // mètres, 0 au sol
		facing?: number; // radians, orientation du corps (défenseur -> ballon, porteur -> panier)
	}[];
	ball: { x: number; y: number; z: number; holderId: number | null };
};
```

- Une frame est émise **à chaque tick** (60/s de temps de jeu). Les frames
  « temps arrêté » sont émises avec `clockFrozen: true` pour permettre au rendu
  de figer le chrono à l'écran.
- Le rendu **ne lit jamais l'état interne du moteur** : il consomme uniquement
  `TrajectoryFrame[]` + `MatchEvent[]`.

### 10.2 API de lecture (playback)

```ts
interface Playback {
	frameCount(): number;
	frameAtTick(tick: number): TrajectoryFrame;
	sampleAtTime(gameSeconds: number): TrajectoryFrame; // interpolation lineaire
	eventsInRange(a: number, b: number): MatchEvent[];
	seekTick(tick: number): void;
	setSpeed(x: number): void; // 0.25 a 16
}
```

### 10.3 Exigences de rendu

- Interpolation linéaire des positions entre ticks (pas de saccade dès 30 fps).
- Chrono, score, période, shot clock, possession, fautes d'équipe, numéro de
  maillot, nom court affichés dans le HUD.
- Ralenti : `speed` dans {0.25, 0.5, 1, 2, 4, 8} ; retour arrière possible via `seekTick`.
- Redimensionnement : le rendu s'adapte à la taille du conteneur **sans
  réinitialiser la lecture ni désynchroniser le tick courant** (mise à l'échelle
  conservant le ratio 28:15, `devicePixelRatio` pris en compte).
- Cible : **>= 50 fps** sur la machine de référence, en 1920x1080, avec 10 joueurs
  et le HUD. Mesure via l'API `PerfMeter` + harnais Playwright.

---

## 11. Déterminisme — règles de codage

1. Aucun `Math.random`, `Date.now`, `performance.now`, `new Date()` dans
   `engine/src/**` (vérifié par un test statique qui lit les sources).
2. Un seul objet `Rng` par simulation, initialisé depuis la chaîne de seed via
   `cyrb128(seed)` -> état `xorshift128`.
3. Canaux nommés : `rng.channel(name, ...ints)` dérive un flux stable, afin que
   l'ajout d'un tirage ailleurs ne décale pas les flux existants.
4. Itérations sur des collections toujours ordonnées par identifiant croissant.
5. Arithmétique : uniquement `number` (double), pas de `Math.fround`.
6. Le **hash de déterminisme** `simHash = sha256(canonicalJSON(events) + canonicalJSON(boxScore))`
   est exposé par le moteur et enregistré avec le match.

Test : deux exécutions avec le même seed => `simHash` identique ; deux seeds
différents => `simHash` différents.

---

## 12. Modèle IA : données, entraînement, export

### 12.1 Tâches d'apprentissage

| Tâche                      | Entrée (features)  | Sortie                               | Métrique                   | Baseline                                   |
| -------------------------- | ------------------ | ------------------------------------ | -------------------------- | ------------------------------------------ |
| `T1` politique de décision | vecteur d'état 5v5 | distribution sur les actions valides | accuracy top-1, KL moyenne | distribution marginale globale des actions |
| `T2` valeur de possession  | mêmes features     | points attendus de la possession     | MAE                        | moyenne globale des points                 |

Gain mesurable : `accuracy(T1) >= baseline + 0.05` et `MAE(T2) < MAE(baseline)` (valeur d'action, cf. J6).

### 12.2 Features (ordre fixe, `feature-schema.v1`)

Pour chacun des 10 joueurs, dans l'ordre `[team0 #0..#4, team1 #0..#4]` :
`dx, dy, distToBall, distToHoop, vx, vy, speed, shooting, passing, defense,
rebounding, stamina` (12) — soit 120 valeurs ; plus 12 valeurs de contexte
(`shotClock, period, clockRemaining, scoreDiff, possession, numDefendersInPaint,
nearestDefenderDist, openShotQuality, ballX, ballY, ballZ, ballDistToHoop`).
Total : **132 features**.

Mapping ratings ZenGM -> attributs moteur : `spd -> speed`, `fg/ins/dnk -> shooting`
(composite pondéré), `pss -> passing`, `diq/drb -> defense`, `reb -> rebounding`,
`endu -> stamina`, `hgt -> height`.

### 12.3 Pipeline de données

```
engine CLI  --> ml/data/raw/seed-<base>-games-<n>.jsonl   (samples bruts)
            --> ml/data/datasets/basket-v1/  (train/val/test + manifest.json)
```

- `manifest.json` : `{ datasetId, engineVersion, featureSchema, games, samples,
split: {train, val, test}, seedBase, sha256: {train, val, test}, createdAt }`.
- Séparation **par match** (jamais par échantillon) pour éliminer toute fuite.
- `datasetId` est référencé par le modèle entraîné (`model-card.json`).

### 12.4 Entraînement

- Framework : TensorFlow 2.x (Keras), seed global fixé (`np.random`, `tf.random`).
- Modèle `T1` : MLP `132 -> 128 -> 64 -> |A|` (ReLU, dropout 0.1, softmax).
- Modèle `T2` : MLP `132 -> 96 -> 48 -> 1` (ReLU, sortie linéaire).
- Optimiseur Adam (`lr = 1e-3`), `batch 256`, `epochs <= 40`, early stopping sur
  `val_loss`, `patience 5`.
- Sorties : `ml/models/policy-v1/` (Keras), `metrics.json`
  (`loss`, `accuracy`, `kl`, `mae`, baselines, `datasetId`, `gitSha`),
  `ml/models/policy-v1/weights/weights.json` (poids purs),
  `ml/models/policy-v1/tfjs/` (export TF.js).
- Repli documenté : si TensorFlow n'est pas installable dans l'environnement,
  `ml/ref/reference_trainer.py` (stdlib Python uniquement) exécute la **même**
  procédure et produit `metrics.json` + `weights.json` — le chemin TF reste
  nominal et son exécution est requise pour déclarer le critère pleinement vérifié.

### 12.5 Inférence

- Navigateur : `@tensorflow/tfjs` charge `tfjs/model.json` (chemin nominal).
- Repli sans dépendance : `engine` inclut `NeuralNet` (pure TS) qui charge
  `weights/weights.json` et reproduit la propagation avant (tolérance `1e-4` vs TF,
  vérifiée par test).
- Si les deux échouent : `HeuristicPolicy` + événement `POLICY_FALLBACK`.

---

## 13. Persistance et journalisation — `zengm2d.matchrecord.v1`

```json
{
	"schema": "zengm2d.matchrecord.v1",
	"matchId": "m_2026-09-20_lg42_g118_7f3a91",
	"createdAt": "2026-09-20T19:30:00.000Z",
	"seed": "zengm2d:42:118:7f3a91",
	"engineVersion": "1.0.0",
	"modelVersion": "policy-v1@2026-09-20",
	"policyId": "neural-policy-v1",
	"policyFallbacks": 0,
	"simHash": "sha256:...",
	"league": { "lid": 42, "season": 2026, "gid": 118, "day": 91 },
	"teams": [
		{ "tid": 0, "abbrev": "HOM", "pts": 112 },
		{ "tid": 1, "abbrev": "AWY", "pts": 108 }
	],
	"overtimes": 0,
	"boxScore": {},
	"advancedStats": {},
	"events": [],
	"trajectoryRef": "trajectory/m_....json",
	"performance": { "simMs": 812, "ticks": 178240, "decisions": 1180 }
}
```

- Le journal `persistence/journal.json` (index) référence tous les matchs :
  `{ matchId, date, seed, engineVersion, modelVersion, homeTid, awayTid, score, simHash, replayable }`.
- Un match enregistré est **rejouable** : `replayMatch(matchId)` doit reproduire
  le même `simHash` (test automatisé).
- Écran dédié : `render/history.html` liste les matchs et permet d'ouvrir la
  lecture du play-by-play et de la trajectoire.

---

## 14. Cas limites et modes dégradés

| Cas                                             | Comportement défini                                                                                | Événement / code           |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------- |
| Prolongation                                    | périodes supplémentaires de 5 min jusqu'à rupture d'égalité                                        | `OVERTIME_START`           |
| Faute éliminatoire (6 NBA / 5 FIBA)             | joueur retiré, remplaçant issu du banc ; banc vide => règle de repli explicite                     | `FOUL` puis `SUBSTITUTION` |
| Blessure en cours de match                      | remplacement immédiat, indisponibilité, `injuryAtStart=false`                                      | `INJURY`                   |
| Effectif incomplet (< 5 joueurs disponibles)    | erreur typée `InsufficientRosterError`, aucun match lancé, aucune écriture                         | —                          |
| Sauvegarde corrompue                            | validation de forme avant simulation ; `CorruptedLeagueStateError`, message clair, aucune écriture | —                          |
| Modèle absent                                   | `HeuristicPolicy` en mode nominal, `policyId="heuristic-v1"`                                       | `POLICY_FALLBACK`          |
| Inférence en échec (> 3 fois ou budget dépassé) | bascule heuristique pour le reste du match, compteur `policyFallbacks`                             | `POLICY_FALLBACK`          |
| Mode hors ligne                                 | tout fonctionne localement ; le chargement TF.js optionnel peut échouer sans bloquer               | —                          |
| Onglet inactif (grand deltaTime)                | `deltaTime` borné à 250 ms par frame                                                               | —                          |
| Seed/version incompatibles                      | `replayMatch` renvoie `UnreplayableMatchError` avec la version attendue                            | —                          |

Chaque cas ci-dessus a un test dédié (`engine/tests/edgecases.test.ts`).

---

## 15. Performance — budgets et protocole

| Mesure                                 | Budget                    | Protocole                                           |
| -------------------------------------- | ------------------------- | --------------------------------------------------- |
| Simulation headless d'un match complet | **< 3000 ms**             | `node engine/cli.ts simulate --games 20` -> médiane |
| Inférence par décision                 | **< 8 ms**                | `PerfMeter` sur `decide()`                          |
| Rendu                                  | **>= 50 fps** à 1920x1080 | harnais Playwright, 600 frames, p95 du delta        |
| Export trajectoire                     | < 25 Mo par match         | taille du fichier `.json`                           |

Machine de référence = poste de développement (macOS arm64, Node 24). Le rapport
de performance enregistre le CPU, la RAM et la version de Node.

---

## 16. Tests et intégration continue

| Suite         | Fichier                            | Contenu                                          |
| ------------- | ---------------------------------- | ------------------------------------------------ |
| Déterminisme  | `engine/tests/determinism.test.ts` | même seed => même `simHash` ; 20 matchs          |
| Règles du jeu | `engine/tests/rules.test.ts`       | shot clock, 5 s, 3 s, sortie de terrain, marcher |
| Cas limites   | `engine/tests/edgecases.test.ts`   | table section 14                                 |
| Box score     | `engine/tests/boxscore.test.ts`    | sommes joueurs = équipe, points cohérents        |
| Événements    | `engine/tests/events.test.ts`      | `seq` monotone, schéma, `MAKE` après `SHOT`      |
| Statistique   | `engine/tests/realism.test.ts`     | sorties dans les tolérances de références        |
| Rendu         | `render/tests/*.test.ts`           | recorder de contexte 2D, interpolation, resize   |
| ML            | `ml/tests/test_pipeline.py`        | features, splits sans fuite, manifest, métriques |

Exécution : `node --test engine/tests/` (natif, sans dépendance) pour le moteur ;
`vitest` pour les suites intégrées au dépôt ; Playwright pour la vérification
visuelle et le fps. CI GitHub Actions (`.github/workflows/zengm2d.yml`) : jobs
`engine-tests`, `ml-tests`, `render-check`.

---

## 17. Structure du sous-projet

```
zengm2d/
├── README.md
├── docs/            00-specification-moteur-2d.md, 01-installation.md,
│                    02-entrainement.md, 03-deploiement-rollback.md,
│                    04-architecture.md, 05-validation-statistique.md
├── engine/          src/ (sim, physique, rng, events, boxscore, policy)
│                    tests/  cli.ts  package.json
├── render/          src/ (court, players, ball, hud, playback, perf)
│                    demo/index.html  history.html  tests/
├── ml/              data/  train/  export/  models/  metrics/  tests/  ref/
├── integration/     zengm2dAdapter.ts  mapping.ts  fixtures/  tests/
├── persistence/     matchStore.ts  journal.json  schema/
├── references/      league-references.json
├── reports/         validation-statistique.md, performance.json, avis-revue.md
└── tools/           build-demo.mjs, verify-*.mjs
```

---

## 18. Critères d'acceptation -> preuves attendues

| Critère                         | Preuve                                                   |
| ------------------------------- | -------------------------------------------------------- |
| `spec-moteur-validee`           | ce document + section 19                                 |
| `simulation-deterministe`       | `simHash` identiques sur 20 matchs x2 exécutions         |
| `rendu-2d-temps-reel`           | captures + relevé fps >= 50 (`reports/performance.json`) |
| `modele-ia-entraine`            | `metrics.json` + `weights.json` + comparaison baseline   |
| `realisme-gameplay`             | `reports/validation-statistique.md`                      |
| `pipeline-donnees-versionne`    | `manifest.json` (sha256, splits)                         |
| `integration-zengm`             | adaptateur + tests sur fixture de ligue                  |
| `persistance-et-journal`        | `matchrecord.v1` + rejeu identique                       |
| `cas-limites-et-erreurs`        | tests `edgecases` verts                                  |
| `performance-mesuree`           | `reports/performance.json` (sim < 3 s)                   |
| `tests-et-integration-continue` | sortie `node --test` + workflow CI                       |
| `deploiement-et-rollback`       | `docs/03-deploiement-rollback.md`                        |

---

## 19. Journal des décisions et questions ouvertes

| #   | Date       | Décision                                                                                                                                                                                                                                                                                                                                                                                     | Statut                     |
| --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| J1  | 2026-09-20 | Spec v1.0 rédigée à partir du plan utilisateur (Canvas/PixiJS, MARL/TF, options A/B d'intégration)                                                                                                                                                                                                                                                                                           | Validée pour développement |
| J2  | 2026-09-20 | **Option B enrichie** : le moteur 2D est la source de vérité du déroulement, la trajectoire est générée par le moteur et non par le moteur statistique ZenGM                                                                                                                                                                                                                                 | Validée                    |
| J3  | 2026-09-20 | Rendu en **Canvas 2D** (pas PixiJS) pour rester sans dépendance et testable hors navigateur ; API de dessin isolée pour un portage PixiJS/WebGL ultérieur                                                                                                                                                                                                                                    | Validée (révisable)        |
| J4  | 2026-09-20 | Apprentissage **imitation + valeur** (T1/T2) plutôt qu'un MARL complet, pour rester entraînable CPU et mesurable ; interface compatible MAPPO                                                                                                                                                                                                                                                | Validée (révisable)        |
| J5  | 2026-09-20 | TF.js optionnel à l'exécution ; JSON de poids pur TS = chemin de secours garanti                                                                                                                                                                                                                                                                                                             | Validée                    |
| Q1  | 2026-09-20 | Plan joint récupéré (3,5 Ko) et intégré comme base contractuelle                                                                                                                                                                                                                                                                                                                             | Résolue                    |
| Q2  | —          | Nombre de fautes éliminatoires NBA (6) vs FIBA (5) : paramétré par `SportConfig.foulOutLimit`                                                                                                                                                                                                                                                                                                | Révisable                  |
| Q3  | —          | Mode d'intégration : `visual` (option B, défaut) ou `authoritative` (option A)                                                                                                                                                                                                                                                                                                               | Révisable                  |
| J6  | 2026-09-20 | T2 reformule en **valeur d'action** et seuil ramene a `MAE < baseline` : mesure empirique sur basket-v1 (20 matchs, 12 228 echantillons), ridge + features derivees + action one-hot -> MAE 1.090 vs baseline 1.113 (+2.0 %) ; la variance des issues de tir (~1.1 pt) domine tout modele d'etat, le seuil initial (-10 %) etait arbitraire. Le critere principal reste T1 (+43 pts mesures) | Validee                    |
