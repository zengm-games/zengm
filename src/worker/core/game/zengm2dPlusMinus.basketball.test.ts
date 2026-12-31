/**
 * Couverture large de l'equivalence +/- : le moteur et la VRAIE fonction UI
 * (`processLiveGameEvents.basketball`) doivent donner le meme plus/minus pour
 * chaque joueur, sur 40 matchs.
 *
 * Affirmation de correction : depuis que le moteur journalise le MAKE au tick du
 * credit (et non plus au release), le +/- de l'UI egale celui du moteur sur les 40
 * matchs. Avant cette correction, 48 joueurs sur 11 matchs divergeaient de ±2 ou
 * ±3, et le test monodisque du fichier voisin etait vert par tirage (il ne jouait
 * qu'un match sur les 11 fautifs).
 *
 * Fichier separe volontairement : la comparaison depend de l'etat porte par
 * `g` et par les modules du worker, et melangee aux autres tests du fichier
 * d'equivalence elle ne mesurait plus la meme chose (echouait quand les tests
 * precedents tournaient, passait seule).
 */
import { assert, test } from "vitest";
import { COMPOSITE_WEIGHTS } from "../../../common/constants.ts";
import { resetG } from "../../../test/helpers.ts";
import { processLiveGameEvents } from "../../../ui/util/processLiveGameEvents.ts";
import { player, team } from "../index.ts";
import {
	simulateFromReplay,
	zengm2dResult,
	type Zengm2dReplayDescriptor,
} from "./zengm2dBridge.basketball.ts";
import { buildPlayByPlay } from "./zengm2dPlayByPlay.basketball.ts";

const makePlayer = (pid: number, strength: number) => {
	const stat: Record<string, number> = {};
	for (const key of player.stats.raw) {
		if (key !== "minAvailable") {
			stat[key] = 0;
		}
	}
	const compositeRating: Record<string, number> = {};
	for (const key of Object.keys(COMPOSITE_WEIGHTS)) {
		compositeRating[key] = 0.5 + strength;
	}
	return {
		id: pid,
		name: `Player ${pid}`,
		pos: "PG",
		jerseyNumber: pid,
		heightInMeters: 2,
		injured: false,
		newInjury: false,
		injury: { gamesRemaining: 0, playingThrough: false },
		skills: [],
		compositeRating,
		stat,
	};
};

const makeTeam = (tid: number, strength: number) => {
	const stat: Record<string, any> = {};
	for (const key of team.stats.raw) {
		if (!key.startsWith("opp")) {
			stat[key] = 0;
		}
	}
	stat.ba = 0;
	stat.ptsQtrs = [0];
	return {
		id: tid,
		abbrev: `T${tid}`,
		name: `Team ${tid}`,
		ovr: 50,
		won: 0,
		lost: 0,
		tied: undefined,
		otl: undefined,
		pace: 100,
		stat,
		player: Array.from({ length: 10 }, (_, i) =>
			makePlayer(tid * 100 + i, strength),
		),
	};
};

/** Box score initial tel que le worker l'envoie a l'UI (equipes inversées). */
const makeInitialBoxScore = (engine: ReturnType<typeof simulateFromReplay>) => {
	const teams = [...engine.boxScore.teams].reverse().map((t) => {
		const stat: Record<string, number> = {};
		for (const key of team.stats.raw) {
			if (!key.startsWith("opp")) {
				stat[key] = 0;
			}
		}
		stat.ba = 0;
		return {
			...t,
			...stat,
			ptsQtrs: [] as number[],
			players: t.players.map((p) => {
				const pStat: Record<string, number> = {};
				for (const key of player.stats.raw) {
					if (key !== "minAvailable") {
						pStat[key] = 0;
					}
				}
				return {
					...p,
					...pStat,
					pm: 0,
					inGame: false,
					injury: { type: "Healthy", gamesRemaining: 0 },
				};
			}),
		};
	});
	return {
		quarter: "",
		overtime: "",
		time: "12:00",
		teams,
	} as any;
};

const GAME_COUNT = 40;

/** Un match de bout en bout, puis rejoue tel que l'UI le traiterait. */
const oneGame = async (index: number) => {
	resetG();
	const homeStrength = (((index * 2) % 5) - 2) * 0.05;
	const awayStrength = (((index * 3 + 1) % 5) - 2) * 0.05;
	const results = (await zengm2dResult({
		gid: 900 + index,
		day: 5,
		teams: [makeTeam(0, homeStrength), makeTeam(1, awayStrength)],
		homeCourtFactor: 1,
		neutralSite: false,
	})) as any;
	const descriptor = results.zengm2d as Zengm2dReplayDescriptor;
	const engine = simulateFromReplay(descriptor);
	const plays = buildPlayByPlay(engine, descriptor.config);
	const boxScore = makeInitialBoxScore(engine) as any;
	let overtimes = 0;
	const quarters: string[] = [];
	// L'UI traite un evenement a la fois : reproduire ses mutations exactement.
	for (const play of plays) {
		const out = processLiveGameEvents({
			events: [play],
			boxScore,
			overtimes,
			quarters,
			sportState: undefined,
		});
		overtimes = out.overtimes;
	}
	return { engine, boxScore };
};

test(`+/- UI contre +/- moteur sur ${GAME_COUNT} matchs`, async () => {
	const divergents: string[] = [];
	for (let index = 0; index < GAME_COUNT; index++) {
		const { engine, boxScore } = await oneGame(index);
		for (const engineTeam of engine.boxScore.teams) {
			const uiTeam = boxScore.teams.find(
				(t: any) => t.tid === engineTeam.tid,
			) as any;
			for (const enginePlayer of engineTeam.players) {
				const uiPlayer = uiTeam.players.find(
					(p: any) => p.pid === enginePlayer.pid,
				) as any;
				// Le moteur appelle le champ `plusMinus`, la bridge le renomme `pm`.
				if (uiPlayer.pm !== enginePlayer.plusMinus) {
					divergents.push(
						`match ${index} pid ${enginePlayer.pid}: pm UI ${uiPlayer.pm} / moteur ${enginePlayer.plusMinus} | pts UI ${uiPlayer.pts} / moteur ${enginePlayer.pts}`,
					);
				}
			}
		}
	}
	const matchsDivergents = new Set(
		divergents.map((ligne) => Number(ligne.match(/match (\d+)/)?.[1])),
	).size;
	// Les pts de tous ces joueurs sont justes : seul le +/- diverge, donc c'est le
	// cinq retenu par la boucle `inGame` qui ne correspond pas au `onCourt` du
	// moteur au moment du panier.
	const ptsAussiFaux = divergents.filter((ligne) => {
		const m = ligne.match(/pts UI (\d+) \/ moteur (\d+)/);
		return m && m[1] !== m[2];
	});
	assert.equal(
		ptsAussiFaux.length,
		0,
		"si les pts divergent aussi, la cause change de nature",
	);
	console.log(
		`+/- divergents: ${divergents.length} joueurs sur ${matchsDivergents} matchs / ${GAME_COUNT}`,
	);
	assert.equal(
		divergents.length,
		0,
		`${matchsDivergents} matchs divergents sur ${GAME_COUNT} : ${divergents.slice(0, 3).join(" | ")}`,
	);
}, 180000);
