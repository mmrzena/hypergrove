/**
 * Terminal configuration for opening terminals
 */
export interface TerminalConfig {
	/** The terminal command to use (e.g., 'gnome-terminal', 'konsole') */
	command: string;
	/** Arguments to pass to the terminal, use {path} as placeholder for the directory */
	args: string[];
}

/**
 * Supported IDE types for "Open in IDE" feature
 * 'jetbrains-auto' will auto-detect the appropriate JetBrains IDE based on project files
 */
export type IDEType =
	| 'vscode'
	| 'phpstorm'
	| 'webstorm'
	| 'idea'
	| 'pycharm'
	| 'jetbrains-auto'
	| 'vim';

/**
 * Configuration for a specific IDE
 */
export interface IDEConfig {
	/** The IDE command to use (e.g., 'code', 'phpstorm') */
	command: string;
	/** Arguments to pass to the IDE, use {path} as placeholder for the directory */
	args: string[];
}

/**
 * Map of IDE types to their configurations
 */
export type IDEConfigs = Partial<Record<IDEType, IDEConfig>>;

/**
 * Identifier of a supported terminal emulator. Backs both the "open terminal"
 * and "launch/attach Claude" features via the terminal adapter registry
 * (`src/terminals/`). `custom` is an escape hatch for an unlisted terminal,
 * configured via {@link TerminalSettings.customCommand}.
 */
export type TerminalId =
	| 'herdr'
	| 'konsole'
	| 'kitty'
	| 'gnome-terminal'
	| 'iterm2'
	| 'terminal-app'
	| 'alacritty'
	| 'ghostty'
	| 'wezterm'
	| 'xfce4-terminal'
	| 'tilix'
	| 'terminator'
	| 'mate-terminal'
	| 'lxterminal'
	| 'urxvt'
	| 'xterm'
	| 'windows-terminal'
	| 'cmd'
	| 'custom';

/**
 * Supported terminal types for Claude sessions.
 * @deprecated Use {@link TerminalId}. Retained as an alias so existing
 * signatures keep compiling; the union now spans every supported terminal.
 */
export type ClaudeTerminalType = TerminalId;

/**
 * Per-terminal settings. The Claude session template lives here as a sub-setting
 * of the terminal (only meaningful for terminals with an editable template, e.g.
 * konsole/kitty). `customCommand`/`customArgs` apply only to the `custom` id.
 */
export interface TerminalSettings {
	/** Custom Claude session/layout template content (placeholders as below). */
	claudeSessionTemplate?: string;
	/** Command for the `custom` terminal id. */
	customCommand?: string;
	/** Args for the `custom` terminal id; use {path} for the directory. */
	customArgs?: string[];
}

/**
 * Template for Claude session/tabs file
 * Contains the file content with placeholders:
 * - ${WORKING_DIR}: Working directory path
 * - ${AGENT_COMMAND}: Agent command (e.g., 'claude' or 'claude --resume <id>')
 * - ${GROVE_NAME}: Full grove name
 * - ${GROVE_NAME_SHORT}: Shortened grove name (max 15 chars)
 * - ${WORKTREE_NAME}: Full worktree name
 * - ${WORKTREE_NAME_SHORT}: Shortened worktree name (max 15 chars)
 */
export interface ClaudeSessionTemplate {
	/** Template content with placeholders */
	content: string;
}

/**
 * Map of Claude terminal types to their session templates
 */
export type ClaudeSessionTemplates = Partial<Record<ClaudeTerminalType, ClaudeSessionTemplate>>;

/**
 * Plugin configuration stored in settings
 */
export interface PluginConfig {
	/** Plugin ID */
	pluginId: string;
	/** Whether the plugin is enabled */
	enabled: boolean;
	/** Plugin-specific settings */
	settings?: Record<string, unknown>;
}

