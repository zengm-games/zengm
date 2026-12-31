import { getWinProbabilityBasketball } from "../../common/GameSim.basketball/winProbability.ts";
import { getSeconds } from "../../common/formatClock.ts";
import { helpers } from "../../common/helpers.ts";
import {
	isSportStateBasketball,
	type LiveGameSportState,
} from "./LiveGamePlayback.ts";
import {
	getGameLengthScale,
	getGamePrediction,
	getWinProbability,
} from "../../common/gamePrediction.ts";

// Approximate points per team in a default length game, to turn Elam points left into a fraction of a game
const ELAM_POINTS_PER_GAME = 100;

// Seconds left in regulation, or in the current overtime period
const getSecondsLeft = ({
	boxScore,
	quarterLength,
}: {
	boxScore: any;
	quarterLength: number;
}) => {
	const { numPeriods, teams } = boxScore;
	const period = teams[0].ptsQtrs.length;
	const clockSeconds = getSeconds(boxScore.time);
	return period > numPeriods
		? clockSeconds
		: (numPeriods - Math.max(period, 1)) * quarterLength * 60 + clockSeconds;
};

const getFrac = ({
	boxScore,
	expectedGamePoints,
	quarterLength,
}: {
	boxScore: any;
	expectedGamePoints: number;
	quarterLength: number;
}) => {
	const { numPeriods, teams } = boxScore;

	if (boxScore.elamTarget !== undefined) {
		const pointsLeft =
			boxScore.elamTarget - Math.max(teams[0].pts, teams[1].pts);
		return Math.max(pointsLeft, 1) / expectedGamePoints;
	}

	const regulationSeconds = numPeriods * quarterLength * 60;
	if (regulationSeconds === 0) {
		return 0;
	}

	return helpers.bound(
		getSecondsLeft({ boxScore, quarterLength }) / regulationSeconds,
		0,
		1,
	);
};

// Probability that teams[0] wins. This never reads boxScore.won, boxScore.lost, or forceWin, because those know how the game ends.
export const getLiveWinp = ({
	boxScore,
	homeCourtAdvantage,
	quarterLength,
	sportState,
}: {
	boxScore: any;
	homeCourtAdvantage: number;
	quarterLength: number;
	sportState: LiveGameSportState | undefined;
}) => {
	const { numPeriods, teams } = boxScore;

	if (boxScore.gameOver) {
		const [t0, t1] = teams;
		const diff = t0.pts - t1.pts || (t0.sPts ?? 0) - (t1.sPts ?? 0);
		return {
			prob: diff === 0 ? 0.5 : diff > 0 ? 1 : 0,
			resolved: true,
			tied: diff === 0,
		};
	}

	if (teams[0].ovr === undefined || teams[1].ovr === undefined) {
		return;
	}

	if (boxScore.shootout) {
		const lead = (teams[0].sPts ?? 0) - (teams[1].sPts ?? 0);
		return { prob: helpers.bound(0.5 + 0.1 * lead, 0.05, 0.95) };
	}

	const allStarGame = teams[0].tid === -1;
	const prediction = getGamePrediction({
		homeCourtAdvantage,
		neutral: !!boxScore.neutralSite || allStarGame,
		numPeriods,
		ovrs: [teams[0].ovr, teams[1].ovr],
		quarterLength,
	});

	if (boxScore.elamTarget === undefined) {
		if (teams[0].ptsQtrs.length === 0) {
			return { prob: getWinProbability(prediction) };
		}

		const state = isSportStateBasketball(sportState) ? sportState : undefined;

		return {
			prob: getWinProbabilityBasketball({
				awaitingRebound: state?.awaitingRebound,
				ftRemaining: state?.ftRemaining,
				margin: teams[0].pts - teams[1].pts,
				o: state?.o,
				regulationSeconds: numPeriods * quarterLength * 60,
				secondsLeft: getSecondsLeft({ boxScore, quarterLength }),
				sigma: prediction.sigma,
				spread: prediction.spread,
			}),
		};
	}

	const expectedGamePoints =
		ELAM_POINTS_PER_GAME * getGameLengthScale({ numPeriods, quarterLength });

	return {
		prob: getWinProbability({
			...prediction,
			frac: getFrac({
				boxScore,
				expectedGamePoints,
				quarterLength,
			}),
			margin: teams[0].pts - teams[1].pts,
		}),
	};
};
