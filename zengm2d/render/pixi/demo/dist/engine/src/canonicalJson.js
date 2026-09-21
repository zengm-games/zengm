/**
 * Serialisation canonique (spec section 11.6) : cles triees, nombres stables.
 * Indispensable pour comparer deux executions bit a bit.
 */
export const canonicalJson = (value         )         => {
	if (value === null) {
		return "null";
	}
	const t = typeof value;
	if (t === "number") {
		const n = value          ;
		if (!Number.isFinite(n)) {
			throw new Error("canonicalJson: nombre non fini");
		}
		if (Number.isInteger(n)) {
			return String(n);
		}
		// 6 decimales suffisent a distinguer les positions du moteur, et
		// evitent les differences de derniere decimale entre plateformes.
		return n.toFixed(6);
	}
	if (t === "boolean") {
		return value ? "true" : "false";
	}
	if (t === "string") {
		return JSON.stringify(value);
	}
	if (Array.isArray(value)) {
		let out = "[";
		for (let i = 0; i < value.length; i++) {
			if (i > 0) {
				out += ",";
			}
			out += canonicalJson(value[i] === undefined ? null : value[i]);
		}
		return out + "]";
	}
	if (t === "object") {
		const keys = Object.keys(value                           )
			.filter((k) => (value                           )[k] !== undefined)
			.sort();
		let out = "{";
		for (let i = 0; i < keys.length; i++) {
			if (i > 0) {
				out += ",";
			}
			out += JSON.stringify(keys[i]) + ":" + canonicalJson((value                           )[keys[i]]);
		}
		return out + "}";
	}
	throw new Error(`canonicalJson: type non supporte (${t})`);
};
