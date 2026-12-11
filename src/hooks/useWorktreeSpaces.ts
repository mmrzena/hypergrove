import { type SpaceOwner, listWorktreeSpaces } from '../terminals/herdrSpace.js';
import { usePolledMap } from './usePolledMap.js';

const RESCAN_MS = 10000;

// Worktree path → id of its open Herdr space.
export function useWorktreeSpaces(worktrees: SpaceOwner[]): Map<string, string> {
	const key = worktrees.map((w) => `${w.worktreePath}\t${w.herdrWorkspaceId ?? ''}`).join('\n');
	return usePolledMap(() => listWorktreeSpaces(worktrees), key, RESCAN_MS);
}
