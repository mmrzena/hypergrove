import path from 'path';

import type { Worktree } from '../storage/types.js';

/** The folder to open for a worktree: its monorepo project folder, if it has one. */
export function worktreeOpenPath(worktree: Pick<Worktree, 'worktreePath' | 'projectPath'>): string {
	return worktree.projectPath
		? path.join(worktree.worktreePath, worktree.projectPath)
		: worktree.worktreePath;
}
