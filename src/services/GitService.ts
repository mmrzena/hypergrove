import { spawn } from 'child_process';

import type {
	BranchDetails,
	BranchUpstreamStatus,
	ChangedFile,
	FileChangeStats,
	GitCommandResult,
	LastCommit,
	UpstreamTracking,
	WorktreeInfo,
	WorktreeStatus,
} from './types.js';

// Re-export types for convenience
export type {
	BranchDetails,
	BranchUpstreamStatus,
	GitCommandResult,
	UpstreamTracking,
	WorktreeInfo,
	WorktreeStatus,
} from './types.js';

// The untracked-files scan dominates `git status` in large repos (seconds per call); git's
// untracked cache, stored in the worktree's index, cuts repeat calls by ~10x.
const STATUS_PORCELAIN_ARGS = ['-c', 'core.untrackedCache=true', 'status', '--porcelain'];

const BASE_REF_CANDIDATES = ['origin/master', 'origin/main', 'master', 'main'];

const NO_UPSTREAM: UpstreamTracking = { status: 'none', ahead: 0 };

const FIELD_SEPARATOR = '\x1f';

/** Parse `git rev-list --left-right --count <base>...HEAD` (left = base, right = HEAD). */
export function parseAheadBehind(output: string): { ahead: number; behind: number } {
	const [behind = '0', ahead = '0'] = output.trim().split(/\s+/);
	return { ahead: parseInt(ahead, 10) || 0, behind: parseInt(behind, 10) || 0 };
}

// Parses `git status --porcelain` (v1). Not by column: command output is trimmed, which eats the
// leading space of a first line like ` M file`.
export function parseChangedFiles(output: string): ChangedFile[] {
	return output.split('\n').flatMap((line) => {
		const match = /^\s*(\S{1,2})\s+(.+)$/.exec(line);
		return match ? [{ status: match[1], path: match[2] }] : [];
	});
}

export function countChangedFiles(files: ChangedFile[]): FileChangeStats {
	const stats = { modified: 0, added: 0, deleted: 0, untracked: 0, total: files.length };
	for (const { status } of files) {
		if (status === '??') {
			stats.untracked++;
		} else if (/[MRC]/.test(status)) {
			stats.modified++;
		} else if (status.includes('A')) {
			stats.added++;
		} else if (status.includes('D')) {
			stats.deleted++;
		} else {
			// Other codes (e.g. U for unmerged) count as modified.
			stats.modified++;
		}
	}
	return stats;
}

/** Parse `git log -1 --format=%s%x1f%cr`. */
export function parseLastCommit(output: string): LastCommit | null {
	const line = output.trim();
	if (!line) {
		return null;
	}
	const [subject, relativeDate = ''] = line.split(FIELD_SEPARATOR);
	return { subject, relativeDate };
}

/**
 * Parse `git for-each-ref --format=%(upstream)%09%(upstream:track)` output for one branch.
 */
export function parseUpstreamTracking(output: string): UpstreamTracking {
	const [upstream = '', track = ''] = output.trim().split('\t');
	if (!upstream) {
		return NO_UPSTREAM;
	}
	if (track.includes('gone')) {
		return { status: 'gone', ahead: 0 };
	}
	const ahead = /ahead (\d+)/.exec(track);
	return { status: 'active', ahead: ahead ? parseInt(ahead[1], 10) : 0 };
}

/**
 * Git service interface
 * Provides git operations - all methods accept repoPath as first argument
 */
