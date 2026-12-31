/**
 * Simulation de match 2D headless deterministe (spec sections 4 a 9, 11, 14).
 *
 * Boucle : tick fixe de 1/60 s de temps de jeu, machine a etats (spec section 5),
 * tirage des possessions planifie (rythme) puis decisions prises par la
 * `MatchPolicy` a chaque point de decision.
 *
 * Aucune horloge murale, aucun `Math.random` : tout passe par `Rng`.
 */
import {
	deriveEngineAttributes,
	maxPlayerSpeed,
	zoneFor,
	type EngineAttributes,
} from "./attributes.ts";
import {
	buildBoxScore,
	computeAdvancedStats,
	createEmptyPlayerStats,
	createEmptyTeamStats,
	teamMinutes,
	type BoxScoreExtras,
} from "./boxscore.ts";
import {
	attackHoop,
	attackHoopIndex,
	clampPosition,
	defensiveHoop,
	distance,
	freeThrowSpot,
	BACKBOARD_HALF_WIDTH,
	BACKBOARD_OFFSET,
	BALL_RADIUS,
	OFFENSE_SPOTS,
	RIM_RADIUS,
	reboundSpot,
	widestSpotSubset,
} from "./court.ts";
import { InsufficientRosterError, UnreplayableMatchError } from "./errors.ts";
import { EventLog } from "./events.ts";
import { ACTIONS, buildFeatureVector, PASS_SLOT_COUNT } from "./features.ts";
import {
	passFlightTime,
	separateBodies,
	shotFlightTime,
	solveBallisticVelocity,
	steerPlayer,
} from "./physics.ts";
import {
	PossessionMemory,
	ZONE_KEYS,
	identityForTeam,
	neutralLogFactors,
	pickZoneWithPlan,
	type ZoneKey,
} from "./possessionMemory.ts";
import { HeuristicPolicy } from "./policy/heuristic.ts";
import { screenCoordination } from "./policy/movement.ts";
import { computeOpenSpace } from "./policy/space.ts";
import type {
	MatchPolicy,
	MoveIntent,
	PolicyPlayerView,
	PolicyView,
	TransitionContext,
} from "./policy/policy.ts";
import { passTargets } from "./policy/policy.ts";
import {
	DefensiveProfile,
	coverageLegalForGeometry,
	coverageIdentityForTeam,
	pickCoverage,
	type CoverageKind,
} from "./defensiveProfile.ts";
import { Rng } from "./rng.ts";
import { canonicalJson } from "./canonicalJson.ts";
import { sha256Hex } from "./sha256.ts";
import {
	blockProbability,
	freeThrowProbability,
	shotMakeProbability,
	shooterRatingFor,
	shootingFoulProbability,
	SHOT_VALUE,
	type ShotType,
} from "./shooting.ts";
import { NBA_CONFIG, type SportConfig } from "./sportConfig.ts";
import {
	constraintsFromDrawings,
	inAttackZone,
	mergeTacticConstraints,
	ZONE_ATTACK_BONUS_M,
	type TacticConstraints,
} from "./tacticConstraints.ts";
import {
	CLUTCH_ZONE_GAIN,
	coverageTacticsTilt,
	PLAN_ZONE_GAIN,
	pickAndRollFactor,
	resolveTeamTactics,
	roleZoneBias,
	SET_ZONE_GAIN,
	shotProfileLogFactors,
	tempoFactor,
	threatScore,
	type PlaySet,
	type ResolvedTacticsRule,
	type ResolvedTeamTactics,
	type TeamTactics,
} from "./tactics.ts";
import {
	parseTrajectoryMode,
	shouldRecordFrame,
	type TrajectoryMode,
} from "./trajectory.ts";
import {
	DEFAULT_TIMEOUTS_PER_TEAM,
	TIMEOUT_STAMINA_RECOVERY,
	type CoachingCommand,
} from "./coaching.ts";
import type {
	AdvancedStats,
	InjuryReport,
	MatchOptions,
	MatchResult,
	PlayerStats,
	SimPlayer,
	TeamInput,
	TeamSide,
	TeamStats,
	TrajectoryFrame,
	TrajectoryPlayer,
} from "./types.ts";

/**
 * Version du comportement du moteur. Un rejeu est une RE-SIMULATION a partir du
 * descripteur : toute modification qui change le deroulement d'un match (decisions,
 * mouvement, physique, regles) doit la faire monter, sinon `checkReplayable` laisse-
 * rait rejouer un match qui ne correspond plus a son box score enregistre.
 * 1.1.0 : coupes sans ballon et reaction defensive (`policy/movement.ts`) +
 * constantes statistiques re-calibrees qui en decoulent.
 * 1.2.0 : ecran sans ballon (poseur qui s'etablit et tient, coureur qui double
 * l'epaule) — un rejeu enregistre sous 1.1.0 ne se re-simule plus a l'identique.
 * 1.3.0 : spacing reel — carte des spots refaite sur le demi-terrain NBA, affecta-
 * tion maximin (`widestSpotSubset`), « clear out » du couloir du porteur, frein a
 * l'arrivee et separation des corps par pas borne (`physics.ts`). Les trajectoires
 * changent, donc les decisions et la boite de stats aussi.
 * 1.4.0 : le talent compte pour de vrai au rebond et sur les interceptions. Le
 * cote qui capte le rebond depend de la force relative des deux cinq (avant : un
 * constant, donc `reb` etait decoratif) et le credit d'interception est pondere
 * par `stealing` parmi les defenseurs a portee (avant : toujours le plus proche).
 * 1.5.0 : la reussite d'une passe devient une loi multiplicative sur le taux
 * d'echec (`passFailProbability`). L'additive composait un ratio de 12x sur ~210
 * passes par match : `pss` etait le rating le plus puissant du moteur.
 * 1.6.0 : la fatigue est consommee. `staminaNow` se vidait sans lecteur depuis la
 * version 1.0 et sans recuperation ; le solde borne desormais l'acceleration
 * (`physics.fatigueMultiplier`) et le banc rend de la stamina. `endu` passe de
 * 0,0 % d'effet mesure a un effet reel.
 * 1.7.0 : la courbe de fatigue devient convexe (`attributes.FATIGUE_CURVATURE`)
 * et elle cote aussi l'adresse (`shooting.FATIGUE_SHOOT_PENALTY`) : un joueur
 * vide doit etre moins efficace, pas seulement moins rapide.
 * 1.9.0 : schema v3 cote politique — l'action PASS est eclatee en PASS_TO_0..3
 * (le modele choisit le destinataire ; le masque porte un slot par coequipier)
 * et le vecteur de features gagne la stamina courante. L'evenement SHOT
 * journalise enfin `shooterRatingFor(shotType)` au lieu de `midShooting` pour
 * tous les tirs. Aucun changement de deroulement pour l'heuristique (memes
 * decisions, memes events de jeu) : seul le journal (payload SHOT) change,
 * donc le hash change et la version monte.
 * 1.10.0 : deux corrections de deroulement, constatees en analyse navigateur :
 * (a) les defenseurs se placaient entre leur homme et `ownHoop` — le panier
 * que l'ATTAQUE defend, a l'autre bout — donc du mauvais cote de leur homme
 * (~50 % des defenseurs restaient dans leur moitie en possession installee,
 * mediane 4 m du porteur) ; la cible est desormais le panier ATTAQUE
 * (`view.hoop`), ecrans et aide inclus ;
 * (b) apres un panier marque, le ballon teleportait chez l'engageur adverse a
 * l'arrivee du vol : une phase de chute filet (mode "drop", horloge arretee,
 * TUNING.madeDropTicks) le fait franchir l'arceau avant la remise en jeu.
 * Les contestations se resserrent : recalibration obligatoire (spec 15).
 * 1.11.0 : le plan de possession a une memoire. `pickZone` (tirage sur les priors
 * de ligue, identique pour les 30 equipes et sans souvenir du resultat precedent)
 * est remplace par un choix conditionne — priors × facteurs centres sur 0 (talent
 * du cinq en place, points/possession rapportes par la zone pour CE soir avec
 * plafond et montee en confiance, ecart de score en fin de match, identite stable
 * par `tid`) — voir `possessionMemory.ts`. Le mouvement est intact, le nombre de
 * tirages RNG par possession aussi. Les decisions changent : un rejeu est une
 * re-simulation, et la calibration 200 matchs doit etre relue.
 * 1.12.0 : la DEFENSE choisit sa couverture sur ecran — drop / switch / glace —
 * sur prior de ligue x tilt d'identite par franchise, avec une regle de geometrie
 * (on ne glace pas un pick central, `ICE_MIN_OFF_AXIS_M`). Le drop seul existait
 * (6 520 possessions observees, switch et glace a zero) ; les trois placements
 * sont desormais joues et ont leur grade dans la grammaire des roles du rendu.
 * 1.12.1 : ce choix est pilote par la MEMOIRE DEFENSIVE en plus de l'identite —
 * chaque defence renforce la couverture qui lui concede le moins par rapport a ce
 * que CE plan concede en ligue, plafonne a ±0,12 de log (abaisse de 0,3 : a 0,3 le
 * test d impact d attribut `passe` passait sous son plancher — une defense qui
 * aurait trouve la solution parfaite serait aussi previsible, donc exploitable).
 * La boucle attaque -> resultat -> observation -> adaptation defensive est fermee
 * cote defense. Un tirage RNG par possession comme avant ; les matchs divergent,
 * un rejeu est une re-simulation, calibration 200 matchs relue aux deux politiques.
 * 1.13.0 : l'ATTAQUE lit le profil adverse. Un plan de possession est favore par
 * ce que CETTE defense concede sur ce plan (ecart a l'ancre du plan, credit par
 * volume observe, plafond ±0,18 de log — abaisse de 0,3 : a 0,3 les vols de balle
 * sortent de la bande de realisme et le pts/possession derape hors tolerance) : la
 * boucle attaque↔defense devient bidirectionnelle. Facteur unique ajoute a ce
 * palier — `transitionBias` reste calcule et non consomme, pour que la calibration
 * n'impute qu'une loi.
 * 1.14.0 : realisme cinematique (phases 1 a 3 du plan). La reference SportVU etait
 * restee au moteur 1.3.0 : la porte mesurait 9/15 clauses et l'enveloppe offensive
 * etait tombee a 14,6 m2 (0,32x). Correctifs de mouvement : echange des cibles au
 * pass (l'ancien porteur ne reste plus plante pres du cercle), carte des spots
 * elargie, couloirs de transition et trailer axial, profondeur defensive reelle
 * (deny 2,4 m, aide 3,6 m / pas 1,2 m), un seul coupeur par possession, retrait du
 * « clear out » continu devenu inutile, frein d'approche a deceleration confortable
 * (1,2 m/s2) au lieu de l'acceleration maximale, frottement 0,975 -> 0,985 et
 * bareme `speed` 4,0-5,9 m/s (spec 6.1). Recalibration des leviers statistiques
 * (`shooting.SHOT_BASE`, `blockProbability`, `shootingFoulProbability`,
 * `TUNING.assistRate`). Porte cinematique 15/15, stats 0/17 hors tolerance.
 * 1.15.0 : phase 4 (comportements collectifs) + phase 5 (telemetrie corporelle).
 * Securite sur tir : pendant le vol (`ballMode === "shot"`), les defenseurs dont
 * l'homme est a un spot eloigne (> 7,5 m) percent vers le milieu du terrain
 * (`state = "SAFETY"`) — la nouvelle attaque retrouve deux coureurs deja avances
 * au changement de possession. Drive courbe : le porteur decale sa cible autour
 * d'un defenseur present dans son couloir (arc, pas ligne droite). Telemetrie de
 * trajectoire additive (`action`, `actionProgress`, `jumpZ`) : tir, passe,
 * reception, hauteur de saut — observation seule, hors simHash.
 * 1.16.0 : anticipation de la remise en jeu apres panier marque. Pendant la chute
 * au filet (`ballMode === "drop"`), la defense qui va prendre le ballon part deja
 * vers les couloirs de transition, a la hauteur des spots de ses hommes
 * (`state = "SAFETY"`) — elle ne reste plus plantee sous le cercle jusqu'a la
 * remise en jeu. Effet mesure : enveloppe p50 38,5 -> 40,5 m2 (0,90x du reel),
 * plus-proche-coequipier 3,59 -> 3,74 m, distance/min 112,8 -> 110,1 ; porte 15/15.
 * 1.17.0 : phase 7 — politique neuronale reentrainee. Poids `policy-v6` sur le
 * dataset `basket-v8` (moteur 1.16.0, 60 matchs) : la politique `neural` passe de
 * 8/17 hors bornes documentees a 0/17 sur 200 matchs ; l'heuristique est
 * inchangee, seuls les matchs joues en mode neural changent.
 * 1.18.0 : tactiques d'equipe (`tactics.ts`, `MatchOptions.tactics`). Neutres,
 * elles reproduisent la baseline au bit pres (memes `simHash`) ; actives, elles
 * deplacent des log-facteurs bornes : rythme (plannedShotAt), profil de tir
 * (zone), volume PnR, transition, circulation (marge de passe heuristique),
 * roles (porteur/poseur/coupeur/poste/tireur), priorite de couverture
 * (drop/switch/ice), profondeur d'aide, pression et appariements (stopper
 * adverse / pids). Un systeme nomme (playbook) ajoute un biais de zone, force
 * ou non l'ecran sur ballon et designe porteur/poseur. Les dessins tactiques
 * (J8) alimentent aussi le mouvement (courses, ecrans).
 * 1.19.0 : plans de fin de match (`clutchSet`, `clutchZone`, `clutchCoverage`).
 * Dans les deux dernieres minutes (period >= numPeriods, clock <= lateClock),
 * le systeme actif et la priorite de couverture peuvent etre surcharges et une
 * zone cible peut etre ajoutee. Neutres par defaut : comportement 1.18.0 inchange.
 * 1.20.0 : `TeamTactics.drawings` (dessins du tableau tactique rattaches a une
 * equipe) compiles en contraintes J8 par cote et fusionnes avec le `tactic`
 * global ; la politique neuronale lit `ballMovement` par un biais multiplicatif
 * post-softmax sur PASS_TO_* (neutre 50 = identique, aucun reentrainement).
 * 1.21.0 : plan de match (`TeamTactics.plans`) — regles situationnelles (periode,
 * ecart de score) evaluees a chaque possession : systeme, zone, tempo, priorite
 * de couverture ; la surcharge clutch des 2 dernieres minutes reste prioritaire.
 * Neutre (plans vide) : comportement 1.20.0 inchange.
 * 1.22.0 : placement d'entre-deux realiste (sauteurs au rond central, les
 * quatre autres espaces dans leur propre moitie) ; l'ancien cercle unique de
 * 2,4 m empilait les dix joueurs au centre.
 * 1.23.0 : continuite des positions (lancers francs joues en marchant vers
 * leurs spots, remplacants qui entrent depuis le banc, ballon au tireur) et
 * contre-attaque consciente (contexte de transition expose a la politique et
 * au mouvement, porteur avance, passes arriere interdites en contre-attaque).
 * 1.24.0 : coaching en direct — snapshot/restore complet de MatchSimulation
 * (RNG, joueurs, fatigue, memoires, tactiques resolues, journal, file de
 * commandes), pauses de fin de periode (`runToPeriodEnd`), temps-morts
 * (`timeoutsLeft`, `TIMEOUT_STAMINA_RECOVERY`, evenement TIMEOUT, remise en jeu
 * par l'equipe en possession) et changement de tactiques en cours de match
 * (`setTeamTactics`). Les commandes (`MatchOptions.coaching` /
 * `addCoachingCommand`) portent leur tick et se rejouent a l'identique ; une
 * commande de tactiques neutres laisse le match identique au bit pres et un
 * match sans commande garde le deroulement de la 1.23.0.
 * 1.25.0 : coordination decision/mouvement issue de la revue du plan de
 * possession. `PolicyView` expose `coordination` (phase d'ecran, poseur,
 * mismatch apres switch) ; l'heuristique lit le couloir de passe en attaque
 * placee (penalite 0,12), la qualite du defenseur sur un coequipier
 * (`defenseIQ`), evalue `lowPost` pour un partenaire (et `lowPost` cote tir
 * utilise `insideShooting`), consomme l'avantage de transition
 * (`numbersAdvantage`/`clearPathToRim`), recompense le mismatch petit-sur-grand
 * et ne force une passe dessinee que si le porteur est au depart du trace.
 * Mouvement : poseur d'ecran choisi par score multicritere (taille, mobilite,
 * QI, finition, proximite), drop PnR dynamique sur la ligne de drive courante,
 * aide defensive modulee par la menace du porteur au cercle, course dessinee
 * deviee par un defenseur sur le trace, jitter 0,20 -> 0,07 m, lacet de course
 * sur les courses longues et acceleration de proximite plafonnee dans
 * `steerPlayer` (`maxPlayerAcceleration` 4+5x -> 2,5+3,15x pour tenir la porte
 * cinematique). Recalibration 200 matchs des deux politiques : zonePriors
 * 0.355/0.38/0.09/0.175, possessionShotAt 16,2 s, deadBallReboundRate 0,15,
 * assistRate 0,73, turnoverPerDecision 0,00176, block base 0,112,
 * stealCreditRate 0,66, stealSkillLever 0,90, stealReachSkill 0,85,
 * shootingFoul base 0,152 / trois 0,064 ; seuil de tir a trois heuristique
 * 0,97, risque de passe de base 0,34 (+ marge de passe 0,34), bonus mismatch
 * 0,62, penalite sans avantage en contre-attaque 1,20.
 * 1.26.0 : lecture de l'espace libre et fin des tirs sans cerceau.
 * - `OpenSpace` (couloir vers le cercle, raquette, isolement 1v1) est expose
 *   dans `PolicyView.space` ; `EngineAttributes.ballHandling` est derive du
 *   dribble + vitesse.
 * - Decision : boulevard ouvert (couloir >= 3,5 m, porteur a >= 3 m de son
 *   defenseur, raquette vide, <= 9 m du panier) -> le porteur prend le
 *   boulevard au dribble ; un fort dribbleur isole elimine son defenseur vers
 *   le cote oppose pour creer de l'espace ; en transition active (`active`,
 *   pas seulement `fastBreak`), la passe en arriere est interdite (heuristique
 *   et masque) ; les coupes evitent une raquette avec >= 2 defenseurs.
 * - Mouvement : cibles de drive vers le cercle sur boulevard/contre-attaque
 *   et cible de creation d'espace laterale en isolement (ancre sur le spot).
 * - Tir : l'arc vise le cerceau PEINT au sol (z de projection 0 a l'arrivee,
 *   fini le panier 3 m au-dessus du dessin) ; un tir manque touche le bord du
 *   cerceau ou la planche (`missContactPoint`), et le rebond part du point
 *   d'impact au lieu du centre du panier.
 * - Rendu : dribble lisible (ballon z 0,04 -> 1,06 m, offset main 0,46/0,56,
 *   sans lissage du ballon tenu).
 * - Recalibration 200 matchs des deux politiques : offensiveReboundBase
 *   0,229 -> 0,232, assistRate 0,73 -> 0,68, turnoverPerDecision 0,00176 ->
 *   0,00195, block base 0,112 -> 0,105 avec facteur concave
 *   `0,25 + 0,75 x contest` (l'heuristique prend 48 % de tirs contestes contre
 *   61 % pour la neurale), stealSkillLever 0,90 -> 0,95, stealReachSkill 0,85
 *   -> 0,90, shootingFoul base 0,152/0,064 -> 0,141/0,058 ; zonePriors et
 *   possessionShotAt inchanges depuis 1.25.0.
 * 1.27.0 : trajectoire visuelle du ballon (aucune decision ni RNG modifie ;
 * memes evenements, meme box score, meme simHash qu'en 1.26.0) :
 * - tir : le ballon quitte reellement les mains a `RELEASE_Z` (0,32) ; l'arc
 *   n'est plus sureleve de 0,73 m et arrive au cerceau peint (z = 0) au lieu
 *   de retomber d'un coup depuis z ~0,8 ;
 * - passe : arc resolu de 1,05 a 1,10 (hauteur reelle du ballon porte et
 *   d'arrivee) au lieu de 1,6 -> 1,5 ;
 * - lancer franc : le ballon monte de la main du tireur et decrit un arc
 *   balistique jusqu'au cerceau, arrivee au tick du lancer (`FT_FLIGHT_TICKS`) ;
 *   entre deux tentatives il revient du cerceau vers la main ;
 * - telemetrie de rendu : `action: "FREE_THROW"` pour le tireur, `shotType` sur
 *   le tir en vol, saut du tireur ramene au lacher (fin du vol a 45 %).
 */
export const ENGINE_VERSION = "1.27.0";

/** Distance max qu'une nouvelle cible de zone peut imposer au receveur (m). */
const MAX_RETARGET_MOVE_M = 5;

/**
 * Constantes de calibrage statistique (regroupees volontairement ici).
 * Elles ont ete ajustees pour que les distributions produites tombent dans la
 * tolerance de `references/league-references.json` (voir tools/calibrate.mjs).
 */
