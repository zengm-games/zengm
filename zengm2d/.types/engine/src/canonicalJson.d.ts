/**
 * Serialisation canonique (spec section 11.6) : cles triees, nombres stables.
 * Indispensable pour comparer deux executions bit a bit.
 */
export declare const canonicalJson: (value: unknown) => string;
