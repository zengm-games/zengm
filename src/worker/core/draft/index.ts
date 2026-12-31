import afterPicks from "./afterPicks.ts";
import deleteLotteryResultIfNoDraftYet from "./deleteLotteryResultIfNoDraftYet.ts";
import genOrder from "./genOrder.ts";
import genOrderFantasy from "./genOrderFantasy.ts";
import genPicks from "./genPicks.ts";
import genPlayers from "./genPlayers.ts";
import genPlayersWithoutSaving from "./genPlayersWithoutSaving.ts";
import getOrder from "./getOrder.ts";
import { getUserDraftStatus } from "./getUserDraftStatus.ts";
import { isDraftPhase } from "./isDraftPhase.ts";
import getRookieContractLength from "./getRookieContractLength.ts";
import getRookieSalaries from "./getRookieSalaries.ts";
import {
	getRookieSalary,
	getRookieSalaryByPickNumber,
} from "./getRookieSalary.ts";
import runPicks from "./runPicks.ts";
import { selectPlayer } from "./selectPlayer.ts";

export default {
	afterPicks,
	deleteLotteryResultIfNoDraftYet,
	genOrder,
	genOrderFantasy,
	genPicks,
	genPlayers,
	genPlayersWithoutSaving,
	getOrder,
	getRookieContractLength,
	getRookieSalaries,
	getRookieSalary,
	getRookieSalaryByPickNumber,
	getUserDraftStatus,
	isDraftPhase,
	runPicks,
	selectPlayer,
};