export const TUNING = {
	possessionShotAt: { mean: 16.2, sigma: 3.8, min: 5, max: 22 },
	/** Pente de la preference temporelle : plus elle est forte, plus la
	 *  possession est longue (le tir doit etre vraiment bon pour partir tot). */
	// 0,098 (recale apres l'ouverture du jeu de passe) : le swing cree des
	// receptions ouvertes et l'ancienne pente laissait partir ces tirs ~5 s
	// avant le plan — possessions 117/ equipe au lieu de 99. La pente plus
	// raide exige plus de qualite pour tirer tot, le rythme revient a la ligue.
	shotTimePreferenceSlope: 0.088,
	secondChanceShotAt: { mean: 7.2, sigma: 3.0, min: 2.5, max: 14 },
	// Recales apres l'ouverture du jeu de passe : la pente de rythme plus raide
	// defavorisait le tir a trois points (seuil 1,0 d'esperance + penalite
	// temporelle) — 30 tentees contre 35 en reference. Le plan vise plus souvent
	// l'exterieur pour compenser.
	/**
	 * Melange de couvertures sur ecran (moteur 1.12.0). CHOIX de conception, pas une
	 * mesure : le moteur ne jouait que drop (6 520 possessions observees, switch et
	 * ice a zero). La mesure qui compte est le volume reel produit et le
	 * points/possession concede PAR couverture, lus par `tools/defensive-profile.mjs`.
	 */
	coveragePriors: { drop: 0.68, switch: 0.2, ice: 0.12 },
	// 1.25.0 : 0.41/0.33/0.095/0.165 -> 0.355/0.38/0.09/0.175 (recalibre avec
	// le rythme 16,2 s et les nouveaux mouvements, deux politiques).
	zonePriors: {
		threePointer: 0.355,
		atRim: 0.38,
		lowPost: 0.09,
		midRange: 0.175,
	},
	/**
	 * Plan de possession conditionne (`possessionMemory.ts`) : le choix de zone
	 * multiplie les priors ci-dessus par des facteurs centres sur 0 — talent du
	 * cinq en place, ce que la zone rapporte a CETTE equipe ce soir, fin de match,
	 * identite stable. A niveau moyen et sans historique, on retombe sur les priors.
	 */
	planMemory: {
		/**
		 * Rendement de ligue de CHAQUE plan, en points par possession — l'ancre a
		 * laquelle la memoire compare (mesure 40 matchs, 9 384 possessions, moteur
		 * 1.11.0). Sans elle, la memoire favorise les plans deja rentables.
		 */
		baselinePoints: {
			threePointer: 1.031,
			atRim: 1.122,
			lowPost: 1.045,
			midRange: 0.909,
		},
		/** Log-facteur par 40 points d'ecart de moyenne d'attribut a 60. */
		fitGain: 0.5,
		/** Plafond du total des facteurs : au-dela, une equipe est previsible. */
		totalClip: 0.7,
		/** Dernieres 2 minutes reglees par le score. */
		lateClockSeconds: 120,
		/** Tilt de style par equipe, stable tout au long du match. */
		identityGain: 0.12,
		/**
		 * Ancres du profil adverse (`defensiveProfile.ts`). Les rendements par plan sont
		 * ceux de `baselinePoints` ci-dessus, mesures sur 9 384 possessions. Les trois
		 * autres (place, transition, prolongation, couverture) sont mesurees sur 60 matchs,
		 * 21 000 possessions, par `tools/defensive-profile.mjs`. Le capteur n'est
		 * encore consomme nulle part : ces valeurs ne servent qu'a semer les EWMA et a
		 * rendre le journal lisible. Une preference de matchup lue sans ancre propre
		 * comparait une zone au melange global — l'erreur deja commise cote memoire
		 * (cercle favorise de +2,9 pt sans rien avoir observe).
		 */
		profileAnchors: {
			zone: {
				threePointer: 1.031,
				atRim: 1.122,
				lowPost: 1.045,
				midRange: 0.909,
			},
			// Rendement concede PAR couverture, mesure sur 60 matchs / 3 749 possessions
			// ecrannees (moteur 1.12.0) : drop 1,017 (73,4 % des ecrans), switch 1,028
			// (23,3 %), glace 1,278 (3,4 %). A 126 possessions, glace n'est qu'un ordre de
			// grandeur (+-9,6 % d'erreur type), pas une loi — c'est consigne comme tel, et
			// rien ne consomme encore ces valeurs.
			coverage: { drop: 1.017, switch: 1.028, ice: 1.278 },
			transition: 1.018,
			set: 1.05,
			extended: 0.089,
		},
	},

	// 0.136 ballon perdu par possession (~99 possessions) reparti sur les ~50
	// points de decision d'une possession de 12,8 s. 1.25.0 : 0,00162 -> 0,00176
	// avec le rythme 16,2 s ; mesurer avec `tools/calibrate.mjs` avant d'y toucher.
	turnoverPerDecision: 0.00195,
	turnoverMix: { badPass: 0.55, lostBall: 0.16, travel: 0.15, offFoul: 0.14 },
	nonShootingFoulPerDecision: 0.00175,
	reboundDelayTicks: 30,
	/**
	 * Chute du ballon apres un panier marque (ticks, horloge arretee) : il
	 * franchit l'arceau visuellement avant la remise en jeu adverse, au lieu
	 * de teleporter chez l'engageur des l'arrivee du vol.
	 */
	madeDropTicks: 33,
	/**
	 * Passes par possession avant que le masque ne ferme l'option (mesure : la
	 * version cappee a 2 donnait un mur artificiel — 988/1128 possessions a
	 * EXACTEMENT 2 passes, zero au-dela, 1,81 passe/possession contre ~2,4 en
	 * NBA avec une longue queue). 5 laisse respirer la circulation de balle
	 * tout en gardant le plan de rythme (plannedShotAt) comme garde-fou.
	 */
	maxPassesPerPossession: 5,
	/**
	 * Part des possessions qui planifient un ecran sur ballon (PnR). Tire au
	 * plan de possession (canal "poss", deterministe par match) : le mouvement
	 * reste deterministe, seule l'existence du plan est aleatoire. Cible
	 * ~25-30 % : ordre de grandeur des possessions NBA finissant en action
	 * pick-and-roll (Synergy).
	 */
	ballScreenRate: 0.28,
	/**
	 * Delai (ticks, 60/s) pendant lequel le RECEVEUR d'une passe ne peut pas
	 * repasser : il sonde, son defenseur le ferme, puis il decide. Sans lui, la
	 * balle ping-pongs entre les spots (4,3 passes/possession mesurees, mur au
	 * cap) — catch-and-pass a chaque reception, aucun systeme lisible.
	 * 132 ticks = 2,2 s : cadence d'un vrai swing (recale : a 1,5 s le cap mordait encore).
	 */
	passCooldownTicks: 132,
	// 0.243 sous l'ancien mouvement ; les coupes amenent des attaquants pres du
	// cercle, donc plus de remises offensives. 0.215 etait une correction trop
	// forte (orb -8,8% / drb +8%) : le partage est conservatif, baisser l'un monte
	// l'autre.
	offensiveReboundBase: 0.232,
	/**
	 * Sens avec lequel la force relative des deux cinq sur le parquet deplace le
	 * partage offensif/defensif du rebond. 0.35 fait passer la part offensive de
	 * 0,229 a 0,253 pour un equipage a 90 contre un a 60 — ordre de grandeur de
	 * l'etalement reel des OR% d'equipe (~0,18 a ~0,27). Mesure avec
	 * `tools/sensitivity.mjs`, pas au juger.
	 */
	reboundSkillLever: 0.5,
	/** Bornes de raison : aucun equipage ne domine au point de vider la raquette. */
	reboundSkillFloor: 0.12,
	reboundSkillCeil: 0.4,
	/**
	 * Part des rebonds non credites a un joueur (rebond d'equipe, balle morte) :
	 * cale les rebonds individuels sur les references de ligue.
	 */
	deadBallReboundRate: 0.15,
	/**
	 * Probabilite qu'une perte de balle soit creditee a un intercepteur. Monte
	 * avec le mouvement defensife reel (talonnage des coupes, aide cote faible) :
	 * les defenseurs sont plus souvent en deplacement au moment de la faute de
	 * main, donc personne n'est a portee de balle (`pickStealer`) et la balle
	 * morte echappe au credit. A re-mesurer avec toute evolution de
	 * `policy/movement.ts`.
	 */
	// Recale apres le fix defensif 1.10.0, puis 1.25.0 : 0,62 -> 0,66 pour que
	// le credit suive les nouvelles trajectoires (coupes, aide, lacet).
	stealCreditRate: 0.66,
	/** Portee (m) d'une interception : au-dela, aucun defenseur ne peut etre credite. */
	stealRadius: 2.4,
	/**
	 * Part de `stealing` dans le choix de l'intercepteur, le reste allant a la
	 * proximite. 1.25.0 : 0,85 -> 0,90 (le specialist doit rester au-dessus de
	 * 1,5x ses coequipiers apres le nouveau mouvement defensif).
	 */
	stealSkillLever: 0.95,
	/**
	 * Portee de lecture par point de `stealing` : un voleur d'elite intercepte
	 * des couloirs PLUS LARGES (grandes mains, anticipation), un mollasson ne
	 * couvre que son corps. 0,8 => portee x1,36 a 95, x0,84 a 25. Recale apres
	 * l'ouverture du jeu de passe : a portee fixe, la proximate dominait
	 * systematiquement et le test d'atution (elite >= 1,5x par minute) ne
	 * passait plus — le credit revenait au plus proche, pas au plus adroit.
	 */
	stealReachSkill: 0.9,
	/**
	 * Taux d'echec d'une passe, loi multiplicative (`passFailProbability`).
	 * L'ancienne loi ajoutait des points de pourcentage absolus a une base de
	 * 0,966 : composee sur les ~210 passes d'un match et plafonnee a 0,995 en haut
	 * de l'echelle, elle donnait un ratio d'echec de 12,1x entre un cinq a 20 et un
	 * cinq a 90 en `pss`, soit un etalement de TO% de 2,31x — les deux tiers des
	 * balles perdues du premier sortaient de ses passes manquees, et `pss`
	 * devenait le rating le plus puissant du moteur (pts +13,6 %, fta +28,6 %).
	 * Ici le talent deplace le taux d'echec lui-meme : ratio de 2,6x par passe,
	 * 1,28x sur les balles perdues du match (1,17x seulement sur un ecart realiste
	 * 45<->75), a moyenne constante (mesures `tools/sensitivity.mjs`).
	 */
	// Recale apres l'ouverture du jeu de passe (2,69 passes/possession contre
	// 1,81 avant) : le total d'echecs par MATCH doit rester constant, la
	// probabilite par passe baisse d'autant (sinon tov +37 %, possessions +19 %).
	passFailBase: 0.0066,
	// 0,7 (recale au fix defensif 1.10.0) : la part de pression dans l'echec
	// de passe a baisse (le defenseur presse est reellement proche desormais),
	// le poids du talent suit pour garder le ratio d'echec par passe ~2,6x
	// entre un passeur a 20 et un a 90 sous pression reelle (mesure test
	// skillAttribution, garde par le test de balles perdues).
	passFailSkill: 0.7,
	// Recale apres le fix defensif 1.10.0 : le defenseur presse est desormais
	// a ~1,0 m du porteur (profondeur contest) au lieu de ~1,6 m cote ownHoop,
	// la pression moyenne double — le cout par unite de pression est divise
	// par ~1,75 pour rendre la meme part d'echec par passe (mesure calibrate).
	passPressureCost: 0.012,
	// 0,57 (recale) : la circulation donne plus de tirs assistables, le taux
	// d'accreditation baisse pour tenir les ~26 passes decisives de reference.
	assistRate: 0.68,
	madeBasketStoppageSeconds: 0.55,
	decisionIntervalTicks: 15,
	moveRefreshTicks: 6,
	/**
	 * Fatigue, en points de stamina par seconde. `staminaNow` se vidait depuis la
	 * version 1.0 sans jamais etre lu nulle part, et sans recuperation : les deux
	 * a la fois. Depuis 1.6.0, le solde restant borne l'acceleration
	 * (`physics.fatigueMultiplier`), et le banc rend de la stamina. Regles : le
	 * drain est inverse de `endu`, la recovery ne l'est PAS (un joueur peu adroit
	 * a l'effort ne doit pas recuperer plus vite qu'un joueur enduranti).
	 */
	staminaDrainBase: 0.055,
	staminaDrainEndu: 0.0003,
	staminaRecoveryBase: 0.03,
	staminaRecoveryEndu: 0.0002,
	injuryPerPlayerMinute: 0.00085,
	substitutionWindowSeconds: 180,
	contestDistance: 2.3,
	fastBreakSeconds: 6,
};

/**
 * Part de rebond offensif selon la force de rebond moyenne (`attrs.rebounding`)
 * des deux cinq sur le parquet. A egalite, on retrouve exactement
 * `TUNING.offensiveReboundBase`, qui est l'ancre moyenne ligue deja calibree.
 */
export const reboundOffensiveRate = (
	offenseRebounding: number,
	defenseRebounding: number,
): number => {
	const rel = (offenseRebounding - defenseRebounding) / 100;
	const rate =
		TUNING.offensiveReboundBase * (1 + TUNING.reboundSkillLever * rel);
	return Math.max(
		TUNING.reboundSkillFloor,
		Math.min(TUNING.reboundSkillCeil, rate),
	);
};

/**
 * Probabilite qu'une passe soit manquee. `passing` 0..100, `pressure` 0..1
 * (proximite du defenseur a l'emission), `dist` en metres. Le talent multiplie le
 * taux d'echec de base au lieu de deplacer des points absolus : compose sur ~210
 * passes par match, un terme additif meme petit devient un etalement de plusieurs
 * facteurs (voir le commentaire de `TUNING.passFailBase`).
 */
export const passFailProbability = (
	passing: number,
	pressure: number,
	dist: number,
): number => {
	const skill = 1 + (TUNING.passFailSkill * (50 - passing)) / 50;
	const fail =
		TUNING.passFailBase * Math.max(0.1, skill) +
		pressure * TUNING.passPressureCost +
		(dist > 18 ? 0.05 : 0);
	return Math.max(0.002, Math.min(0.25, fail));
};

type StealCandidate = { x: number; y: number; attrs: { stealing: number } };

/**
 * Qui est credite de l'interception. Parmi les defenseurs a portee de balle, le
 * score est proximite x talent de voleur : la proximite reste dominante (on
 * n'intercepte pas a 5 m), `stealing` arbitre entre deux corps au meme endroit.
 * Personne a portee => le plus proche, comme avant, pour que le total d'equipe
 * ne change pas : cette fonction repartit les interceptions, elle n'en cree pas.
 */
/** Distance point -> segment [A,B] (m) : la geometrie du couloir de passe. */
const distToLane = (
	px: number,
	py: number,
	ax: number,
	ay: number,
	bx: number,
	by: number,
): number => {
	const abx = bx - ax;
	const aby = by - ay;
	const len2 = abx * abx + aby * aby || 1;
	const t = Math.max(
		0,
		Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2),
	);
	return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
};

export const pickStealer = <T extends StealCandidate>(
	defenders: T[],
	x: number,
	y: number,
	rng: Rng,
): T | null => {
	let best: T | null = null;
	let bestScore = -Infinity;
	let nearest: T | null = null;
	let nearestDist = Infinity;
	for (const d of defenders) {
		const dist = Math.hypot(d.x - x, d.y - y);
		if (dist < nearestDist) {
			nearestDist = dist;
			nearest = d;
		}
		// Portee de lecture individuelle : le talent de voleur elargit le
		// couloir couvert (attribution seulement, les totaux ne changent pas —
		// personne a portee reste resoudu par le plus proche, comme avant).
		const reach =
			TUNING.stealRadius *
			(1 + (TUNING.stealReachSkill * (d.attrs.stealing - 50)) / 100);
		if (dist > reach) {
			continue;
		}
		// Denominateur COMMUN (pas la portee propre) : la proximite reste
		// dominante — un corps au contact bat un grand bras a 2,3 m, la portee
		// elargie ne rend le voleur d'elite qu'ELIGIBLE plus souvent.
		const proximity = 1 - dist / TUNING.stealRadius;
		const lever = TUNING.stealSkillLever;
		const skill = 1 - lever + (lever * d.attrs.stealing) / 100;
		const score = proximity * skill + rng.float(0, 0.05);
		if (score > bestScore) {
			bestScore = score;
			best = d;
		}
	}
	return best ?? nearest;
};

type BallMode = "held" | "pass" | "shot" | "loose" | "dead" | "drop";

type FlightInfo = {
	shooterId: number;
	shotType: ShotType;
	value: 2 | 3;
	made: boolean;
	contest: number;
	releaseTick: number;
	arriveTick: number;
	assistedCandidate: number | null;
	secondChance: boolean;
	fastBreak: boolean;
	/** Marqueur et position au release : le MAKE n'est journalise qu'a l'arrivee. */
	defenderId?: number;
	releasePos?: [number, number, number];
	/** Point d'impact visuel d'un tir manque (cerceau ou panneau), en repere de jeu. */
	contact?: { x: number; y: number; kind: "rim" | "backboard" };
};

type FreeThrowState = {
	shooterId: number;
	team: TeamSide;
	attempts: number;
	index: number;
	made: number;
	nextTick: number;
	andOne: boolean;
};

/**
 * Lancer franc : duree du vol (ticks) jusqu'au cerceau et intervalle entre deux
 * tentatives. Le vol est purement visuel (la position du ballon n'entre dans
 * aucune decision : le resultat reste tire a `nextTick`, comme avant) mais il
 * doit arriver au cerceau au tick du lancer, sans saut de position.
 */
const FT_FLIGHT_TICKS = 24;
const FT_ATTEMPT_GAP_TICKS = 40;
/** Hauteur de la main du tireur de lancer franc (repere de projection). */
const FT_RELEASE_Z = 1.45;

type ReboundState = {
	shooterId: number;
	shotType: ShotType;
	offenseTeam: TeamSide;
	secondChance: boolean;
	fastBreak: boolean;
	resolveTick: number;
	x: number;
	y: number;
};

/**
 * Point d'impact d'un tir manque (moteur 1.26.0) : bord du cerceau ou planche.
 * Repere jeu, z de projection a 0 (les cerceaux sont peints au sol dans le
 * rendu). Fonction pure pour les tests et pour `executeShot`.
 */
export const missContactPoint = (
	hoop: { x: number; y: number },
	shooter: { x: number; y: number },
	cfg: SportConfig,
	rng: Rng,
): { x: number; y: number; kind: "rim" | "backboard" } => {
	const baselineDir = hoop.x < cfg.courtLength / 2 ? -1 : 1;
	if (rng.bool(0.72)) {
		const angle =
			Math.atan2(shooter.y - hoop.y, shooter.x - hoop.x) +
			rng.float(-1.15, 1.15);
		const radius = RIM_RADIUS + BALL_RADIUS * 0.65;
		return {
			x: Math.max(
				0.4,
				Math.min(cfg.courtLength - 0.4, hoop.x + Math.cos(angle) * radius),
			),
			y: Math.max(
				0.4,
				Math.min(cfg.courtWidth - 0.4, hoop.y + Math.sin(angle) * radius),
			),
			kind: "rim",
		};
	}
	return {
		x: Math.max(
			0.4,
			Math.min(cfg.courtLength - 0.4, hoop.x + baselineDir * BACKBOARD_OFFSET),
		),
		y: Math.max(
			0.4,
			Math.min(
				cfg.courtWidth - 0.4,
				hoop.y +
					rng.float(-BACKBOARD_HALF_WIDTH * 0.9, BACKBOARD_HALF_WIDTH * 0.9),
			),
		),
		kind: "backboard",
	};
};

export const shotActionNameOf = (shotType: ShotType): string => {
	if (shotType === "threePointer") {
		return "SHOOT_THREE";
	}
	if (shotType === "atRim" || shotType === "putBack" || shotType === "tipIn") {
		return "SHOOT_AT_RIM";
	}
	if (shotType === "lowPost") {
		return "SHOOT_LOW_POST";
	}
	return "SHOOT_MID_RANGE";
};

const OVERALL_WEIGHTS: Array<
	[keyof ReturnType<typeof deriveEngineAttributes>, number]
> = [
	["insideShooting", 0.22],
	["midShooting", 0.16],
	["threeShooting", 0.14],
	["passing", 0.14],
	["defense", 0.16],
	["rebounding", 0.1],
	["speed", 0.08],
];

/** Un systeme nomme peut imposer ou retirer l'ecran sur ballon. */
const setBallScreenFor = (set: PlaySet, rolled: boolean): boolean => {
	switch (set.action) {
		case "pickAndRoll":
			return true;
		case "fiveOut":
		case "postUp":
		case "iso":
			return false;
		default:
			return rolled;
	}
};

/**
 * Applique un appariement explicite defenseur -> homme en conservant une
 * bijection : si l'homme etait tenu par un autre defenseur, celui-ci herite de
 * l'ancien homme du defenseur designe (echange, comme un switch).
 */
const applyMatchup = (
	map: Record<number, number>,
	defense: SimPlayer[],
	offense: SimPlayer[],
	defenderPid: number,
	manPid: number,
): void => {
	if (
		!defense.some((p) => p.pid === defenderPid) ||
		!offense.some((p) => p.pid === manPid)
	) {
		return;
	}
	const previousMan = map[defenderPid];
	if (previousMan === manPid) {
		return;
	}
	for (const d of defense) {
		if (d.pid !== defenderPid && map[d.pid] === manPid) {
			if (previousMan !== undefined) {
				map[d.pid] = previousMan;
			}
		}
	}
	map[defenderPid] = manPid;
};

export const overallRating = (p: SimPlayer): number => {
	let total = 0;
	for (const [key, weight] of OVERALL_WEIGHTS) {
		total += (p.attrs[key] as number) * weight;
	}
	return total;
};

/**
 * Snapshot serialisable d'une simulation en cours (round-trip JSON sur).
 * Contient tout l'etat mutable : RNG, joueurs (stamina comprise), memoires,
 * tactiques resolues, journal d'evenements et file de commandes de coaching.
 */
export type MatchSnapshot = {
	schema: "zengm2d.snapshot.v1";
	engineVersion: string;
	seed: string;
	tick: number;
	period: number;
	state: Record<string, unknown>;
};

const cloneSnapshotValue = <T>(value: T): T => {
	if (value === undefined) {
		return value;
	}
	return JSON.parse(JSON.stringify(value)) as T;
};