export interface IGitService {
	addWorktree(
		repoPath: string,
		worktreePath: string,
		branch?: string,
		commitish?: string
	): Promise<GitCommandResult>;
	listWorktrees(repoPath: string, porcelain?: boolean): Promise<GitCommandResult>;
	parseWorktreeList(porcelainOutput: string): WorktreeInfo[];
	removeWorktree(repoPath: string, worktreePath: string, force?: boolean): Promise<GitCommandResult>;
	pruneWorktrees(repoPath: string): Promise<GitCommandResult>;
	lockWorktree(repoPath: string, worktreePath: string, reason?: string): Promise<GitCommandResult>;
	unlockWorktree(repoPath: string, worktreePath: string): Promise<GitCommandResult>;
	moveWorktree(repoPath: string, worktreePath: string, newPath: string): Promise<GitCommandResult>;
	hasUncommittedChanges(repoPath: string): Promise<boolean>;
	hasUnpushedCommits(repoPath: string): Promise<boolean>;
	getCurrentBranch(repoPath: string): Promise<string>;
	getFileChangeStats(repoPath: string): Promise<FileChangeStats>;
	detectMainBranch(repoPath: string): Promise<string>;
	fetch(repoPath: string, remote?: string): Promise<GitCommandResult>;
	pull(repoPath: string, remote?: string, branch?: string): Promise<GitCommandResult>;
	reset(repoPath: string, ref: string, hard?: boolean): Promise<GitCommandResult>;
	revParse(repoPath: string, ref: string): Promise<GitCommandResult>;
	getBranchUpstreamStatus(repoPath: string): Promise<BranchUpstreamStatus>;
	getWorktreeStatus(repoPath: string): Promise<WorktreeStatus>;
	getBranchDetails(repoPath: string): Promise<BranchDetails>;
	getRemoteUrl(repoPath: string, remote?: string): Promise<string | null>;
	pruneRemote(repoPath: string, remote?: string): Promise<GitCommandResult>;
}

/**
 * Stateless Git Service implementation
 * All methods accept repoPath as first argument for flexibility and testability
 */
export class GitService implements IGitService {
	private readonly baseRefCache = new Map<string, Promise<string | null>>();

	/**
	 * Execute a git command using spawn
	 * @param repoPath - Repository root path (cwd for the command)
	 * @param args - Git command arguments
	 */
	private async executeGitCommand(repoPath: string, args: string[]): Promise<GitCommandResult> {
		return new Promise((resolve) => {
			const gitProcess = spawn('git', args, {
				cwd: repoPath,
				stdio: ['pipe', 'pipe', 'pipe'],
			});

			let stdout = '';
			let stderr = '';

			gitProcess.stdout.on('data', (data) => {
				stdout += data.toString();
			});

			gitProcess.stderr.on('data', (data) => {
				stderr += data.toString();
			});

			gitProcess.on('close', (exitCode) => {
				resolve({
					success: exitCode === 0,
					stdout: stdout.trim(),
					stderr: stderr.trim(),
					exitCode,
				});
			});

			gitProcess.on('error', (error) => {
				resolve({
					success: false,
					stdout: '',
					stderr: error.message,
					exitCode: null,
				});
			});
		});
	}

	/**
	 * Add a new worktree
	 * @param repoPath - Repository root path
	 * @param worktreePath - Path where the worktree will be created
	 * @param branch - Branch name for the worktree (optional, creates new branch if provided)
	 * @param commitish - Commit/branch to check out (optional)
	 */
	async addWorktree(
		repoPath: string,
		worktreePath: string,
		branch?: string,
		commitish?: string
	): Promise<GitCommandResult> {
		const args = ['worktree', 'add'];

		if (branch) {
			args.push('-b', branch);
		}

		args.push(worktreePath);

		if (commitish) {
			args.push(commitish);
		}

		return this.executeGitCommand(repoPath, args);
	}

	/**
	 * List all worktrees
	 * @param repoPath - Repository root path
	 * @param porcelain - Use porcelain format for easier parsing
	 */
	async listWorktrees(repoPath: string, porcelain: boolean = true): Promise<GitCommandResult> {
		const args = ['worktree', 'list'];

		if (porcelain) {
			args.push('--porcelain');
		}

		return this.executeGitCommand(repoPath, args);
	}

	/**
	 * Parse porcelain worktree list output into structured data
	 */
	parseWorktreeList(porcelainOutput: string): WorktreeInfo[] {
		const worktrees: WorktreeInfo[] = [];
		const lines = porcelainOutput.split('\n');

		let currentWorktree: Partial<WorktreeInfo> = {};

		for (const line of lines) {
			if (line.startsWith('worktree ')) {
				currentWorktree.path = line.substring('worktree '.length);
			} else if (line.startsWith('branch ')) {
				currentWorktree.branch = line.substring('branch '.length);
			} else if (line.startsWith('HEAD ')) {
				currentWorktree.commit = line.substring('HEAD '.length);
			} else if (line === '') {
				// Empty line indicates end of worktree entry
				if (currentWorktree.path && currentWorktree.commit) {
					worktrees.push({
						path: currentWorktree.path,
						branch: currentWorktree.branch || 'detached',
						commit: currentWorktree.commit,
					});
				}
				currentWorktree = {};
			}
		}

		// Handle last worktree if no trailing newline
		if (currentWorktree.path && currentWorktree.commit) {
			worktrees.push({
				path: currentWorktree.path,
				branch: currentWorktree.branch || 'detached',
				commit: currentWorktree.commit,
			});
		}

		return worktrees;
	}

