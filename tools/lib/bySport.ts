import { type Sport } from "./getSport.ts";

export const bySport = <T>(
	sport: Sport,
	object: {
		basketball?: T;
		default?: T;
		[key: string]: T | undefined;
	},
): T => {
	if (Object.hasOwn(object, sport) && object[sport] !== undefined) {
		return object[sport] as T;
	}

	if (Object.hasOwn(object, "default")) {
		return object.default as T;
	}

	throw new Error("No value for sport and no default");
};
