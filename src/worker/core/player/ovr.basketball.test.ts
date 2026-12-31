import { assert, test } from "vitest";
import { MAX_OVR, OVR_RESCALE_OFFSET } from "../../../common/constants.ts";
import ovr from "./ovr.basketball.ts";

const makeRatings = (value: number) => ({
	hgt: value,
	stre: value,
	spd: value,
	jmp: value,
	endu: value,
	ins: value,
	dnk: value,
	ft: value,
	fg: value,
	tp: value,
	oiq: value,
	diq: value,
	drb: value,
	pss: value,
	reb: value,
});

test("overall: les meilleurs profils plafonnent à 99", () => {
	assert.equal(ovr(makeRatings(85) as any), MAX_OVR);
	assert.equal(ovr(makeRatings(100) as any), MAX_OVR);
});

test("overall: l'échelle est décalée de +20", () => {
	assert.equal(ovr(makeRatings(0) as any), OVR_RESCALE_OFFSET);
	assert.isAbove(ovr(makeRatings(70) as any), ovr(makeRatings(50) as any));
});
