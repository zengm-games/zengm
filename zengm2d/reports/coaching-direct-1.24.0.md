# Coaching en direct V2 — moteur 1.24.0 (2026-12-30)

Périmètre : le direct SimCast n'est plus une lecture d'un match entièrement
pré-simulé et déjà enregistré. Le worker garde une simulation autoritative
(`MatchSimulation`), la fait avancer par quart-temps et n'écrit le résultat
officiel qu'au coup de sifflet final. Entre-temps, le coach peut demander un
temps-mort ou changer ses tactiques ; chaque commande est une entrée
déterministe du moteur (tick + commande sur la timeline), le segment courant est
re-simulé depuis le snapshot de début de période, et l'UI reçoit le nouveau
delta de play-by-play.

## 1. Moteur zengm2d 1.24.0

- `engine/src/coaching.ts` : type `CoachingCommand` (`timeout` | `tactics`,
  portant un `tick`), `DEFAULT_TIMEOUTS_PER_TEAM = 2`,
  `TIMEOUT_STAMINA_RECOVERY = 8`.
- `MatchSimulation` :
  - `timeoutsLeft[2]`, file de commandes ordonnée par `(tick, ordre d'arrivée)` ;
    `advanceTick` applique les commandes dues avant le tick suivant.
  - temps-mort : consomme un temps-mort, rend 8 points de stamina aux joueurs
    sur le terrain, journalise un événement `TIMEOUT` (`team` = équipe en
    possession qui garde la remise en jeu, `data.calledBy` = équipe qui l'a
    demandé, `data.numLeft`), éteint contre-attaque / seconde chance et repart
    par `startPossession(possession, "timeout")`. Si le ballon est en vol
    (tir/passe/rebond), la commande attend le prochain état sûr (balle tenue).
  - tactiques en direct : `setTeamTactics(team, tactics)` remplace les
    tactiques résolues et recompose les contraintes J8 ; le cache
    d'appariement de la possession en cours n'est pas invalidé (sinon la
    reconstruction du plan consommait le RNG courant et changeait le match).
  - `runToPeriodEnd()` : avance jusqu'à la prochaine fin de période (ou `final`).
  - `snapshot()` / `MatchSimulation.restore(opts, snapshot)` : snapshot
    sérialisable (round-trip JSON) de tout l'état mutable — RNG (`s0..s3`,
    `calls`), joueurs (stamina, minutes, fautes, positions…), mémoires de
    possession et profils défensifs (`toSnapshot`/`fromSnapshot`), tactiques
    résolues, contraintes J8, journal d'événements, file de commandes,
    `timeoutsLeft`, extras, cache d'appariement. `snapshot.engineVersion` est
    contrôlé (`UnreplayableMatchError` si différent).
  - `resultSoFar()` : résultat partiel (box score, événements) sans consommer
    l'état.
- Rejeu : `Zengm2dReplayDescriptor.coaching?: CoachingCommand[]` (option
  `MatchOptions.coaching`) est transmis par le pont, `engineOptionsFromReplay`
  et `simulateFromReplay`. Passer les commandes dans les options ou les ajouter
  en cours de route via `addCoachingCommand` produit le même `simHash` (testé).
- Neutralité : une commande de tactiques neutres (`{}`) laisse le `simHash`
  identique à un match sans commande ; les calibrations 200 matchs 1.24.0 ont
  des `rows` strictement identiques à celles de 1.23.0 aux deux politiques.

## 2. Worker ZenGM

- `src/worker/core/game/liveSession.ts` (session par `gid`, en mémoire worker) :
  - `liveStart(gid)` : charge les équipes (`loadTeams`), prépare le match via
    `prepareZengm2dMatch`, simule le 1er quart-temps (`runToPeriodEnd`), traduit
    le play-by-play par segments (`PlayByPlayTranslator` incrémental) et construit
    la box score initiale (records d'avant-match) via une conversion silencieuse
    (`gameSimToBoxScore`) + `boxScoreToLiveSim`. **Aucune écriture officielle**
    n'est faite à ce moment (`writeGameStats`/`writeTeamStats`/`writePlayerStats`
    plus tard).
  - Snapshot de base par période conservé (`baseSnapshot`, `baseEventIndex`,
    état du traducteur, préfixe de plays). `liveCallTimeout(gid, team, tick,
consumedPlays)` et `liveApplyTactics(...)` ajoutent la commande, restaurent
    le snapshot de début de période, rejouent les commandes du segment et
    re-simulent jusqu'à la fin de période ; le delta `cumulativePlays.slice(
