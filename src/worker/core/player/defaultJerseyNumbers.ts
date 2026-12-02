import { bySport } from "../../../common/sportFunctions.ts";
import { defaultJerseyNumbersBaseball } from "./defaultJerseyNumbers.baseball.ts";
import { defaultJerseyNumbersBasketball } from "./defaultJerseyNumbers.basketball.ts";
import { defaultJerseyNumbersFootball } from "./defaultJerseyNumbers.football.ts";
import { defaultJerseyNumbersHockey } from "./defaultJerseyNumbers.hockey.ts";

// Used when the jerseyNumbers setting is undefined
export const defaultJerseyNumbers = bySport({
	baseball: defaultJerseyNumbersBaseball,
	basketball: defaultJerseyNumbersBasketball,
	football: defaultJerseyNumbersFootball,
	hockey: defaultJerseyNumbersHockey,
});
