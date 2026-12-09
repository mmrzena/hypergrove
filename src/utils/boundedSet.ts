// Map.set that drops the oldest entries past `limit`, for caches keyed by worktrees or sessions
// that come and go while Grove runs.
export function setBounded<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
	map.delete(key);
	map.set(key, value);
	for (const oldest of map.keys()) {
		if (map.size <= limit) {
			break;
		}
		map.delete(oldest);
	}
}