consumedPlays)` est renvoyé à l'UI (le préfixe déjà consommé est intact).
  - `liveNextSegment(...)` : applique les tactiques de pause de quart-temps au
    boundary, capture le nouveau snapshot de base et simule la période suivante.
  - `commitLiveGame` (au premier `sim.finished`) : même effectif que
    `cbSaveResults` pour un match unique — `writePlayerStats([results])`,
    `writeTeamStats`, `writeGameStats`, suppression du match du calendrier,
    `updatePlayoffSeries([results])` ou `updateClinchedPlayoffs`,
    notifications de blessures, `mergeGames`/`recomputeLocalUITeamOvrs`,
    `advStats`, `newSchedulePlayoffsDay`, flush, libération du verrou
    `gameSim`, sinon passage de phase (`newPhase(..., true)`) et
    `updatePlayMenu`. `confetti` est calculé au coup de sifflet final.
  - `liveAbort(gid)` : libère la session et le verrou sans rien écrire ; le
    match reste au calendrier. `liveFinishForSave(gid)` (sauvegarde « plus
    tard ») : simule les périodes restantes avec la timeline courante, écrit le
    résultat officiel et renvoie le play-by-play complet + descripteur final.
- `src/worker/api/actions.ts` : `liveGame` choisit la session V2 quand
  `liveCoachingEligible(gid)` (moteur 2D actif, match programmé, hors Elam /
  All-Star / god mode) ; sinon le direct historique pré-simulé est conservé.
  Nouvelles actions : `liveNext`, `liveTimeout`, `liveTactics`, `liveAbandon`,
  `liveFinishSave`. Erreurs de démarrage remontées par notification.
- `src/worker/core/game/zengm2dPlayByPlay.basketball.ts` : traducteur
  incrémental `PlayByPlayTranslator` (état sérialisable ; `snapshot` /
  `fromSnapshot`) ; la réconciliation de box score est émise à chaque fin de
  segment et l'état `lastTick` est recalé pour ne pas recompter les minutes ;
  événement `TIMEOUT` traduit en play `timeout` (texte « Timeout (n remaining) »).
- `processInputs`/`views/liveGame.ts` : transport du payload initial V2
  (`liveV2`) sans lecture du match en base.

## 3. UI SimCast

- `LiveGame/index.tsx` :
  - état V2 (`v2Ref`, `v2Panel`, `v2Busy`, `receivedPlaysRef` /
    `consumedPlaysRef`), application des deltas `LiveDeltaPayload` (remplacement
    de la file de plays à partir du point consommé, mise à jour des timeouts
    affichés).
  - fin de période : quand la file est vide et `info.status !== "finished"`,
    la lecture se met en pause et ouvre le panneau de coaching « Fin du 1er
    quart-temps » ; « Coup d'envoi suivant » appelle `liveNext`.
  - bouton **Temps-mort (n)** dans la barre SimCast : met en pause, envoie
    `liveTimeout` au tick courant, ouvre le panneau de coaching ; « Reprendre
    le jeu » envoie `liveTactics` si des curseurs ont changé puis relance la
    lecture.
  - fin de match : vainqueur/`won`/`lost` recalculés sur la box score courante
    avant la mise à jour des bilans, `confetti` venu de l'info de session,
    `overtimes` déduit de la dernière période ; « Fin de période » remplace
    « Simuler la fin » en V2 et s'arrête au prochain coaching.
  - quitter : dialogue V2 « Sauvegarder pour plus tard » (termine le match et
    stocke le rejeu complet) ou « Abandonner le match » (libère la session, le
    match reste au calendrier) ; plus de sauvegarde de lecture partielle.
- `CoachingPanel.tsx` + CSS `.live-coaching-*` : panneau modal sombre
  (système actif, tempo, pick and roll, circulation, transition, profil de tir
  ×4, couverture drop/switch/ice, pression, profondeur de l'aide), temps-morts
  restants, Réinitialiser / Reprendre.
- `Match2D.basketball.tsx` : reçoit `coaching` (timeline) et la pose sur sa
  simulation locale via `addCoachingCommand`. Le rendu autorise une avance
  (lead 6–15 s) sur le play-by-play : si une commande arrive avec un tick déjà
  dépassé par le moteur local, le composant reconstruit sa simulation depuis le
  début avec la timeline complète (`resyncKey`, déterministe) pour rester
  aligné sur le match officiel.

## 4. Validation (protocole de calibration)

- Déterminisme : aucun `Math.random`/horloge ajouté ; 183/183 tests moteur
  (`node --test`), dont `tests/coaching.test.ts` 10/10 : snapshot/restore au tick
  courant (cuts 0/137/500/1234/2400) → même `simHash` ; pauses de période ;
  temps-mort (événement, compteur, limite, report balle en vol, changement de
  hash) ; tactiques neutres = hash identique ; commandes options = ajout
  dynamique ; snapshot avec commandes en attente.
- Rendu → simulation : la timeline de coaching est une entrée du moteur
  (`MatchOptions.coaching` / descripteur) ; le rendu ne fait que la rejouer ;
  la resynchronisation locale repart de la graine (état rendu purement
  descendant).
- Vitest ciblé : 22/22 (`zengm2dPlayByPlay` 4 dont nouveau test segments +
  temps-mort + tactiques + rejeu descripteur, `zengm2dBridge` 10,
  `zengm2dBridge.tactics` 2, `Match2D` 6). Vitest complet : 413 passés,
  12 ignorés, 2 échecs hors périmètre V2 — `nbaTeams.test.ts` (attente obsolète
  sur un nom fictif de la même ville, le repli « ville unique » de
  `nbaTeams.ts` modifié en parallèle le résout désormais) et un timeout de 5 s
  sur « le pont produit un GameResults complet et coherent » sous charge CPU
  (passe isolément : 10/10 ciblé).
- Calibration 200 matchs :
  - `reports/baseline-1.24.0-calibration-heuristic.json` : `failures: 0` (0/17
    hors ±10 %), `rows` strictement égaux à 1.23.0.
  - `reports/baseline-1.24.0-calibration-neural.json` : `failures: 0` (0/17),
    `rows` strictement égaux à 1.23.0.
- Porte cinématique : `reports/baseline-1.24.0-kinematique-gate.txt` —
  **15/15 clauses OK** (`compare`, `moteur` JSON associés).
- `tsc --build` (lint-ts) OK ; eslint ciblé sur les fichiers touchés OK ;
  oxfmt OK sur les fichiers neufs.
- Recette navigateur (Playwright headless, build `2026.12.30.1142`, ligue réelle
  sauvegardée, `zengm2d = authoritative`, politique heuristique) :
  Watch game Miami–Utah → fin Q1 → panneau « Fin du 1er quart-temps » →
  temps-mort en Q2 + tempo 50→80 → bouton `Temps-mort (2)` → `(1)` → fins Q2/Q3
  → fin de match. Résultat : **MIA 123 – UTA 135** identique dans la box score
  UI, la barre 2D/BroadcastBar et le match `gid 29` persisté en base
  (`schedule` 1202→1201, `games` 30→31), 0 erreur console.
- Deux bugs corrigés pendant la recette : (a) `writePlayerStats` et
  `updatePlayoffSeries` attendent un tableau de `GameResults` (pas un
  `GameResults` seul) ; (b) sans resynchronisation, le rendu 2D local (avance
  autorisée sur le play-by-play) appliquait les commandes après leur tick et
  affichait 127–136 au lieu de 123–135.

## 5. Limites connues

- L'IA adverse n'appelle pas de temps-mort (le moteur accepte une commande pour
  les deux camps, mais seul le camp du joueur a le bouton).
- Un temps-mort demandé pendant un tir/passe/rebond s'applique au prochain état
  sûr (balle tenue) ; il n'interrompt pas une action en vol.
- La sauvegarde « pour plus tard » termine le match avec la timeline de
  coaching courante et stocke un rejeu complet (reprise en lecture, sans
  nouveau coaching en direct) ; abandonner laisse le match au calendrier.
- Les snapshots de session vivent en mémoire worker : un rechargement de la
  page en plein direct abandonne la session (le match reste au calendrier).
