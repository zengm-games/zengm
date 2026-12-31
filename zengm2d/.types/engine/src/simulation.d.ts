import { EventLog } from "./events.ts";
import { PossessionMemory, type ZoneKey } from "./possessionMemory.ts";
import type { MatchPolicy, MoveIntent } from "./policy/policy.ts";
import { DefensiveProfile, type CoverageKind } from "./defensiveProfile.ts";
import { Rng } from "./rng.ts";
import { type ShotType } from "./shooting.ts";
import { type SportConfig } from "./sportConfig.ts";
import { type TacticConstraints } from "./tacticConstraints.ts";
import { type TeamTactics } from "./tactics.ts";
import { type TrajectoryMode } from "./trajectory.ts";
import { type CoachingCommand } from "./coaching.ts";
import type { InjuryReport, MatchOptions, MatchResult, SimPlayer, TeamSide, TeamStats, TrajectoryFrame } from "./types.ts";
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
export declare const ENGINE_VERSION = "1.27.0";
/**
 * Constantes de calibrage statistique (regroupees volontairement ici).
 * Elles ont ete ajustees pour que les distributions produites tombent dans la
 * tolerance de `references/league-references.json` (voir tools/calibrate.mjs).
 */
export declare const TUNING: {
    possessionShotAt: {
        mean: number;
        sigma: number;
        min: number;
        max: number;
    };
    /** Pente de la preference temporelle : plus elle est forte, plus la
     *  possession est longue (le tir doit etre vraiment bon pour partir tot). */
    shotTimePreferenceSlope: number;
    secondChanceShotAt: {
        mean: number;
        sigma: number;
        min: number;
        max: number;
    };
    /**
     * Melange de couvertures sur ecran (moteur 1.12.0). CHOIX de conception, pas une
     * mesure : le moteur ne jouait que drop (6 520 possessions observees, switch et
     * ice a zero). La mesure qui compte est le volume reel produit et le
     * points/possession concede PAR couverture, lus par `tools/defensive-profile.mjs`.
     */
    coveragePriors: {
        drop: number;
        switch: number;
        ice: number;
    };
    zonePriors: {
        threePointer: number;
        atRim: number;
        lowPost: number;
        midRange: number;
    };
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
            threePointer: number;
            atRim: number;
            lowPost: number;
            midRange: number;
        };
        /** Log-facteur par 40 points d'ecart de moyenne d'attribut a 60. */
        fitGain: number;
        /** Plafond du total des facteurs : au-dela, une equipe est previsible. */
        totalClip: number;
        /** Dernieres 2 minutes reglees par le score. */
        lateClockSeconds: number;
        /** Tilt de style par equipe, stable tout au long du match. */
        identityGain: number;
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
                threePointer: number;
                atRim: number;
                lowPost: number;
                midRange: number;
            };
            coverage: {
                drop: number;
                switch: number;
                ice: number;
            };
            transition: number;
            set: number;
            extended: number;
        };
    };
    turnoverPerDecision: number;
    turnoverMix: {
        badPass: number;
        lostBall: number;
        travel: number;
        offFoul: number;
    };
    nonShootingFoulPerDecision: number;
    reboundDelayTicks: number;
    /**
     * Chute du ballon apres un panier marque (ticks, horloge arretee) : il
     * franchit l'arceau visuellement avant la remise en jeu adverse, au lieu
     * de teleporter chez l'engageur des l'arrivee du vol.
     */
    madeDropTicks: number;
    /**
     * Passes par possession avant que le masque ne ferme l'option (mesure : la
     * version cappee a 2 donnait un mur artificiel — 988/1128 possessions a
     * EXACTEMENT 2 passes, zero au-dela, 1,81 passe/possession contre ~2,4 en
     * NBA avec une longue queue). 5 laisse respirer la circulation de balle
     * tout en gardant le plan de rythme (plannedShotAt) comme garde-fou.
     */
    maxPassesPerPossession: number;
    /**
     * Part des possessions qui planifient un ecran sur ballon (PnR). Tire au
     * plan de possession (canal "poss", deterministe par match) : le mouvement
     * reste deterministe, seule l'existence du plan est aleatoire. Cible
     * ~25-30 % : ordre de grandeur des possessions NBA finissant en action
     * pick-and-roll (Synergy).
     */
    ballScreenRate: number;
    /**
     * Delai (ticks, 60/s) pendant lequel le RECEVEUR d'une passe ne peut pas
     * repasser : il sonde, son defenseur le ferme, puis il decide. Sans lui, la
     * balle ping-pongs entre les spots (4,3 passes/possession mesurees, mur au
     * cap) — catch-and-pass a chaque reception, aucun systeme lisible.
     * 132 ticks = 2,2 s : cadence d'un vrai swing (recale : a 1,5 s le cap mordait encore).
     */
    passCooldownTicks: number;
    offensiveReboundBase: number;
    /**
     * Sens avec lequel la force relative des deux cinq sur le parquet deplace le
     * partage offensif/defensif du rebond. 0.35 fait passer la part offensive de
     * 0,229 a 0,253 pour un equipage a 90 contre un a 60 — ordre de grandeur de
     * l'etalement reel des OR% d'equipe (~0,18 a ~0,27). Mesure avec
     * `tools/sensitivity.mjs`, pas au juger.
     */
    reboundSkillLever: number;
    /** Bornes de raison : aucun equipage ne domine au point de vider la raquette. */
    reboundSkillFloor: number;
    reboundSkillCeil: number;
    /**
     * Part des rebonds non credites a un joueur (rebond d'equipe, balle morte) :
     * cale les rebonds individuels sur les references de ligue.
     */
    deadBallReboundRate: number;
    /**
     * Probabilite qu'une perte de balle soit creditee a un intercepteur. Monte
     * avec le mouvement defensife reel (talonnage des coupes, aide cote faible) :
     * les defenseurs sont plus souvent en deplacement au moment de la faute de
     * main, donc personne n'est a portee de balle (`pickStealer`) et la balle
     * morte echappe au credit. A re-mesurer avec toute evolution de
     * `policy/movement.ts`.
     */
    stealCreditRate: number;
    /** Portee (m) d'une interception : au-dela, aucun defenseur ne peut etre credite. */
    stealRadius: number;
    /**
     * Part de `stealing` dans le choix de l'intercepteur, le reste allant a la
     * proximite. 1.25.0 : 0,85 -> 0,90 (le specialist doit rester au-dessus de
     * 1,5x ses coequipiers apres le nouveau mouvement defensif).
     */
    stealSkillLever: number;
    /**
     * Portee de lecture par point de `stealing` : un voleur d'elite intercepte
     * des couloirs PLUS LARGES (grandes mains, anticipation), un mollasson ne
     * couvre que son corps. 0,8 => portee x1,36 a 95, x0,84 a 25. Recale apres
     * l'ouverture du jeu de passe : a portee fixe, la proximate dominait
     * systematiquement et le test d'atution (elite >= 1,5x par minute) ne
     * passait plus — le credit revenait au plus proche, pas au plus adroit.
     */
    stealReachSkill: number;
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
    passFailBase: number;
    passFailSkill: number;
    passPressureCost: number;
    assistRate: number;
    madeBasketStoppageSeconds: number;
    decisionIntervalTicks: number;
    moveRefreshTicks: number;
    /**
     * Fatigue, en points de stamina par seconde. `staminaNow` se vidait depuis la
     * version 1.0 sans jamais etre lu nulle part, et sans recuperation : les deux
     * a la fois. Depuis 1.6.0, le solde restant borne l'acceleration
     * (`physics.fatigueMultiplier`), et le banc rend de la stamina. Regles : le
     * drain est inverse de `endu`, la recovery ne l'est PAS (un joueur peu adroit
     * a l'effort ne doit pas recuperer plus vite qu'un joueur enduranti).
     */
    staminaDrainBase: number;
    staminaDrainEndu: number;
    staminaRecoveryBase: number;
    staminaRecoveryEndu: number;
    injuryPerPlayerMinute: number;
    substitutionWindowSeconds: number;
    contestDistance: number;
    fastBreakSeconds: number;
};
/**
 * Part de rebond offensif selon la force de rebond moyenne (`attrs.rebounding`)
 * des deux cinq sur le parquet. A egalite, on retrouve exactement
 * `TUNING.offensiveReboundBase`, qui est l'ancre moyenne ligue deja calibree.
 */
