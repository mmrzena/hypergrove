/**
 * Result of repository registration command
 */
export interface RegisterResult {
	success: boolean;
	message: string;
	path?: string;
}

/**
 * Result of workspace initialization command
 */
export interface WorkspaceInitResult {
	success: boolean;
	message: string;
	workspacePath?: string;
	grovesFolder?: string;
}

/** Where a new grove's worktree comes from. */
export type CreateSource =
	| { repository: string }
	/** The repository (and monorepo project) the current folder is in. */
	| { fromCwd: true }
	| { empty: true };

export interface CreateOptions {
	/** `--open` / `--no-open`: open the grove in focus mode afterwards. Unset: only when run in a
	 * terminal (the caller decides). */
	open?: boolean;
	/** `--no-claude`: when it opens inside Herdr, don't open Claude in a second tab. */
	claude: boolean;
}
