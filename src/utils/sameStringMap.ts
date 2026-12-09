export function sameStringMap(a: Map<string, string>, b: Map<string, string>): boolean {
	return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value);
}