export interface Settings {
	/**
	 * The working folder path where worktrees are created.
	 * This is different from the .grove folder which stores Grove's data.
	 */
	workingFolder: string;
	/**
	 * The terminal the user launches by default — single source of truth for both
	 * "open terminal" and "launch/attach Claude". Workspace-overridable (inherits
	 * from global like {@link selectedIDE}). Resolved against the terminal adapter
	 * registry (`src/terminals/`).
	 */
	selectedTerminal?: TerminalId;
	/**
	 * Per-terminal overrides keyed by terminal id. Holds the Claude session
	 * template (as a sub-setting of the terminal) and the custom command/args for
	 * the `custom` id.
	 */
	terminalConfigs?: Partial<Record<TerminalId, TerminalSettings>>;
	/**
	 * Terminal configuration detected on first startup.
	 * @deprecated Superseded by {@link selectedTerminal} + {@link terminalConfigs};
	 * read only for one-time migration, then removed.
	 */
	terminal?: TerminalConfig;
	/**
	 * Currently selected IDE type for "Open in IDE" feature.
	 * If not set, IDE opening will not work.
	 */
	selectedIDE?: IDEType;
	/**
	 * Custom IDE configurations.
	 * If not set for an IDE type, default configuration will be used.
	 */
	ideConfigs?: IDEConfigs;
	/**
	 * Currently selected terminal type for "Open in Claude" feature.
	 * @deprecated Superseded by {@link selectedTerminal}; read only for migration.
	 */
	selectedClaudeTerminal?: ClaudeTerminalType;
	/**
	 * Custom Claude session templates for different terminal types.
	 * @deprecated Superseded by {@link terminalConfigs}[id].claudeSessionTemplate;
	 * read only for one-time migration, then removed.
	 */
	claudeSessionTemplates?: ClaudeSessionTemplates;
	/**
	 * Prompt template used by the "Instant Claude" action to prefill the prompt
	 * for a background session (`claude --bg`). Opened in $EDITOR before
	 * dispatching so the user can edit it.
	 *
	 * The literal placeholder `{prompt}` marks where the editor caret should be
	 * placed (and is removed before launching). If omitted, the editor opens
	 * empty so the user can type a prompt.
	 */
	promptTemplate?: string;
	/**
	 * Whether LLM-powered features (grove name generation, etc.) are enabled.
	 * When disabled, the LLM is treated as unconfigured even if an API key is
	 * set. Defaults to enabled (true) when unset.
	 */
	llmEnabled?: boolean;
	/**
	 * OpenRouter API key for LLM features (grove name generation, etc.)
	 * Get your key at: https://openrouter.ai/keys
	 */
	openrouterApiKey?: string;
	/**
	 * LLM model to use for AI features
	 * Default: "anthropic/claude-3.5-haiku"
	 * Options: "anthropic/claude-3.5-sonnet", "openai/gpt-4o", etc.
	 */
	llmModel?: string;
	/**
	 * Site URL for OpenRouter tracking (optional)
	 * Only sent if explicitly configured - not sent by default
	 * Used for HTTP-Referer header
	 */
	llmSiteUrl?: string;
	/**
	 * App name for OpenRouter tracking (optional)
	 * Only sent if explicitly configured - not sent by default
	 * Used for X-Title header
	 */
	llmAppName?: string;
	/**
	 * Plugin configurations
	 * Each plugin can have its own enabled state and settings
	 */
	plugins?: PluginConfig[];
	/**
	 * Whether mouse control (clicking tiles to navigate) is enabled.
	 * This is a GLOBAL-only setting and is never read from a workspace
	 * settings file - it is always persisted to and read from the global
	 * ~/.grove/settings.json. Defaults to true (on) when unset.
	 */
	mouseControlEnabled?: boolean;
	/**
	 * The groves folder for which the user has already been offered the direnv
	 * whitelist trust prompt. Stored per-context so the prompt is shown at most
	 * once per folder (until the folder changes) — without it, declining would
	 * re-prompt on every launch in repo/workspace mode where the groves folder is
	 * derived automatically and the setup wizard never runs.
	 */
	direnvWhitelistPromptedFolder?: string;
}

export interface StorageConfig {
	/**
	 * The path to the .grove folder (defaults to ~/.grove)
	 */
	groveFolder: string;

	/**
	 * The path to the settings.json file
	 */
	settingsPath: string;

	/**
	 * The path to the repositories.json file
	 */
	repositoriesPath: string;

	/**
	 * The path to the groves index file
	 */
	grovesIndexPath: string;

