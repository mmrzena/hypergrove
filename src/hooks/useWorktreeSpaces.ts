import { listWorktreeSpaces } from '../terminals/herdrSpace.js';
import { usePolledMap } from './usePolledMap.js';

const RESCAN_MS = 10000;

// Worktree path → id of its open Herdr space.
export function useWorktreeSpaces(worktreePaths: string[]): Map<string, string> {
	const key = worktreePaths.join('\n');
	return usePolledMap(() => listWorktreeSpaces(worktreePaths), key, RESCAN_MS);
}