export declare const reboundOffensiveRate: (offenseRebounding: number, defenseRebounding: number) => number;
/**
 * Probabilite qu'une passe soit manquee. `passing` 0..100, `pressure` 0..1
 * (proximite du defenseur a l'emission), `dist` en metres. Le talent multiplie le
 * taux d'echec de base au lieu de deplacer des points absolus : compose sur ~210
 * passes par match, un terme additif meme petit devient un etalement de plusieurs
 * facteurs (voir le commentaire de `TUNING.passFailBase`).
 */
export declare const passFailProbability: (passing: number, pressure: number, dist: number) => number;
type StealCandidate = {
    x: number;
    y: number;
    attrs: {
        stealing: number;
    };
};
export declare const pickStealer: <T extends StealCandidate>(defenders: T[], x: number, y: number, rng: Rng) => T | null;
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
    contact?: {
        x: number;
        y: number;
        kind: "rim" | "backboard";
    };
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
export declare const missContactPoint: (hoop: {
    x: number;
    y: number;
}, shooter: {
    x: number;
    y: number;
}, cfg: SportConfig, rng: Rng) => {
    x: number;
    y: number;
    kind: "rim" | "backboard";
};
export declare const shotActionNameOf: (shotType: ShotType) => string;
export declare const overallRating: (p: SimPlayer) => number;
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
export declare class MatchSimulation {
    opts: MatchOptions;
    cfg: SportConfig;
    rng: Rng;
    log: EventLog;
    policy: MatchPolicy;
    /** Politiques par camp ; null = la politique principale `policy` decide. */
    private policyHome;
    private policyAway;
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
    possStartedTick: number;
    possElapsed: number;
    plannedShotAt: number;
    plannedZone: ShotType;
    handlerPid: number | null;
    lastPasserId: number | null;
    secondChance: boolean;
    fastBreak: boolean;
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
        Record<CoverageKind, number>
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
    reboundAnim: {
        pid: number;
        startTick: number;
        endTick: number;
    } | null;
    moveIntents: Record<number, MoveIntent>;
    lastDecisionTick: number;
    lastMoveTick: number;
    lastSubTick: number;
    decisions: number;
    policyFallbacks: number;
    subWindowCounter: number;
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
    tacticConstraints: TacticConstraints | null;
    /** Tactiques d'equipe par camp (moteur 1.18.0), toujours resolues. */
    private teamTactics;
    /** Temps-morts restants par camp (coaching en direct, 1.24.0). */
    timeoutsLeft: [number, number];
    /** Commandes de coaching en attente, triees par tick puis ordre d'arrivee. */
    private coachingQueue;
    private coachingOrder;
    constructor(opts: MatchOptions);
    /** Blessures en cours de match (hazard par joueur et par minute). */
    private maybeInjure;
    private commitShotClockViolation;
    /** Agregation des statistiques d'equipe a partir des statistiques joueurs. */
    private aggregateTeamStats;
    private buildRoster;
    /** Objectif de minutes par joueur (somme = 5 x duree du match). */
    private rotationTargets;
    run(): MatchResult;
    /** Avance de `n` ticks (utilise par le rendu temps reel). */
    advanceTicks(n: number): void;
    /**
     * Avance jusqu'a la prochaine fin de periode (ou la fin du match) : c'est
     * la pause naturelle du direct (quart-temps / prolongations).
     */
    runToPeriodEnd(): "period" | "final";
    /**
     * Resultat partiel a l'instant courant (box score et stats cumulees). Le
     * `simHash` n'est une identite de rejeu qu'une fois le match termine.
     */
    resultSoFar(): MatchResult;
    /**
     * Ajoute une commande de coaching en attente. Les commandes sont appliquees
     * a leur tick (bornes par l'ordre d'arrivee), avant le tick suivant ; une
     * commande dont le tick est deja atteint s'applique au prochain tick.
     */
    addCoachingCommand(command: CoachingCommand): void;
    /**
     * Remplace la file de coaching par une timeline complete (rejeu/resync d'un
     * rendu depuis un snapshot). Les commandes anterieures au tick courant sont
     * deja appliquees dans l'etat restaure ; seules les suivantes sont requeuees.
     */
    setCoachingQueue(commands: CoachingCommand[]): void;
    /** Applique les commandes de coaching dues (tick atteint, etat sur pour un temps-mort). */
    private processCoaching;
    private canApplyTimeout;
    private applyTimeoutCommand;
    /** Change les tactiques d'un camp en cours de match (effet immediat). */
    setTeamTactics(team: TeamSide, tactics: TeamTactics): void;
    private rebuildTacticConstraints;
    /**
     * Etat complet et serialisable a l'instant courant. `MatchSimulation.restore`
     * reconstruit une simulation qui reprend exactement au tick courant (meme
     * RNG, memes joueurs/fatigue, memes memoires, memes tactiques).
     */
    snapshot(): MatchSnapshot;
    static restore(opts: MatchOptions, snapshot: MatchSnapshot): MatchSimulation;
    startGame(): void;
    /** Position de banc deterministe (sur la touche, etalee autour du milieu). */
    private benchSpot;
    private seatOnBench;
    /** Un entrant vient du banc, pas de son ancienne position perimee. */
    private enterFromBench;
    /** Apres sortie du porteur (faute elim., blessure), le ballon reste sur le
     * terrain : on designe le coequipier le plus proche plutot que l'entrant
     * encore au banc. */
    private reassignHandlerAfterRemoval;
    private placeForTip;
    private advanceTick;
    private policyPlayers;
    private attackHoopNow;
    /** Politique qui decide pour un camp (0 = domicile). Defaut : `this.policy`. */
    private policyFor;
    private ownHoopNow;
    /** Appariement defense : tri par taille puis par pid (deterministe). */
    private matchupCache;
    private currentMatchups;
    private currentSpots;
    /**
     * Plan de possession : cible du porteur selon la zone visee, emplacements de
     * spacing, appariements defensifs. Recalcule a chaque nouvelle possession.
     */
    private buildPossessionPlan;
    /** Point de tir vise par zone (spec section 6). */
    private zoneTarget;
    private refreshMovement;
    private integratePlayers;
    /** Contexte de contre-attaque : purement geometrique, sans RNG. */
    private transitionContext;
    private buildView;
    private computeActionMask;
    private maybeDecide;
    /** Nombre d'erreurs d'inference rapportees par une politique (0 si aucune). */
    private countInferenceErrors;
    private policyStartMs;
    private policyEndMs;
    /** Horloge injectable : en simulation, elle est neutralisee (determinisme). */
    nowMs(): number;
    clockSource: (() => number) | null;
    private registerFallback;
    private shotTypeFromDistance;
    private findPlayer;
    private contestLevel;
    startPossession(team: TeamSide, reason: string, shotClockReset?: number): void;
    private plannedShotAtRange;
    /** Fin de match : dernier(s) periode(s) et deux dernieres minutes reglementaires. */
    private isClutchTime;
    /** La regle de plan de match matche-t-elle l'etat courant pour ce camp ? */
    private ruleMatches;
    /** Systeme actif d'un camp : plans de match, puis surcharge clutch. */
    private activeSetFor;
    /** Tempo effectif (plan de match), neutre = reglage d'equipe. */
    private tempoFor;
    /** Priorites de couverture effectives (plan de match, puis clutch). */
    private coverageFor;
    private pickHandler;
    /**
     * Plan de possession : engageur, instant de tir vise, zone, ecran sur ballon.
     *
     * L'ordre des tirages est celui de l'ancien code en double (un par bloc) :
     * meme canal RNG, meme suite de consommation, pour qu'un match avant/apres
     * reste comparable et que la recalibration ne lise que le changement de loi.
     */
    private planPossession;
    /**
     * Solde la possession qui s'acheve dans la memoire du camp sortant.
     *
     * Une possession = jusqu'a ce que le ballon change de camp ; un rebond
     * offensif relance un plan mais solde le precedent avec les points deja marques,
     * ce qui est le signal voulu (une attaque qui obtient un 2e chance gagne).
     */
    private flushPossession;
    /**
     * Pourquoi cette zone, maintenant : talent du cinq en place, ce que la zone a
     * rapporte a cette equipe ce soir, score en fin de match, identite stable.
     *
     * Chaque terme est un LOG-facteur centre sur 0 et le total est plafonne : un
     * cinq moyen sans historique retombe sur les priors de ligue, et aucune
     * reussite passagere ne transforme l'equipe en automate previsible.
     */
    private zoneLogFactors;
    private executeShot;
    private registerMakeFieldGoal;
    private registerMiss;
    private nearestDefender;
    /** Defenseurs sur le parquet face a `near`, credit d'interception a la cle. */
    private pickInterceptor;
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
    private pickLaneInterceptor;
    /** Force de rebond moyenne du cinq en jeu (0..100, 50 si rien sur le parquet). */
    private unitRebounding;
    /** Points de stamina perdus par seconde de jeu. */
    private staminaDrain;
    /** Points de stamina repris par seconde sur le banc. */
    private staminaRecovery;
    private pickAssist;
    private executePass;
    private commitTurnover;
    private commitNonShootingFoul;
    private commitFoul;
    private foulOut;
    private setupFreeThrows;
    private updateFreeThrows;
    /**
     * Ballon d'un lancer franc : dans la main du tireur, puis arc balistique
     * jusqu'au cerceau qui arrive au tick du lancer (`ft.nextTick`). Entre deux
     * tentatives, le ballon revient du cerceau vers la main du tireur.
     * Purement visuel : les decisions et le resultat restent tires a `nextTick`.
     */
    private updateFreeThrowBall;
    private updateBall;
    /**
     * Chute filet apres un panier marque : le ballon continue sa physique depuis
     * l'arceau (il franchit le cercle et rebondit sous le panier) pendant que
     * l'horloge est arretee ; la remise en jeu adverse n'intervient qu'a la fin.
     * Sans elle, le ballon disparaissait au plan de l'arceau pour reapparaitre
     * chez l'engageur : le spectateur ne voyait jamais le panier rentrer.
     */
    private startMadeDrop;
    private resolveShot;
    private startRebound;
    private startLooseBall;
    private updateRebound;
    private bestRebounder;
    private changePossession;
    private applyPoints;
    private endPeriod;
    private finish;
    private maybeSubstitute;
    private rotateTeam;
    private substitute;
    private finalize;
    private extras;
    currentFrame(): TrajectoryFrame;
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
    };
}
export declare const simulateMatch: (opts: MatchOptions) => MatchResult;
export {};
