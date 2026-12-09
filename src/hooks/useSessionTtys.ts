import { useCallback, useEffect, useState } from 'react';

import { findSessionTtys } from '../terminals/focus.js';
import type { ClaudeAgentInfo } from '../utils/claudeAgents.js';
import { sameStringMap } from '../utils/sameStringMap.js';

const RESCAN_MS = 30000;

export interface SessionTtys {
	ttyOf: (sessionId: string | undefined) => string | undefined;
	rescan: () => void;
}

// `sessions` keeps its identity across polls when nothing changed, so a terminal that
// was opened or closed in the meantime is only noticed through the nonce or interval.
export function useSessionTtys(sessions: ClaudeAgentInfo[]): SessionTtys {
	const [ttys, setTtys] = useState<Map<string, string>>(() => new Map());
	const [nonce, setNonce] = useState(0);

	useEffect(() => {
		let cancelled = false;
		void findSessionTtys(sessions).then((found) => {
			if (!cancelled) {
				setTtys((prev) => (sameStringMap(prev, found) ? prev : found));
			}
		});
		return () => {
			cancelled = true;
		};
	}, [sessions, nonce]);

	useEffect(() => {
		const timer = setInterval(() => setNonce((n) => n + 1), RESCAN_MS);
		return () => clearInterval(timer);
	}, []);

	const ttyOf = useCallback(
		(sessionId: string | undefined) => (sessionId ? ttys.get(sessionId) : undefined),
		[ttys]
	);
	const rescan = useCallback(() => setNonce((n) => n + 1), []);
	return { ttyOf, rescan };
}