	/**
	 * Remove a worktree
	 * @param repoPath - Repository root path
	 * @param worktreePath - Path of the worktree to remove
	 * @param force - Force removal even if worktree is dirty
	 */
	async removeWorktree(
		repoPath: string,
		worktreePath: string,
		force: boolean = false
	): Promise<GitCommandResult> {
		const args = ['worktree', 'remove'];

		if (force) {
			args.push('--force');
		}

		args.push(worktreePath);

		return this.executeGitCommand(repoPath, args);
	}

	/**
	 * Prune worktree information
	 * Removes worktree information for worktrees that no longer exist
	 * @param repoPath - Repository root path
	 */
	async pruneWorktrees(repoPath: string): Promise<GitCommandResult> {
		return this.executeGitCommand(repoPath, ['worktree', 'prune']);
	}

	/**
	 * Lock a worktree to prevent it from being pruned
	 * @param repoPath - Repository root path
	 * @param worktreePath - Path of the worktree to lock
	 * @param reason - Optional reason for locking
	 */
	async lockWorktree(
		repoPath: string,
		worktreePath: string,
		reason?: string
	): Promise<GitCommandResult> {
		const args = ['worktree', 'lock'];

		if (reason) {
			args.push('--reason', reason);
		}

		args.push(worktreePath);

		return this.executeGitCommand(repoPath, args);
	}

	/**
	 * Unlock a worktree
	 * @param repoPath - Repository root path
	 * @param worktreePath - Path of the worktree to unlock
	 */
	async unlockWorktree(repoPath: string, worktreePath: string): Promise<GitCommandResult> {
		return this.executeGitCommand(repoPath, ['worktree', 'unlock', worktreePath]);
	}

	/**
	 * Move a worktree to a new location
	 * @param repoPath - Repository root path
	 * @param worktreePath - Current path of the worktree
	 * @param newPath - New location for the worktree
	 */
	async moveWorktree(
		repoPath: string,
		worktreePath: string,
		newPath: string
	): Promise<GitCommandResult> {
		return this.executeGitCommand(repoPath, ['worktree', 'move', worktreePath, newPath]);
	}

	/**
	 * Check if a git repository has uncommitted changes (modified, staged, or untracked files)
	 * @param repoPath - Repository root path
	 */
	async hasUncommittedChanges(repoPath: string): Promise<boolean> {
		const result = await this.executeGitCommand(repoPath, STATUS_PORCELAIN_ARGS);

		if (!result.success) {
			return false;
		}

		// If git status --porcelain returns any output, there are uncommitted changes
		return result.stdout.length > 0;
	}