	/**
	 * The path to the recent selections file
	 */
	recentSelectionsPath: string;

	/**
	 * The path to the sessions file (AI agent session tracking)
	 */
	sessionsPath: string;
}

export interface Repository {
	/**
	 * Absolute path to the repository root
	 */
	path: string;

	/**
	 * Repository name (derived from folder name)
	 */
	name: string;

	/**
	 * When the repository was registered
	 */
	registeredAt: string;

	/**
	 * Whether this repository is a monorepo with multiple projects
	 * When true, grove creation will allow selecting specific project folders
	 */
	isMonorepo?: boolean;
}

export interface RepositoriesData {
	/**
	 * List of registered repositories
	 */
	repositories: Repository[];
}

/**
 * Represents a repository selection for grove creation
 * Used to pass repository + optional project path to GroveService
 */
export interface RepositorySelection {
	/** The repository being selected */
	repository: Repository;
	/**
	 * Project folder path relative to repository root (for monorepos)
	 * When undefined, the entire repository is selected
	 */
	projectPath?: string;
}

/**
 * External reference attached to a worktree.
 * Links the worktree back to an item in an external system (e.g. an Asana task)
 * that the work was created for. Stored under `reference` in grove.json.
 */
export interface WorktreeReference {
	/** External system the reference points to */
	type: 'asana';
	/** Identifier of the referenced item (e.g. Asana task gid) */
	id: string;
	/** Canonical URL of the referenced item */
	url: string;
}

/**
 * Represents a worktree within a grove
 */
export interface Worktree {
	/**
	 * Stable, globally-unique identifier for this worktree (32-char random hex),
	 * analogous to the grove id and independent of the display name. Assigned at
	 * creation; legacy grove.json files written before this field existed are
	 * backfilled (and persisted) on read in GrovesService.readGroveMetadata().
	 */
	id: string;
	/**
	 * Display name for this worktree. Legacy grove.json files written before this
	 * field existed are backfilled on read in GrovesService.readGroveMetadata().
	 */
	name: string;
	/** Name of the repository */
	repositoryName: string;
	/** Path to the repository root */
	repositoryPath: string;
	/** Path to the worktree directory */
	worktreePath: string;
	/** Branch name for this worktree */
	branch: string;
	/**
	 * Project folder path relative to repository root (for monorepos)
	 * When set, indicates this worktree is for a specific project within a monorepo
	 */
	projectPath?: string;
	/**
	 * Status of initActions execution (if any were configured)
	 */
	initActionsStatus?: InitActionsStatus;
	/**
	 * Path of the worktree this one was forked from (branched off of), when created via "Fork".
	 * Used to display fork relationships as a tree in the grove detail view.
	 */
	forkedFromPath?: string;
	/**
	 * External reference this worktree was created from (e.g. an Asana task).
	 * Set when the grove/worktree name was resolved from an external item.
	 */
	reference?: WorktreeReference;
	/**
	 * Short ID of a background Claude session (`claude --bg`) launched for this
	 * worktree via "Instant Claude". Used to attach back with `claude attach <id>`.
	 */
	bgSessionId?: string;
	/**
	 * Display name given to the background Claude session via `--name`.
	 */
	bgSessionName?: string;
	/**
	 * Id of the Herdr space Grove opened for this worktree. Grove closes that space with the
	 * worktree only while the id still names a space with the worktree's label and folder
	 * (Herdr reuses ids after a restart).
	 */
	herdrWorkspaceId?: string;
	/**
	 * Whether this worktree already existed (created outside Grove, e.g. with
	 * plain `git worktree add`) and was adopted via `adopt-worktree`. Adopted
	 * worktrees keep their original folder and branch instead of the grove's
	 * naming scheme.
	 */
	adopted?: boolean;
	/**
	 * Whether this worktree has been closed (removed from disk but kept in metadata)
	 */
	closed?: boolean;
	/**
	 * Timestamp when the worktree was closed
	 */
	closedAt?: string;
}

/**
 * Status of initActions execution for a worktree
 */
