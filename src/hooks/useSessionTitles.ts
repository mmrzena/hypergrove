import type { ClaudeAgentInfo } from '../utils/claudeAgents.js';
import { readSessionTitle } from '../utils/claudeSessionTitle.js';
import { usePolledMap } from './usePolledMap.js';

// Titles change mid-session (Claude retitles, /rename) without the session list changing.
const RESCAN_MS = 15000;

async function loadTitles(sessions: ClaudeAgentInfo[]): Promise<Map<string, string>> {
	const titles = new Map<string, string>();
	await Promise.all(
		sessions.map(async ({ sessionId, cwd }) => {
			const title = sessionId && cwd ? await readSessionTitle(sessionId, cwd) : null;
			if (sessionId && title) {
				titles.set(sessionId, title);
			}
		})
	);
	return titles;
}

// Session id → the title Claude gave the session (or the /rename title).
export function useSessionTitles(sessions: ClaudeAgentInfo[]): Map<string, string> {
	return usePolledMap(() => loadTitles(sessions), sessions, RESCAN_MS);
}