	/**
	 * Get the current branch name
	 * @param repoPath - Repository root path
	 * @returns Branch name or 'detached' if in detached HEAD state
	 */
	async getCurrentBranch(repoPath: string): Promise<string> {
		const result = await this.executeGitCommand(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']);

		if (!result.success) {
			return 'unknown';
		}

		const branch = result.stdout.trim();
		return branch === 'HEAD' ? 'detached' : branch;
	}

	/**
	 * Get the count of changed files (modified, added, deleted, untracked)
	 * @param repoPath - Repository root path
	 * @returns Object with counts for modified, added, deleted, and untracked files
	 */
	async getFileChangeStats(repoPath: string): Promise<FileChangeStats> {
		const result = await this.executeGitCommand(repoPath, STATUS_PORCELAIN_ARGS);
		return countChangedFiles(result.success ? parseChangedFiles(result.stdout) : []);
	}

	/**
	 * Check if a git repository has unpushed commits on the current branch
	 * Returns false if the upstream branch is gone (merged and deleted on remote),
	 * since the branch was already pushed/merged.
	 * @param repoPath - Repository root path
	 */
	async hasUnpushedCommits(repoPath: string): Promise<boolean> {
		return this.hasUnpushedCommitsFor(repoPath, await this.getUpstreamTracking(repoPath));
	}

	private async hasUnpushedCommitsFor(
		repoPath: string,
		tracking: UpstreamTracking
	): Promise<boolean> {
		if (tracking.status === 'gone') {
			return false;
		}
		if (tracking.status === 'active') {
			return tracking.ahead > 0;
		}

		// No upstream: unpushed if HEAD has commits on no remote-tracking ref
		// (same answer as an empty `git branch -r --contains HEAD`, without testing every remote branch).
		const result = await this.executeGitCommand(repoPath, [
			'rev-list',
			'-n',
			'1',
			'HEAD',
			'--not',
			'--remotes',
		]);
		return !result.success || result.stdout.length > 0;
	}

	/**
	 * Detect the main branch of a repository
	 * Tries "master" first, then "main", then returns current branch
	 * @param repoPath - Repository root path
	 * @returns The detected main branch name
	 */
	async detectMainBranch(repoPath: string): Promise<string> {
		// Try to find "master" branch
		const masterResult = await this.executeGitCommand(repoPath, [
			'rev-parse',
			'--verify',
			'refs/heads/master',
		]);

		if (masterResult.success) {
			return 'master';
		}

		// Try to find "main" branch
		const mainResult = await this.executeGitCommand(repoPath, [
			'rev-parse',
			'--verify',
			'refs/heads/main',
		]);

		if (mainResult.success) {
			return 'main';
		}

		// Fall back to current branch
		return this.getCurrentBranch(repoPath);
	}

	/**
	 * Fetch from remote repository
	 * @param repoPath - Repository root path
	 * @param remote - Remote name (defaults to 'origin')
	 */
	async fetch(repoPath: string, remote: string = 'origin'): Promise<GitCommandResult> {
		return this.executeGitCommand(repoPath, ['fetch', remote]);
	}

	/**
	 * Fetch from a remote and prune stale remote-tracking refs.
	 *
	 * After a branch is merged and its remote branch deleted (the default on many
	 * remotes), pruning is what lets `getBranchUpstreamStatus` see the upstream as
	 * `gone` (i.e. merged) rather than still-active. Callers treat this as
	 * best-effort: a failure (e.g. offline) leaves detection to fall back to
	 * whatever was last fetched locally.
	 * @param repoPath - Repository root path
	 * @param remote - Remote name (defaults to 'origin')
	 */
	async pruneRemote(repoPath: string, remote: string = 'origin'): Promise<GitCommandResult> {
		return this.executeGitCommand(repoPath, ['fetch', '--prune', remote]);
	}

	/**
	 * Pull from remote repository
	 * @param repoPath - Repository root path
	 * @param remote - Remote name (defaults to 'origin')
	 * @param branch - Branch name (optional, uses current branch if not specified)
	 */
	async pull(
		repoPath: string,
		remote: string = 'origin',
		branch?: string
	): Promise<GitCommandResult> {
		const args = ['pull', remote];
		if (branch) {
			args.push(branch);
		}
		return this.executeGitCommand(repoPath, args);
	}

	/**
	 * Reset repository to a specific commit
	 * @param repoPath - Repository root path
	 * @param ref - Git reference (commit, branch, etc.)
	 * @param hard - Use --hard flag to discard all changes
	 */
	async reset(repoPath: string, ref: string, hard: boolean = false): Promise<GitCommandResult> {
		const args = ['reset'];
		if (hard) {
			args.push('--hard');
		}
		args.push(ref);
		return this.executeGitCommand(repoPath, args);
	}

	/**
	 * Resolve a git reference to its SHA
	 * @param repoPath - Repository root path
	 * @param ref - Git reference to resolve
	 */
	async revParse(repoPath: string, ref: string): Promise<GitCommandResult> {
		return this.executeGitCommand(repoPath, ['rev-parse', ref]);
	}

	/**
	 * Get the upstream status of the current branch
	 * @param repoPath - Repository root path
	 * @returns 'active' if upstream exists, 'gone' if upstream was deleted, 'none' if no upstream
	 */
	async getBranchUpstreamStatus(repoPath: string): Promise<BranchUpstreamStatus> {
		return (await this.getUpstreamTracking(repoPath)).status;
	}

	/**
	 * Branch, file changes, unpushed and upstream state in one pass. Prefer this over calling
	 * the individual methods together, which would each re-resolve the branch and upstream.
	 */
	async getWorktreeStatus(repoPath: string): Promise<WorktreeStatus> {
		const [fileStats, branchState] = await Promise.all([
			this.getFileChangeStats(repoPath),
			(async () => {
				const branch = await this.getCurrentBranch(repoPath);
				const tracking = await this.getUpstreamTracking(repoPath, branch);
				const hasUnpushedCommits = await this.hasUnpushedCommitsFor(repoPath, tracking);
				return { branch, hasUnpushedCommits, upstreamStatus: tracking.status };
			})(),
		]);
		return { fileStats, ...branchState };
	}

	async getBranchDetails(repoPath: string): Promise<BranchDetails> {
		const branch = await this.getCurrentBranch(repoPath);
		const [tracking, baseRef, log, status] = await Promise.all([
			this.getUpstreamTracking(repoPath, branch),
			this.resolveBaseRef(repoPath, branch),
			this.executeGitCommand(repoPath, ['log', '-1', '--format=%s%x1f%cr']),
			this.executeGitCommand(repoPath, STATUS_PORCELAIN_ARGS),
		]);
		const counts = baseRef
			? await this.executeGitCommand(repoPath, [
					'rev-list',
					'--left-right',
					'--count',
					`${baseRef}...HEAD`,
				])
			: null;
		const { ahead, behind } = counts?.success
			? parseAheadBehind(counts.stdout)
			: { ahead: 0, behind: 0 };
		return {
			baseRef,
			aheadOfBase: ahead,
			behindBase: behind,
			unpushed: tracking.status === 'active' ? tracking.ahead : null,
			lastCommit: log.success ? parseLastCommit(log.stdout) : null,
			changedFiles: status.success ? parseChangedFiles(status.stdout) : [],
		};
	}

	// Prefers the remote main branch: a worktree setup often has a stale or no local one.
	// Cached per repo, since the main branch doesn't change while Grove runs.
	private resolveBaseRef(repoPath: string, branch: string): Promise<string | null> {
		let base = this.baseRefCache.get(repoPath);
		if (!base) {
			base = this.findBaseRef(repoPath);
			this.baseRefCache.set(repoPath, base);
		}
		return base.then((ref) => (ref && ref.replace(/^origin\//, '') !== branch ? ref : null));
	}

	private async findBaseRef(repoPath: string): Promise<string | null> {
		for (const ref of BASE_REF_CANDIDATES) {
			const found = await this.executeGitCommand(repoPath, [
				'rev-parse',
				'--verify',
				'--quiet',
				`refs/${ref.startsWith('origin/') ? 'remotes' : 'heads'}/${ref}`,
			]);
			if (found.success) {
				return ref;
			}
		}
		return null;
	}

	private async getUpstreamTracking(
		repoPath: string,
		currentBranch?: string
	): Promise<UpstreamTracking> {
		const branch = currentBranch ?? (await this.getCurrentBranch(repoPath));
		if (branch === 'unknown' || branch === 'detached') {
			return NO_UPSTREAM;
		}
		// Scoped to one ref: `git branch -vv` computes ahead/behind for every local branch.
		const result = await this.executeGitCommand(repoPath, [
			'for-each-ref',
			'--format=%(upstream)%09%(upstream:track)',
			`refs/heads/${branch}`,
		]);
		return result.success ? parseUpstreamTracking(result.stdout) : NO_UPSTREAM;
	}

	/**
	 * Get the configured URL of a remote
	 * @param repoPath - Repository root path
	 * @param remote - Remote name (defaults to 'origin')
	 * @returns The remote URL, or null if the remote is not configured
	 */
	async getRemoteUrl(repoPath: string, remote: string = 'origin'): Promise<string | null> {
		const result = await this.executeGitCommand(repoPath, ['remote', 'get-url', remote]);

		if (!result.success || !result.stdout) {
			return null;
		}

		return result.stdout.trim();
	}
}
