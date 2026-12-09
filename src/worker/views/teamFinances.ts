import { getContractAmount } from "../../common/contracts.ts";
import { finances, team } from "../core/index.ts";
import { idb } from "../db/index.ts";
import { g, helpers } from "../util/index.ts";
import type { TeamSeason } from "../../common/types.ts";
import { defineView } from "../util/defineView.ts";
import { getPayrollSeason } from "../util/getPayrollSeason.ts";
import { getAutoTicketPriceByTid } from "../core/game/attendance.ts";
import addFirstNameShort from "../util/addFirstNameShort.ts";
import type { RouteParams } from "../../ui/router/types.ts";
import { validateOption, validateTeam } from "../util/processInputs.ts";
import { dropdownKeys } from "../../common/dropdownKeys.ts";

const processInputs = (params: RouteParams<"teamFinances">) => {
	const show = validateOption(params.show, dropdownKeys.shows, "10");
	const tid = validateTeam(params.team);
	return { show, tid };
};

export default defineView({
	id: "teamFinances",
	processInputs,
	load: async ({ inputs, updateEvents, prevInputs }) => {
		if (
			updateEvents.has("firstRun") ||
			updateEvents.has("gameSim") ||
			updateEvents.has("playerMovement") ||
			updateEvents.has("teamFinances") ||
			inputs.tid !== prevInputs?.tid ||
			inputs.show !== prevInputs?.show
		) {
			const contractsRaw = await team.getContracts(inputs.tid);
			let payroll = await team.getPayroll(contractsRaw);
			const luxuryTaxAmount = finances.getLuxuryTaxAmount(payroll) / 1000;
			const minPayrollAmount = finances.getMinPayrollAmount(payroll) / 1000;
			payroll /= 1000;

			let showInt;

			if (inputs.show === "all") {
				showInt = g.get("season") - g.get("startingSeason") + 1;
			} else {
				showInt = Number.parseInt(inputs.show);
			}

			// Same season as payroll, so seasons that are already paid are not shown
			const season = getPayrollSeason();

			// How many seasons into the future are contracts?
			let maxContractExp = -Infinity;
			for (const contract of contractsRaw) {
				if (contract.exp > maxContractExp) {
					maxContractExp = contract.exp;
				}
			}
			const numSeasons = Math.max(
				g.get("maxContractLength"),
				maxContractExp - season + 1,
			);

			// Convert contract objects into table rows
			const contractTotals = Array(numSeasons).fill(0);
			const contracts = addFirstNameShort(
				contractsRaw.map((contract) => {
					// undefined for seasons the contract doesn't cover, like the current season for a rookie drafted after the regular season
					const amounts: (number | undefined)[] = [];

					for (let i = season; i <= contract.exp; i++) {
						const amountRaw = getContractAmount(contract, i);
						if (amountRaw === undefined) {
							amounts.push(undefined);
							continue;
						}

						const amount = amountRaw / 1000;
						amounts.push(amount);
						if (contractTotals[i - season] !== undefined) {
							contractTotals[i - season] += amount;
						}
					}

					return {
						pid: contract.pid,
						firstName: contract.firstName,
						lastName: contract.lastName,
						skills: contract.skills,
						pos: contract.pos,
						injury: contract.injury,
						jerseyNumber: contract.jerseyNumber,
						watch: contract.watch,
						released: contract.released,
						amounts,
						capPct: (100 * contract.amount) / g.get("salaryCap"),
					};
				}),
			);

			const salariesSeasons = [];
			for (let i = 0; i < numSeasons; i++) {
				salariesSeasons.push(season + i);
			}

			const teamSeasons = (
				await idb.merged.teamSeasons.getAll({ tid: inputs.tid })
			)
				.reverse() // Most recent season first
				.map((teamSeason) => {
					// Add in luxuryTaxShare if it's missing
					return {
						...teamSeason,
						revenues: {
							...teamSeason.revenues,
							luxuryTaxShare: teamSeason.revenues.luxuryTaxShare ?? 0,
						},
					};
				});

			const formatRevenueExpenses = (teamSeason: TeamSeason) => {
				const output = {} as Record<
					| `expenses${Capitalize<keyof TeamSeason["expenses"]>}`
					| `revenues${Capitalize<keyof TeamSeason["revenues"]>}`,
					number
				>;
				for (const [key, value] of helpers.entries(teamSeason.revenues)) {
					const outputKey = `revenues${helpers.upperCaseFirstLetter(
						key,
					)}` as const;
					output[outputKey] = value;
				}
				for (const [key, value] of helpers.entries(teamSeason.expenses)) {
					const outputKey = `expenses${helpers.upperCaseFirstLetter(
						key,
					)}` as const;
					output[outputKey] = value;
				}
				return output;
			};

			const barData = teamSeasons.slice(0, showInt).map((teamSeason) => {
				const att = teamSeason.att / teamSeason.gpHome;

				const numPlayoffRounds = g.get(
					"numGamesPlayoffSeries",
					teamSeason.season,
				).length;

				const champ = teamSeason.playoffRoundsWon === numPlayoffRounds;

				const row = {
					season: teamSeason.season,
					champ,
					att,
					cash: teamSeason.cash / 1000, // convert to millions
					won: teamSeason.won,
					hype: teamSeason.hype,
					pop: teamSeason.pop,
					...formatRevenueExpenses(teamSeason),
				};

				return row;
			});

			// Pad with 0s
			while (barData.length > 0 && barData.length < showInt) {
				const row = helpers.deepCopy(barData.at(-1)!);
				row.season -= 1;
				for (const key of helpers.keys(row)) {
					if (key !== "season" && key !== "champ") {
						row[key] = 0;
					}
				}
				barData.push(row);
			}

			// Get stuff for the finances form
			const tTemp = await team.getFormatted({
				attrs: ["budget", "adjustForInflation", "autoTicketPrice"],
				seasonAttrs: ["expenses"],
				season: g.get("season"),
				tid: inputs.tid,
				addDummySeason: true,
			});

			if (!tTemp) {
				throw new Error("Team not found");
			}

			const t = tTemp as typeof tTemp & {
				autoTicketPrice: boolean;
				expenseLevelsLastThree: TeamSeason["expenseLevels"];
			};

			// undefined is true (for upgrades), and AI teams are always true
			t.autoTicketPrice =
				t.autoTicketPrice !== false || !g.get("userTids").includes(inputs.tid);

			// Undo reverse from above
			const teamSeasonsLastThree = teamSeasons.slice(0, 3).reverse();
			t.expenseLevelsLastThree = {
				coaching: await finances.getLevelLastThree("coaching", {
					tid: inputs.tid,
					teamSeasons: teamSeasonsLastThree,
				}),
				facilities: await finances.getLevelLastThree("facilities", {
					tid: inputs.tid,
					teamSeasons: teamSeasonsLastThree,
				}),
				health: await finances.getLevelLastThree("health", {
					tid: inputs.tid,
					teamSeasons: teamSeasonsLastThree,
				}),
				scouting: await finances.getLevelLastThree("scouting", {
					tid: inputs.tid,
					teamSeasons: teamSeasonsLastThree,
				}),
			};

			const maxStadiumCapacity = teamSeasons.reduce((max, teamSeason) => {
				if (teamSeason.stadiumCapacity > max) {
					return teamSeason.stadiumCapacity;
				}

				return max;
			}, 0);

			const autoTicketPrice = await getAutoTicketPriceByTid(inputs.tid);

			const otherTeamTicketPrices = [];
			const teams = await idb.cache.teams.getAll();
			for (const t of teams) {
				if (!t.disabled && t.tid !== inputs.tid) {
					if (t.autoTicketPrice) {
						otherTeamTicketPrices.push(await getAutoTicketPriceByTid(t.tid));
					} else {
						otherTeamTicketPrices.push(t.budget.ticketPrice);
					}
				}
			}
			otherTeamTicketPrices.sort((a, b) => b - a);

			return {
				autoTicketPrice,
				tid: inputs.tid,
				show: inputs.show,
				minPayrollAmount,
				luxuryTaxAmount,
				maxStadiumCapacity,
				t,
				barData,
				payroll,
				contracts,
				contractTotals,
				salariesSeasons,
				otherTeamTicketPrices,
			};
		}
	},
});
