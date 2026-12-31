import { getLogoSpinnerUrl } from "../../common/logoSpinners.ts";
import { SPORTS, type Sport } from "../lib/getSport.ts";
import * as render from "./render/index.ts";
import type { SpinnerOptions } from "./render/renderSpinner.ts";

type Colors = {
	[S in Sport]: Parameters<(typeof render)[S]>[0]["colors"]["normal"];
};

const colors: {
	[S in Sport]: {
		gold: Colors[S];
		normal: Colors[S];
	};
} = {
	basketball: {
		gold: ["#ffd700", "#ffffff"],
		normal: ["#ff7f2a", "#ffd52a"],
	},
};

const renderers: {
	[S in Sport]: (options: SpinnerOptions<Colors[S]>) => Promise<void>;
} = render;

const renderSport = async <S extends Sport>(sport: S) => {
	await renderers[sport]({
		colors: colors[sport],
		filename: `public/${sport}${getLogoSpinnerUrl(false)}`,
	});
};

for (const sport of SPORTS) {
	await renderSport(sport);
}
