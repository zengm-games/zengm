const formatters = new Map<string, Intl.NumberFormat>();

export type FormatDecimalOptions = {
	minimumFractionDigits?: number;
	maximumFractionDigits: number;
	// Adds a plus sign to positive numbers. Numbers that round to 0 have no sign.
	signDisplay?: "exceptZero";
};

// Same output as value.toLocaleString("en-US", { minimumFractionDigits, maximumFractionDigits, signDisplay }), except a negative number that rounds to 0 has no minus sign
export const formatDecimal = (
	value: number,
	{
		minimumFractionDigits,
		maximumFractionDigits,
		signDisplay,
	}: FormatDecimalOptions,
): string => {
	const key = `${minimumFractionDigits}-${maximumFractionDigits}-${signDisplay}`;
	let formatter = formatters.get(key);
	if (formatter === undefined) {
		formatter = new Intl.NumberFormat("en-US", {
			minimumFractionDigits,
			maximumFractionDigits,
			signDisplay,
		});
		formatters.set(key, formatter);
	}

	const output = formatter.format(value);

	// Like -0.01 formatted as "-0.0". signDisplay: "negative" would do this, but it needs Chrome 106, Firefox 116
	if (output.startsWith("-") && Number(output) === 0) {
		return output.slice(1);
	}

	return output;
};