export interface InitActionsStatus {
	/** Whether initActions were executed */
	executed: boolean;
	/** Whether all initActions succeeded */
	success: boolean;
	/** Timestamp when initActions were executed */
	executedAt: string;
	/** Log file name (stored in grove directory next to CONTEXT.md) */
	logFile: string;
	/** Number of actions that were configured */
	totalActions: number;
	/** Number of actions that succeeded */
	successfulActions: number;
	/** Error message if execution failed */
	errorMessage?: string;
}

/**
 * Reference to a grove stored in global groves index
 */
export interface GroveReference {
	/** Grove ID */
	id: string;
	/** Grove name */
	name: string;
	/** Path to the grove directory */
	path: string;
	/** Timestamp when the grove was created */
	createdAt: string;
	/** Timestamp when the grove was last updated */
	updatedAt: string;
}

/**
 * Global grove index stored in .grove/groves.json
 */
export interface GrovesIndex {
	/** List of grove references */
	groves: GroveReference[];
}

/**
 * Grove-specific metadata stored in {grove-folder}/grove.json
 */
export interface GroveMetadata {
	/** Grove ID */
	id: string;
	/** Grove name */
	name: string;
	/** Short identifier (5-char hash) used for worktree/branch naming */
	identifier?: string;
	/** List of worktrees in this grove */
	worktrees: Worktree[];
	/** Timestamp when the grove was created */
	createdAt: string;
	/** Timestamp when the grove was last updated */
	updatedAt: string;
}

/**
 * Represents a recently used repository/project selection
 * Stored in ~/.grove/recent.json
 */
export interface RecentSelection {
	/** Repository path */
	repositoryPath: string;
	/** Repository name */
	repositoryName: string;
	/**
	 * Project folder path for monorepos (undefined for whole repo)
	 */
	projectPath?: string;
	/** When this selection was last used */
	lastUsedAt: string;
}

/**
 * Container for recent selections
 */
export interface RecentSelectionsData {
	/** List of recent selections, ordered by most recent first */
	selections: RecentSelection[];
}

/**
 * IDE configuration for grove repo config
 * Can be either a reference to a global IDE (e.g., "@phpstorm") or a custom config
 */
export type GroveIDEConfig =
	| `@${IDEType}` // Reference to global IDE config (e.g., "@phpstorm", "@vscode")
	| IDEConfig; // Custom IDE config with command and args

/**
 * Mode for file copy pattern entries.
 * - "copy": Copy the file to the worktree (default)
 * - "link": Create a symbolic link in the worktree pointing to the source file
 */
export type FileCopyMode = 'copy' | 'link';

/**
 * A file copy pattern entry in grove config.
 * Can be either:
 * - A string (glob pattern, defaults to copy mode)
 * - A tuple [glob, mode] where mode is "copy" or "link"
 */
export type FileCopyPatternEntry = string | [string, FileCopyMode];

/**
 * Grove repository configuration stored in .grove.json and .grove.local.json
 * within individual repositories
 */
export interface GroveRepoConfig {
	/**
	 * Branch name template for creating worktrees in this repository
	 * Must contain ${GROVE_NAME} placeholder which will be replaced with normalized grove name
	 * Example: "grove/${GROVE_NAME}" or "feature/${GROVE_NAME}-work"
	 */
	branchNameTemplate?: string;
	/**
	 * File patterns (glob) to copy or symlink from repository to worktrees when creating groves.
	 * Each entry can be:
	 * - A string (glob pattern) - files will be copied (default behavior)
	 * - A tuple [glob, mode] where mode is "copy" or "link" (symlink)
	 * Example: ['.gitignore', ['.env.example', 'copy'], ['config/*.json', 'link']]
	 */
	fileCopyPatterns?: FileCopyPatternEntry[];
	/**
	 * Actions to run after creating worktrees (not implemented yet)
	 */
	initActions?: string[];
	/**
	 * IDE configuration for this repository/project
	 * Can be either:
	 * - A reference to a global IDE: "@vscode", "@phpstorm", "@webstorm", "@idea", "@vim"
	 * - A custom IDE config: { command: "code", args: ["{path}"] }
	 * When set, this IDE will be used instead of the default IDE from settings
	 */
	ide?: GroveIDEConfig;
	/**
	 * Custom Claude session templates for different terminal types.
	 * Templates support placeholders:
	 * - ${WORKING_DIR}: Working directory path
	 * - ${AGENT_COMMAND}: Agent command (e.g., 'claude' or 'claude --resume <id>')
	 * - ${GROVE_NAME}: Full grove name
	 * - ${GROVE_NAME_SHORT}: Shortened grove name (max 15 chars)
	 * - ${WORKTREE_NAME}: Full worktree name
	 * - ${WORKTREE_NAME_SHORT}: Shortened worktree name (max 15 chars)
	 * When set, these templates will be used instead of global templates from settings.
	 */
	claudeSessionTemplates?: ClaudeSessionTemplates;
	/**
	 * Prompt template used by the "Instant Claude" action to prefill the prompt
	 * for a background session (`claude --bg`) started from this repository/
	 * project. Overrides the global/workspace `promptTemplate` setting. The
	 * literal placeholder `{prompt}` marks where the editor caret should be
	 * placed (and is removed before launching).
	 */
	promptTemplate?: string;
}

