import { useEffect, useState } from 'react';

import { sameStringMap } from '../utils/sameStringMap.js';

// Loads a map now, whenever `key` changes, and every `intervalMs` (the source changes outside
// Grove). Keeps the previous map when nothing changed, so consumers don't re-render.
export function usePolledMap(
	load: () => Promise<Map<string, string>>,
	key: unknown,
	intervalMs: number
): Map<string, string> {
	const [map, setMap] = useState<Map<string, string>>(() => new Map());
	const [nonce, setNonce] = useState(0);

	useEffect(() => {
		let cancelled = false;
		void load().then((found) => {
			if (!cancelled) {
				setMap((prev) => (sameStringMap(prev, found) ? prev : found));
			}
		});
		return () => {
			cancelled = true;
		};
		// `load` is recreated each render; `key` stands for its inputs.
	}, [key, nonce]);

	useEffect(() => {
		const timer = setInterval(() => setNonce((n) => n + 1), intervalMs);
		return () => clearInterval(timer);
	}, [intervalMs]);

	return map;
}
