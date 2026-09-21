import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalJson } from "../src/canonicalJson.ts";
import { sha256Hex } from "../src/sha256.ts";

test("cles triees et ordre stable", () => {
	const a = canonicalJson({ b: 1, a: 2, c: { z: 1, y: [3, 2, 1] } });
	const b = canonicalJson({ c: { y: [3, 2, 1], z: 1 }, a: 2, b: 1 });
	assert.equal(a, b);
	assert.equal(a, '{"a":2,"b":1,"c":{"y":[3,2,1],"z":1}}');
});

test("undefined ignore, null conserve", () => {
	assert.equal(canonicalJson({ a: undefined, b: null }), '{"b":null}');
	assert.equal(canonicalJson([1, undefined, 2]), "[1,null,2]");
});

test("flottants a 6 decimales", () => {
	assert.equal(canonicalJson(1 / 3), "0.333333");
	assert.equal(canonicalJson(12), "12");
});

test("nombre non fini rejete", () => {
	assert.throws(() => canonicalJson(Number.NaN));
});

test("vector SHA-256 connu", () => {
	assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
});