/**
 * Workspace configuration stored in .grove.workspace.json
 * Defines a localized grove workspace with its own repositories and groves
 */
export interface WorkspaceConfig {
	/**
	 * Stable unique identifier for this workspace. Persisted here (and in the
	 * central index) so a workspace moved/cloned to a new path is recognized by
	 * id instead of producing a duplicate record. Optional for backward
	 * compatibility; generated on first launch after this was introduced.
	 */
	id?: string;
	/**
	 * Workspace name (for display and tracking)
	 */
	name: string;
	/**
	 * Version of the workspace config format
	 */
	version: string;
	/**
	 * Path to folder where groves are stored (relative to workspace root or absolute)
	 * Default: "./groves"
	 */
	grovesFolder: string;
}

/**
 * Reference to a tracked grove location stored in global ~/.grove/workspaces.json.
 * Covers both full workspaces (with a .grove.workspace.json marker) and
 * repo-scoped repositories (data in <repo>/.grove, no marker), distinguished by
 * the `type` field so all tracking lives in one place.
 */
export interface WorkspaceReference {
	/**
	 * Stable unique identifier shared with the location's own marker (workspace
	 * config / repo id file). Used to dedupe when a location moves to a new path.
	 * Optional for backward compatibility with pre-existing records.
	 */
	id?: string;
	/**
	 * Display name (workspace name, or repo folder name)
	 */
	name: string;
	/**
	 * Absolute path to the location root (workspace root or repository root)
	 */
	path: string;
	/**
	 * Whether this is a full workspace or a repo-scoped repository.
	 * Optional for backward compatibility; treated as 'workspace' when absent.
	 */
	type?: 'workspace' | 'repo';
	/**
	 * Timestamp when the location was last used/accessed
	 */
	lastUsedAt: string;
}

/**
 * Global location tracking stored in ~/.grove/workspaces.json
 */
export interface WorkspacesData {
	/**
	 * List of tracked location references (workspaces and repos)
	 */
	workspaces: WorkspaceReference[];
}

/**
 * Resolved workspace context
 * Represents either a workspace or global context
 */
export interface WorkspaceContext {
	/**
	 * Type of context:
	 * - 'workspace': inside a directory with .grove.workspace.json
	 * - 'repo': outside a workspace but inside a git repository (implicit
	 *   per-repo workspace; data stored in <repo>/.grove)
	 * - 'global': not in a workspace or git repo (data in ~/.grove)
	 */
	type: 'workspace' | 'global' | 'repo';
	/**
	 * Workspace configuration (only when type is 'workspace')
	 */
	config?: WorkspaceConfig;
	/**
	 * Absolute path to workspace root (only when type is 'workspace')
	 */
	workspacePath?: string;
	/**
	 * Absolute path to the git repository root (only when type is 'repo')
	 */
	repoPath?: string;
	/**
	 * Repository name derived from the repo folder (only when type is 'repo')
	 */
	repoName?: string;
	/**
	 * Absolute path to .grove folder (workspace/.grove or ~/.grove)
	 */
	groveFolder: string;
	/**
	 * Absolute path to groves storage folder
	 * For workspace: resolved from workspace config's grovesFolder
	 * For global: from settings.workingFolder
	 */
	grovesFolder?: string;
}

