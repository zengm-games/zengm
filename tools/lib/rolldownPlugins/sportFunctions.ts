import { statSync } from "node:fs";
import {
	RolldownMagicString,
	type Plugin,
	type TransformResult,
} from "rolldown";
import { parseSync } from "rolldown/utils";
import { parseAndWalk, type WalkerCallbackContext } from "oxc-walker";
import type { Node, PropertyKey } from "@oxc-project/types";
import type { Sport } from "../getSport.ts";

// The purpose of this is to do dead code elimination (or allow the minifier to do it) by sport, without requiring ugly syntax like nested ternaries for handling multiple sports. Instead, we have this nicer bySport function.

// This is needed even in dev mode because the way bySport is defined, the sport-specific code will run if it's present, which can produce errors.

// Handles quoted and unquoted keys, like {key: 1} vs {"key": 1}
const getObjectKey = (key: PropertyKey): string => {
	if (key.type === "Identifier") {
		return key.name;
	}

	if (key.type === "Literal" && typeof key.value === "string") {
		return key.value;
	}

	throw new Error(`Unknown node type "${key.type}"`);
};

// Expression types that are always safe to splice into any surrounding position (as a call's
// callee, a member expression's object, at the start of a statement, etc.) without wrapping in
// parens. Anything not in this list gets wrapped - wrapping is always syntactically valid, so
// this errs on the side of over-parenthesizing rather than risk misparsing (e.g. an arrow
// function's body silently swallowing whatever comes after it).
const NEVER_NEEDS_PARENS = new Set([
	"Identifier",
	"ThisExpression",
	"Super",
	"Literal",
	"TemplateLiteral",
	"TaggedTemplateExpression",
	"MemberExpression",
	"CallExpression",
	"NewExpression",
	"ArrayExpression",
	"ChainExpression",
	"ParenthesizedExpression",
	"MetaProperty",
	"ImportExpression",
]);

// Positions (parent node type -> key within parent) that accept any AssignmentExpression-level expression, so a bySport value can be spliced in without parens. Avoiding unnecessary parens matters beyond aesthetics, because the minifier preserves parens around functions (they're a hint to V8 to eagerly compile the function).
const SAFE_POSITIONS: Record<string, string[]> = {
	ArrayExpression: ["elements"],
	AssignmentExpression: ["right"],
	AssignmentPattern: ["right"],
	CallExpression: ["arguments"],
	ConditionalExpression: ["consequent", "alternate"],
	JSXExpressionContainer: ["expression"],
	NewExpression: ["arguments"],
	ParenthesizedExpression: ["expression"],
	Property: ["value"],
	PropertyDefinition: ["value"],
	ReturnStatement: ["argument"],
	SpreadElement: ["argument"],
	TemplateLiteral: ["expressions"],
	VariableDeclarator: ["init"],
};

// How a value can be spliced in place of a bySport call:
// - "anywhere": never needs parens
// - "safePosition": doesn't need parens in SAFE_POSITIONS, but does elsewhere
// - "nowhere": always needs parens
type ParensRule = "anywhere" | "safePosition" | "nowhere";

const getParensRule = (node: Node): ParensRule => {
	// `1.toFixed()` is a syntax error, so a numeric literal can't be spliced in as a member expression's object
	if (node.type === "Literal" && typeof node.value === "number") {
		return "safePosition";
	}

	if (NEVER_NEEDS_PARENS.has(node.type)) {
		return "anywhere";
	}

	// Would be ambiguous with multiple arguments/elements/etc, if it wasn't already wrapped in a ParenthesizedExpression
	if (node.type === "SequenceExpression") {
		return "nowhere";
	}

	return "safePosition";
};

const needsParens = (
	parensRule: ParensRule,
	parent: Node | null,
	key: WalkerCallbackContext["key"],
) => {
	if (parensRule === "anywhere") {
		return false;
	}

	if (parensRule === "nowhere") {
		return true;
	}

	if (parent && typeof key === "string") {
		return !SAFE_POSITIONS[parent.type]?.includes(key);
	}

	return true;
};