export class MatchSimulation {
	opts: MatchOptions;
	cfg: SportConfig;
	rng: Rng;
	log: EventLog;
	policy: MatchPolicy;
	/** Politiques par camp ; null = la politique principale `policy` decide. */
	private policyHome: MatchPolicy | null;
	private policyAway: MatchPolicy | null;
	fallbackPolicy: MatchPolicy;
	players: SimPlayer[];
	teamStats: [TeamStats, TeamStats];
	score: [number, number];
	scoreByPeriod: Array<[number, number]>;
	foulsByPeriod: [number[], number[]];
	teamFouls: [number, number];
	period: number;
	clock: number;
	shotClock: number;
	possession: TeamSide;
	tick: number;
	finished: boolean;
	overtimes: number;
	trajectory: TrajectoryFrame[];
	trajectoryMode: TrajectoryMode;
	injuries: InjuryReport[];
	teamFoulsFlag: [boolean, boolean];
	// possession en cours
	possStartedTick: number;
	possElapsed: number;
	plannedShotAt: number;
	plannedZone: ShotType;
	handlerPid: number | null;
	lastPasserId: number | null;
	secondChance: boolean;
	fastBreak: boolean;
	// ballon
	ballX: number;
	ballY: number;
	ballZ: number;
	ballVx: number;
	ballVy: number;
	ballVz: number;
	ballMode: BallMode;
	holderId: number | null;
	flight: FlightInfo | null;
	/** Tick de la derniere passe jouee : cadence le swing (delai de respiration). */
	lastPassTick: number;
	/** Ecran sur ballon planifie pour la possession en cours (PnR). */
	ballScreenPlanned: boolean;
	/** Memoire de possession par camp : ce que chaque zone rapporte ICI, ce soir. */
	possessionMemory: [PossessionMemory, PossessionMemory];
	/** Score au debut de la possession de chaque camp (la difference = points marques). */
	possessionStartScore: [number, number];
	/** Une possession a-t-elle deja ete planifiee (le tip-off ne se solde pas). */
	possessionLive: boolean;
	/** Tilt de style par camp, stable sur tout le match. */
	teamIdentity: [Record<ZoneKey, number>, Record<ZoneKey, number>];
	/** Tilt de couverture par camp (defense), independant de l'identite offensive. */
	coverageIdentity: [
		Record<CoverageKind, number>,
		Record<CoverageKind, number>,
	];
	/** Profil de chaque defense, vu par l'attaque d'en face (observation seule). */
	defensiveProfiles: [DefensiveProfile, DefensiveProfile];
	/** Couverture decidee sur l'ecran de la possession en cours ; null hors PnR. */
	coveragePlanned: CoverageKind | null;
	/** La possession en cours est-elle nee d'une contre-attaque ? */
	possessionWasTransition: boolean;
	/** La possession a-t-elle ete planifiee en fin de match (clutch) ? */
	possessionWasClutch: boolean;
	/**
	 * L'ecran sur ballon VouLU par le plan de possession. `ballScreenPlanned` est
	 * remise a false des que le tir part (`resolveShot`), ce qui ferait passer une
	 * possession Ecrannee pour non ecrannee au reglement : le journal et le profil
	 * ont besoin de l'intention, pas de l'etat rez.
	 */
	possessionScreenPlanned: boolean;
	/** Journal des plans de possession joues (lecture du style, pas du hash). */
	possessionPlan: {
		team: TeamSide;
		zone: ZoneKey;
		screened: boolean;
		coverage: CoverageKind | null;
		transition: boolean;
		/** Planifiee dans les deux dernieres minutes (clutch) ? */
		clutch: boolean;
		extended: boolean;
		points: number;
	}[];
	/** Fin de la chute filet apres panier (mode "drop") ; null sinon. */
	dropEndTick: number | null;
	passTarget: number | null;
	passArriveTick: number;
	freeThrows: FreeThrowState | null;
	rebound: ReboundState | null;
	/** Dernier rebondeur credite : geste de saut a l'ecran (18 ticks, 0,3 s). */
	reboundAnim: { pid: number; startTick: number; endTick: number } | null;
	moveIntents: Record<number, MoveIntent>;
	lastDecisionTick: number;
	lastMoveTick: number;
	lastSubTick: number;
	decisions: number;
	policyFallbacks: number;
	subWindowCounter: number;
	// extras
	pointsInPaint: [number, number];
	fastBreakPoints: [number, number];
	secondChancePoints: [number, number];
	benchPoints: [number, number];
	leadChanges: number;
	ties: number;
	largestLead: [number, number];
	lastLeader: number;
	lastScoreSum: number;
	needsDecision: boolean;
	periodStartScore: [number, number];
	passCount: number;
	started: boolean;
	lastInjuryCheckTick: number;
	/** Contraintes tactiques actives (J8), fournies via MatchOptions.tactic. */
	tacticConstraints: TacticConstraints | null = null;
	/** Tactiques d'equipe par camp (moteur 1.18.0), toujours resolues. */
	private teamTactics: [ResolvedTeamTactics, ResolvedTeamTactics];
	/** Temps-morts restants par camp (coaching en direct, 1.24.0). */
	timeoutsLeft: [number, number];
	/** Commandes de coaching en attente, triees par tick puis ordre d'arrivee. */
	private coachingQueue: Array<{ command: CoachingCommand; order: number }>;
	private coachingOrder: number;

	constructor(opts: MatchOptions) {
		this.opts = opts;
		this.cfg = opts.config ?? NBA_CONFIG;
		this.rng = new Rng(opts.seed);
		this.log = new EventLog();
		this.policy = opts.policy ?? opts.policyHome ?? new HeuristicPolicy();
		this.policyHome = opts.policyHome ?? null;
		this.policyAway = opts.policyAway ?? null;
		this.fallbackPolicy = opts.fallbackPolicy ?? new HeuristicPolicy();
		this.players = this.buildRoster(opts.home, 0).concat(
			this.buildRoster(opts.away, 1),
		);
		this.teamStats = [createEmptyTeamStats(), createEmptyTeamStats()];
		this.score = [0, 0];
		this.scoreByPeriod = [];
		this.foulsByPeriod = [[], []];
		this.teamFouls = [0, 0];
		this.teamFoulsFlag = [false, false];
		this.period = 1;
		this.clock = this.cfg.periodSeconds;
		this.shotClock = this.cfg.shotClock;
		this.possession = 0;
		this.tick = 0;
		this.finished = false;
		this.overtimes = 0;
		this.trajectory = [];
		this.trajectoryMode = parseTrajectoryMode(opts.recordTrajectory);
		this.injuries = [];
		this.possStartedTick = 0;
		this.possElapsed = 0;
		this.plannedShotAt = TUNING.possessionShotAt.mean;
		this.plannedZone = "threePointer";
		this.handlerPid = null;
		this.lastPasserId = null;
		this.secondChance = false;
		this.fastBreak = false;
		this.ballX = this.cfg.courtLength / 2;
		this.ballY = this.cfg.courtWidth / 2;
		this.ballZ = 1;
		this.ballVx = 0;
		this.ballVy = 0;
		this.ballVz = 0;
		this.ballMode = "dead";
		this.holderId = null;
		this.flight = null;
		this.lastPassTick = -TUNING.passCooldownTicks;
		this.ballScreenPlanned = false;
		this.possessionMemory = [
			new PossessionMemory(TUNING.planMemory.baselinePoints),
			new PossessionMemory(TUNING.planMemory.baselinePoints),
		];
		this.possessionStartScore = [0, 0];
		this.possessionLive = false;
		this.teamIdentity = [
			identityForTeam(opts.home.tid, TUNING.planMemory.identityGain),
			identityForTeam(opts.away.tid, TUNING.planMemory.identityGain),
		];
		this.possessionPlan = [];
		this.defensiveProfiles = [
			new DefensiveProfile(TUNING.planMemory.profileAnchors),
			new DefensiveProfile(TUNING.planMemory.profileAnchors),
		];
		this.coveragePlanned = null;
		this.possessionWasTransition = false;
		this.possessionWasClutch = false;
		this.possessionScreenPlanned = false;
		this.coverageIdentity = [
			coverageIdentityForTeam(opts.home.tid),
			coverageIdentityForTeam(opts.away.tid),
		];
		this.dropEndTick = null;
		this.passTarget = null;
		this.passArriveTick = 0;
		this.freeThrows = null;
		this.rebound = null;
		this.reboundAnim = null;
		this.moveIntents = {};
		this.lastDecisionTick = -999;
		this.lastMoveTick = -999;
		this.lastSubTick = 0;
		this.decisions = 0;
		this.policyFallbacks = 0;
		this.subWindowCounter = 0;
		this.pointsInPaint = [0, 0];
		this.fastBreakPoints = [0, 0];
		this.secondChancePoints = [0, 0];
		this.benchPoints = [0, 0];
		this.leadChanges = 0;
		this.ties = 0;
		this.largestLead = [0, 0];
		this.lastLeader = 0;
		this.lastScoreSum = 0;
		this.needsDecision = false;
		this.periodStartScore = [0, 0];
		this.passCount = 0;
		this.started = false;
		this.lastInjuryCheckTick = 0;
		this.teamTactics = [
			resolveTeamTactics(opts.tactics?.home),
			resolveTeamTactics(opts.tactics?.away),
		];
		const timeouts = Math.max(
			0,
			Math.floor(opts.timeoutsPerTeam ?? DEFAULT_TIMEOUTS_PER_TEAM),
		);
		this.timeoutsLeft = [timeouts, timeouts];
		this.coachingQueue = [];
		this.coachingOrder = 0;
		this.rebuildTacticConstraints();
		for (const command of opts.coaching ?? []) {
			this.addCoachingCommand(command);
		}
	}

	// ------------------------------------------------------------------
	// Mise en place
	// ------------------------------------------------------------------

