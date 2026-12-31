export const bySport = <T>(object: {
	basketball?: T;
	default?: T;
	[key: string]: T | undefined;
}): T => {
	if (Object.hasOwn(object, "basketball")) {
		return object.basketball as T;
	}

	if (Object.hasOwn(object, "default")) {
		return object.default as T;
	}

	throw new Error("No value for sport and no default");
};

export const isSport = (sport: string) => {
	return sport === "basketball";
};