export const sportFunctions = (
	nodeEnv: "development" | "production" | "test",
	sport: Sport,
): Plugin => {
	const compileCache: Record<
		string,
		{
			mtimeMs: number;
			result: TransformResult;
		}
	> = {};

	const processCode = (
		code: string,
		id: string,
		lang: "ts" | "tsx",
		magicString: RolldownMagicString,
	) => {
		// For nested bySport calls, the inner call is replaced before the outer one is handled, so when the outer one is deciding whether to wrap its value in parens, it needs to know what the inner call was replaced with, not the original CallExpression node. This maps each replaced bySport CallExpression to the parens rule of its replacement.
		const replacementParensRules = new Map<Node, ParensRule>();

		parseAndWalk(code, id, {
			parseSync,
			parseOptions: {
				lang,
			},
			// Use `leave` (post-order) rather than `enter`, so nested bySport calls (e.g. inside a bySport value) are already resolved before their parent is handled.
			leave(node, parent, { key }) {
				if (node.type !== "CallExpression") {
					return;
				}
				if (node.callee.type !== "Identifier") {
					return;
				}

				if (node.callee.name === "bySport") {
					// Turns this code:
					//
					// const whatever = bySport({
					//     basketball: "basketball thing",
					//     football: "football thing",
					//     hockey: "hockey thing",
					// });
					//
					// into this:
					//
					// const whatever = "basketball thing";
					//
					// (Or football/hockey thing, if that is the current sport.)
					//
					// Also supports a "default" property, used for any non-matching sport.

					// Unwrap things like `bySport({...} as const)`, `bySport({...} satisfies Whatever)`, `bySport(<const>{...})`, and `bySport({...}!)`
					let argument: Node | undefined = node.arguments[0];
					while (
						argument?.type === "TSAsExpression" ||
						argument?.type === "TSSatisfiesExpression" ||
						argument?.type === "TSTypeAssertion" ||
						argument?.type === "TSNonNullExpression" ||
						argument?.type === "ParenthesizedExpression"
					) {
						argument = argument.expression;
					}
					if (argument?.type !== "ObjectExpression") {
						throw new Error(
							`Unexpected bySport argument type "${argument?.type}"`,
						);
					}

					const valuesByKey: Record<string, Node> = {};
					for (const property of argument.properties) {
						if (property.type !== "Property") {
							throw new Error(
								`Unexpected bySport property type "${property.type}"`,
							);
						}

						if (
							property.method ||
							property.kind !== "init" ||
							property.computed
						) {
							throw new Error(
								"bySport properties must be plain non-computed key/value pairs",
							);
						}

						valuesByKey[getObjectKey(property.key)] = property.value;
					}

					const value = valuesByKey[sport] ?? valuesByKey.default;
					if (value === undefined) {
						throw new Error(`Missing sport (${sport}) and default`);
					}

					const parensRule =
						replacementParensRules.get(value) ?? getParensRule(value);
					const raw = magicString.slice(value.start, value.end);
					if (needsParens(parensRule, parent, key)) {
						magicString.overwrite(node.start, node.end, `(${raw})`);
						replacementParensRules.set(node, "anywhere");
					} else {
						magicString.overwrite(node.start, node.end, raw);
						replacementParensRules.set(node, parensRule);
					}
				}
			},
		});
	};

	return {
		name: "sport-functions",
		transform: {
			filter: {
				moduleType: ["ts", "tsx"],
				code: "bySport",
			},
			handler(code, id, meta) {
				// meta.magicString is provided by Rolldown, but not by Vite's dev plugin container (used by Vitest), so create one ourselves in that case.
				const isNative = meta.magicString !== undefined;
				const magicString = meta.magicString ?? new RolldownMagicString(code);

				const lang = meta.moduleType === "tsx" ? "tsx" : "ts";

				if (nodeEnv === "development") {
					const { mtimeMs } = statSync(id);
					const cached = compileCache[id];
					if (cached?.mtimeMs === mtimeMs) {
						return cached.result;
					} else {
						processCode(code, id, lang, magicString);
						const result = {
							code: magicString.toString(),
							map: magicString.generateMap({ hires: true }).toString(),
						};
						compileCache[id] = {
							mtimeMs,
							result,
						};
						return result;
					}
				} else {
					processCode(code, id, lang, magicString);
					if (isNative) {
						return { code: magicString };
					}
					return {
						code: magicString.toString(),
						map: magicString.generateMap({ hires: true }).toString(),
					};
				}
			},
		},
	};
};