	/** Blessures en cours de match (hazard par joueur et par minute). */
	private maybeInjure(): void {
		if (this.tick - this.lastInjuryCheckTick < this.cfg.ticksPerSecond * 60) {
			return;
		}
		this.lastInjuryCheckTick = this.tick;
		for (const p of this.players) {
			if (!p.onCourt || p.injured) {
				continue;
			}
			// On ne blesse jamais un joueur si son equipe ne peut pas aligner
			// 5 joueurs valides : le match doit rester jouable (spec section 14).
			const healthy = this.players.filter(
				(q) => q.team === p.team && !q.injured,
			).length;
			if (healthy <= this.cfg.numPlayersOnCourt) {
				continue;
			}
			const rng = this.rng.channel(
				"injury",
				Math.floor(this.tick / (this.cfg.ticksPerSecond * 60)),
				p.pid,
			);
			const injuryRate =
				this.opts.injuryPerPlayerMinute ?? TUNING.injuryPerPlayerMinute;
			if (injuryRate <= 0 || !rng.bool(injuryRate)) {
				continue;
			}
			p.injured = true;
			p.injuryGamesRemaining = rng.int(1, 6);
			p.onCourt = false;
			this.injuries.push({
				pid: p.pid,
				team: p.team,
				kind: "game",
				gamesRemaining: p.injuryGamesRemaining,
				newThisGame: true,
			});
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "INJURY",
				team: p.team,
				playerId: p.pid,
				pos: [p.x, p.y, 0],
				data: {
					kind: "game",
					severity: "game",
					gamesRemaining: p.injuryGamesRemaining,
				},
			});
			const replacement = this.players.find(
				(q) => q.team === p.team && !q.onCourt && !q.injured,
			);
			if (replacement) {
				this.enterFromBench(replacement);
				this.log.emit({
					tick: this.tick,
					clock: this.clock,
					period: this.period,
					type: "SUBSTITUTION",
					team: p.team,
					playerId: replacement.pid,
					targetId: p.pid,
					data: { outId: p.pid, inId: replacement.pid, reason: "injury" },
				});
			}
			this.reassignHandlerAfterRemoval(p, replacement);
			this.matchupCache = null;
			break;
		}
	}

	private commitShotClockViolation(): void {
		const team = this.possession;
		const handler =
			this.handlerPid === null ? null : this.findPlayer(this.handlerPid);
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "TURNOVER",
			team,
			playerId: handler ? handler.pid : undefined,
			data: { kind: "shotClock" },
		});
		if (handler) {
			handler.stat.tov++;
		}
		this.teamStats[team].tov++;
		this.changePossession();
	}

	/** Agregation des statistiques d'equipe a partir des statistiques joueurs. */
	private aggregateTeamStats(): void {
		for (const side of [0, 1] as TeamSide[]) {
			const t = createEmptyTeamStats();
			for (const p of this.players) {
				if (p.team !== side) {
					continue;
				}
				t.fg += p.stat.fg;
				t.fga += p.stat.fga;
				t.tp += p.stat.tp;
				t.tpa += p.stat.tpa;
				t.ft += p.stat.ft;
				t.fta += p.stat.fta;
				t.orb += p.stat.orb;
				t.drb += p.stat.drb;
				t.ast += p.stat.ast;
				t.stl += p.stat.stl;
				t.blk += p.stat.blk;
				t.tov += p.stat.tov;
				t.pf += p.stat.pf;
			}
			t.pts = this.score[side];
			t.poss = t.fga + 0.44 * t.fta - t.orb + t.tov;
			this.teamStats[side] = t;
		}
	}

	private buildRoster(team: TeamInput, side: TeamSide): SimPlayer[] {
		const available = team.players.filter(
			(p) =>
				!p.injury || p.injury.gamesRemaining <= 0 || p.injury.playingThrough,
		);
		if (available.length < this.cfg.numPlayersOnCourt) {
			throw new InsufficientRosterError(
				`Equipe ${team.abbrev}: ${available.length} joueur(s) disponible(s), ${this.cfg.numPlayersOnCourt} requis`,
			);
		}
		const sorted = available.slice().sort((a, b) => {
			const oa = deriveEngineAttributes(a.ratings);
			const ob = deriveEngineAttributes(b.ratings);
			const sa =
				oa.insideShooting * 0.3 +
				oa.midShooting * 0.2 +
				oa.threeShooting * 0.2 +
				oa.defense * 0.2 +
				oa.passing * 0.1;
			const sb =
				ob.insideShooting * 0.3 +
				ob.midShooting * 0.2 +
				ob.threeShooting * 0.2 +
				ob.defense * 0.2 +
				ob.passing * 0.1;
			return sb - sa;
		});

		const rotationTargets = this.rotationTargets(sorted.length);
		const minutesAvailable =
			(this.cfg.periodSeconds * this.cfg.numPeriods) / 60;

		return sorted
			.map((p, index) => {
				const attrs = deriveEngineAttributes(p.ratings);
				const formFactor = p.formFactor ?? 1;
				const sim: SimPlayer = {
					pid: p.pid,
					team: side,
					idx: index,
					name: p.name,
					pos: p.pos ?? "F",
					jersey: p.jerseyNumber ?? index + 5,
					attrs,
					ratings: p.ratings,
					x: 0,
					y: 0,
					vx: 0,
					vy: 0,
					onCourt: index < this.cfg.numPlayersOnCourt,
					playedThisGame: false,
					startedGame: index < this.cfg.numPlayersOnCourt,
					fouls: 0,
					injured: false,
					injuryGamesRemaining: 0,
					secondsPlayed: 0,
					secondsThisStint: 0,
					staminaNow: 100,
					stat: createEmptyPlayerStats(),
					targetX: 0,
					targetY: 0,
					role: index < this.cfg.numPlayersOnCourt ? "starter" : "bench",
					state: "IDLE",
					rotationTarget: rotationTargets[index] / 60,
				};
				if (formFactor !== 1) {
					for (const key of Object.keys(sim.attrs) as Array<
						keyof typeof sim.attrs
					>) {
						sim.attrs[key] = Math.min(
							100,
							Math.max(0, sim.attrs[key] * formFactor),
						);
					}
				}
				return sim;
			})
			.map((p) => {
				void minutesAvailable;
				return p;
			});
	}

	/** Objectif de minutes par joueur (somme = 5 x duree du match). */
	private rotationTargets(count: number): number[] {
		const minutes = 5 * ((this.cfg.periodSeconds * this.cfg.numPeriods) / 60);
		const shape = [
			0.155, 0.147, 0.138, 0.13, 0.121, 0.086, 0.077, 0.06, 0.052, 0.034,
		];
		const raw: number[] = [];
		for (let i = 0; i < count; i++) {
			raw.push(shape[i] ?? 0.02);
		}
		const total = raw.reduce((a, b) => a + b, 0);
		return raw.map((v) => (v / total) * minutes * 60);
	}

	// ------------------------------------------------------------------
	// Boucle principale
	// ------------------------------------------------------------------

	run(): MatchResult {
		if (!this.started) {
			this.startGame();
		}
		let guard = 0;
		const maxTicks =
			60 *
			(this.cfg.periodSeconds * (this.cfg.numPeriods + this.cfg.maxOvertimes) +
				3600);
		while (!this.finished && guard < maxTicks) {
			this.advanceTick();
			guard++;
		}
		if (!this.finished) {
			// Garde-fou : on ne doit jamais boucler sans fin.
			this.endPeriod();
		}
		return this.finalize();
	}

	/** Avance de `n` ticks (utilise par le rendu temps reel). */
	advanceTicks(n: number): void {
		if (!this.started) {
			this.startGame();
		}
		for (let i = 0; i < n && !this.finished; i++) {
			this.advanceTick();
		}
	}

	/**
	 * Avance jusqu'a la prochaine fin de periode (ou la fin du match) : c'est
	 * la pause naturelle du direct (quart-temps / prolongations).
	 */
	runToPeriodEnd(): "period" | "final" {
		if (!this.started) {
			this.startGame();
		}
		const startPeriod = this.period;
		const maxTicks =
			60 * (Math.max(this.cfg.periodSeconds, this.cfg.overtimeSeconds) + 3600);
		let guard = 0;
		while (!this.finished && this.period === startPeriod && guard < maxTicks) {
			this.advanceTick();
			guard++;
		}
		return this.finished ? "final" : "period";
	}

	/**
	 * Resultat partiel a l'instant courant (box score et stats cumulees). Le
	 * `simHash` n'est une identite de rejeu qu'une fois le match termine.
	 */
	resultSoFar(): MatchResult {
		return this.finalize();
	}

	/**
	 * Ajoute une commande de coaching en attente. Les commandes sont appliquees
	 * a leur tick (bornes par l'ordre d'arrivee), avant le tick suivant ; une
	 * commande dont le tick est deja atteint s'applique au prochain tick.
	 */
	addCoachingCommand(command: CoachingCommand): void {
		const cloned = cloneSnapshotValue(command);
		cloned.tick = Math.max(0, Math.floor(cloned.tick));
		this.coachingQueue.push({ command: cloned, order: this.coachingOrder++ });
		this.coachingQueue.sort(
			(a, b) => a.command.tick - b.command.tick || a.order - b.order,
		);
	}

	/**
	 * Remplace la file de coaching par une timeline complete (rejeu/resync d'un
	 * rendu depuis un snapshot). Les commandes anterieures au tick courant sont
	 * deja appliquees dans l'etat restaure ; seules les suivantes sont requeuees.
	 */
	setCoachingQueue(commands: CoachingCommand[]): void {
		this.coachingQueue = [];
		this.coachingOrder = 0;
		for (const raw of commands) {
			if (!raw || raw.tick < this.tick) {
				continue;
			}
			const cloned = cloneSnapshotValue(raw);
			cloned.tick = Math.max(0, Math.floor(cloned.tick));
			this.coachingQueue.push({ command: cloned, order: this.coachingOrder++ });
		}
		this.coachingQueue.sort(
			(a, b) => a.command.tick - b.command.tick || a.order - b.order,
		);
	}

	/** Applique les commandes de coaching dues (tick atteint, etat sur pour un temps-mort). */
	private processCoaching(): void {
		while (this.coachingQueue.length > 0) {
			const next = this.coachingQueue[0];
			if (next.command.tick > this.tick) {
				break;
			}
			if (next.command.kind === "timeout" && !this.canApplyTimeout()) {
				// Temps-mort demande pendant un tir/passe/rebond : il attend le
				// premier etat de jeu sur, comme un temps-mort appele au banc.
				break;
			}
			this.coachingQueue.shift();
			if (next.command.kind === "timeout") {
				this.applyTimeoutCommand(next.command.team);
			} else {
				this.setTeamTactics(next.command.team, next.command.tactics);
			}
		}
	}

	private canApplyTimeout(): boolean {
		return (
			!this.finished &&
			this.started &&
			this.ballMode === "held" &&
			this.freeThrows === null &&
			this.rebound === null
		);
	}

	private applyTimeoutCommand(team: TeamSide): void {
		if (this.timeoutsLeft[team] <= 0) {
			return;
		}
		this.timeoutsLeft[team] -= 1;
		for (const p of this.players) {
			if (p.onCourt && !p.injured) {
				p.staminaNow = Math.min(100, p.staminaNow + TIMEOUT_STAMINA_RECOVERY);
			}
		}
		// L'evenement porte l'equipe qui garde le ballon (possession apres le
		// temps-mort, comme le moteur natif) ; `calledBy` garde qui l'a demande.
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "TIMEOUT",
			team: this.possession,
			data: { numLeft: this.timeoutsLeft[team], calledBy: team },
		});
		// Remise en jeu : l'equipe qui avait le ballon le conserve (regle NBA),
		// la contre-attaque et le deuxieme chance sont eteints, le plan repart.
		this.fastBreak = false;
		this.secondChance = false;
		this.ballMode = "dead";
		this.holderId = null;
		this.flight = null;
		this.rebound = null;
		this.passTarget = null;
		this.startPossession(this.possession, "timeout");
	}

	/** Change les tactiques d'un camp en cours de match (effet immediat). */
	setTeamTactics(team: TeamSide, tactics: TeamTactics): void {
		this.teamTactics[team] = resolveTeamTactics(tactics);
		this.rebuildTacticConstraints();
	}

	private rebuildTacticConstraints(): void {
		const sideConstraints = this.teamTactics.map((tactics, index) =>
			tactics.drawings.length > 0
				? constraintsFromDrawings(
						tactics.drawings.map((drawing) => ({
							...drawing,
							team: index as TeamSide,
						})),
					)
				: null,
		);
		this.tacticConstraints = mergeTacticConstraints(
			this.opts.tactic ?? null,
			sideConstraints[0],
			sideConstraints[1],
		);
	}

	/**
	 * Etat complet et serialisable a l'instant courant. `MatchSimulation.restore`
	 * reconstruit une simulation qui reprend exactement au tick courant (meme
	 * RNG, memes joueurs/fatigue, memes memoires, memes tactiques).
	 */
	snapshot(): MatchSnapshot {
		const skip = new Set([
			"opts",
			"cfg",
			"policy",
			"policyHome",
			"policyAway",
			"fallbackPolicy",
			"trajectoryMode",
			"rng",
			"log",
			"possessionMemory",
			"defensiveProfiles",
			"coachingQueue",
			"coachingOrder",
		]);
		const state: Record<string, unknown> = {};
		for (const key of Object.keys(this)) {
			if (skip.has(key)) {
				continue;
			}
			state[key] = cloneSnapshotValue((this as any)[key]);
		}
		state.rng = { ...this.rng.state(), calls: this.rng.calls };
		state.log = {
			events: cloneSnapshotValue(this.log.events),
			seq: this.log.seq,
		};
		state.possessionMemory = this.possessionMemory.map((memory) =>
			memory.toSnapshot(),
		);
		state.defensiveProfiles = this.defensiveProfiles.map((profile) =>
			profile.toSnapshot(),
		);
		state.coachingQueue = this.coachingQueue.map((entry) => ({
			command: cloneSnapshotValue(entry.command),
			order: entry.order,
		}));
		state.coachingOrder = this.coachingOrder;
		return {
			schema: "zengm2d.snapshot.v1",
			engineVersion: ENGINE_VERSION,
			seed: this.opts.seed,
			tick: this.tick,
			period: this.period,
			state,
		};
	}

	static restore(opts: MatchOptions, snapshot: MatchSnapshot): MatchSimulation {
		if (snapshot?.schema !== "zengm2d.snapshot.v1") {
			throw new Error("Snapshot zengm2d invalide");
		}
		if (snapshot.engineVersion !== ENGINE_VERSION) {
			throw new UnreplayableMatchError(
				`Snapshot moteur ${snapshot.engineVersion} different de ${ENGINE_VERSION}`,
			);
		}
		const sim = new MatchSimulation(opts);
		const state = snapshot.state as Record<string, any>;
		for (const key of Object.keys(state)) {
			if (
				key === "rng" ||
				key === "log" ||
				key === "possessionMemory" ||
				key === "defensiveProfiles" ||
				key === "coachingQueue"
			) {
				continue;
			}
			(sim as any)[key] = cloneSnapshotValue(state[key]);
		}
		sim.rng = new Rng(state.rng);
		sim.rng.calls = state.rng.calls ?? 0;
		sim.log = new EventLog();
		sim.log.events = cloneSnapshotValue(state.log.events);
		sim.log.seq = state.log.seq;
		sim.possessionMemory = state.possessionMemory.map((item: any) =>
			PossessionMemory.fromSnapshot(item),
		);
		sim.defensiveProfiles = state.defensiveProfiles.map((item: any) =>
			DefensiveProfile.fromSnapshot(item),
		);
		sim.coachingQueue = state.coachingQueue.map((entry: any) => ({
			command: cloneSnapshotValue(entry.command),
			order: entry.order,
		}));
		return sim;
	}

	startGame(): void {
		this.started = true;
		this.log.emit({
			tick: 0,
			clock: this.clock,
			period: this.period,
			type: "PERIOD_START",
			team: null,
			data: { period: this.period },
		});
		this.placeForTip();
		this.log.emit({
			tick: 0,
			clock: this.clock,
			period: this.period,
			type: "TIP_OFF",
			team: 0,
			data: {
				winnerId:
					this.possession === 0
						? this.players[0].pid
						: this.players[this.cfg.numPlayersOnCourt].pid,
			},
		});
		this.startPossession(this.possession, "tip");
	}

	/** Position de banc deterministe (sur la touche, etalee autour du milieu). */
	private benchSpot(p: SimPlayer): { x: number; y: number } {
		const sideY = p.team === 0 ? 0.55 : this.cfg.courtWidth - 0.55;
		const slot = p.idx % 10;
		const x = this.cfg.courtLength / 2 + (slot - 4.5) * 1.05;
		return { x, y: sideY };
	}

	private seatOnBench(p: SimPlayer): void {
		const spot = this.benchSpot(p);
		p.x = spot.x;
		p.y = spot.y;
		p.vx = 0;
		p.vy = 0;
		p.targetX = spot.x;
		p.targetY = spot.y;
		p.state = "IDLE";
	}

	/** Un entrant vient du banc, pas de son ancienne position perimee. */
	private enterFromBench(p: SimPlayer): void {
		this.seatOnBench(p);
		p.onCourt = true;
		p.secondsThisStint = 0;
	}

	/** Apres sortie du porteur (faute elim., blessure), le ballon reste sur le
	 * terrain : on designe le coequipier le plus proche plutot que l'entrant
	 * encore au banc. */
	private reassignHandlerAfterRemoval(
		out: SimPlayer,
		replacement: SimPlayer | undefined,
	): void {
		if (this.handlerPid !== out.pid) {
			return;
		}
		const candidates = this.players.filter(
			(p) =>
				p.onCourt && p.team === out.team && p.pid !== out.pid && !p.injured,
		);
		const ball = { x: this.ballX, y: this.ballY };
		candidates.sort(
			(a, b) => distance(a, ball) - distance(b, ball) || a.pid - b.pid,
		);
		const next = candidates[0] ?? replacement;
		this.handlerPid = next ? next.pid : null;
		if (next && this.ballMode === "held") {
			this.ballX = next.x;
			this.ballY = next.y;
			this.ballZ = 1.05;
		}
	}

	private placeForTip(): void {
		const center = { x: this.cfg.courtLength / 2, y: this.cfg.courtWidth / 2 };
		// Mise en place d'entre-deux : les deux sauteurs se font face sur la
		// ligne mediane, les quatre autres de chaque equipe sont espaces dans
		// leur propre moitie (rayon de centre + fer a cheval). L'ancien cercle
		// unique de 2,4 m autour du centre empilait les dix joueurs dans le
		// rond central (1,5 m entre adversaires, collisions et amas au saut).
		// Positions relatives au centre, le long de l'axe x vers la moitie de
		// l'equipe (dir = -1 a gauche, +1 a droite).
		const offsets: Record<number, { x: number; y: number }> = {
			0: { x: 0.7, y: 0 }, // sauteur, face au rond central
			1: { x: 2.3, y: 0 }, // meneur derriere le sauteur
			2: { x: 3.5, y: -3.0 }, // ailier gauche
			3: { x: 3.5, y: 3.0 }, // ailier droit
			4: { x: 4.9, y: 0 }, // interieur, tete de raquette
		};
		for (const p of this.players) {
			if (!p.onCourt) {
				// Les remplacants attendent au banc (jamais a (0,0) ni a leur
				// derniere position lorsqu'ils entrent plus tard).
				this.seatOnBench(p);
				continue;
			}
			const attacksRight = attackHoopIndex(p.team, this.period) === 1;
			const dir = attacksRight ? -1 : 1;
			const rem = p.idx % this.cfg.numPlayersOnCourt;
			const spot = offsets[rem] ?? offsets[1]!;
			p.x = center.x + dir * spot.x;
			p.y = center.y + spot.y;
			p.vx = 0;
			p.vy = 0;
			p.targetX = p.x;
			p.targetY = p.y;
		}
		this.possession = this.rng.channel("tip", this.tick).bool(0.5) ? 0 : 1;
	}

	private advanceTick(): void {
		this.processCoaching();
		this.tick++;
		// 1. horloge
		if (
			this.freeThrows === null &&
			this.ballMode !== "dead" &&
			this.ballMode !== "drop"
		) {
			this.clock -= this.cfg.dt;
		}
		if (this.clock <= 0) {
			this.clock = 0;
		}
		// 2. shot clock
		if (
			this.ballMode !== "dead" &&
			this.ballMode !== "drop" &&
			this.freeThrows === null
		) {
			this.shotClock -= this.cfg.dt;
		}
		if (
			this.shotClock <= 0 &&
			(this.ballMode === "held" || this.ballMode === "pass")
		) {
			this.commitShotClockViolation();
		}
		// 3. possessions et decisions
		if (
			this.ballMode !== "dead" &&
			this.ballMode !== "drop" &&
			this.freeThrows === null
		) {
			this.possElapsed += this.cfg.dt;
			this.maybeDecide();
		}
		// 4. mouvement
		if (this.tick - this.lastMoveTick >= TUNING.moveRefreshTicks) {
			this.refreshMovement();
			this.lastMoveTick = this.tick;
		}
		// Le temps de jeu ne s'ecoule que quand le chrono tourne (spec section 4).
		if (
			this.freeThrows === null &&
			this.ballMode !== "dead" &&
			this.ballMode !== "drop"
		) {
			for (const p of this.players) {
				if (p.onCourt) {
					p.secondsPlayed += this.cfg.dt;
					p.secondsThisStint += this.cfg.dt;
					p.playedThisGame = true;
					p.staminaNow = Math.max(
						0,
						p.staminaNow - this.cfg.dt * this.staminaDrain(p),
					);
				} else {
					p.staminaNow = Math.min(
						100,
						p.staminaNow + this.cfg.dt * this.staminaRecovery(p),
					);
				}
			}
		}
		this.maybeInjure();
		this.integratePlayers();
		// 5. ballon
		this.updateBall();
		// 6. etats differees (rebond, lancers francs)
		this.updateRebound();
		this.updateFreeThrows();
		// 7. fin de periode
		if (
			this.clock <= 0 &&
			this.ballMode !== "shot" &&
			this.ballMode !== "drop" &&
			this.freeThrows === null
		) {
			this.endPeriod();
		}
		// 8. rotation
		if (!this.finished && this.clock > 0) {
			this.maybeSubstitute();
		}
		// 9. trajectoire
		if (shouldRecordFrame(this.trajectoryMode, this.tick)) {
			this.trajectory.push(this.currentFrame());
		}
	}

	// ------------------------------------------------------------------
	// Movement
	// ------------------------------------------------------------------

	private policyPlayers(): PolicyPlayerView[] {
		const out: PolicyPlayerView[] = [];
		const matchups = this.currentMatchups();
		for (const p of this.players) {
			if (!p.onCourt) {
				continue;
			}
			out.push({
				pid: p.pid,
				team: p.team,
				x: p.x,
				y: p.y,
				vx: p.vx,
				vy: p.vy,
				attrs: p.attrs,
				fouls: p.fouls,
				stamina: p.staminaNow,
				onCourt: true,
				assignedManPid:
					p.team === this.possession ? null : (matchups[p.pid] ?? null),
			});
		}
		return out;
	}

	private attackHoopNow(team: TeamSide) {
		return attackHoop(team, this.period, this.cfg);
	}

	/** Politique qui decide pour un camp (0 = domicile). Defaut : `this.policy`. */
	private policyFor(team: TeamSide): MatchPolicy {
		const specific = team === 0 ? this.policyHome : this.policyAway;
		return specific ?? this.policy;
	}

	private ownHoopNow(team: TeamSide) {
		return defensiveHoop(team, this.period, this.cfg);
	}

	/** Appariement defense : tri par taille puis par pid (deterministe). */
	private matchupCache: {
		tick: number;
		map: Record<number, number>;
		spots: Record<number, { x: number; y: number }>;
	} | null = null;

	private currentMatchups(): Record<number, number> {
		if (this.matchupCache && this.matchupCache.tick === this.possStartedTick) {
			return this.matchupCache.map;
		}
		return this.buildPossessionPlan().map;
	}

	private currentSpots(): Record<number, { x: number; y: number }> {
		if (this.matchupCache && this.matchupCache.tick === this.possStartedTick) {
			return this.matchupCache.spots;
		}
		return this.buildPossessionPlan().spots;
	}

	/**
	 * Plan de possession : cible du porteur selon la zone visee, emplacements de
	 * spacing, appariements defensifs. Recalcule a chaque nouvelle possession.
	 */
	private buildPossessionPlan(): {
		map: Record<number, number>;
		spots: Record<number, { x: number; y: number }>;
	} {
		const hoop = this.attackHoopNow(this.possession);
		const offense = this.players.filter(
			(p) => p.onCourt && p.team === this.possession,
		);
		const defense = this.players.filter(
			(p) => p.onCourt && p.team !== this.possession,
		);
		const rng = this.rng.channel(
			"possplan",
			this.possStartedTick,
			this.possession,
		);

		const handlerTarget = this.zoneTarget(this.plannedZone, hoop, rng);
		const spots: Record<number, { x: number; y: number }> = {};
		if (this.handlerPid !== null) {
			spots[this.handlerPid] = handlerTarget;
		}

		const baseSpots = OFFENSE_SPOTS(hoop, this.cfg);
		const remaining = offense.filter((p) => p.pid !== this.handlerPid);
		remaining.sort((a, b) => a.pid - b.pid);
		// Qui occupe quel spot : le sous-ensemble qui s'epargne le mieux. L'ancien
		// critere (les plus loin de la cible du porteur) laissait deux hommes du
		// meme cote et le corner oppose vacant — 21 m2 realise la ou la carte en
		// offre 50.
		const chosen = widestSpotSubset(baseSpots, handlerTarget, remaining.length);
		for (let i = 0; i < remaining.length; i++) {
			spots[remaining[i].pid] = chosen[i];
		}

		// Appariement : plus grand defenseur sur plus grand attaquant.
		const offenseSorted = offense.slice().sort((a, b) => {
			if (b.attrs.height !== a.attrs.height) {
				return b.attrs.height - a.attrs.height;
			}
			return a.pid - b.pid;
		});
		const defenseSorted = defense.slice().sort((a, b) => {
			if (b.attrs.height !== a.attrs.height) {
				return b.attrs.height - a.attrs.height;
			}
			return a.pid - b.pid;
		});
		const map: Record<number, number> = {};
		for (let i = 0; i < defenseSorted.length; i++) {
			map[defenseSorted[i].pid] = offenseSorted[i % offenseSorted.length].pid;
		}

		// Tactiques defensives (moteur 1.18.0) : stopper sur le meilleur
		// attaquant adverse s'il est en jeu, puis appariements explicites.
		const defenseSide: TeamSide = this.possession === 0 ? 1 : 0;
		const defTactics = this.teamTactics[defenseSide].defense;
		if (defTactics.stopperPid !== null) {
			const stopper = defense.find((p) => p.pid === defTactics.stopperPid);
			if (stopper) {
				let target: SimPlayer | null = null;
				let bestThreat = -Infinity;
				for (const man of offense) {
					const threat = threatScore(man.attrs);
					if (threat > bestThreat) {
						bestThreat = threat;
						target = man;
					}
				}
				if (target) {
					applyMatchup(map, defense, offense, stopper.pid, target.pid);
				}
			}
		}
		for (const matchup of defTactics.matchups) {
			applyMatchup(map, defense, offense, matchup.defenderPid, matchup.manPid);
		}

		this.matchupCache = { tick: this.possStartedTick, map, spots };
		return { map, spots };
	}

	/** Point de tir vise par zone (spec section 6). */
	private zoneTarget(
		zone: ShotType,
		hoop: { x: number; y: number },
		rng: Rng,
	): { x: number; y: number } {
		const towardCenter = hoop.x < this.cfg.courtLength / 2 ? 1 : -1;
		let radius: number;
		let angle: number;
		if (zone === "threePointer") {
			radius = this.cfg.threePointRadius + rng.float(0.25, 1.8);
			angle = rng.float(-1.15, 1.15);
		} else if (zone === "atRim" || zone === "putBack" || zone === "tipIn") {
			radius = rng.float(0.9, 2.4);
			angle = rng.float(-0.9, 0.9);
		} else if (zone === "lowPost") {
			radius = rng.float(2.6, 4.2);
			angle = rng.float(-1.5, 1.5);
		} else {
			radius = rng.float(4.6, Math.max(4.8, this.cfg.threePointRadius - 0.35));
			angle = rng.float(-1.35, 1.35);
		}
		const x = hoop.x + towardCenter * radius * Math.cos(angle);
		const y = hoop.y + radius * Math.sin(angle);
		return clampPosition(x, y, this.cfg);
	}

	private refreshMovement(): void {
		if (this.ballMode === "dead") {
			return;
		}
		const view = this.buildView();
		if (!view) {
			return;
		}
		let intents: MoveIntent[];
		const activePolicy = this.policyFor(this.possession);
		try {
			intents = activePolicy.move(view);
		} catch {
			this.registerFallback("move", activePolicy);
			intents = this.fallbackPolicy.move(view);
		}
		this.moveIntents = {};
		for (const intent of intents) {
			this.moveIntents[intent.pid] = intent;
			const p = this.findPlayer(intent.pid);
			if (p) {
				p.targetX = intent.x;
				p.targetY = intent.y;
				p.state = intent.state;
			}
		}
		// Le ballon suit le porteur.
		if (this.ballMode === "held" && this.holderId !== null) {
			const holder = this.findPlayer(this.holderId);
			if (holder) {
				this.ballX = holder.x;
				this.ballY = holder.y;
				this.ballZ = 1.0 + holder.attrs.height * 0.12;
			}
		}
	}

	private integratePlayers(): void {
		for (const p of this.players) {
			if (!p.onCourt) {
				continue;
			}
			steerPlayer(p, this.cfg.dt, this.cfg);
		}
		separateBodies(
			this.players
				.filter((p) => p.onCourt)
				.sort((a, b) => a.team - b.team || a.pid - b.pid),
		);
	}

	// ------------------------------------------------------------------
	// Decisions
	// ------------------------------------------------------------------

	/** Contexte de contre-attaque : purement geometrique, sans RNG. */
	private transitionContext(
		handler: PolicyPlayerView | null,
		hoop: { x: number; y: number },
		players: PolicyPlayerView[],
	): TransitionContext {
		const inactive: TransitionContext = {
			active: false,
			fastBreak: false,
			numbersAdvantage: 0,
			defendersBehindBall: 0,
			handlerDistanceToHoop: 0,
			nearestDefenderDist: 99,
			handlerAheadOfTeammates: false,
			clearPathToRim: false,
		};
		if (
			!this.possessionWasTransition ||
			this.possElapsed > TUNING.fastBreakSeconds ||
			!handler
		) {
			return inactive;
		}
		const hDist = Math.hypot(handler.x - hoop.x, handler.y - hoop.y);
		const offense = players.filter((p) => p.team === handler.team);
		const defense = players.filter((p) => p.team !== handler.team);
		const distToHoop = (p: { x: number; y: number }) =>
			Math.hypot(p.x - hoop.x, p.y - hoop.y);
		const defendersBehindBall = defense.filter(
			(d) => distToHoop(d) > hDist + 3.0,
		).length;
		const defendersInFront = defense.length - defendersBehindBall;
		const mates = offense.filter((p) => p.pid !== handler.pid);
		const handlerAheadOfTeammates = mates.every(
			(m) => distToHoop(m) >= hDist + 1.0,
		);
		// Avantage numerique : attaquants nettement devant le ballon (ou porteur)
		// contre defenseurs encore devant. Au rebond defensif, tout le monde est
		// regroupe pres du meme panier : exiger une avance nette (1 m / 3 m) et
		// etre entre dans la moitie adverse (hDist <= 14 m) evite de declarer
		// chaque remontee de balle comme un contre-attaque.
		const attackersAhead =
			1 + mates.filter((m) => distToHoop(m) < hDist - 1.0).length;
		const numbersAdvantage = attackersAhead - defendersInFront;
		let nearestDefenderDist = 99;
		let nearestToPath = 99;
		for (const d of defense) {
			nearestDefenderDist = Math.min(
				nearestDefenderDist,
				Math.hypot(d.x - handler.x, d.y - handler.y),
			);
			nearestToPath = Math.min(
				nearestToPath,
				distToLane(d.x, d.y, handler.x, handler.y, hoop.x, hoop.y),
			);
		}
		const clearPathToRim =
			hDist <= 12 && nearestToPath > 2.2 && nearestDefenderDist > 1.5;
		const fastBreak =
			hDist <= 14 &&
			(numbersAdvantage >= 2 ||
				(numbersAdvantage >= 1 && (handlerAheadOfTeammates || clearPathToRim)));
		return {
			active: true,
			fastBreak,
			numbersAdvantage,
			defendersBehindBall,
			handlerDistanceToHoop: hDist,
			nearestDefenderDist,
			handlerAheadOfTeammates,
			clearPathToRim,
		};
	}

	private buildView(): PolicyView | null {
		const hoop = this.attackHoopNow(this.possession);
		const ownHoop = this.ownHoopNow(this.possession);
		const players = this.policyPlayers();
		if (players.length < this.cfg.numPlayersOnCourt * 2) {
			return null;
		}
		const spots = this.currentSpots();
		const handler =
			this.handlerPid === null
				? null
				: (players.find((p) => p.pid === this.handlerPid) ?? null);
		const contest = handler ? this.contestLevel(handler.pid, handler.team) : 0;
		const transition = this.transitionContext(handler, hoop, players);
		const actionMask = this.computeActionMask(
			handler,
			hoop,
			contest,
			players,
			transition,
		);
		const featurePlayers = players
			.slice()
			.sort((a, b) => a.team - b.team || a.pid - b.pid)
			.map((p) => ({
				pid: p.pid,
				team: p.team,
				x: p.x,
				y: p.y,
				vx: p.vx,
				vy: p.vy,
				attrs: p.attrs,
				stamina: p.stamina,
			}));
		let defendersInPaint = 0;
		for (const p of players) {
			if (
				p.team !== this.possession &&
				Math.hypot(p.x - hoop.x, p.y - hoop.y) < 4.9
			) {
				defendersInPaint++;
			}
		}
		const features =
			this.policyFor(this.possession).kind === "neural" ||
			this.opts.recordFeatures === true
				? buildFeatureVector({
						players: featurePlayers,
						ball: {
							x: this.ballX,
							y: this.ballY,
							z: this.ballZ,
							holderId: this.holderId,
						},
						hoop,
						opponentHoop: ownHoop,
						shotClock: this.shotClock,
						period: this.period,
						clockRemaining: this.clock,
						scoreDiff: (this.score[this.possession] -
							this.score[this.possession === 0 ? 1 : 0]) as number,
						possession: this.possession,
						defendersInPaint,
						openShotQuality: 1 - contest,
						cfg: this.cfg,
					})
				: [];
		// J8 : le porteur est-il dans une zone d'attaque dessinee ? La valeur sert
		// de bonus de qualite (la politique heuristique elargit la zone de tir
		// credible de 0,8 m quand il est positif).
		const inAttackZoneBonus =
			this.tacticConstraints && handler
				? inAttackZone(this.tacticConstraints, handler.team, {
						x: handler.x,
						y: handler.y,
					})
					? ZONE_ATTACK_BONUS_M
					: 0
				: 0;
		const view: PolicyView = {
			tick: this.tick,
			players,
			ball: {
				x: this.ballX,
				y: this.ballY,
				z: this.ballZ,
				holderId: this.holderId,
			},
			ballMode: this.ballMode,
			hoop,
			ownHoop,
			possession: this.possession,
			handlerPid: this.handlerPid,
			shotClock: this.shotClock,
			period: this.period,
			clockRemaining: this.clock,
			scoreDiff:
				this.score[this.possession] - this.score[this.possession === 0 ? 1 : 0],
			possessionElapsed: this.possElapsed,
			plannedShotAt: this.plannedShotAt,
			passCount: this.passCount,
			ballScreen: this.ballScreenPlanned && this.handlerPid !== null,
			ballScreenCoverage: this.coveragePlanned,
			spotAssignments: spots,
			plannedZone: this.plannedZone,
			shotQuality: 1 - contest,
			contest,
			actionMask,
			features,
			tactic: this.tacticConstraints,
			roles: this.teamTactics[this.possession].offense.roles,
			ballMovement: this.teamTactics[this.possession].offense.ballMovement,
			defenseHelp:
				this.teamTactics[this.possession === 0 ? 1 : 0].defense.helpDepth,
			defensePressure:
				this.teamTactics[this.possession === 0 ? 1 : 0].defense.pressure,
			designatedScreenerPid:
				this.activeSetFor(this.possession)?.screenerPid ?? null,
			setAction: this.activeSetFor(this.possession)?.action ?? null,
			inAttackZoneBonus,
			transition,
			cfg: this.cfg,
			rng: this.rng.channel("policy", this.tick, this.handlerPid ?? -1),
		};
		view.coordination = screenCoordination(view);
		view.space = computeOpenSpace(players, this.handlerPid, hoop);
		return view;
	}

	private computeActionMask(
		handler: PolicyPlayerView | null,
		hoop: { x: number; y: number },
		contest: number,
		players: PolicyPlayerView[],
		transition?: TransitionContext,
	): number[] {
		const mask = new Array(ACTIONS.length).fill(0);
		if (!handler) {
			return mask;
		}
		const dist = Math.hypot(handler.x - hoop.x, handler.y - hoop.y);
		// Fin de possession : on force un tir credible, plus de passe ni de drive.
		const mustShoot =
			this.shotClock < 5 || this.possElapsed >= this.plannedShotAt;
		const indexOf = (name: string) => ACTIONS.indexOf(name);
		const holder =
			this.handlerPid === null ? null : this.findPlayer(this.handlerPid);
		// Un tir n'est propose que s'il est credible (>= 20 % de reussite).
		const offerShot = (shotType: ShotType, feasible: boolean) => {
			if (!feasible || !holder) {
				return;
			}
			const name = shotActionNameOf(shotType);
			const p = shotMakeProbability(
				shotType,
				holder.attrs,
				dist,
				contest,
				holder.staminaNow,
				this.cfg,
			);
			if (p < 0.2) {
				return;
			}
			mask[indexOf(name)] = 1;
		};
		offerShot("atRim", dist <= 3.2);
		offerShot("lowPost", dist > 1.2 && dist <= 4.8);
		offerShot(
			"midRange",
			dist > 2.6 && dist <= this.cfg.threePointRadius + 0.6,
		);
		offerShot("threePointer", dist >= this.cfg.threePointRadius - 0.4);
		if (!mustShoot) {
			// Le ballon circule, mais pas indefiniment : au-dela de deux passes,
			// la possession doit produire quelque chose (rythme de ~13 s).
			if (
				this.passCount < TUNING.maxPassesPerPossession &&
				this.possElapsed < this.plannedShotAt - 2.5 &&
				this.tick - this.lastPassTick >= TUNING.passCooldownTicks
			) {
				// Schema v3 : une action par destinataire, slot = index dans
				// `passTargets` (pid croissant, porteur exclu).
				const targets = passTargets(players, handler.team, handler.pid);
				for (
					let slot = 0;
					slot < Math.min(targets.length, PASS_SLOT_COUNT);
					slot++
				) {
					const targetPid = targets[slot]!;
					if (transition?.active) {
						// En transition, pas de passe vers l'arriere : le masque retire
						// les cibles plus loin du panier que le porteur (s'applique aussi
						// au modele neuronal sans reentrainement).
						const target = players.find((p) => p.pid === targetPid);
						if (
							target &&
							Math.hypot(target.x - hoop.x, target.y - hoop.y) > dist - 0.5
						) {
							continue;
						}
					}
					mask[indexOf(`PASS_TO_${slot}`)] = 1;
				}
			}
			mask[indexOf("DRIBBLE_TO")] = 1;
		}
		if (mask.every((v) => v === 0)) {
			mask[indexOf("HOLD")] = 1;
		}
		return mask;
	}

	private maybeDecide(): void {
		if (this.ballMode !== "held" || this.handlerPid === null) {
			return;
		}
		if (this.tick - this.lastDecisionTick < TUNING.decisionIntervalTicks) {
			return;
		}
		this.lastDecisionTick = this.tick;
		const view = this.buildView();
		if (!view) {
			return;
		}
		this.decisions++;

		// 1. Ballon perdu (hazard independant de la politique).
		const hazRng = this.rng.channel("hazard", this.tick, this.possStartedTick);
		if (hazRng.bool(TUNING.turnoverPerDecision)) {
			this.commitTurnover(hazRng);
			return;
		}
		if (hazRng.bool(TUNING.nonShootingFoulPerDecision)) {
			this.commitNonShootingFoul(hazRng);
			// la possession continue
		}

		let decisions;
		const activePolicy = this.policyFor(this.possession);
		const errorsBefore = this.countInferenceErrors(activePolicy);
		try {
			const started = this.policyStartMs();
			decisions = activePolicy.decide(view);
			const elapsed = this.policyEndMs() - started;
			if (elapsed > 8 && activePolicy.id !== this.fallbackPolicy.id) {
				throw new Error(
					`budget d'inference depasse (${elapsed.toFixed(1)} ms)`,
				);
			}
		} catch {
			this.registerFallback("decide", activePolicy);
			decisions = this.fallbackPolicy.decide(view);
		}
		if (this.countInferenceErrors(activePolicy) > errorsBefore) {
			// La politique a gere le repli en interne (modele absent ou casse).
			this.registerFallback("inference", activePolicy);
		}

		if (decisions.length === 0) {
			return;
		}
		const decision = decisions[0];
		if (decision.action.startsWith("SHOOT")) {
			// J7-ter (horloge de possession, moteur) : quel que soit le decideur,
			// un tir ne part qu'a partir de plannedShotAt - 4 s. C'est la regle
			// collective qui borne le rythme (148 pts mesures sans elle).
			const earlyShot =
				this.possElapsed < this.plannedShotAt - 4 &&
				this.shotClock > 8 &&
				activePolicy.kind === "neural" &&
				!view.transition?.fastBreak;
			if (earlyShot) {
				return;
			}
			const shotType =
				decision.shotType ?? this.shotTypeFromDistance(decision.pid);
			this.executeShot(decision.pid, shotType);
		} else if (
			decision.action === "PASS" ||
			decision.action.startsWith("PASS_TO_")
		) {
			this.executePass(decision.pid, decision.targetPid ?? null);
		}
		// DRIBBLE_TO / HOLD / autres : on continue la possession (le mouvement
		// suit la cible planifiee de la possession).
	}

	/** Nombre d'erreurs d'inference rapportees par une politique (0 si aucune). */
	private countInferenceErrors(policy: MatchPolicy): number {
		const errors = (policy as unknown as { inferenceErrors?: number })
			.inferenceErrors;
		return typeof errors === "number" ? errors : 0;
	}

	private policyStartMs(): number {
		return this.nowMs();
	}

	private policyEndMs(): number {
		return this.nowMs();
	}

	/** Horloge injectable : en simulation, elle est neutralisee (determinisme). */
	nowMs(): number {
		return this.clockSource === null ? 0 : this.clockSource();
	}

	clockSource: (() => number) | null = null;

	private registerFallback(reason: string, policy: MatchPolicy): void {
		this.policyFallbacks++;
		if (policy.onInferenceError) {
			try {
				policy.onInferenceError(new Error(reason));
			} catch {
				// ignore
			}
		}
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "POLICY_FALLBACK",
			team: this.possession,
			data: { reason, count: this.policyFallbacks },
		});
	}

	private shotTypeFromDistance(pid: number): ShotType {
		const p = this.findPlayer(pid);
		if (!p) {
			return "midRange";
		}
		const hoop = this.attackHoopNow(p.team);
		const dist = distance(p, hoop);
		return zoneFor(dist, this.cfg);
	}

	private findPlayer(pid: number): SimPlayer | null {
		for (const p of this.players) {
			if (p.pid === pid) {
				return p;
			}
		}
		return null;
	}

	private contestLevel(pid: number, team: TeamSide): number {
		const p = this.findPlayer(pid);
		if (!p) {
			return 0;
		}
		let nearest = Infinity;
		let defender: SimPlayer | null = null;
		for (const d of this.players) {
			if (!d.onCourt || d.team === team) {
				continue;
			}
			const dist = distance(d, p);
			if (dist < nearest) {
				nearest = dist;
				defender = d;
			}
		}
		const proximity = Math.max(
			0,
			Math.min(1, (TUNING.contestDistance - nearest) / 1.8),
		);
		const skill = defender ? (defender.attrs.defenseIQ - 50) / 100 : 0;
		return Math.max(0, Math.min(1, proximity * (1 + skill)));
	}

	// ------------------------------------------------------------------
	// Possessions, tirs, passes
	// ------------------------------------------------------------------

	startPossession(
		team: TeamSide,
		reason: string,
		shotClockReset?: number,
	): void {
		// Un rebond offensif prolonge la possession soldee : le plan d'avant a
		// « gagne » une fois de plus, et le profil adverse doit le voir.
		this.flushPossession(this.possession, reason === "offensiveRebound");
		this.possession = team;
		// Remise en jeu posee (tip-off, rebond offensif) : pas une contre-attaque.
		this.possessionWasTransition = false;
		this.possStartedTick = this.tick + 1;
		this.possElapsed = 0;
		this.matchupCache = null;
		this.shotClock = shotClockReset ?? this.cfg.shotClock;
		this.planPossession(team);
		this.ballMode = "held";
		this.holderId = this.handlerPid;
		const holder =
			this.handlerPid === null ? null : this.findPlayer(this.handlerPid);
		if (holder) {
			this.ballX = holder.x;
			this.ballY = holder.y;
			this.ballZ = 1.1;
		}
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "INBOUND",
			team,
			playerId: this.handlerPid ?? undefined,
			data: { reason, from: [this.ballX, this.ballY] },
		});
		this.refreshMovement();
	}

	private plannedShotAtRange(): {
		mean: number;
		sigma: number;
		min: number;
		max: number;
	} {
		return this.secondChance
			? TUNING.secondChanceShotAt
			: TUNING.possessionShotAt;
	}

	/** Fin de match : dernier(s) periode(s) et deux dernieres minutes reglementaires. */
	private isClutchTime(): boolean {
		return (
			this.period >= this.cfg.numPeriods &&
			this.clock <= TUNING.planMemory.lateClockSeconds
		);
	}

	/** La regle de plan de match matche-t-elle l'etat courant pour ce camp ? */
	private ruleMatches(rule: ResolvedTacticsRule, team: TeamSide): boolean {
		const other: TeamSide = team === 0 ? 1 : 0;
		const diff = this.score[team] - this.score[other];
		return (
			this.period >= rule.when.periodMin &&
			this.period <= rule.when.periodMax &&
			diff >= rule.when.scoreDiffMin &&
			diff <= rule.when.scoreDiffMax
		);
	}

	/** Systeme actif d'un camp : plans de match, puis surcharge clutch. */
	private activeSetFor(team: TeamSide): PlaySet | null {
		const tactics = this.teamTactics[team].offense;
		let set: PlaySet | null = tactics.activeSet;
		for (const rule of this.teamTactics[team].plans) {
			if (
				this.ruleMatches(rule, team) &&
				rule.offense.activeSet !== undefined
			) {
				set = rule.offense.activeSet;
			}
		}
		if (this.isClutchTime() && tactics.clutchSet) {
			return tactics.clutchSet;
		}
		return set;
	}

	/** Tempo effectif (plan de match), neutre = reglage d'equipe. */
	private tempoFor(team: TeamSide): number {
		let tempo = this.teamTactics[team].offense.tempo;
		for (const rule of this.teamTactics[team].plans) {
			if (this.ruleMatches(rule, team) && rule.offense.tempo !== null) {
				tempo = rule.offense.tempo;
			}
		}
		return tempo;
	}

	/** Priorites de couverture effectives (plan de match, puis clutch). */
	private coverageFor(team: TeamSide): Record<CoverageKind, number> {
		const defense = this.teamTactics[team].defense;
		let coverage = defense.coverage;
		for (const rule of this.teamTactics[team].plans) {
			if (this.ruleMatches(rule, team) && rule.defense.coverage) {
				coverage = rule.defense.coverage;
			}
		}
		if (this.isClutchTime() && defense.clutchCoverage) {
			return defense.clutchCoverage;
		}
		return coverage;
	}

	private pickHandler(team: TeamSide, rng: Rng): number | null {
		const onCourt = this.players.filter((p) => p.onCourt && p.team === team);
		if (onCourt.length === 0) {
			return null;
		}
		const tactics = this.teamTactics[team].offense;
		// Systeme nomme : le porteur designe mene la possession s'il est en jeu.
		const designated = this.activeSetFor(team)?.handlerPid;
		if (designated !== undefined) {
			const found = onCourt.find((p) => p.pid === designated);
			if (found) {
				return found.pid;
			}
		}
		let best = onCourt[0];
		let bestScore = -Infinity;
		for (const p of onCourt) {
			let score =
				p.attrs.passing * 0.5 +
				p.attrs.offenseIQ * 0.3 +
				p.attrs.speed * 0.2 +
				rng.float(-4, 4);
			// Role createur : le porteur designe concentre les possessions
			// (+12 sur un score ~50 : surclasse les ecarts de passing/IQ
			// ordinaires sans rendre le choix mecanique).
			if (tactics.roles[p.pid] === "creator") {
				score += 12;
			}
			if (score > bestScore) {
				bestScore = score;
				best = p;
			}
		}
		return best.pid;
	}

	/**
	 * Plan de possession : engageur, instant de tir vise, zone, ecran sur ballon.
	 *
	 * L'ordre des tirages est celui de l'ancien code en double (un par bloc) :
	 * meme canal RNG, meme suite de consommation, pour qu'un match avant/apres
	 * reste comparable et que la recalibration ne lise que le changement de loi.
	 */
	private planPossession(
		team: TeamSide,
		preferredHandlerPid?: number | null,
	): void {
		const rng = this.rng.channel("poss", this.possStartedTick, team);
		const tactics = this.teamTactics[team].offense;
		// Le tirage est toujours consomme (meme flux RNG qu'avant) ; en
		// transition, le porteur reel (voleur, rebondeur) est ensuite prefere.
		const drawnHandler = this.pickHandler(team, rng);
		let preferred =
			preferredHandlerPid === undefined || preferredHandlerPid === null
				? null
				: (this.players.find(
						(p) =>
							p.pid === preferredHandlerPid && p.onCourt && p.team === team,
					) ?? null);
		// Un createur designe garde la balle meme apres une recuperation : son
		// role est prioritaire sur le porteur de transition par defaut.
		const creator = this.players.find(
			(p) => p.onCourt && p.team === team && tactics.roles[p.pid] === "creator",
		);
		if (preferred && creator && tactics.roles[preferred.pid] !== "creator") {
			preferred = creator;
		}
		this.handlerPid = preferred ? preferred.pid : drawnHandler;
		const plan = this.plannedShotAtRange();
		this.plannedShotAt = rng.truncGauss(
			plan.mean * tempoFactor(this.tempoFor(team)),
			plan.sigma,
			plan.min,
			plan.max,
		);
		this.plannedZone = pickZoneWithPlan(
			rng,
			TUNING.zonePriors,
			this.zoneLogFactors(team),
		);
		this.lastPasserId = null;
		this.passCount = 0;
		this.lastPassTick = this.tick - TUNING.passCooldownTicks;
		// PnR : l'existence du plan est tiree au plan de possession (meme canal
		// que plannedShotAt — deterministe par match), le mouvement reste
		// deterministe (spec J4). Le systeme nomme peut imposer/retirer l'ecran
		// sans changer la consommation RNG (tirage toujours effectue).
		const pnrRate = Math.min(
			0.85,
			Math.max(
				0,
				TUNING.ballScreenRate * pickAndRollFactor(tactics.pickAndRollRate),
			),
		);
		const rolledScreen = rng.bool(pnrRate);
		const activeSet = this.activeSetFor(team);
		this.ballScreenPlanned =
			activeSet === null
				? rolledScreen
				: setBallScreenFor(activeSet, rolledScreen);
		// Couverture sur ecran (moteur 1.12.0) : prior de ligue x tilt d'identite.
		// La couverture est celle de la DEFENSE, donc du camp qui n'a pas le ballon.
		// Le tirage est consomme MEME sans ecran : la consommation du RNG reste
		// uniforme par possession, et la comparaison avant/apres reste lisible.
		// 1.12.1 : la defense apprend de CE qu'elle concede avec chaque couverture
		// contre cette attaque. Sans ca, elle appliquait sa preference d'identite
		// pendant quarante minutes, quel que soit le resultat — de la memoire sans
		// boucle. Le facteur est plafonne ±0,12 de log — abaisse de 0,3 par le test
		// d impact d attribut — pour la meme raison qu'en attaque : une defense qui
		// aurait trouve la solution parfaite devient previsible, donc exploitable.
		const defenceTeam = team === 0 ? 1 : 0;
		const defenceProfile = this.defensiveProfiles[defenceTeam];
		const identity = this.coverageIdentity[defenceTeam];
		const defenceTactics = this.teamTactics[defenceTeam].defense;
		const defenceTilt = coverageTacticsTilt(this.coverageFor(defenceTeam));
		const tiltActive =
			defenceTilt.drop !== 0 ||
			defenceTilt.switch !== 0 ||
			defenceTilt.ice !== 0;
		const coverage = pickCoverage(
			rng,
			TUNING.coveragePriors,
			tiltActive
				? {
						drop:
							identity.drop +
							defenceProfile.coverageBias("drop") +
							defenceTilt.drop,
						switch:
							identity.switch +
							defenceProfile.coverageBias("switch") +
							defenceTilt.switch,
						ice:
							identity.ice +
							defenceProfile.coverageBias("ice") +
							defenceTilt.ice,
					}
				: {
						drop: identity.drop + defenceProfile.coverageBias("drop"),
						switch: identity.switch + defenceProfile.coverageBias("switch"),
						ice: identity.ice + defenceProfile.coverageBias("ice"),
					},
		);
		// ICE n'existe que sur un ecran lateral ; sur un pick central, drop.
		const handlerPlayer =
			this.handlerPid === null
				? null
				: (this.players.find((q) => q.pid === this.handlerPid && q.onCourt) ??
					null);
		const resolvedCoverage =
			handlerPlayer === null
				? coverage
				: coverageLegalForGeometry(
						coverage,
						Math.abs(handlerPlayer.y - this.cfg.courtWidth / 2),
					);
		this.coveragePlanned = this.ballScreenPlanned ? resolvedCoverage : null;
		this.possessionScreenPlanned = this.ballScreenPlanned;
		// `possessionWasTransition` est posee par l'appelant AVANT le plan
		// (changePossession/startPossession) pour que le plan et le mouvement
		// sachent qu'il s'agit d'une transition.
		this.possessionWasClutch = this.isClutchTime();
		this.possessionStartScore[team] = this.score[team];
		this.possessionLive = true;
	}

	/**
	 * Solde la possession qui s'acheve dans la memoire du camp sortant.
	 *
	 * Une possession = jusqu'a ce que le ballon change de camp ; un rebond
	 * offensif relance un plan mais solde le precedent avec les points deja marques,
	 * ce qui est le signal voulu (une attaque qui obtient un 2e chance gagne).
	 */
	private flushPossession(outgoing: TeamSide, extended = false): void {
		if (!this.possessionLive) {
			return;
		}
		const points = Math.max(
			0,
			this.score[outgoing] - this.possessionStartScore[outgoing],
		);
		this.possessionMemory[outgoing].record({
			zone: this.plannedZone as ZoneKey,
			screened: this.possessionScreenPlanned,
			points,
		});
		// Le profil se lit du cote de la defense qui vient de tenir ce plan : c'est
		// elle qu'on jauge, pas l'attaque.
		this.defensiveProfiles[outgoing === 0 ? 1 : 0].record({
			zone: this.plannedZone as ZoneKey,
			coverage: this.coveragePlanned,
			points,
			transition: this.possessionWasTransition,
			extended,
		});
		// Journal du plan : ce que l'equite a voulu jouer et ce que ca a rapporte.
		// Hors `simHash` (qui ne couvre que events/boxScore/score/overtimes/
		// politique), donc sans effet sur l'identite d'un rejeu.
		this.possessionPlan.push({
			team: outgoing,
			zone: this.plannedZone as ZoneKey,
			screened: this.possessionScreenPlanned,
			coverage: this.coveragePlanned,
			transition: this.possessionWasTransition,
			clutch: this.possessionWasClutch,
			extended,
			points,
		});
		this.possessionStartScore[outgoing] = this.score[outgoing];
	}

	/**
	 * Pourquoi cette zone, maintenant : talent du cinq en place, ce que la zone a
	 * rapporte a cette equipe ce soir, score en fin de match, identite stable.
	 *
	 * Chaque terme est un LOG-facteur centre sur 0 et le total est plafonne : un
	 * cinq moyen sans historique retombe sur les priors de ligue, et aucune
	 * reussite passagere ne transforme l'equipe en automate previsible.
	 */
	private zoneLogFactors(team: TeamSide): Record<ZoneKey, number> {
		const cfg = TUNING.planMemory;
		const factors = neutralLogFactors();
		const unit = this.players.filter((p) => p.onCourt && p.team === team);
		if (unit.length > 0) {
			const mean = (pick: (attrs: EngineAttributes) => number) =>
				unit.reduce((sum, p) => sum + pick(p.attrs), 0) / unit.length;
			// `attrs.height` est en metres (1,72..2,16) : ramene sur l'echelle 0-100
			// des notes, sinon un terme de « talent » melange deux unites et cree un
			// handicap structurel (mesure : −0,36 de log, soit le poste bas deserte).
			const heightRating = (a: EngineAttributes) =>
				((a.height - 1.72) / 0.44) * 100;
			const fit: Record<ZoneKey, number> = {
				threePointer: mean((a) => a.threeShooting),
				atRim: mean((a) => a.insideShooting),
				lowPost: mean((a) => (a.insideShooting + heightRating(a)) / 2),
				midRange: mean((a) => a.midShooting),
			};
			for (const zone of ZONE_KEYS) {
				factors[zone] += (cfg.fitGain * (fit[zone] - 60)) / 40;
			}
		}
		const memory = this.possessionMemory[team];
		for (const zone of ZONE_KEYS) {
			factors[zone] += memory.zoneBias(zone);
		}
		// 1.13.0 : la boucle se referme dans l'autre sens. Sans ce terme le profil
		// adverse etait mesure, journalise, plafonne... et ignore : la defense
		// s'adaptait a l'attaque sans que l'attaque lise la defense. Un seul
		// facteur nouveau ici, volontairement — `transitionBias` reste calcule et
		// non consomme, pour que la calibration 200 matchs n'impute qu'une loi.
		const defence = this.defensiveProfiles[team === 0 ? 1 : 0];
		for (const zone of ZONE_KEYS) {
			factors[zone] += defence.matchupBias(zone);
		}
		// Fin de match : mener, c'est finir pres du cercle ; courir, c'est la balle
		// a trois points. Unique endroit ou le score entre dans une DECISION.
		const diff = this.score[team] - this.score[team === 0 ? 1 : 0];
		if (
			this.period >= this.cfg.numPeriods &&
			this.clock <= cfg.lateClockSeconds
		) {
			if (diff < 0) {
				factors.threePointer += 0.3;
			} else if (diff > 0) {
				factors.atRim += 0.2;
				factors.lowPost += 0.2;
			}
		}
		const identity = this.teamIdentity[team];
		for (const zone of ZONE_KEYS) {
			factors[zone] += identity[zone];
		}
		// Tactiques d'equipe (moteur 1.18.0). Tous les termes sont exactement nuls
		// quand la tactique est neutre : la baseline reste identique au bit pres.
		const tactics = this.teamTactics[team].offense;
		const profile = shotProfileLogFactors(tactics.shotProfile);
		for (const zone of ZONE_KEYS) {
			if (profile[zone] !== 0) {
				factors[zone] += profile[zone];
			}
		}
		for (const p of unit) {
			const role = tactics.roles[p.pid];
			if (role) {
				const bias = roleZoneBias(role);
				for (const zone of ZONE_KEYS) {
					const value = bias[zone];
					if (value !== undefined && value !== 0) {
						factors[zone] += value;
					}
				}
			}
		}
		if (tactics.transition !== 50) {
			const weight = (tactics.transition - 50) / 50;
			const value = defence.transitionBias() * weight;
			if (value !== 0) {
				factors.atRim += value * 0.6;
				factors.threePointer += value * 0.4;
			}
		}
		const late = this.isClutchTime();
		const activeSet =
			late && tactics.clutchSet ? tactics.clutchSet : tactics.activeSet;
		if (activeSet?.zone) {
			factors[activeSet.zone] += SET_ZONE_GAIN;
		}
		if (late && tactics.clutchZone) {
			factors[tactics.clutchZone] += CLUTCH_ZONE_GAIN;
		}
		for (const rule of this.teamTactics[team].plans) {
			if (this.ruleMatches(rule, team) && rule.offense.zone) {
				factors[rule.offense.zone] += PLAN_ZONE_GAIN;
			}
		}
		for (const zone of ZONE_KEYS) {
			factors[zone] = Math.max(
				-cfg.totalClip,
				Math.min(cfg.totalClip, factors[zone]),
			);
		}
		return factors;
	}

	private executeShot(pid: number, shotType: ShotType): void {
		const shooter = this.findPlayer(pid);
		if (!shooter) {
			return;
		}
		const hoop = this.attackHoopNow(shooter.team);
		const dist = distance(shooter, hoop);
		const contest = this.contestLevel(pid, shooter.team);
		const rng = this.rng.channel("shot", this.tick, pid);
		const offense = shooter.team;
		const defender = this.nearestDefender(pid, shooter.team);

		// 1. Contre eventuel.
		const blocked = rng.bool(
			blockProbability(shotType, defender ? defender.attrs : null, contest),
		);
		if (blocked && defender) {
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "SHOT",
				team: offense,
				playerId: pid,
				pos: [shooter.x, shooter.y, 0],
				data: {
					shotType,
					value: SHOT_VALUE(shotType),
					distance: dist,
					contested: contest > 0.4,
					shooterRating: shooterRatingFor(shotType, shooter.attrs),
					defenderId: defender ? defender.pid : undefined,
				},
			});
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "BLOCK",
				team: offense === 0 ? 1 : 0,
				playerId: defender.pid,
				targetId: pid,
				pos: [defender.x, defender.y, 0],
				data: { blockedBy: defender.pid },
			});
			defender.stat.blk++;
			this.registerMiss(pid, shotType, false);
			this.startLooseBall(defender.x, defender.y, offense, "block");
			return;
		}

		// 2. Faute de tir eventuelle (pas de tir compte sauf and-one).
		const foul = rng.bool(
			shootingFoulProbability(
				shotType,
				defender ? defender.attrs : null,
				contest,
			),
		);
		const pMake = shotMakeProbability(
			shotType,
			shooter.attrs,
			dist,
			contest,
			shooter.staminaNow,
			this.cfg,
		);
		const made = rng.bool(pMake);

		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "SHOT",
			team: offense,
			playerId: pid,
			pos: [shooter.x, shooter.y, 0],
			data: {
				shotType,
				value: SHOT_VALUE(shotType),
				distance: dist,
				contested: contest > 0.4,
				shooterRating: shooterRatingFor(shotType, shooter.attrs),
				defenderId: defender ? defender.pid : undefined,
			},
		});

		if (foul) {
			const shooterStats = shooter.stat;
			if (made) {
				// And-one : le panier compte et un lancer franc suit.
				shooterStats.fga++;
				shooterStats.fg++;
				this.registerMakeFieldGoal(shotType, shooter);
				this.applyPoints(offense, SHOT_VALUE(shotType), shotType, pid, false);
				// Journalise apres le credit, comme tout MAKE : `pointsAfter` doit porter
				// le score qui inclut le panier.
				this.log.emit({
					tick: this.tick,
					clock: this.clock,
					period: this.period,
					type: "MAKE",
					team: offense,
					playerId: pid,
					pos: [shooter.x, shooter.y, 0],
					data: {
						shotType,
						value: SHOT_VALUE(shotType),
						pointsAfter: this.score.slice(),
						assistedBy: undefined,
						defenderId: defender ? defender.pid : undefined,
					},
				});
				this.commitFoul(
					defender ? defender.pid : null,
					offense === 0 ? 1 : 0,
					"shooting",
					pid,
				);
				this.setupFreeThrows(pid, 1, true);
			} else {
				// Pas de FGA compte sur une faute de tir manquee (convention NBA).
				const attempts = shotType === "threePointer" ? 3 : 2;
				this.commitFoul(
					defender ? defender.pid : null,
					offense === 0 ? 1 : 0,
					"shooting",
					pid,
				);
				this.log.emit({
					tick: this.tick,
					clock: this.clock,
					period: this.period,
					type: "MISS",
					team: offense,
					playerId: pid,
					pos: [shooter.x, shooter.y, 0],
					data: {
						shotType,
						value: SHOT_VALUE(shotType),
						reboundHint: "short",
						fouled: true,
					},
				});
				this.setupFreeThrows(pid, attempts, false);
			}
			return;
		}

		// Convention visuelle 1.26.0 : le repere vertical de la balle est un
		// repere de projection ecran (0 = sol du terrain, la ou sont peints les
		// cerceaux des parquets). Le tir est un arc dont l'arrivee est au sol
		// peint du panier : la balle rentre dans le cerceau dessine ou tape son
		// bord / la planche, au lieu de finir ~3 m au-dessus.
		const RELEASE_Z = 0.32;
		// Le ballon quitte reellement les mains a RELEASE_Z : sans ce recalage
		// il partait de z=1.05 (hauteur du ballon porte) alors que la vitesse
		// etait resolue pour 0.32 -> tout l'arc flottait 0,73 m trop haut et
		// retombait d'un coup au cerceau (z 0.76-0.87 -> 0.18/0.25).
		this.ballX = shooter.x;
		this.ballY = shooter.y;
		this.ballZ = RELEASE_Z;
		if (made) {
			shooter.stat.fga++;
			shooter.stat.fg++;
			this.registerMakeFieldGoal(shotType, shooter);
			const assist = this.pickAssist(shooter, rng);
			if (assist !== null) {
				const a = this.findPlayer(assist);
				if (a) {
					a.stat.ast++;
				}
			}
			// Le MAKE de ce tir n'est pas journalise ici : il part a l'arrivee du
			// ballon, la ou le moteur credite les points et le +/- (resolveShot).
			this.ballMode = "shot";
			this.holderId = null;
			const ft = shotFlightTime(dist);
			const vel = solveBallisticVelocity(
				{ x: shooter.x, y: shooter.y, z: RELEASE_Z },
				{ x: hoop.x, y: hoop.y, z: 0 },
				ft,
			);
			this.ballVx = vel.vx;
			this.ballVy = vel.vy;
			this.ballVz = vel.vz;
			this.flight = {
				shooterId: pid,
				shotType,
				value: SHOT_VALUE(shotType),
				made: true,
				contest,
				releaseTick: this.tick,
				arriveTick: this.tick + Math.round(ft * this.cfg.ticksPerSecond),
				assistedCandidate: assist,
				secondChance: this.secondChance,
				fastBreak: this.fastBreak,
				defenderId: defender ? defender.pid : undefined,
				releasePos: [shooter.x, shooter.y, 0],
			};
		} else {
			this.ballMode = "shot";
			this.holderId = null;
			const ft = shotFlightTime(dist);
			// Tir manque : contact reel avec le cerceau ou la planche. Le bord
			// vise est choisi du cote du tireur (ou du cote oppose), jamais le
			// centre du panier : la balle doit toucher quelque chose.
			const contact = missContactPoint(hoop, shooter, this.cfg, rng);
			const vel = solveBallisticVelocity(
				{ x: shooter.x, y: shooter.y, z: RELEASE_Z },
				{ x: contact.x, y: contact.y, z: 0 },
				ft,
			);
			this.ballVx = vel.vx;
			this.ballVy = vel.vy;
			this.ballVz = vel.vz;
			this.flight = {
				shooterId: pid,
				shotType,
				value: SHOT_VALUE(shotType),
				made: false,
				contest,
				releaseTick: this.tick,
				arriveTick: this.tick + Math.round(ft * this.cfg.ticksPerSecond),
				assistedCandidate: null,
				secondChance: this.secondChance,
				fastBreak: this.fastBreak,
				contact,
			};
		}
	}

	private registerMakeFieldGoal(shotType: ShotType, shooter: SimPlayer): void {
		if (shotType === "threePointer") {
			shooter.stat.tpa++;
			shooter.stat.tp++;
		}
	}

	private registerMiss(
		pid: number,
		shotType: ShotType,
		_fouled: boolean,
	): void {
		const shooter = this.findPlayer(pid);
		if (!shooter) {
			return;
		}
		shooter.stat.fga++;
		if (shotType === "threePointer") {
			shooter.stat.tpa++;
		}
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "MISS",
			team: shooter.team,
			playerId: pid,
			pos: [shooter.x, shooter.y, 0],
			data: { shotType, value: SHOT_VALUE(shotType), reboundHint: "short" },
		});
	}

	private nearestDefender(pid: number, team: TeamSide): SimPlayer | null {
		const p = this.findPlayer(pid);
		if (!p) {
			return null;
		}
		let nearest: SimPlayer | null = null;
		let best = Infinity;
		for (const d of this.players) {
			if (!d.onCourt || d.team === team) {
				continue;
			}
			const dist = distance(d, p);
			if (dist < best) {
				best = dist;
				nearest = d;
			}
		}
		return nearest;
	}

	/** Defenseurs sur le parquet face a `near`, credit d'interception a la cle. */
	private pickInterceptor(near: SimPlayer, rng: Rng): SimPlayer | null {
		const defenders = this.players.filter(
			(d) => d.onCourt && d.team !== near.team,
		);
		return pickStealer(defenders, near.x, near.y, rng);
	}

	/**
	 * Interception d'une passe manquee : le vol se joue sur le COULOIR
	 * passeur -> receveur, pas autour du passeur. Un defenseur qui lit la
	 * ligne (portee de lecture par `stealing`, cf. stealReachSkill) peut
	 * intercepter en plein couloir ; le defenseur du passeur reste naturallement
	 * eligible (le couloir part de lui). Attribution seulement : les totaux
	 * d'equipe ne changent pas, seul le credit se deplace vers les lecteurs de
	 * ligne — avant, la proximalite au passeur dominait systematiquement et le
	 * talent de voleur ne filtrait plus (garde par le test d'attribution).
	 */
	private pickLaneInterceptor(
		passer: SimPlayer,
		target: SimPlayer,
		rng: Rng,
	): SimPlayer | null {
		const defenders = this.players.filter(
			(d) => d.onCourt && d.team !== passer.team,
		);
		let best: SimPlayer | null = null;
		let bestScore = -Infinity;
		for (const d of defenders) {
			const laneDist = distToLane(
				d.x,
				d.y,
				passer.x,
				passer.y,
				target.x,
				target.y,
			);
			const reach =
				TUNING.stealRadius *
				(1 + (TUNING.stealReachSkill * (d.attrs.stealing - 50)) / 100);
			if (laneDist > reach) {
				continue;
			}
			const proximity = 1 - laneDist / TUNING.stealRadius;
			const lever = TUNING.stealSkillLever;
			const skill = 1 - lever + (lever * d.attrs.stealing) / 100;
			const score = proximity * skill + rng.float(0, 0.05);
			if (score > bestScore) {
				bestScore = score;
				best = d;
			}
		}
		// Repli : personne ne lit le couloir -> credit autour du passeur, comme
		// avant (le total d'equipe est preserve).
		return best ?? this.pickInterceptor(passer, rng);
	}

	/** Force de rebond moyenne du cinq en jeu (0..100, 50 si rien sur le parquet). */
	private unitRebounding(team: TeamSide): number {
		const five = this.players.filter((p) => p.onCourt && p.team === team);
		if (five.length === 0) {
			return 50;
		}
		return five.reduce((sum, p) => sum + p.attrs.rebounding, 0) / five.length;
	}

	/** Points de stamina perdus par seconde de jeu. */
	private staminaDrain(p: SimPlayer): number {
		return Math.max(
			0.01,
			TUNING.staminaDrainBase - TUNING.staminaDrainEndu * p.attrs.endurance,
		);
	}

	/** Points de stamina repris par seconde sur le banc. */
	private staminaRecovery(p: SimPlayer): number {
		return (
			TUNING.staminaRecoveryBase +
			TUNING.staminaRecoveryEndu * p.attrs.endurance
		);
	}

	private pickAssist(shooter: SimPlayer, rng: Rng): number | null {
		if (!rng.bool(TUNING.assistRate)) {
			return null;
		}
		const lastPasser = this.lastPasserId;
		if (lastPasser !== null && lastPasser !== shooter.pid) {
			const p = this.findPlayer(lastPasser);
			if (p && p.onCourt && p.team === shooter.team && rng.bool(0.72)) {
				return lastPasser;
			}
		}
		const mates = this.players.filter(
			(p) => p.onCourt && p.team === shooter.team && p.pid !== shooter.pid,
		);
		if (mates.length === 0) {
			return null;
		}
		let best = mates[0];
		let bestScore = -Infinity;
		for (const m of mates) {
			const score = m.attrs.passing + rng.float(-12, 12);
			if (score > bestScore) {
				bestScore = score;
				best = m;
			}
		}
		return best.pid;
	}

	private executePass(pid: number, targetPid: number | null): void {
		const passer = this.findPlayer(pid);
		if (!passer) {
			return;
		}
		this.lastPassTick = this.tick;
		let target = targetPid === null ? null : this.findPlayer(targetPid);
		if (!target || !target.onCourt || target.team !== passer.team) {
			const mates = this.players.filter(
				(p) => p.onCourt && p.team === passer.team && p.pid !== pid,
			);
			if (mates.length === 0) {
				return;
			}
			target =
				mates[
					this.rng.channel("passfallback", this.tick).int(0, mates.length - 1)
				];
		}
		const rng = this.rng.channel("pass", this.tick, pid, target.pid);
		const dist = distance(passer, target);
		const pressure = Math.max(
			0,
			Math.min(
				1,
				(2.4 -
					distance(this.nearestDefender(pid, passer.team) ?? passer, passer)) /
					1.8,
			),
		);
		const pComplete =
			1 - passFailProbability(passer.attrs.passing, pressure, dist);
		const complete = rng.bool(pComplete);
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "PASS",
			team: passer.team,
			playerId: pid,
			targetId: target.pid,
			pos: [passer.x, passer.y, 0],
			data: { complete, distance: dist },
		});
		if (complete) {
			this.lastPasserId = pid;
			this.passCount++;
			const cache = this.matchupCache;
			if (cache) {
				// Echange des cibles : le receveur herite de la cible de zone, le
				// passeur reprend le spot de spacing que le receveur occupait. Sans
				// l'echange, chaque passe laissait l'ancien porteur sur une cible de
				// tir (pres du cercle) et empilait les attaquants dans la raquette
				// pendant que les spots peripheriques se vidaient (moteur 1.13.0 :
				// enveloppe offensive p50 14,6 m2 contre 45,1 reels).
				const receiverSpot = cache.spots[target.pid];
				if (receiverSpot) {
					cache.spots[pid] = receiverSpot;
				}
				// La nouvelle cible de zone est tiree comme avant (meme flux RNG),
				// mais plafonnee a MAX_RETARGET_MOVE_M du receveur : un receveur de
				// coin renvoye vers un tir a 9 m de l'autre cote de l'arc courait
				// 10 m pour rien a chaque passe. La cible reste sur le segment
				// receveur -> point tire, donc dans la zone si le tirage y etait.
				const drawn = this.zoneTarget(
					this.plannedZone,
					this.attackHoopNow(passer.team),
					rng.channel("retarget", target.pid),
				);
				const rdx = drawn.x - target.x;
				const rdy = drawn.y - target.y;
				const rd = Math.hypot(rdx, rdy);
				cache.spots[target.pid] =
					rd > MAX_RETARGET_MOVE_M
						? {
								x: target.x + (rdx / rd) * MAX_RETARGET_MOVE_M,
								y: target.y + (rdy / rd) * MAX_RETARGET_MOVE_M,
							}
						: drawn;
			}
			this.handlerPid = target.pid;
			this.ballMode = "pass";
			this.holderId = null;
			this.passTarget = target.pid;
			const travel = passFlightTime(dist);
			const vel = solveBallisticVelocity(
				{ x: passer.x, y: passer.y, z: 1.05 },
				{ x: target.x, y: target.y, z: 1.1 },
				travel,
			);
			this.ballVx = vel.vx;
			this.ballVy = vel.vy;
			this.ballVz = vel.vz;
			this.passArriveTick =
				this.tick + Math.round(travel * this.cfg.ticksPerSecond);
		} else {
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "TURNOVER",
				team: passer.team,
				playerId: pid,
				data: { kind: "badPass" },
			});
			passer.stat.tov++;
			this.teamStats[passer.team].tov++;
			let stealer: SimPlayer | null = null;
			const interceptor = this.pickLaneInterceptor(
				passer,
				target,
				this.rng.channel("steal", this.tick, pid),
			);
			if (interceptor) {
				stealer = interceptor;
				stealer.stat.stl++;
				this.teamStats[stealer.team].stl++;
				this.log.emit({
					tick: this.tick,
					clock: this.clock,
					period: this.period,
					type: "STEAL",
					team: stealer.team,
					playerId: stealer.pid,
					targetId: pid,
					pos: [stealer.x, stealer.y, 0],
					data: { stolenFrom: pid },
				});
			}
			this.changePossession({
				fastBreak: true,
				transition: true,
				handlerPid: stealer ? stealer.pid : undefined,
			});
		}
	}

	private commitTurnover(rng: Rng): void {
		const team = this.possession;
		const handler =
			this.handlerPid === null ? null : this.findPlayer(this.handlerPid);
		if (!handler) {
			return;
		}
		const r = rng.next();
		let kind: string;
		if (r < TUNING.turnoverMix.badPass) {
			kind = "badPass";
		} else if (r < TUNING.turnoverMix.badPass + TUNING.turnoverMix.lostBall) {
			kind = "lostBall";
		} else if (
			r <
			TUNING.turnoverMix.badPass +
				TUNING.turnoverMix.lostBall +
				TUNING.turnoverMix.travel
		) {
			kind = "travel";
		} else {
			kind = "offFoul";
		}
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "TURNOVER",
			team,
			playerId: handler.pid,
			pos: [handler.x, handler.y, 0],
			data: { kind },
		});
		handler.stat.tov++;
		this.teamStats[team].tov++;
		let stealer: SimPlayer | null = null;
		const liveBallTurnover = kind === "badPass" || kind === "lostBall";
		if (liveBallTurnover && rng.bool(TUNING.stealCreditRate)) {
			stealer = this.pickInterceptor(
				handler,
				rng.channel("steal", this.tick, handler.pid),
			);
			if (stealer) {
				stealer.stat.stl++;
				this.teamStats[stealer.team].stl++;
				this.log.emit({
					tick: this.tick,
					clock: this.clock,
					period: this.period,
					type: "STEAL",
					team: stealer.team,
					playerId: stealer.pid,
					targetId: handler.pid,
					pos: [stealer.x, stealer.y, 0],
					data: { stolenFrom: handler.pid },
				});
			}
		} else if (kind === "offFoul") {
			this.commitFoul(handler.pid, team, "offensive", handler.pid);
		}
		this.changePossession({
			fastBreak: liveBallTurnover,
			transition: liveBallTurnover,
			handlerPid: stealer ? stealer.pid : undefined,
		});
	}

	private commitNonShootingFoul(
		rng: Rng,
		shooterForFreeThrows: number | null = null,
	): void {
		const defense = this.possession === 0 ? 1 : 0;
		const defenders = this.players.filter(
			(p) => p.onCourt && p.team === defense,
		);
		if (defenders.length === 0) {
			return;
		}
		let worst = defenders[0];
		let worstScore = -Infinity;
		for (const d of defenders) {
			const score = d.attrs.fouling + rng.float(-10, 10);
			if (score > worstScore) {
				worstScore = score;
				worst = d;
			}
		}
		this.commitFoul(worst.pid, defense, "personal", shooterForFreeThrows);
		if (
			this.teamFoulsFlag[defense] &&
			shooterForFreeThrows === null &&
			this.handlerPid !== null
		) {
			// Bonus : deux lancers francs pour le porteur.
			this.setupFreeThrows(this.handlerPid, 2, false);
		} else if (this.shotClock < this.cfg.shotClockOffensiveRebound) {
			this.shotClock = this.cfg.shotClockOffensiveRebound;
		}
	}

	private commitFoul(
		pid: number | null,
		team: TeamSide,
		kind: string,
		onPlayerId: number | null,
	): void {
		if (pid === null) {
			return;
		}
		const p = this.findPlayer(pid);
		if (!p) {
			return;
		}
		// S'il n'y a plus de remplacant, le joueur reste sur le terrain mais sa
		// faute n'est comptee qu'au niveau de l'equipe (spec section 14).
		const hasReplacement = this.players.some(
			(q) =>
				q.team === p.team &&
				!q.onCourt &&
				!q.injured &&
				q.fouls < this.cfg.foulOutLimit,
		);
		if (p.fouls < this.cfg.foulOutLimit || hasReplacement) {
			p.stat.pf++;
		}
		p.fouls++;
		this.teamStats[team].pf++;
		this.teamFouls[team]++;
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "FOUL",
			team,
			playerId: pid,
			targetId: onPlayerId ?? undefined,
			pos: [p.x, p.y, 0],
			data: { kind, onPlayerId, shooting: kind === "shooting" },
		});
		if (this.teamFouls[team] >= this.cfg.teamFoulsForPenalty) {
			this.teamFoulsFlag[team] = true;
		}
		if (p.fouls >= this.cfg.foulOutLimit) {
			this.foulOut(p);
		}
	}

	private foulOut(p: SimPlayer): void {
		const replacement = this.players.find(
			(q) =>
				q.team === p.team &&
				!q.onCourt &&
				!q.injured &&
				q.fouls < this.cfg.foulOutLimit,
		);
		if (!replacement) {
			// Regle de repli documentee (spec section 14) : plus de remplacant,
			// le joueur reste sur le terrain.
			return;
		}
		p.onCourt = false;
		this.enterFromBench(replacement);
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "SUBSTITUTION",
			team: p.team,
			playerId: replacement.pid,
			targetId: p.pid,
			data: { outId: p.pid, inId: replacement.pid, reason: "foulOut" },
		});
		this.reassignHandlerAfterRemoval(p, replacement);
		this.matchupCache = null;
	}

	private setupFreeThrows(
		shooterPid: number,
		attempts: number,
		andOne: boolean,
	): void {
		const shooter = this.findPlayer(shooterPid);
		if (!shooter) {
			return;
		}
		const hoop = this.attackHoopNow(shooter.team);
		const line = freeThrowSpot(hoop, 0);
		const dir = line.x >= hoop.x ? 1 : -1;
		const laneY = 2.45;
		// Positions de lancers francs : tireur sur la ligne, deux attaquants et
		// deux defenseurs sur les couloirs (cote a cote, pas empiles), les
		// autres derriere la ligne. Aucune ecriture directe de x/y : les joueurs
		// recoivent une cible et se placent en courant pendant l'arret de jeu.
		const laneSpots = [
			{ x: line.x - dir * 0.9, y: hoop.y - laneY },
			{ x: line.x - dir * 0.9, y: hoop.y + laneY },
			{ x: line.x - dir * 2.1, y: hoop.y - laneY },
			{ x: line.x - dir * 2.1, y: hoop.y + laneY },
		];
		const backSpots = [
			{ x: line.x + dir * 1.7, y: hoop.y },
			{ x: line.x + dir * 2.5, y: hoop.y - 3.1 },
			{ x: line.x + dir * 2.5, y: hoop.y + 3.1 },
			{ x: line.x + dir * 3.3, y: hoop.y - 2.4 },
			{ x: line.x + dir * 3.3, y: hoop.y + 2.4 },
		];
		const onCourt = this.players.filter((p) => p.onCourt);
		const sortBySize = (list: SimPlayer[]) =>
			list.sort((a, b) => b.attrs.height - a.attrs.height || a.pid - b.pid);
		const offense = sortBySize(
			onCourt.filter((p) => p.team === shooter.team && p.pid !== shooterPid),
		);
		const defense = sortBySize(onCourt.filter((p) => p.team !== shooter.team));
		const targets = new Map<number, { x: number; y: number }>();
		targets.set(shooterPid, { x: line.x, y: hoop.y });
		// Les interieurs prennent les couloirs pres du panier.
		offense.slice(0, 2).forEach((p, i) => targets.set(p.pid, laneSpots[i]!));
		defense
			.slice(0, 2)
			.forEach((p, i) => targets.set(p.pid, laneSpots[2 + i]!));
		offense.slice(2).forEach((p, i) => {
			const spot = backSpots[i === 0 ? 0 : 3 + (i % 2)]!;
			targets.set(p.pid, spot);
		});
		defense.slice(2).forEach((p, i) => {
			const spot = backSpots[1 + (i % 2)]!;
			targets.set(p.pid, spot);
		});

		let maxDist = 0;
		for (const p of onCourt) {
			const target = targets.get(p.pid) ?? { x: line.x, y: hoop.y };
			const clamped = clampPosition(target.x, target.y, this.cfg);
			p.targetX = clamped.x;
			p.targetY = clamped.y;
			p.state = "IDLE";
			maxDist = Math.max(maxDist, distance(p, clamped));
		}
		// Laisse le temps de rejoindre les positions (chrono deja arrete) :
		// le premier lancer part une fois le placement termine, dans une borne
		// raisonnable pour ne pas allonger artificiellement le match.
		const setupTicks = Math.max(
			40,
			Math.min(300, Math.ceil((maxDist / 5.5) * this.cfg.ticksPerSecond) + 10),
		);
		this.freeThrows = {
			shooterId: shooterPid,
			team: shooter.team,
			attempts,
			index: 0,
			made: 0,
			nextTick: this.tick + setupTicks,
			andOne,
		};
		this.ballMode = "dead";
		this.holderId = null;
		this.ballX = shooter.x;
		this.ballY = shooter.y;
		this.ballZ = 1.2;
	}

	private updateFreeThrows(): void {
		const ft = this.freeThrows;
		if (!ft || this.tick < ft.nextTick) {
			return;
		}
		const shooter = this.findPlayer(ft.shooterId);
		if (!shooter) {
			this.freeThrows = null;
			this.ballMode = "held";
			this.holderId = this.handlerPid;
			return;
		}
		const rng = this.rng.channel(
			"ft",
			ft.index,
			this.possStartedTick,
			ft.shooterId,
		);
		const made = rng.bool(
			freeThrowProbability(shooter.attrs, shooter.staminaNow),
		);
		shooter.stat.fta++;
		if (made) {
			shooter.stat.ft++;
		}
		ft.index++;
		ft.made += made ? 1 : 0;
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "FREE_THROW",
			team: ft.team,
			playerId: ft.shooterId,
			pos: [shooter.x, shooter.y, 0],
			data: { attempt: ft.index, made },
		});
		if (made) {
			this.applyPoints(ft.team, 1, "ft" as ShotType, ft.shooterId, false);
			// Journalise apres le credit, comme tout MAKE.
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "MAKE",
				team: ft.team,
				playerId: ft.shooterId,
				data: { shotType: "ft", value: 1, pointsAfter: this.score.slice() },
			});
		}
		if (ft.index >= ft.attempts) {
			const lastMissed = !made;
			this.freeThrows = null;
			if (lastMissed) {
				// Le dernier lancer manque : ballon vivant.
				const hoop = this.attackHoopNow(ft.team);
				this.startRebound(
					"ft" as ShotType,
					ft.team,
					shooter.pid,
					hoop,
					false,
					false,
				);
			} else {
				this.changePossession();
			}
		} else {
			ft.nextTick = this.tick + FT_ATTEMPT_GAP_TICKS;
		}
	}

	// ------------------------------------------------------------------
	// Ballon
	// ------------------------------------------------------------------

	/**
	 * Ballon d'un lancer franc : dans la main du tireur, puis arc balistique
	 * jusqu'au cerceau qui arrive au tick du lancer (`ft.nextTick`). Entre deux
	 * tentatives, le ballon revient du cerceau vers la main du tireur.
	 * Purement visuel : les decisions et le resultat restent tires a `nextTick`.
	 */
	private updateFreeThrowBall(ft: FreeThrowState, shooter: SimPlayer): void {
		const hoop = this.attackHoopNow(ft.team);
		const dx = hoop.x - shooter.x;
		const dy = hoop.y - shooter.y;
		const len = Math.hypot(dx, dy) || 1;
		// Main du tireur : legerement devant lui, vers le panier.
		const handX = shooter.x + (dx / len) * 0.35;
		const handY = shooter.y + (dy / len) * 0.35;
		const handZ = FT_RELEASE_Z;
		const remaining = ft.nextTick - this.tick;
		if (remaining <= FT_FLIGHT_TICKS && remaining >= 0) {
			// Vol : balistique de la main au cerceau (arrivee z = 0 au tick T).
			const elapsed = FT_FLIGHT_TICKS - remaining;
			const total = FT_FLIGHT_TICKS / this.cfg.ticksPerSecond;
			const t = elapsed / this.cfg.ticksPerSecond;
			const vel = solveBallisticVelocity(
				{ x: handX, y: handY, z: handZ },
				{ x: hoop.x, y: hoop.y, z: 0 },
				total,
			);
			this.ballX = handX + vel.vx * t;
			this.ballY = handY + vel.vy * t;
			this.ballZ = handZ + vel.vz * t - 4.905 * t * t;
			return;
		}
		if (ft.index >= 1) {
			// Retour du cerceau vers la main entre deux tentatives.
			const previousAttempt = ft.nextTick - FT_ATTEMPT_GAP_TICKS;
			const backWindow = FT_ATTEMPT_GAP_TICKS - FT_FLIGHT_TICKS;
			const since = this.tick - previousAttempt;
			if (since >= 0 && since < backWindow) {
				const k = since / backWindow;
				const ease = k * k * (3 - 2 * k);
				this.ballX = hoop.x + (handX - hoop.x) * ease;
				this.ballY = hoop.y + (handY - hoop.y) * ease;
				this.ballZ = handZ * ease + Math.sin(Math.PI * k) * 0.8;
				return;
			}
		}
		// Avant le lancer (placement, main levee) : ballon dans la main.
		this.ballX = handX;
		this.ballY = handY;
		this.ballZ = handZ;
	}

	private updateBall(): void {
		if (this.ballMode === "dead") {
			if (this.freeThrows) {
				const shooter = this.findPlayer(this.freeThrows.shooterId);
				if (shooter) {
					this.updateFreeThrowBall(this.freeThrows, shooter);
				}
			}
			return;
		}
		if (this.ballMode === "drop") {
			this.ballX += this.ballVx * this.cfg.dt;
			this.ballY += this.ballVy * this.cfg.dt;
			this.ballZ += this.ballVz * this.cfg.dt;
			this.ballVz -= 9.81 * this.cfg.dt;
			if (this.ballZ <= 0) {
				this.ballZ = 0;
				this.ballVz = Math.abs(this.ballVz) > 0.6 ? -this.ballVz * 0.75 : 0;
				this.ballVx *= 0.82;
				this.ballVy *= 0.82;
			}
			if (this.dropEndTick !== null && this.tick >= this.dropEndTick) {
				this.dropEndTick = null;
				this.changePossession();
			}
			return;
		}
		if (this.ballMode === "shot") {
			this.ballX += this.ballVx * this.cfg.dt;
			this.ballY += this.ballVy * this.cfg.dt;
			this.ballZ += this.ballVz * this.cfg.dt;
			this.ballVz -= 9.81 * this.cfg.dt;
			const flight = this.flight;
			if (flight && this.tick >= flight.arriveTick) {
				this.resolveShot();
			}
			return;
		}
		if (this.ballMode === "pass") {
			this.ballX += this.ballVx * this.cfg.dt;
			this.ballY += this.ballVy * this.cfg.dt;
			this.ballZ += this.ballVz * this.cfg.dt;
			this.ballVz -= 9.81 * this.cfg.dt;
			if (this.tick >= this.passArriveTick) {
				const target =
					this.passTarget === null ? null : this.findPlayer(this.passTarget);
				if (target) {
					this.ballX = target.x;
					this.ballY = target.y;
					this.ballZ = 1.1;
				}
				this.ballMode = "held";
				this.holderId = this.passTarget;
				this.passTarget = null;
			}
			return;
		}
		if (this.ballMode === "loose") {
			this.ballX += this.ballVx * this.cfg.dt;
			this.ballY += this.ballVy * this.cfg.dt;
			this.ballZ += this.ballVz * this.cfg.dt;
			this.ballVz -= 9.81 * this.cfg.dt;
			if (this.ballZ <= 0) {
				this.ballZ = 0;
				this.ballVz = Math.abs(this.ballVz) > 0.6 ? -this.ballVz * 0.75 : 0;
				this.ballVx *= 0.82;
				this.ballVy *= 0.82;
			}
			return;
		}
		if (this.ballMode === "held" && this.holderId !== null) {
			const holder = this.findPlayer(this.holderId);
			if (holder) {
				this.ballX = holder.x;
				this.ballY = holder.y;
				this.ballZ = 1.05;
			}
		}
	}

	/**
	 * Chute filet apres un panier marque : le ballon continue sa physique depuis
	 * l'arceau (il franchit le cercle et rebondit sous le panier) pendant que
	 * l'horloge est arretee ; la remise en jeu adverse n'intervient qu'a la fin.
	 * Sans elle, le ballon disparaissait au plan de l'arceau pour reapparaitre
	 * chez l'engageur : le spectateur ne voyait jamais le panier rentrer.
	 */
	private startMadeDrop(hoop: { x: number; y: number }): void {
		this.ballMode = "drop";
		this.holderId = null;
		this.ballX = hoop.x;
		this.ballY = hoop.y;
		// Repere de projection : 0 = sol du terrain (cerceau peint). Le ballon
		// traverse le cerceau et retombe sous l'arceau.
		this.ballZ = 0.18;
		// Legere derivee vers la ligne de fond : le ballon retombe sous l'arceau.
		const towardBaseline = hoop.x < this.cfg.courtLength / 2 ? -0.35 : 0.35;
		this.ballVx = towardBaseline;
		this.ballVy = 0;
		this.ballVz = -0.5;
		this.dropEndTick = this.tick + TUNING.madeDropTicks;
	}

	private resolveShot(): void {
		const flight = this.flight;
		this.flight = null;
		this.lastPassTick = -TUNING.passCooldownTicks;
		this.ballScreenPlanned = false;
		if (!flight) {
			this.ballMode = "held";
			this.holderId = this.handlerPid;
			return;
		}
		const shooter = this.findPlayer(flight.shooterId);
		const shooterTeam = shooter ? shooter.team : this.possession;
		const hoop = this.attackHoopNow(shooterTeam);
		if (flight.made) {
			this.applyPoints(
				shooterTeam,
				flight.value,
				flight.shotType,
				flight.shooterId,
				flight.secondChance,
			);
			// Le MAKE d'un tir de champ est journalise ici, au tick du credit : le
			// moteur applique le +/- au cinq reellement sur le terrain a cet instant,
			// et le play-by-play doit raconter le panier dans ce meme ordre (une
			// substitution survenue pendant le vol sinon decale le cinq de lUI).
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "MAKE",
				team: shooterTeam,
				playerId: flight.shooterId,
				pos: flight.releasePos ?? [0, 0, 0],
				data: {
					shotType: flight.shotType,
					value: flight.value,
					pointsAfter: this.score.slice(),
					assistedBy: flight.assistedCandidate ?? undefined,
					defenderId: flight.defenderId,
				},
			});
			this.possession = shooterTeam;
			this.startMadeDrop(hoop);
		} else {
			this.registerMiss(flight.shooterId, flight.shotType, false);
			this.startRebound(
				flight.shotType,
				shooterTeam,
				flight.shooterId,
				hoop,
				flight.secondChance,
				flight.fastBreak,
				flight.contact,
			);
		}
	}

	private startRebound(
		shotType: ShotType,
		offenseTeam: TeamSide,
		shooterId: number,
		hoop: { x: number; y: number },
		secondChance: boolean,
		fastBreak: boolean,
		contact?: { x: number; y: number; kind: "rim" | "backboard" },
	): void {
		const rng = this.rng.channel("reboundspot", this.tick, shooterId);
		const short = rng.bool(0.5);
		const spot = reboundSpot(shotType, hoop, short, this.cfg);
		this.ballMode = "loose";
		this.holderId = null;
		// Point d'impact reel (bord du cerceau ou planche) ; a defaut (lancer
		// franc manque), le centre du panier.
		const impactX = contact ? contact.x : hoop.x;
		const impactY = contact ? contact.y : hoop.y;
		const towardCenter = hoop.x < this.cfg.courtLength / 2 ? 1 : -1;
		let nx = towardCenter;
		let ny = 0;
		if (contact?.kind === "rim") {
			const dx = contact.x - hoop.x;
			const dy = contact.y - hoop.y;
			const len = Math.hypot(dx, dy) || 1;
			nx = dx / len;
			ny = dy / len;
		}
		this.ballX = impactX;
		this.ballY = impactY;
		this.ballZ = 0.25;
		// Rebond : impulsion vers l'exterieur (normale au bord touche) + course
		// vers le point de rebond, avec un arc visible qui repart du cercle.
		this.ballVx = (spot.x - impactX) * 1.2 + nx * 1.8;
		this.ballVy = (spot.y - impactY) * 1.2 + ny * 1.4;
		this.ballVz = 3.0;
		this.rebound = {
			shooterId,
			shotType,
			offenseTeam,
			secondChance,
			fastBreak,
			resolveTick: this.tick + TUNING.reboundDelayTicks,
			x: spot.x,
			y: spot.y,
		};
	}

	private startLooseBall(
		x: number,
		y: number,
		offenseTeam: TeamSide,
		reason: string,
	): void {
		this.ballMode = "loose";
		this.holderId = null;
		this.ballX = x;
		this.ballY = y;
		this.ballZ = 1.4;
		this.ballVx = 0;
		this.ballVy = 0;
		this.ballVz = 1.5;
		this.rebound = {
			shooterId: -1,
			shotType: "atRim",
			offenseTeam,
			secondChance: false,
			fastBreak: true,
			resolveTick: this.tick + TUNING.reboundDelayTicks,
			x,
			y,
		};
		void reason;
	}

	private updateRebound(): void {
		const rb = this.rebound;
		if (!rb || this.tick < rb.resolveTick) {
			return;
		}
		this.rebound = null;
		const rng = this.rng.channel("rebound", rb.resolveTick, rb.shooterId);
		const defenseTeam: TeamSide = rb.offenseTeam === 0 ? 1 : 0;
		const candidates = this.players.filter((p) => p.onCourt);
		if (candidates.length === 0) {
			return;
		}
		if (rng.bool(TUNING.deadBallReboundRate)) {
			// Rebond d'equipe : aucun joueur credite, la possession change ou reste.
			this.changePossession();
			return;
		}
		let best: SimPlayer | null = null;
		let bestScore = -Infinity;
		for (const p of candidates) {
			const distToBall = Math.hypot(p.x - rb.x, p.y - rb.y);
			const isOffense = p.team === rb.offenseTeam;
			const weight =
				p.attrs.rebounding * 0.6 +
				p.attrs.jumping * 0.2 +
				p.attrs.height * 40 * 0.2 -
				distToBall * 22 +
				(isOffense ? 0 : 6) +
				rng.float(-14, 14);
			if (weight > bestScore) {
				bestScore = weight;
				best = p;
			}
		}
		if (!best) {
			return;
		}
		const offensive = best.team === rb.offenseTeam;
		// Le cote qui capte la balle suit la force relative des deux cinq ; a
		// equipage egal on retrouve l'ancre de ligue `offensiveReboundBase`.
		const rate = reboundOffensiveRate(
			this.unitRebounding(rb.offenseTeam),
			this.unitRebounding(defenseTeam),
		);
		const offenseWins = rng.bool(rate);
		const winner =
			offensive === offenseWins
				? best
				: this.bestRebounder(
						offenseWins ? rb.offenseTeam : defenseTeam,
						rb,
						rng,
					);
		if (!winner) {
			return;
		}
		this.reboundAnim = {
			pid: winner.pid,
			startTick: this.tick,
			endTick: this.tick + 18,
		};
		if (winner.team === rb.offenseTeam) {
			winner.stat.orb++;
			this.teamStats[winner.team].orb++;
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "REBOUND",
				team: winner.team,
				playerId: winner.pid,
				pos: [winner.x, winner.y, 0],
				data: { offensive: true, shotType: rb.shotType },
			});
			this.secondChance = true;
			this.ballX = winner.x;
			this.ballY = winner.y;
			this.startPossession(
				winner.team,
				"offensiveRebound",
				this.cfg.shotClockOffensiveRebound,
			);
			this.secondChance = true;
		} else {
			winner.stat.drb++;
			this.teamStats[winner.team].drb++;
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "REBOUND",
				team: winner.team,
				playerId: winner.pid,
				pos: [winner.x, winner.y, 0],
				data: { offensive: false, shotType: rb.shotType },
			});
			this.ballX = winner.x;
			this.ballY = winner.y;
			// Rebond defensif : le rebondeur porte la balle et lance la transition.
			this.changePossession({
				fastBreak: true,
				transition: true,
				handlerPid: winner.pid,
			});
		}
	}

	private bestRebounder(
		team: TeamSide,
		rb: ReboundState,
		rng: Rng,
	): SimPlayer | null {
		const candidates = this.players.filter((p) => p.onCourt && p.team === team);
		if (candidates.length === 0) {
			return null;
		}
		let best = candidates[0];
		let bestScore = -Infinity;
		for (const p of candidates) {
			const distToBall = Math.hypot(p.x - rb.x, p.y - rb.y);
			const score =
				p.attrs.rebounding * 0.7 +
				p.attrs.height * 30 -
				distToBall * 18 +
				rng.float(-10, 10);
			if (score > bestScore) {
				bestScore = score;
				best = p;
			}
		}
		return best;
	}

	private changePossession(options?: {
		fastBreak?: boolean;
		transition?: boolean;
		handlerPid?: number | null;
	}): void {
		this.flushPossession(this.possession);
		this.possession = this.possession === 0 ? 1 : 0;
		this.secondChance = false;
		const transition = options?.transition ?? options?.fastBreak ?? false;
		this.fastBreak = options?.fastBreak ?? transition;
		this.possessionWasTransition = transition;
		this.shotClock = this.cfg.shotClock;
		this.possStartedTick = this.tick + 1;
		this.possElapsed = 0;
		this.matchupCache = null;
		this.planPossession(this.possession, options?.handlerPid);
		this.ballMode = "held";
		this.holderId = this.handlerPid;
		const holder =
			this.handlerPid === null ? null : this.findPlayer(this.handlerPid);
		if (holder) {
			this.ballX = holder.x;
			this.ballY = holder.y;
			this.ballZ = 1.1;
		}
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "INBOUND",
			team: this.possession,
			playerId: this.handlerPid ?? undefined,
			data: { reason: "changeOfPossession", from: [this.ballX, this.ballY] },
		});
	}

	// ------------------------------------------------------------------
	// Score, stats, periodes
	// ------------------------------------------------------------------

	private applyPoints(
		team: TeamSide,
		points: number,
		shotType: ShotType,
		pid: number,
		secondChance: boolean,
	): void {
		this.score[team] += points;
		const player = this.findPlayer(pid);
		if (player) {
			player.stat.pts += points;
			if (!player.startedGame) {
				this.benchPoints[team] += points;
			}
			if (
				shotType === "atRim" ||
				shotType === "lowPost" ||
				shotType === "putBack" ||
				shotType === "tipIn"
			) {
				this.pointsInPaint[team] += points;
			}
		}
		this.teamStats[team].pts += points;
		if (secondChance) {
			this.secondChancePoints[team] += points;
		}
		//Plus/minus : applique a tous les joueurs sur le terrain.
		for (const p of this.players) {
			if (p.onCourt) {
				p.stat.plusMinus += p.team === team ? points : -points;
			}
		}
		// Suivi des bascules de score.
		const sum = this.score[0] + this.score[1];
		if (sum > this.lastScoreSum) {
			this.lastScoreSum = sum;
			const leader =
				this.score[0] === this.score[1]
					? -1
					: this.score[0] > this.score[1]
						? 0
						: 1;
			if (leader === -1) {
				this.ties++;
			} else if (leader !== this.lastLeader) {
				this.leadChanges++;
				this.lastLeader = leader;
			}
			if (leader >= 0) {
				// Index explicite 0 | 1 : `largestLead` est un tuple, il ne peut pas
				// etre indexe par le type -1 | 0 | 1 de `leader`.
				const index: 0 | 1 = leader === 0 ? 0 : 1;
				const margin = Math.abs(this.score[0] - this.score[1]);
				if (margin > this.largestLead[index]) {
					this.largestLead[index] = margin;
				}
			}
		}
		if (this.fastBreak) {
			this.fastBreakPoints[team] += points;
		}
	}

	private endPeriod(): void {
		// Le score par periode est un differentiel, comme dans ZenGM.
		this.scoreByPeriod.push([
			this.score[0] - this.periodStartScore[0],
			this.score[1] - this.periodStartScore[1],
		]);
		this.periodStartScore = [this.score[0], this.score[1]];
		this.foulsByPeriod[0].push(this.teamFouls[0]);
		this.foulsByPeriod[1].push(this.teamFouls[1]);
		this.log.emit({
			tick: this.tick,
			clock: 0,
			period: this.period,
			type: "PERIOD_END",
			team: null,
			data: { period: this.period, score: this.score.slice() },
		});
		this.teamFouls = [0, 0];
		this.teamFoulsFlag = [false, false];
		this.subWindowCounter = 0;

		const tied = this.score[0] === this.score[1];
		if (this.period >= this.cfg.numPeriods && !tied) {
			this.finish();
			return;
		}
		if (this.period >= this.cfg.numPeriods && tied) {
			this.overtimes++;
			if (this.overtimes > this.cfg.maxOvertimes) {
				this.finish();
				return;
			}
			this.period++;
			this.clock = this.cfg.overtimeSeconds;
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "OVERTIME_START",
				team: null,
				data: { period: this.period },
			});
		} else {
			this.period++;
			this.clock = this.cfg.periodSeconds;
			this.log.emit({
				tick: this.tick,
				clock: this.clock,
				period: this.period,
				type: "PERIOD_START",
				team: null,
				data: { period: this.period },
			});
		}
		this.shotClock = this.cfg.shotClock;
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "INBOUND",
			team: this.possession,
			playerId: this.handlerPid ?? undefined,
			data: { reason: "periodStart", from: [this.ballX, this.ballY] },
		});
		this.matchupCache = null;
	}

	private finish(): void {
		this.finished = true;
		this.ballMode = "dead";
		const winner =
			this.score[0] === this.score[1]
				? null
				: this.score[0] > this.score[1]
					? 0
					: 1;
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "FINAL",
			team: null,
			data: { score: this.score.slice(), winner },
		});
	}

	// ------------------------------------------------------------------
	// Rotation, blessures
	// ------------------------------------------------------------------

	private maybeSubstitute(): void {
		const periodSeconds =
			this.period > this.cfg.numPeriods
				? this.cfg.overtimeSeconds
				: this.cfg.periodSeconds;
		const elapsed = periodSeconds - this.clock;
		if (elapsed - this.subWindowCounter < TUNING.substitutionWindowSeconds) {
			return;
		}
		this.subWindowCounter =
			Math.floor(elapsed / TUNING.substitutionWindowSeconds) *
			TUNING.substitutionWindowSeconds;
		for (const team of [0, 1] as TeamSide[]) {
			this.rotateTeam(team);
		}
	}

	private rotateTeam(team: TeamSide): void {
		const onCourt = this.players.filter(
			(p) => p.onCourt && p.team === team && !p.injured,
		);
		const bench = this.players.filter(
			(p) =>
				!p.onCourt &&
				p.team === team &&
				!p.injured &&
				p.fouls < this.cfg.foulOutLimit,
		);
		if (onCourt.length === 0 || bench.length === 0) {
			return;
		}
		onCourt.sort((a, b) => {
			const ra =
				a.rotationTarget > 0 ? a.secondsPlayed / 60 / a.rotationTarget : 0;
			const rb =
				b.rotationTarget > 0 ? b.secondsPlayed / 60 / b.rotationTarget : 0;
			return rb - ra;
		});
		bench.sort((a, b) => {
			const ra =
				a.rotationTarget > 0 ? a.secondsPlayed / 60 / a.rotationTarget : 0;
			const rb =
				b.rotationTarget > 0 ? b.secondsPlayed / 60 / b.rotationTarget : 0;
			return ra - rb;
		});
		const out = onCourt.find((p) => p.pid !== this.handlerPid) ?? onCourt[0];
		const targetRatio =
			out.rotationTarget > 0 ? out.secondsPlayed / 60 / out.rotationTarget : 0;
		const incoming = bench[0];
		const inRatio =
			incoming.rotationTarget > 0
				? incoming.secondsPlayed / 60 / incoming.rotationTarget
				: 0;
		if (targetRatio - inRatio < 0.06 || out.secondsThisStint < 45) {
			return;
		}
		if (out.pid === this.handlerPid) {
			// Pas d'autre sortant possible : on differe le remplacement plutot
			// que de faire sauter le ballon au banc avec l'entrant.
			return;
		}
		this.substitute(out, incoming);
	}

	private substitute(out: SimPlayer, incoming: SimPlayer): void {
		out.onCourt = false;
		this.enterFromBench(incoming);
		this.log.emit({
			tick: this.tick,
			clock: this.clock,
			period: this.period,
			type: "SUBSTITUTION",
			team: out.team,
			playerId: incoming.pid,
			targetId: out.pid,
			data: { outId: out.pid, inId: incoming.pid },
		});
		this.reassignHandlerAfterRemoval(out, incoming);
		this.matchupCache = null;
	}

	// ------------------------------------------------------------------
	// Finalisation
	// ------------------------------------------------------------------

	private finalize(): MatchResult {
		this.aggregateTeamStats();
		const box = buildBoxScore(
			this.players,
			this.teamStats,
			[
				{
					tid: this.opts.home.tid,
					abbrev: this.opts.home.abbrev,
					name: this.opts.home.name ?? this.opts.home.abbrev,
				},
				{
					tid: this.opts.away.tid,
					abbrev: this.opts.away.abbrev,
					name: this.opts.away.name ?? this.opts.away.abbrev,
				},
			],
			this.overtimes,
			this.scoreByPeriod,
			this.extras(),
			this.foulsByPeriod,
		);
		const minutes = teamMinutes(
			this.cfg.numPeriods,
			this.cfg.periodSeconds,
			this.overtimes,
			this.cfg.overtimeSeconds,
		);
		const advanced = computeAdvancedStats(
			this.teamStats,
			this.extras(),
			minutes,
		);
		// Avec des politiques par camp differentes, l'identifiant compose les
		// deux (cas d'entrainement/evaluation ; en match officiel il n'y en a
		// qu'une et la chaine reste exactement celle d'avant).
		const homePolicy = this.policyFor(0);
		const awayPolicy = this.policyFor(1);
		const policyId =
			homePolicy.id === awayPolicy.id
				? homePolicy.id
				: `${homePolicy.id}|${awayPolicy.id}`;
		const policyVersion =
			homePolicy.version === awayPolicy.version
				? homePolicy.version
				: `${homePolicy.version}|${awayPolicy.version}`;
		const hashInput = canonicalJson({
			events: this.log.events,
			boxScore: box,
			score: this.score,
			overtimes: this.overtimes,
			policyId,
			policyVersion,
		});
		const simHash = `sha256:${sha256Hex(hashInput)}`;
		const withLeague = this as unknown as { league?: MatchOptions["league"] };
		withLeague.league = this.opts.league;
		return {
			schema: "zengm2d.match.v1",
			seed: this.opts.seed,
			engineVersion: this.opts.engineVersion ?? ENGINE_VERSION,
			modelVersion: this.opts.modelVersion ?? "none",
			policyId,
			policyVersion,
			policyFallbacks: this.policyFallbacks,
			score: [this.score[0], this.score[1]],
			scoreByPeriod: this.scoreByPeriod,
			overtimes: this.overtimes,
			events: this.log.events,
			boxScore: box,
			advancedStats: advanced,
			possessionPlan: this.possessionPlan,
			defensiveProfiles: [
				this.defensiveProfiles[0].toReport(),
				this.defensiveProfiles[1].toReport(),
			],
			injuries: this.injuries,
			trajectory: this.trajectoryMode === "none" ? undefined : this.trajectory,
			trajectoryMode: String(this.trajectoryMode),
			simHash,
			performance: {
				simMs: 0,
				ticks: this.tick,
				decisions: this.decisions,
				fallbacks: this.policyFallbacks,
				policyMs: 0,
			},
			config: {
				sport: this.cfg.sport,
				periodSeconds: this.cfg.periodSeconds,
				foulOutLimit: this.cfg.foulOutLimit,
				shotClock: this.cfg.shotClock,
			},
		};
	}

	private extras(): BoxScoreExtras {
		return {
			pointsInPaint: [this.pointsInPaint[0], this.pointsInPaint[1]],
			fastBreakPoints: [this.fastBreakPoints[0], this.fastBreakPoints[1]],
			secondChancePoints: [
				this.secondChancePoints[0],
				this.secondChancePoints[1],
			],
			benchPoints: [this.benchPoints[0], this.benchPoints[1]],
			leadChanges: this.leadChanges,
			ties: this.ties,
			largestLead: [this.largestLead[0], this.largestLead[1]],
		};
	}

	// ------------------------------------------------------------------
	// Frame de trajectoire (rendu)
	// ------------------------------------------------------------------

	currentFrame(): TrajectoryFrame {
		const players: TrajectoryPlayer[] = [];
		const shotFlight = this.ballMode === "shot" ? this.flight : null;
		const passSpan =
			this.ballMode === "pass"
				? Math.max(1, this.passArriveTick - this.lastPassTick)
				: 1;
		const freeThrow = this.freeThrows;
		for (const p of this.players) {
			if (!p.onCourt) {
				continue;
			}
			let action:
				| "SHOOT"
				| "PASS"
				| "RECEIVE"
				| "REBOUND"
				| "FREE_THROW"
				| undefined;
			let actionProgress: number | undefined;
			let jumpZ: number | undefined;
			let shotType: TrajectoryPlayer["shotType"];
			let facing: number | undefined;
			if (p.team !== this.possession) {
				facing = Math.atan2(this.ballY - p.y, this.ballX - p.x);
			} else if (this.handlerPid === p.pid) {
				const attack = this.attackHoopNow(p.team);
				facing = Math.atan2(attack.y - p.y, attack.x - p.x);
			}
			if (shotFlight && shotFlight.shooterId === p.pid) {
				const span = Math.max(
					1,
					shotFlight.arriveTick - shotFlight.releaseTick,
				);
				const k = Math.max(
					0,
					Math.min(1, (this.tick - shotFlight.releaseTick) / span),
				);
				action = "SHOOT";
				shotType = shotFlight.shotType;
				actionProgress = Math.round(k * 1000) / 1000;
				// Le saut se termine avant l'arrivee du ballon (detente autour du
				// lacher, pas une levitation pendant tout le vol).
				const hop = Math.min(1, k / 0.45);
				jumpZ = Math.round(0.38 * Math.sin(Math.PI * hop) * 1000) / 1000;
			} else if (freeThrow && freeThrow.shooterId === p.pid) {
				// Tireur de lancer franc : geste de tir jusqu'au lancer, bras
				// leves ; le ballon part de sa main (updateFreeThrowBall).
				const remaining = freeThrow.nextTick - this.tick;
				action = "FREE_THROW";
				if (remaining <= FT_FLIGHT_TICKS && remaining >= 0) {
					const k = 1 - remaining / FT_FLIGHT_TICKS;
					actionProgress = Math.round(k * 1000) / 1000;
					jumpZ = Math.round(0.18 * Math.sin(Math.PI * k) * 1000) / 1000;
				} else {
					actionProgress = 0;
					jumpZ = 0;
				}
			} else if (this.ballMode === "pass") {
				const k = Math.max(
					0,
					Math.min(1, (this.tick - this.lastPassTick) / passSpan),
				);
				if (this.lastPasserId === p.pid) {
					action = "PASS";
					actionProgress = Math.round(k * 1000) / 1000;
				} else if (this.passTarget === p.pid) {
					action = "RECEIVE";
					actionProgress = Math.round(k * 1000) / 1000;
				}
			} else if (
				this.reboundAnim &&
				this.reboundAnim.pid === p.pid &&
				this.tick <= this.reboundAnim.endTick
			) {
				const span = Math.max(
					1,
					this.reboundAnim.endTick - this.reboundAnim.startTick,
				);
				const k = Math.max(
					0,
					Math.min(1, (this.tick - this.reboundAnim.startTick) / span),
				);
				action = "REBOUND";
				actionProgress = Math.round(k * 1000) / 1000;
				jumpZ = Math.round(0.3 * Math.sin(Math.PI * k) * 1000) / 1000;
			}
			players.push({
				pid: p.pid,
				team: p.team,
				x: Math.round(p.x * 1000) / 1000,
				y: Math.round(p.y * 1000) / 1000,
				vx: Math.round(p.vx * 1000) / 1000,
				vy: Math.round(p.vy * 1000) / 1000,
				jersey: p.jersey,
				state: p.state,
				stamina: Math.round(p.staminaNow),
				...(facing !== undefined
					? { facing: Math.round(facing * 1000) / 1000 }
					: {}),
				...(shotType !== undefined ? { shotType } : {}),
				...(action !== undefined ? { action, actionProgress, jumpZ } : {}),
			});
		}
		players.sort((a, b) => a.team - b.team || a.pid - b.pid);
		return {
			tick: this.tick,
			gameClock: Math.round(this.clock * 100) / 100,
			period: this.period,
			score: [this.score[0], this.score[1]],
			possession: this.possession,
			shotClock: Math.round(this.shotClock * 100) / 100,
			clockFrozen: this.freeThrows !== null,
			players,
			ball: {
				x: Math.round(this.ballX * 1000) / 1000,
				y: Math.round(this.ballY * 1000) / 1000,
				z: Math.round(this.ballZ * 1000) / 1000,
				holderId: this.holderId,
			},
		};
	}

	/** Statistiques agregees, utilisees par le harnais de calibration. */
	summary(): {
		score: [number, number];
		teams: Array<{
			pts: number;
			fga: number;
			fg: number;
			tp: number;
			tpa: number;
			ft: number;
			fta: number;
			orb: number;
			drb: number;
			ast: number;
			stl: number;
			blk: number;
			tov: number;
			pf: number;
			poss: number;
		}>;
		ticks: number;
	} {
		return {
			score: [this.score[0], this.score[1]],
			teams: [
				{
					pts: this.teamStats[0].pts,
					fga: this.teamStats[0].fga,
					fg: this.teamStats[0].fg,
					tp: this.teamStats[0].tp,
					tpa: this.teamStats[0].tpa,
					ft: this.teamStats[0].ft,
					fta: this.teamStats[0].fta,
					orb: this.teamStats[0].orb,
					drb: this.teamStats[0].drb,
					ast: this.teamStats[0].ast,
					stl: this.teamStats[0].stl,
					blk: this.teamStats[0].blk,
					tov: this.teamStats[0].tov,
					pf: this.teamStats[0].pf,
					poss:
						this.teamStats[0].fga +
						0.44 * this.teamStats[0].fta -
						this.teamStats[0].orb +
						this.teamStats[0].tov,
				},
				{
					pts: this.teamStats[1].pts,
					fga: this.teamStats[1].fga,
					fg: this.teamStats[1].fg,
					tp: this.teamStats[1].tp,
					tpa: this.teamStats[1].tpa,
					ft: this.teamStats[1].ft,
					fta: this.teamStats[1].fta,
					orb: this.teamStats[1].orb,
					drb: this.teamStats[1].drb,
					ast: this.teamStats[1].ast,
					stl: this.teamStats[1].stl,
					blk: this.teamStats[1].blk,
					tov: this.teamStats[1].tov,
					pf: this.teamStats[1].pf,
					poss:
						this.teamStats[1].fga +
						0.44 * this.teamStats[1].fta -
						this.teamStats[1].orb +
						this.teamStats[1].tov,
				},
			],
			ticks: this.tick,
		};
	}
}

export const simulateMatch = (opts: MatchOptions): MatchResult =>
	new MatchSimulation(opts).run();
