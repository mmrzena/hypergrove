import type {
	FileCopyPatternEntry,
	GroveIDEConfig,
	GroveMetadata,
	Repository,
} from '../storage/types.js';

/**
 * Result of a git command execution
 */
export interface GitCommandResult {
	success: boolean;
	stdout: string;
	stderr: string;
	exitCode: number | null;
}

/**
 * Parsed information about a git worktree
 */
export interface WorktreeInfo {
	path: string;
	branch: string;
	commit: string;
}

/**
 * File change statistics from git status
 */
export interface FileChangeStats {
	modified: number;
	added: number;
	deleted: number;
	untracked: number;
	total: number;
}

/**
 * Branch upstream status
 * - 'active': Branch has an active upstream that exists
 * - 'gone': Branch had an upstream that no longer exists (merged and deleted)
 * - 'none': Branch has no upstream configured
 */
export type BranchUpstreamStatus = 'active' | 'gone' | 'none';

export interface ChangedFile {
	/** Porcelain XY status code, trimmed (e.g. `M`, `A`, `??`, `R`) */
	status: string;
	path: string;
}

export interface LastCommit {
	subject: string;
	/** Committer date relative to now, as git prints it (e.g. `3 hours ago`) */
	relativeDate: string;
}

/**
 * Branch details shown for the selected worktree (heavier than {@link WorktreeStatus}).
 */
export interface BranchDetails {
	/** Ref the branch is compared to (`origin/main`, `master`, …); null when there is none */
	baseRef: string | null;
	/** Commits on the branch that are not on `baseRef` */
	aheadOfBase: number;
	/** Commits on `baseRef` that are not on the branch */
	behindBase: number;
	/** Commits not yet on the upstream; null when the branch has no upstream */
	unpushed: number | null;
	lastCommit: LastCommit | null;
	changedFiles: ChangedFile[];
}

/**
 * The current branch's upstream, as reported by `git for-each-ref`
 */
export interface UpstreamTracking {
	status: BranchUpstreamStatus;
	/** Commits on the branch not yet on its upstream (0 when none/gone) */
	ahead: number;
}

/**
 * Git state of a worktree, gathered with one invocation of each git command
 */
export interface WorktreeStatus {
	branch: string;
	fileStats: FileChangeStats;
	hasUnpushedCommits: boolean;
	upstreamStatus: BranchUpstreamStatus;
}

/**
 * Result of a file copy operation
 */
export interface FileCopyResult {
	success: boolean;
	copiedFiles: string[];
	linkedFiles: string[];
	errors: string[];
}

/**
 * Result of a pattern matching operation
 */
export interface FileMatchResult {
	pattern: string;
	matches: string[];
}

/**
 * Result of grove creation operation
 */
export interface CreateGroveResult {
	success: boolean;
	metadata?: GroveMetadata;
	errors: string[];
}

/**
 * Result of grove closing operation
 */
export interface CloseGroveResult {
	success: boolean;
	errors: string[];
	message?: string;
}

/**
 * Result of closing a single worktree
 */
export interface CloseWorktreeResult {
	success: boolean;
	errors: string[];
	message?: string;
}

/**
 * Claude session result
 */
export interface ClaudeSessionResult {
	success: boolean;
	message: string;
	/** Short ID of the background session started (set by launchInstantSession). */
	sessionId?: string;
	/** Display name given to the background session via --name. */
	sessionName?: string;
}

/**
 * Data for creating/reading a grove context file
 */
export interface ContextData {
	name: string;
	createdAt: string;
	purpose?: string;
	repositories: Repository[];
	notes?: string;
}

/**
 * Merged configuration for a repository selection
 * Contains both root and project configs merged together
 */
export interface MergedGroveConfig {
	/** Final branch name template (project overrides root) */
	branchNameTemplate?: string;
	/** File patterns from root config (to copy from repo root) */
	rootFileCopyPatterns: FileCopyPatternEntry[];
	/** File patterns from project config (to copy from project folder) */
	projectFileCopyPatterns: FileCopyPatternEntry[];
	/** Init actions from root config */
	rootInitActions: string[];
	/** Init actions from project config */
	projectInitActions: string[];
	/**
	 * IDE configuration (project overrides root)
	 * Can be a reference like "@phpstorm" or a custom config
	 */
	ide?: GroveIDEConfig;
}

/**
 * Validation result for template variables
 */
export interface TemplateValidationResult {
	valid: boolean;
	invalidVars: string[];
	missingRequired: string[];
}

/**
 * Result from LLM grove name generation
 */
export interface GroveNameGenerationResult {
	/** The generated grove name (human-readable) */
	name: string;
	/** Suggested normalized version (may be empty if no suggestion) */
	normalizedSuggestion?: string;
}
