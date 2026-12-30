import type { UpdateEvents, ViewInput } from "../../common/types.ts";

const updateDepth = (
	{ abbrev, playoffs, pos, tid }: ViewInput<"depth">,
	updateEvents: UpdateEvents,
	state: any,
) => {
	throw new Error("Not implemented");
};

export default updateDepth;