/**
 * AI Agent Types
 * Supported AI coding assistants that can report session status to Grove
 */
export type AgentType = 'claude' | 'gemini' | 'codex' | 'custom';

/**
 * Session Status
 * Represents the current state of an AI agent session
 * - active: Agent is currently processing/working
 * - idle: Waiting for user input (session still running)
 * - attention: Needs user action (permission, input, etc.)
 * - closed: Session has been closed/terminated (SessionEnd fired)
 * - suspended: An interactive session no longer reported live by
 *   `claude agents --json` (e.g. its terminal was closed) but kept in Grove so it
 *   can be resumed. See {@link SessionPresence}.
 * - error: Session encountered an error
 */
export type SessionStatus = 'active' | 'idle' | 'attention' | 'closed' | 'suspended' | 'error';

/**
 * Whether a session is currently backed by a live process.
 *
 * - open: actively opened — reported by `claude agents --json`.
 * - suspended: not reported by `claude agents --json` (its terminal was closed),
 *   but retained by Grove so it can be resumed. Only non-background sessions are
 *   suspended; background sessions are archived when they leave the live list.
 *
 * This is intentionally separate from {@link SessionStatus} (the live activity
 * state: idle/busy/…) to avoid conflating "is the process attached" with "what is
 * the session doing".
 */
export type SessionPresence = 'open' | 'suspended';

/**
 * Individual AI agent session
 * Tracks a single AI coding session within a workspace/grove
 */
export interface AgentSession {
	/** Unique session identifier (UUID or agent-specific ID) */
	sessionId: string;
	/** Which AI agent is running this session */
	agentType: AgentType;
	/** Which grove this session belongs to (null if not in a grove) */
	groveId: string | null;
	/** Absolute path where session is running */
	workspacePath: string;
	/** Specific worktree path if applicable */
	worktreePath: string | null;
	/** Current session status */
	status: SessionStatus;
	/**
	 * Whether the session is actively opened (live in `claude agents --json`) or
	 * suspended (no longer live but retained for resuming). Populated during
	 * reconciliation; absent for legacy entries written before this field existed.
	 */
	presence?: SessionPresence;
	/**
	 * Session kind as reported by `claude agents --json`: 'interactive' (a normal
	 * terminal session) or 'background' (`claude --bg`). Captured while the session
	 * is live so reconciliation can tell, once it leaves the live list, whether to
	 * suspend it (interactive) or archive it (background).
	 */
	kind?: string;
	/** Display name (set via `--name` or auto-generated), captured while live. */
	name?: string;
	/** Last update timestamp (ISO format) */
	lastUpdate: string;
	/** Whether the process is currently running */
	isRunning: boolean;
	/**
	 * Whether Grove considers this session archived. A session becomes archived
	 * either when the user archives it from the grove, or when it is no longer
	 * reported by `claude agents --json`. Archived sessions are kept in the
	 * registry but hidden from the UI.
	 */
	archived?: boolean;
	/** Additional agent-specific metadata */
	metadata?: {
		/** Git branch */
		branch?: string;
		/** Project name for display */
		projectName?: string;
		/** When session started (ISO timestamp) */
		startedAt?: string;
		/** Last user/agent activity (ISO timestamp) */
		lastActivity?: string;
		/** Agent-specific data */
		[key: string]: unknown;
	};
}

/**
 * Session index grouped by workspace for fast lookup
 * Provides multiple ways to query sessions efficiently
 */
export interface SessionsIndex {
	/** Sessions indexed by workspace path */
	byWorkspace: Record<string, AgentSession[]>;
	/** Sessions indexed by grove ID */
	byGrove: Record<string, AgentSession[]>;
	/** Sessions indexed by session ID */
	bySessionId: Record<string, AgentSession>;
	/** When the index was last cleaned up */
	lastCleanup: string;
}

/**
 * Sessions data file structure
 * Stored in ~/.grove/sessions.json
 */
export interface SessionsData {
	/** List of all tracked sessions */
	sessions: AgentSession[];
	/** Data format version for future migrations */
	version: string;
	/** When the file was last updated (ISO timestamp) */
	lastUpdated: string;
}
