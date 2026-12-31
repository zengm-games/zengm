/**
 * Pont laya GM — dispatch par sport.
 *
 * Seul le basket dispose de la couche « GM vivants » + fil narratif. Le
 * dispatch passe par `bySport`, que le build remplace statiquement : les autres
 * sports obtiennent `undefined` et n'embarquent donc ni le pont HTTP ni les
 * modules narratifs dans leur bundle.
 *
 * `play.ts` appelle le hook une fois par jour simule (cbSaveResults, dayOver),
 * avant freeAgents.autoSign et trade.betweenAiTeams, et passe leurs hints aux
 * deux fonctions existantes. Toute erreur est capturee par l'appelant : la
 * journee de jeu ne peut jamais etre bloquee par la couche laya.
 */
import { bySport } from "../../../common/sportFunctions.ts";
import type {
	LayaCapMove,
	LayaRotation,
	LayaTradeFocus,
} from "../../../common/layaGm.ts";
import type { GameResults } from "../../../common/types.ts";
import {
	getAutoSignHints as getAutoSignHintsBasketball,
	getLayaLog as getLayaLogBasketball,
	getTradeHints as getTradeHintsBasketball,
	type LayaLogResult,
	type LayaLogSnapshot,
	type TradeHint,
	runGmDay,
} from "./runGmDay.basketball.ts";

export type LayaGmHook = {
	runDay: (results: GameResults[]) => Promise<void>;
	getTradeHints: () => Record<number, TradeHint> | undefined;
	getAutoSignHints: () => Record<number, LayaRotation> | undefined;
	/** Journal des decisions GM (voir `layaLog.ts`). */
	getLog: () => LayaLogSnapshot;
};

const layaBridge = bySport<LayaGmHook | undefined>({
	basketball: {
		runDay: runGmDay,
		getTradeHints: getTradeHintsBasketball,
		getAutoSignHints: getAutoSignHintsBasketball,
		getLog: getLayaLogBasketball,
	},
	default: undefined,
});

// Types re-exportes pour les signatures de betweenAiTeams/autoSign.
export type {
	LayaCapMove,
	LayaRotation,
	LayaTradeFocus,
	LayaLogResult,
	LayaLogSnapshot,
};

export default layaBridge;
