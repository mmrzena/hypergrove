import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Box, Text, useInput } from 'ink';

import path from 'path';

import { useService } from '../../di/index.js';
import {
	agentSessionOpenLabel,
	useAgentSessionLauncher,
} from '../../hooks/useAgentSessionLauncher.js';
import { useBranchDetails } from '../../hooks/useBranchDetails.js';
import { useMergeRequestStatus } from '../../hooks/useMergeRequestStatus.js';
import { useSessionTitles } from '../../hooks/useSessionTitles.js';
import { useWorktreeSpaces } from '../../hooks/useWorktreeSpaces.js';
import { useFocusedGrove } from '../../navigation/FocusedGroveContext.js';
import { useNavigation } from '../../navigation/useNavigation.js';
import { countChangedFiles } from '../../services/GitService.js';
import {
	getIDEDisplayName,
	openIDEInPath,
	openTerminalInPath,
	resolveIDEForPath,
	resolveTerminalId,
} from '../../services/index.js';
import {
	AsanaPluginToken,
	BackgroundSessionServiceToken,
	ClaudeSessionServiceToken,
	GitServiceToken,
	GroveConfigServiceToken,
	GroveServiceToken,
	GrovesServiceToken,
	SessionLauncherServiceToken,
	SettingsServiceToken,
} from '../../services/tokens.js';
import type {
	BranchDetails,
	ChangedFile,
	FileChangeStats,
	WorktreeStatus,
} from '../../services/types.js';
import type { IGroveConfigService } from '../../storage/GroveConfigService.js';
import type { Settings, Worktree, WorktreeReference } from '../../storage/types.js';
import { isInsideHerdr, isOwnHerdrSpace, openWorktreeSpace } from '../../terminals/herdrSpace.js';
import { setBounded } from '../../utils/boundedSet.js';
import {
	type ClaudeAgentInfo,
	agentsForWorktree,
	shortSessionId,
} from '../../utils/claudeAgents.js';
import { groveFocusCommand } from '../../utils/groveFocusCommand.js';
import { parseAsanaTaskUrl } from '../../utils/index.js';
import { openUrl } from '../../utils/links.js';
import { formatWorktreeRepo } from '../../utils/worktreeLabel.js';
import { AgentSessionRow, DominantStatusCell } from '../AgentSessionIndicator.js';
import { useAgentSessions } from '../AgentSessionsContext.js';
import { AsanaReferenceCell } from '../AsanaReferenceCell.js';
import TextInput from '../GroveTextInput.js';
import { MergeRequestCell, MergeabilityCell } from '../MergeRequestCell.js';
import type { KeyHintItem } from '../ui/KeyBar.js';
import { PANE_BORDER_ROWS, Pane, PaneSection } from '../ui/Pane.js';
import {
	MenuList,
	RowCursor,
	SelectableRows,
	cycleIndex,
	scrollWindow,
} from '../ui/SelectableRows.js';

interface WorktreeDetails {
	worktree: Worktree;
	branch: string;
	/** Undefined while loading, and for closed worktrees (no longer on disk). */
	stats?: Omit<WorktreeStatus, 'branch'>;
	/** Nesting depth in the fork tree (0 = root, >0 = forked from another worktree) */
	depth: number;
	/**
	 * For each ancestor level (one entry per level above the immediate parent), whether a vertical
	 * guide line should be drawn — i.e. that ancestor still has siblings appearing below this row.
	 * Length is `depth - 1`.
	 */
	ancestorGuides: boolean[];
	/** Whether this worktree is the last child of its parent (controls └─ vs ├─). */
	isLastChild: boolean;
}

/**
 * Order worktrees so forks appear directly beneath the worktree they were forked from, and compute
 * the tree-guide metadata for each (nesting depth, which ancestor lines continue, and whether the
 * node is the last child). Roots and siblings keep their original relative order. Forks whose
 * parent is missing from the grove are treated as roots.
 */
function orderWorktreesAsTree(details: WorktreeDetails[]): WorktreeDetails[] {
	const byPath = new Map<string, WorktreeDetails>();
	for (const d of details) {
		byPath.set(d.worktree.worktreePath, d);
	}

	const childrenOf = new Map<string, WorktreeDetails[]>();
	const roots: WorktreeDetails[] = [];
	for (const d of details) {
		const parentPath = d.worktree.forkedFromPath;
		if (parentPath && byPath.has(parentPath)) {
			const siblings = childrenOf.get(parentPath) ?? [];
			siblings.push(d);
			childrenOf.set(parentPath, siblings);
		} else {
			roots.push(d);
		}
	}

	const ordered: WorktreeDetails[] = [];
	const visit = (
		detail: WorktreeDetails,
		depth: number,
		ancestorGuides: boolean[],
		isLastChild: boolean
	) => {
		ordered.push({ ...detail, depth, ancestorGuides, isLastChild });

		const children = childrenOf.get(detail.worktree.worktreePath) ?? [];
		// A child's ancestor guides are this node's guides plus, for non-root parents, whether this
		// node continues (has a sibling below). Roots are not connected by a left-hand guide line.
		const childGuides = depth === 0 ? [] : [...ancestorGuides, !isLastChild];
		children.forEach((child, index) => {
			visit(child, depth + 1, childGuides, index === children.length - 1);
		});
	};
	roots.forEach((root, index) => {
		visit(root, 0, [], index === roots.length - 1);
	});

	return ordered;
}

function treePrefix(detail: WorktreeDetails): string {
	if (detail.depth === 0) {
		return '';
	}
	const guides = detail.ancestorGuides.map((draw) => (draw ? '│ ' : '  ')).join('');
	return `${guides}${detail.isLastChild ? '└─' : '├─'}`;
}

function formatFileStats(stats: FileChangeStats): string {
	const parts: string[] = [];
	if (stats.modified > 0) parts.push(`${stats.modified} modified`);
	if (stats.added > 0) parts.push(`${stats.added} added`);
	if (stats.deleted > 0) parts.push(`${stats.deleted} deleted`);
	if (stats.untracked > 0) parts.push(`${stats.untracked} untracked`);

	return parts.join(', ');
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
	return (
		<Box flexShrink={0}>
			<Box width={8} flexShrink={0}>
				<Text dimColor>{label}</Text>
			</Box>
			<Box flexShrink={1}>{children}</Box>
		</Box>
	);
}

const MAX_CHANGED_FILES = 5;

const CHANGE_COLORS: Record<string, string> = { M: 'yellow', A: 'green', D: 'red', R: 'cyan' };

function ChangedFiles({ files }: { files: ChangedFile[] }) {
	if (files.length === 0) {
		return null;
	}
	const hidden = files.length - MAX_CHANGED_FILES;
	return (
		<Box flexDirection="column" flexShrink={0} marginLeft={8}>
			{files.slice(0, MAX_CHANGED_FILES).map((file) => (
				<Box key={file.path} height={1}>
					<Box width={3} flexShrink={0}>
						<Text color={CHANGE_COLORS[file.status[0]]} dimColor={file.status === '??'}>
							{file.status}
						</Text>
					</Box>
					<Text dimColor wrap="truncate-start">
						{file.path}
					</Text>
				</Box>
			))}
			{hidden > 0 && <Text dimColor>+{hidden} more</Text>}
		</Box>
	);
}

function SyncRow({ details }: { details: BranchDetails }) {
	const { baseRef, aheadOfBase, behindBase, unpushed } = details;
	if (!baseRef && unpushed === null) {
		return null;
	}
	return (
		<InfoRow label="Sync">
			<Text wrap="truncate-end">
				{baseRef && (
					<>
						<Text color={aheadOfBase > 0 ? 'cyan' : undefined} dimColor={aheadOfBase === 0}>
							↑{aheadOfBase}
						</Text>{' '}
						<Text color={behindBase > 0 ? 'yellow' : undefined} dimColor={behindBase === 0}>
							↓{behindBase}
						</Text>
						<Text dimColor> vs {baseRef}</Text>
					</>
				)}
				{baseRef && unpushed !== null && <Text dimColor> · </Text>}
				{unpushed !== null &&
					(unpushed > 0 ? (
						<Text color="yellow">{unpushed} unpushed</Text>
					) : (
						<Text dimColor>pushed</Text>
					))}
			</Text>
		</InfoRow>
	);
}

type SpaceState = 'here' | 'open';

function WorktreeInfo({
	detail,
	space,
	asanaEnabled = false,
	onAttachAsana,
}: {
	detail: WorktreeDetails;
	space?: SpaceState;
	asanaEnabled?: boolean;
	onAttachAsana?: () => void;
}) {
	const isClosed = detail.worktree.closed === true;
	const branchDetails = useBranchDetails(isClosed ? undefined : detail.worktree.worktreePath);
	const mr = useMergeRequestStatus(
		isClosed ? undefined : detail.worktree.repositoryPath,
		detail.branch,
		!isClosed
	);
	if (isClosed) {
		return (
			<Box flexDirection="column" flexShrink={0}>
				<Text dimColor>Closed worktree</Text>
				<InfoRow label="Branch">
					<Text dimColor wrap="truncate-end">
						{detail.branch}
					</Text>
				</InfoRow>
			</Box>
		);
	}

	const { stats } = detail;
	// Branch details refresh while shown; the list's stats load once.
	const fileStats = branchDetails ? countChangedFiles(branchDetails.changedFiles) : stats?.fileStats;
	const hasChanges = (fileStats?.total ?? 0) > 0;

	return (
		<Box flexDirection="column" flexShrink={0}>
			<InfoRow label="Repo">
				<Text wrap="truncate-end">{formatWorktreeRepo(detail.worktree)}</Text>
			</InfoRow>
			<InfoRow label="Branch">
				<Text color="yellow" wrap="truncate-end">
					{detail.branch}
					{stats?.upstreamStatus === 'gone' && <Text color="green"> (merged)</Text>}
				</Text>
			</InfoRow>
			<InfoRow label="Files">
				{fileStats ? (
					<>
						<Text color={hasChanges ? 'yellow' : 'green'}>
							{hasChanges ? `${fileStats.total} changed` : 'clean'}
						</Text>
						{hasChanges && (
							<Text dimColor wrap="truncate-end">
								{' '}
								({formatFileStats(fileStats)})
							</Text>
						)}
						{!branchDetails && stats?.hasUnpushedCommits && (
							<Text color="yellow"> · unpushed commits</Text>
						)}
					</>
				) : (
					<Text dimColor>checking…</Text>
				)}
			</InfoRow>
			{branchDetails && <ChangedFiles files={branchDetails.changedFiles} />}
			{branchDetails && <SyncRow details={branchDetails} />}
			{branchDetails?.lastCommit && (
				<InfoRow label="Commit">
					<Text wrap="truncate-end">
						{branchDetails.lastCommit.subject}
						<Text dimColor> · {branchDetails.lastCommit.relativeDate}</Text>
					</Text>
				</InfoRow>
			)}
			{mr && (
				<InfoRow label="MR">
					<MergeRequestCell mr={mr} />
				</InfoRow>
			)}
			{mr && (
				<Box marginLeft={8} flexShrink={0}>
					<MergeabilityCell mr={mr} />
				</Box>
			)}
			{space && (
				<InfoRow label="Space">
					{space === 'here' ? (
						<Text color="cyan">this Herdr space</Text>
					) : (
						<Text dimColor>open in Herdr</Text>
					)}
				</InfoRow>
			)}
			{detail.worktree.reference?.type === 'asana' ? (
				<AsanaReferenceCell url={detail.worktree.reference.url} />
			) : asanaEnabled ? (
				<AsanaReferenceCell onAttach={onAttachAsana} />
			) : null}
			{detail.worktree.initActionsStatus && (
				<InfoRow label="Init">
					<Text color={detail.worktree.initActionsStatus.success ? 'green' : 'red'}>
						{detail.worktree.initActionsStatus.success ? '✓' : '✗'}{' '}
						{detail.worktree.initActionsStatus.successfulActions}/
						{detail.worktree.initActionsStatus.totalActions} actions succeeded
					</Text>
				</InfoRow>
			)}
		</Box>
	);
}

function WorktreeListRow({
	detail,
	selected,
	focused,
	sessions,
	space,
}: {
	detail: WorktreeDetails;
	selected: boolean;
	focused: boolean;
	sessions: ClaudeAgentInfo[];
	space?: SpaceState;
}) {
	const isClosed = detail.worktree.closed === true;
	const prefix = treePrefix(detail);

	return (
		<Box height={1}>
			<RowCursor selected={selected} focused={focused} />
			{prefix && (
				<Box flexShrink={0}>
					<Text color="gray">{prefix}</Text>
				</Box>
			)}
			<DominantStatusCell sessions={sessions} />
			<Box flexGrow={1} flexShrink={1} flexBasis={0}>
				<Text
					bold={selected}
					color={isClosed ? 'gray' : selected && focused ? 'cyan' : undefined}
					wrap="truncate-end"
				>
					{detail.worktree.name}
				</Text>
			</Box>
			{space && (
				<Box flexShrink={0} marginLeft={1}>
					<Text color={space === 'here' ? 'cyan' : 'gray'}>{space === 'here' ? '◆' : '◇'}</Text>
				</Box>
			)}
			<Box flexShrink={0} marginLeft={1}>
				<WorktreeRowStatus detail={detail} />
			</Box>
		</Box>
	);
}

function WorktreeRowStatus({ detail }: { detail: WorktreeDetails }) {
	if (detail.worktree.closed) {
		return <Text dimColor>closed</Text>;
	}
	const { stats } = detail;
	if (!stats) {
		return <Text dimColor>…</Text>;
	}
	if (stats.upstreamStatus === 'gone') {
		return <Text color="green">merged</Text>;
	}
	const changed = stats.fileStats.total;
	return (
		<Text>
			{stats.hasUnpushedCommits && <Text color="yellow">↑ </Text>}
			{changed > 0 ? <Text color="yellow">●{changed}</Text> : <Text dimColor>✓</Text>}
		</Text>
	);
}

const SUBMENU_TITLES: Record<'launch' | 'session' | 'archiveConfirm', string> = {
	launch: 'Launch Claude',
	session: 'Session actions',
	archiveConfirm: 'Terminate this session?',
};

interface GrovePanesProps {
	groveId: string;
	focusWorktreeName?: string;
	/** When focusing a worktree on (re)mount, restore this action-list cursor (else 0). */
	focusActionIndex?: number;
	active: boolean;
	height: number;
	listWidth: number;
	onExit?: () => void;
	onFocus?: () => void;
	/** Focus mode: leave it for the full grove list (esc then no longer leaves the grove). */
	onShowAllGroves?: () => void;
	renderFrame: (panes: React.ReactNode, hints: KeyHintItem[]) => React.ReactNode;
}

const STATS_TTL_MS = 10000;
const STATS_CACHE_LIMIT = 200;
const RESULT_MESSAGE_MS = 2000;
const statsCache = new Map<string, { status: WorktreeStatus; fetchedAt: number }>();

function cachedStats(worktree: Worktree): Pick<WorktreeDetails, 'branch' | 'stats'> {
	const cached = statsCache.get(worktree.worktreePath)?.status;
	if (!cached) {
		return { branch: worktree.branch };
	}
	const { branch, ...stats } = cached;
	return { branch, stats };
}

/**
 * Get the path to open for a worktree (including project path for monorepos)
 */
function getWorktreePath(worktree: Worktree): string {
	if (worktree.projectPath) {
		return path.join(worktree.worktreePath, worktree.projectPath);
	}
	return worktree.worktreePath;
}

/**
 * Get the effective IDE config for a worktree
 */
async function getIDEConfigForWorktree(
	groveConfigService: IGroveConfigService,
	worktree: Worktree,
	settings: Settings,
	targetPath: string
) {
	// Check if the worktree's repository has an IDE config in .grove.json
	const repoIDEConfig = groveConfigService.getIDEConfigForSelection(
		worktree.repositoryPath,
		worktree.projectPath
	);

	if (repoIDEConfig) {
		// If it's a reference to a global IDE type (e.g., "@phpstorm")
		if ('ideType' in repoIDEConfig) {
			const { resolvedType, config } = await resolveIDEForPath(
				repoIDEConfig.ideType,
				targetPath,
				settings.ideConfigs
			);
			return { config, resolvedType };
		}
		// If it's a custom IDE config
		return { config: repoIDEConfig.ideConfig };
	}

	// Fall back to the default IDE from settings
	if (!settings.selectedIDE) {
		return { config: undefined };
	}
	const { resolvedType, config } = await resolveIDEForPath(
		settings.selectedIDE,
		targetPath,
		settings.ideConfigs
	);
	return { config, resolvedType };
}

/**
 * The active mode of the grove panes, modelled as one discriminated union so
 * invalid combinations (e.g. the init-log viewer open while the Claude submenu is active) are
 * unrepresentable. Plain cursor state (selectedIndex / selectedActionIndex / submenuIndex) and
 * fetched data live outside this union — they persist across modes, like the worktree list cursor.
 *
 * - `list`        — multi-worktree list (the base view when there is more than one worktree).
 * - `actions`     — focus on the detail pane (Claude rows + actions). Always the mode in
 *                   single-worktree groves.
 * - `claudeSubmenu` — the Claude launch / per-session / archive-confirm submenu.
 * - `asanaAttach` — the "paste the Asana task URL" prompt.
 * - `initLog`     — the init-actions log viewer.
 */
type UIMode =
	| { type: 'list' }
	| { type: 'actions' }
	| { type: 'claudeSubmenu'; mode: 'launch' | 'session' | 'archiveConfirm'; sessionId?: string }
	| { type: 'asanaAttach'; worktreePath: string; input: string; error: string; busy: boolean }
	| { type: 'initLog'; content: string };

export function GrovePanes({
	groveId,
	focusWorktreeName,
	focusActionIndex,
	active,
	height,
	listWidth,
	onExit,
	onFocus,
	onShowAllGroves,
	renderFrame,
}: GrovePanesProps) {
	const { goHome, navigate, replace } = useNavigation();
	const focusedGroveId = useFocusedGrove().groveId;
	const gitService = useService(GitServiceToken);
	const claudeSessionService = useService(ClaudeSessionServiceToken);
	const sessionLauncherService = useService(SessionLauncherServiceToken);
	const backgroundSessionService = useService(BackgroundSessionServiceToken);
	const groveConfigService = useService(GroveConfigServiceToken);
	const grovesService = useService(GrovesServiceToken);
	const groveService = useService(GroveServiceToken);
	const settingsService = useService(SettingsServiceToken);
	const asanaPlugin = useService(AsanaPluginToken);
	const asanaEnabled = asanaPlugin.isEnabled();
	const [loading, setLoading] = useState(true);
	const [groveName, setGroveName] = useState('');
	const [worktreeDetails, setWorktreeDetails] = useState<WorktreeDetails[]>([]);
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [error, setError] = useState<string | null>(null);
	const [resultMessage, setResultMessage] = useState<string | null>(null);
	// The active mode. Plain cursors (below) persist across mode changes.
	const [uiMode, setUIMode] = useState<UIMode>({ type: 'list' });
	// Cursor into the combined worktree-actions list (Claude rows + worktreeActions).
	const [selectedActionIndex, setSelectedActionIndex] = useState(0);
	// Cursor into the active Claude submenu's options.
	const [submenuIndex, setSubmenuIndex] = useState(0);
	// Live + suspended Claude sessions, polled centrally (see AgentSessionsProvider).
	const {
		sessions: agentSessions,
		refresh: refreshAgentSessions,
		removeSession: removeAgentSession,
	} = useAgentSessions();
	const openAgentSession = useAgentSessionLauncher();
	// Launching a Claude session blocks (spawnSync / $EDITOR), which freezes the
	// Ink render loop. We show a loading screen first and run the blocking work
	// from an effect on the next tick, so the feedback paints before we block.
	const [launchingMessage, setLaunchingMessage] = useState<string | null>(null);
	const launchRunnerRef = useRef<(() => void | Promise<void>) | null>(null);

	// Whether closed worktrees are shown. Defaults to hidden and is not persisted.
	const [showClosed, setShowClosed] = useState(false);

	// Single-worktree groves keep focus on the detail pane. Computed early because the mode
	// helpers below depend on it.
	const isSingleWorktreeMode = worktreeDetails.length === 1;
	const sessionTitles = useSessionTitles(agentSessions);
	const worktreeSpaces = useWorktreeSpaces(
		worktreeDetails.filter((d) => !d.worktree.closed).map((d) => d.worktree)
	);
	const spaceOf = (worktree: Worktree): SpaceState | undefined => {
		const id = worktreeSpaces.get(worktree.worktreePath);
		if (!id) {
			return undefined;
		}
		return isOwnHerdrSpace(id) ? 'here' : 'open';
	};

	// Return focus to the selected worktree's detail pane after closing the Claude submenu,
	// init-log viewer or Asana attach prompt. Cursor state is intentionally preserved.
	// Backing out of the detail itself (to the worktree list / groves column) is handled by the
	// 'actions' Esc branch.
	const returnToDetail = () => {
		setUIMode({ type: 'actions' });
	};

	// Before navigating to a worktree sub-screen (fork / close / archived sessions), stamp the
	// selected worktree AND the current action-list cursor into the groveDetail history entry.
	// The navigation layer pushes the just-replaced entry to history, so goBack() restores the
	// worktree's detail (focus opens its actions) with the same action row still selected instead
	// of the bare list. Single-worktree mode opens its inline detail regardless.
	const focusSelectedOnReturn = () => {
		const selected = worktreeDetails[selectedIndex]?.worktree;
		if (selected) {
			replace('groveDetail', {
				groveId,
				focusWorktreeName: selected.name,
				focusActionIndex: selectedActionIndex,
			});
		}
	};

	// Layout effect: the metadata part is synchronous, so the panes render without a loading frame.
	useLayoutEffect(() => {
		let cancelled = false;

		async function loadDetails() {
			try {
				const groveRef = grovesService.getGroveById(groveId);
				if (!groveRef) {
					setError('Grove not found');
					setLoading(false);
					return;
				}

				setGroveName(groveRef.name);

				const metadata = grovesService.readGroveMetadata(groveRef.path);
				if (!metadata) {
					setError('Grove metadata not found');
					setLoading(false);
					return;
				}

				// Render from metadata immediately; git stats (seconds per worktree in big repos)
				// are filled in below as each worktree's commands finish.
				const details = orderWorktreesAsTree(
					metadata.worktrees.map((worktree) => ({
						worktree,
						...cachedStats(worktree),
						depth: 0,
						ancestorGuides: [],
						isLastChild: true,
					}))
				);
				setWorktreeDetails(details);
				void loadWorktreeStats(metadata.worktrees.filter((w) => !w.closed));

				// If focusWorktreeName is provided, select that worktree and show actions
				if (focusWorktreeName && details.length > 1) {
					const focusIndex = details.findIndex(
						(d) => !d.worktree.closed && d.worktree.name === focusWorktreeName
					);
					if (focusIndex !== -1) {
						setSelectedIndex(focusIndex);
						setUIMode({ type: 'actions' });
						setSelectedActionIndex(focusActionIndex ?? 0);
					} else {
						// Fallback: select first non-closed worktree
						const firstOpenIndex = details.findIndex((d) => !d.worktree.closed);
						if (firstOpenIndex !== -1) {
							setSelectedIndex(firstOpenIndex);
						}
					}
				} else {
					// Set initial selection to first non-closed worktree
					const firstOpenIndex = details.findIndex((d) => !d.worktree.closed);
					if (firstOpenIndex !== -1) {
						setSelectedIndex(firstOpenIndex);
					}
					// Single-worktree groves show their actions inline from the start.
					if (details.length === 1) {
						setUIMode({ type: 'actions' });
						// Restore the action cursor when returning from a sub-screen.
						if (focusActionIndex !== undefined) {
							setSelectedActionIndex(focusActionIndex);
						}
					}
				}
				setLoading(false);
			} catch (err) {
				const errorMsg = err instanceof Error ? err.message : 'Unknown error';
				setError(errorMsg);
				setLoading(false);
			}
		}

		async function loadWorktreeStats(worktrees: Worktree[]) {
			await Promise.all(
				worktrees.map(async (worktree) => {
					const path = worktree.worktreePath;
					const cached = statsCache.get(path);
					if (cached && Date.now() - cached.fetchedAt < STATS_TTL_MS) {
						return;
					}
					let status: WorktreeStatus;
					try {
						status = await gitService.getWorktreeStatus(path);
					} catch {
						return;
					}
					setBounded(statsCache, path, { status, fetchedAt: Date.now() }, STATS_CACHE_LIMIT);
					if (cancelled) {
						return;
					}
					const { branch, ...stats } = status;
					setWorktreeDetails((prev) =>
						prev.map((d) => (d.worktree.worktreePath === path ? { ...d, branch, stats } : d))
					);
				})
			);
		}

		loadDetails();
		return () => {
			cancelled = true;
		};
	}, [groveId]);

	// Run a pending launch once its loading screen has been committed/painted.
	// `setTimeout` yields to the event loop so Ink flushes the message to the
	// terminal before the (blocking) launch runs.
	useEffect(() => {
		if (!launchingMessage || !launchRunnerRef.current) {
			return;
		}
		const timer = setTimeout(() => {
			const run = launchRunnerRef.current;
			launchRunnerRef.current = null;
			void run?.();
		}, 0);
		return () => clearTimeout(timer);
	}, [launchingMessage]);

	const flashResult = (message: string) => {
		setResultMessage(message);
		setTimeout(() => setResultMessage(null), RESULT_MESSAGE_MS);
	};

	// Show a loading screen, then run the launch work on the next tick. The launch
	// itself is async; any still-blocking step (e.g. the $EDITOR prompt) runs after
	// the loading message has painted.
	const beginLaunch = (message: string, run: () => void | Promise<void>) => {
		returnToDetail();
		launchRunnerRef.current = run;
		setLaunchingMessage(message);
	};

	// Worktree action handlers
	// Persist a worktree's background session id (and reflect it locally so the
	// session row appears without a full reload). Shared by the launch actions.
	const persistBackgroundSession = (worktree: Worktree, sessionId: string, sessionName?: string) => {
		try {
			groveService.setWorktreeBackgroundSession(
				groveId,
				worktree.worktreePath,
				sessionId,
				sessionName
			);
		} catch {
			// Ignore persistence errors; still reflect the session locally
		}
		setWorktreeDetails((prev) =>
			prev.map((d) =>
				d.worktree.worktreePath === worktree.worktreePath
					? { ...d, worktree: { ...d.worktree, bgSessionId: sessionId, bgSessionName: sessionName } }
					: d
			)
		);
	};

	// Finish a launch: clear the loading screen and show a result or error.
	const finishLaunch = (success: boolean, message: string) => {
		setLaunchingMessage(null);
		if (success) {
			flashResult(message);
			// A freshly launched session takes a moment to register in
			// `claude agents --json`. Refresh now and again shortly after so it shows
			// up without waiting for the next scheduled poll.
			refreshAgentSessions();
			setTimeout(() => refreshAgentSessions(), 1500);
		} else {
			setError(message);
		}
	};

	// Standard launch: open a named interactive Claude session (`claude --name`)
	// in a terminal. It's matched back to this worktree by its cwd, so it still
	// shows up as a tracked agent without the `--bg`/attach dance.
	const handleOpenInClaude = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		const targetPath = getWorktreePath(selected);
		beginLaunch(`Launching Claude in ${selected.repositoryName}…`, async () => {
			const result = await sessionLauncherService.openSession(
				targetPath,
				selected.repositoryPath,
				selected.projectPath,
				undefined,
				groveName,
				selected.name
			);
			finishLaunch(
				result.success,
				result.success ? `Opened Claude session in ${selected.repositoryName}` : result.message
			);
		});
	};

	// Instant Claude: edit the prompt template, dispatch a background session via
	// `claude --bg`, and persist its session id so a tracked session row appears.
	const handleInstantClaude = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		const targetPath = getWorktreePath(selected);
		beginLaunch(`Opening prompt editor for ${selected.repositoryName}…`, async () => {
			const result = await backgroundSessionService.launchInstantSession(
				targetPath,
				selected.repositoryPath,
				selected.projectPath,
				groveName,
				selected.name
			);
			if (result.success && result.sessionId) {
				persistBackgroundSession(selected, result.sessionId, result.sessionName);
				finishLaunch(true, `Started Instant Claude in ${selected.repositoryName}`);
			} else {
				finishLaunch(false, result.message);
			}
		});
	};

	// Instant Claude from Asana: fetch the linked task, seed the prompt template's
	// `{prompt}` placeholder with the task name + description, then dispatch a
	// background session (same flow as Instant Claude). Fetching is async, so we
	// show a loading screen first and run the blocking editor/launch once resolved.
	const handleInstantClaudeFromAsana = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		const reference = selected.reference;
		if (!asanaPlugin || reference?.type !== 'asana') {
			return;
		}
		const targetPath = getWorktreePath(selected);
		returnToDetail();
		setLaunchingMessage(`Fetching Asana task for ${selected.repositoryName}…`);
		asanaPlugin
			.getTask(reference.id)
			.then((task) => {
				const promptBody = asanaPlugin.buildInstantClaudePrompt(task);
				beginLaunch(`Opening prompt editor for ${selected.repositoryName}…`, async () => {
					const result = await backgroundSessionService.launchInstantSessionFromReference(
						targetPath,
						selected.repositoryPath,
						promptBody,
						selected.projectPath,
						groveName,
						selected.name
					);
					if (result.success && result.sessionId) {
						persistBackgroundSession(selected, result.sessionId, result.sessionName);
						finishLaunch(true, `Started Instant Claude from Asana in ${selected.repositoryName}`);
					} else {
						finishLaunch(false, result.message);
					}
				});
			})
			.catch((err: unknown) => {
				finishLaunch(false, err instanceof Error ? err.message : 'Failed to fetch Asana task');
			});
	};

	// Standard Claude from Asana: fetch the linked task, seed the prompt template's
	// `{prompt}` placeholder with the task name + description, edit it in $EDITOR, then
	// launch a standard interactive session (`claude --name <name> <prompt>`) — non-bg,
	// non-print — so it starts working on the task immediately. Fetching is async, so we
	// show a loading screen first and run the blocking editor/launch once resolved.
	const handleOpenInClaudeFromAsana = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		const reference = selected.reference;
		if (!asanaPlugin || reference?.type !== 'asana') {
			return;
		}
		const targetPath = getWorktreePath(selected);
		returnToDetail();
		setLaunchingMessage(`Fetching Asana task for ${selected.repositoryName}…`);
		asanaPlugin
			.getTask(reference.id)
			.then((task) => {
				const promptBody = asanaPlugin.buildInstantClaudePrompt(task);
				beginLaunch(`Opening prompt editor for ${selected.repositoryName}…`, async () => {
					const result = await sessionLauncherService.openSessionWithPrompt(
						targetPath,
						selected.repositoryPath,
						promptBody,
						selected.projectPath,
						groveName,
						selected.name
					);
					finishLaunch(
						result.success,
						result.success ? `Opened Claude from Asana in ${selected.repositoryName}` : result.message
					);
				});
			})
			.catch((err: unknown) => {
				finishLaunch(false, err instanceof Error ? err.message : 'Failed to fetch Asana task');
			});
	};

	const handleOpenSession = (session: ClaudeAgentInfo) => {
		const selected = worktreeDetails[selectedIndex].worktree;
		const verb = session.kind === 'background' ? 'Attaching to' : 'Resuming';
		beginLaunch(`${verb} Claude in ${selected.repositoryName}…`, async () => {
			const result = await openAgentSession(session, {
				workingDir: getWorktreePath(selected),
				repositoryPath: selected.repositoryPath,
				projectPath: selected.projectPath,
				groveName,
				worktreeName: selected.name,
			});
			finishLaunch(
				result.success,
				result.success ? `${verb} Claude in ${selected.repositoryName}` : result.message
			);
		});
	};

	// Archive a session so Grove stops tracking/showing it (with confirmation).
	// Removes it from Claude's agent list (`claude rm`) and flags it archived in
	// the registry; the live list is then refreshed so it disappears.
	const handleArchiveSession = (session: ClaudeAgentInfo) => {
		const sessionId = session.sessionId;
		if (!sessionId) {
			return;
		}
		// Fire-and-forget: archiving (`claude rm` + registry flag) is best-effort and
		// no longer blocks the UI. Reflect locally so the session disappears without
		// waiting for the removal or the next poll.
		void claudeSessionService.archiveSession(sessionId);
		removeAgentSession(sessionId);
		flashResult('Terminated Claude session');
	};

	// List the archived/terminated Claude sessions for the selected worktree and
	// allow resuming them.
	const handleShowArchivedSessions = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		focusSelectedOnReturn();
		navigate('archivedSessions', { groveId, worktreePath: selected.worktreePath });
	};

	const handleOpenInTerminal = async () => {
		const settings = settingsService.readSettings();

		// Resolve the user's default terminal (or first detected).
		const terminalId = await resolveTerminalId(settings);

		if (!terminalId) {
			returnToDetail();
			setError('No terminal configured. Choose one in Settings → Terminal.');
			return;
		}

		const selectedWorktree = worktreeDetails[selectedIndex].worktree;
		const targetPath = getWorktreePath(selectedWorktree);
		const result = openTerminalInPath(targetPath, terminalId, settings.terminalConfigs?.[terminalId]);
		returnToDetail();
		if (result.success) {
			flashResult(`Opened terminal in ${selectedWorktree.repositoryName}`);
		} else {
			setError(result.message);
		}
	};

	const handleOpenHerdrSpace = () => {
		const worktree = worktreeDetails[selectedIndex].worktree;
		const result = openWorktreeSpace(worktree, {
			cwd: getWorktreePath(worktree),
			command: groveFocusCommand(groveId, worktree.worktreePath),
			label: groveName,
		});
		returnToDetail();
		if (!result.success) {
			setError(result.message);
			return;
		}
		if (result.created) {
			try {
				groveService.setWorktreeHerdrSpace(groveId, worktree.worktreePath, result.workspaceId);
			} catch {
				// Without the saved id the space just isn't closed with the worktree.
			}
		}
		flashResult(result.created ? 'Opened Herdr space' : 'Switched to Herdr space');
	};

	const handleOpenInIDE = async () => {
		const settings = settingsService.readSettings();
		const selectedWorktree = worktreeDetails[selectedIndex].worktree;
		const targetPath = getWorktreePath(selectedWorktree);

		// Get the IDE config for this worktree
		const { config, resolvedType } = await getIDEConfigForWorktree(
			groveConfigService,
			selectedWorktree,
			settings,
			targetPath
		);

		if (!config) {
			returnToDetail();
			setError('No IDE configured. Please configure an IDE in Settings or .grove.json.');
			return;
		}

		const result = openIDEInPath(targetPath, config);
		returnToDetail();
		if (result.success) {
			const ideName = resolvedType ? getIDEDisplayName(resolvedType) : 'IDE';
			flashResult(`Opened ${ideName} in ${selectedWorktree.repositoryName}`);
		} else {
			setError(result.message);
		}
	};

	const handleViewInitLog = () => {
		const selectedWorktree = worktreeDetails[selectedIndex].worktree;
		try {
			const content = groveService.readWorktreeInitLog(groveId, selectedWorktree.worktreePath);
			setUIMode({ type: 'initLog', content });
		} catch (err) {
			returnToDetail();
			setError(err instanceof Error ? err.message : 'Failed to read init log');
		}
	};

	const handleFork = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		focusSelectedOnReturn();
		navigate('forkWorktree', { groveId, worktreePath: selected.worktreePath });
	};

	const handleCloseWorktree = () => {
		const selected = worktreeDetails[selectedIndex].worktree;
		focusSelectedOnReturn();
		navigate('closeWorktree', { groveId, worktreePath: selected.worktreePath });
	};

	// Open the attach-Asana prompt for a worktree.
	const startAttachAsana = (worktreePath: string) => {
		setUIMode({ type: 'asanaAttach', worktreePath, input: '', error: '', busy: false });
	};

	const cancelAttachAsana = () => {
		returnToDetail();
	};

	// Verify the pasted Asana task URL via the API, then persist it onto the worktree.
	const submitAttachAsana = (value: string) => {
		if (uiMode.type !== 'asanaAttach') {
			return;
		}
		const worktreePath = uiMode.worktreePath;

		const parsed = parseAsanaTaskUrl(value);
		if (!parsed) {
			setUIMode({ ...uiMode, error: 'That does not look like an Asana task URL.' });
			return;
		}
		if (!asanaPlugin) {
			setUIMode({ ...uiMode, error: 'Asana plugin is not available.' });
			return;
		}

		setUIMode({ ...uiMode, busy: true, error: '' });

		asanaPlugin
			.getTask(parsed.gid)
			.then((task) => {
				const reference: WorktreeReference = { type: 'asana', id: parsed.gid, url: task.url };
				groveService.setWorktreeReference(groveId, worktreePath, reference);
				// Reflect the new reference locally so the pane updates without a full reload.
				setWorktreeDetails((prev) =>
					prev.map((d) =>
						d.worktree.worktreePath === worktreePath
							? { ...d, worktree: { ...d.worktree, reference } }
							: d
					)
				);
				cancelAttachAsana();
				flashResult(`Linked Asana task: ${task.name}`);
			})
			.catch((err: unknown) => {
				const message = err instanceof Error ? err.message : 'Failed to fetch Asana task';
				setUIMode((prev) =>
					prev.type === 'asanaAttach' ? { ...prev, busy: false, error: message } : prev
				);
			});
	};

	// Keyboard affordance for the selected worktree: open the linked task, or start attaching.
	const handleReferenceShortcut = () => {
		if (!asanaEnabled) {
			return;
		}
		const selected = worktreeDetails[selectedIndex]?.worktree;
		if (!selected || selected.closed) {
			return;
		}
		if (selected.reference?.type === 'asana') {
			openUrl(selected.reference.url);
		} else {
			startAttachAsana(selected.worktreePath);
		}
	};

	// Worktree action options (dynamically built based on worktree state)
	const selectedWorktree = worktreeDetails[selectedIndex]?.worktree;
	const isSelectedWorktreeClosed = selectedWorktree?.closed === true;

	// Non-Claude worktree actions; Claude rows are rendered above them (see renderDetailBody).
	const worktreeActions = isSelectedWorktreeClosed
		? []
		: [
				...(isInsideHerdr()
					? [
							{
								label: 'Open in Herdr Space',
								action: handleOpenHerdrSpace,
							},
						]
					: []),
				{
					label: 'Open in Terminal',
					action: handleOpenInTerminal,
				},
				{
					label: 'Open in IDE',
					action: handleOpenInIDE,
				},
				{
					label: 'Fork',
					action: handleFork,
				},
				// Conditionally add "View Init Log" if initActions were executed
				...(selectedWorktree?.initActionsStatus
					? [
							{
								label: 'View Init Log',
								action: handleViewInitLog,
							},
						]
					: []),
				{
					label: 'Show Archived Sessions',
					action: handleShowArchivedSessions,
				},
				{
					label: 'Close Worktree',
					action: handleCloseWorktree,
				},
			];

	// Claude sessions tracked to the worktree whose actions are shown.
	const actionsSessions = selectedWorktree ? agentsForWorktree(agentSessions, selectedWorktree) : [];
	// The actions list is: [...one row per session, Launch Claude, ...worktreeActions].
	const claudeRowCount = isSelectedWorktreeClosed ? 0 : 1 + actionsSessions.length;
	const totalActionItems = claudeRowCount + worktreeActions.length;

	// Options shown in the active Claude submenu (launch / per-session / archive confirm).
	const getClaudeSubmenuOptions = (): { label: string; run: () => void }[] => {
		if (uiMode.type !== 'claudeSubmenu') {
			return [];
		}
		if (uiMode.mode === 'launch') {
			// Menu order: standard, then the Asana-seeded standard, then background, then
			// the Asana-seeded background (instant). The Asana rows only appear when a task
			// is linked and the Asana plugin is active.
			const selected = worktreeDetails[selectedIndex]?.worktree;
			const asanaAvailable = asanaEnabled && asanaPlugin && selected?.reference?.type === 'asana';

			const options = [
				{
					label: 'Launch standard claude',
					run: () => {
						returnToDetail();
						handleOpenInClaude();
					},
				},
			];
			if (asanaAvailable) {
				options.push({
					label: 'Launch standard Claude from Asana',
					run: () => {
						returnToDetail();
						handleOpenInClaudeFromAsana();
					},
				});
			}
			options.push({
				label: 'Launch background claude',
				run: () => {
					returnToDetail();
					handleInstantClaude();
				},
			});
			if (asanaAvailable) {
				options.push({
					label: 'Launch instant Claude from Asana',
					run: () => {
						returnToDetail();
						handleInstantClaudeFromAsana();
					},
				});
			}
			return options;
		}
		const session = actionsSessions.find((s) => s.sessionId === uiMode.sessionId);
		if (!session) {
			return [];
		}
		if (uiMode.mode === 'session') {
			return [
				{
					label: agentSessionOpenLabel(session),
					run: () => {
						returnToDetail();
						handleOpenSession(session);
					},
				},
				{
					label: 'Terminate',
					run: () => {
						setUIMode({
							type: 'claudeSubmenu',
							mode: 'archiveConfirm',
							sessionId: session.sessionId ?? '',
						});
						setSubmenuIndex(0);
					},
				},
			];
		}
		// archiveConfirm
		return [
			{
				label: 'Yes, terminate this session',
				run: () => {
					returnToDetail();
					handleArchiveSession(session);
				},
			},
			{
				label: 'Cancel',
				run: () => {
					setUIMode({ type: 'claudeSubmenu', mode: 'session', sessionId: session.sessionId ?? '' });
					setSubmenuIndex(0);
				},
			},
		];
	};

	// Activate an item in the combined actions list (Claude rows + worktreeActions).
	// Claude rows are ordered [...one row per session, Launch Claude].
	const activateActionItem = (index: number) => {
		if (claudeRowCount > 0 && index >= 0 && index < actionsSessions.length) {
			const session = actionsSessions[index];
			setUIMode({ type: 'claudeSubmenu', mode: 'session', sessionId: session.sessionId ?? '' });
			setSubmenuIndex(0);
			return;
		}
		if (claudeRowCount > 0 && index === actionsSessions.length) {
			setUIMode({ type: 'claudeSubmenu', mode: 'launch' });
			setSubmenuIndex(0);
			return;
		}
		worktreeActions[index - claudeRowCount]?.action();
	};

	// Find the next non-closed worktree index in a given direction (wraps around)
	const findNextOpenIndex = (current: number, direction: 1 | -1): number => {
		const len = worktreeDetails.length;
		if (len === 0) return 0;
		let next = current;
		for (let i = 0; i < len; i++) {
			next = (next + direction + len) % len;
			if (!worktreeDetails[next]?.worktree.closed) {
				return next;
			}
		}
		return current; // All closed, stay put
	};

	const closedCount = worktreeDetails.filter((d) => d.worktree.closed).length;
	const hasClosed = closedCount > 0;
	const hasMerged = worktreeDetails.some(
		(d) => !d.worktree.closed && d.stats?.upstreamStatus === 'gone'
	);
	const listFocused = active && uiMode.type === 'list';
	const groveKeysActive = active && (listFocused || isSingleWorktreeMode);

	const handleGroveKey = (input: string) => {
		if (input === 'C' && hasMerged) {
			navigate('closeMergedWorktrees', { groveId });
		} else if (input === 'c') {
			navigate('closeGrove', { groveId });
		} else if (input === 'a') {
			navigate('addWorktree', { groveId });
		} else if (input === 'd') {
			setShowClosed((prev) => !prev);
		} else if (input === 'r' && asanaEnabled) {
			handleReferenceShortcut();
		} else if (input === 's' && !focusedGroveId) {
			goHome({ view: 'sessions' });
		} else if (input === 'G' && onShowAllGroves) {
			onShowAllGroves();
		}
	};

	const handleWorktreePress = (index: number) => {
		if (worktreeDetails[index]?.worktree.closed) {
			return;
		}
		onFocus?.();
		setSelectedIndex(index);
	};

	const handleWorktreeActivate = (index: number) => {
		if (worktreeDetails[index]?.worktree.closed) {
			return;
		}
		setSelectedIndex(index);
		// In single-worktree mode the actions are already shown inline, so there's
		// nothing extra to open.
		if (!isSingleWorktreeMode) {
			setUIMode({ type: 'actions' });
			setSelectedActionIndex(0);
		}
	};

	// Mouse: releasing on an action-list item runs it. `index` is local to the
	// worktreeActions list, which sits after the Claude rows in the combined list.
	const handleActionActivate = (index: number) => {
		setSelectedActionIndex(claudeRowCount + index);
		worktreeActions[index]?.action();
	};

	// Handle keyboard navigation. Each mode owns only its own keys; transitions
	// between modes (especially Esc) are explicit per branch.
	useInput(
		(input, key) => {
			// An error (from a failed action) takes over the panes; Esc dismisses it. A failed
			// action returns to the worktree detail; a grove that failed to load (no worktrees)
			// hands focus back to the groves column.
			if (error) {
				if (key.escape) {
					setError(null);
					if (worktreeDetails.length > 0) {
						returnToDetail();
					} else {
						onExit?.();
					}
				}
				return;
			}

			switch (uiMode.type) {
				case 'asanaAttach': {
					// The attach prompt's text input handles typing/submit; only Esc cancels here.
					if (key.escape) {
						cancelAttachAsana();
					}
					return;
				}
				case 'initLog': {
					// Init log viewer: Esc returns to the worktree detail.
					if (key.escape) {
						returnToDetail();
					}
					return;
				}
				case 'claudeSubmenu': {
					// Claude submenu navigation (launch / per-session / archive confirm).
					const options = getClaudeSubmenuOptions();
					if (key.escape) {
						if (uiMode.mode === 'archiveConfirm') {
							setUIMode({ type: 'claudeSubmenu', mode: 'session', sessionId: uiMode.sessionId });
						} else {
							returnToDetail();
						}
						setSubmenuIndex(0);
					} else if ((key.upArrow || input === 'k') && options.length > 0) {
						setSubmenuIndex((prev) => cycleIndex(prev, -1, options.length));
					} else if ((key.downArrow || input === 'j') && options.length > 0) {
						setSubmenuIndex((prev) => cycleIndex(prev, 1, options.length));
					} else if (key.return && options.length > 0) {
						options[Math.min(submenuIndex, options.length - 1)].run();
					}
					return;
				}
				case 'actions': {
					if ((key.escape || key.leftArrow || input === 'h') && !isSingleWorktreeMode) {
						setUIMode({ type: 'list' });
						setSelectedActionIndex(0);
					} else if (key.escape || key.leftArrow || input === 'h') {
						onExit?.();
					} else if ((key.upArrow || input === 'k') && totalActionItems > 0) {
						setSelectedActionIndex((prev) => cycleIndex(prev, -1, totalActionItems));
					} else if ((key.downArrow || input === 'j') && totalActionItems > 0) {
						setSelectedActionIndex((prev) => cycleIndex(prev, 1, totalActionItems));
					} else if (key.return && totalActionItems > 0) {
						activateActionItem(Math.min(selectedActionIndex, totalActionItems - 1));
					} else if (input === 'G' && onShowAllGroves) {
						onShowAllGroves();
					} else if (groveKeysActive) {
						handleGroveKey(input);
					}
					return;
				}
				case 'list': {
					if (key.escape || key.leftArrow || input === 'h') {
						onExit?.();
					} else if ((key.upArrow || input === 'k') && worktreeDetails.length > 0) {
						setSelectedIndex((prev) => findNextOpenIndex(prev, -1));
					} else if ((key.downArrow || input === 'j') && worktreeDetails.length > 0) {
						setSelectedIndex((prev) => findNextOpenIndex(prev, 1));
					} else if (
						(key.return || key.rightArrow || input === 'l') &&
						worktreeDetails.length > 0 &&
						!worktreeDetails[selectedIndex]?.worktree.closed
					) {
						setUIMode({ type: 'actions' });
						setSelectedActionIndex(0);
					} else {
						handleGroveKey(input);
					}
					return;
				}
			}
		},
		{ isActive: active && !resultMessage && !launchingMessage }
	);

	const detailFocused = active && (uiMode.type === 'actions' || uiMode.type === 'claudeSubmenu');
	const focusDetail = () => {
		onFocus?.();
		if (uiMode.type === 'list' && !isSelectedWorktreeClosed) {
			setUIMode({ type: 'actions' });
		}
	};

	const renderDetailBody = () => {
		if (uiMode.type === 'claudeSubmenu') {
			const options = getClaudeSubmenuOptions();
			const title = SUBMENU_TITLES[uiMode.mode];
			return (
				<>
					<PaneSection label={title} />
					{uiMode.mode === 'archiveConfirm' && (
						<Text dimColor>
							This terminates the running Claude session (`claude rm`) and removes it from Grove. You can
							always resume the session later.
						</Text>
					)}
					<MenuList
						labels={options.map((opt) => opt.label)}
						selectedIndex={submenuIndex}
						focused
						onSelect={setSubmenuIndex}
						onActivate={(i) => {
							setSubmenuIndex(i);
							options[i]?.run();
						}}
					/>
				</>
			);
		}

		if (isSelectedWorktreeClosed) {
			return null;
		}

		const launchIndex = actionsSessions.length;
		const launchSelected = detailFocused && selectedActionIndex === launchIndex;

		return (
			<>
				<PaneSection
					label={`Claude${actionsSessions.length > 0 ? ` (${actionsSessions.length})` : ''}`}
				/>
				<SelectableRows
					count={actionsSessions.length + 1}
					onSelect={(i) => {
						focusDetail();
						setSelectedActionIndex(i);
					}}
					onActivate={activateActionItem}
				>
					{actionsSessions.map((session, i) => {
						const isSel = detailFocused && selectedActionIndex === i;
						return (
							<AgentSessionRow
								key={session.sessionId ?? i}
								session={session}
								selected={isSel}
								cursor={<RowCursor selected={isSel} />}
								suffix={shortSessionId(session.sessionId ?? '')}
								title={session.sessionId ? sessionTitles.get(session.sessionId) : undefined}
							/>
						);
					})}
					<Box height={1}>
						<RowCursor selected={launchSelected} />
						<Text bold={launchSelected} color={launchSelected ? 'cyan' : 'green'}>
							+ Launch Claude
						</Text>
					</Box>
				</SelectableRows>

				<PaneSection label="Actions" />
				<MenuList
					labels={worktreeActions.map((action) => action.label)}
					selectedIndex={selectedActionIndex - claudeRowCount}
					focused={detailFocused}
					onSelect={(i) => {
						focusDetail();
						setSelectedActionIndex(claudeRowCount + i);
					}}
					onActivate={handleActionActivate}
				/>
			</>
		);
	};

	const frame = (body: React.ReactNode) =>
		renderFrame(
			<Pane title={groveName || 'Grove'} focused={active} flexGrow={1}>
				{body}
			</Pane>,
			[{ keys: 'esc', label: 'back' }]
		);

	if (launchingMessage) {
		return frame(
			<Box flexDirection="column" padding={1}>
				<Text color="cyan">{launchingMessage}</Text>
				<Box marginTop={1}>
					<Text dimColor>Please wait…</Text>
				</Box>
			</Box>
		);
	}

	if (loading) {
		return frame(
			<Box flexDirection="column" padding={1}>
				<Text>Loading grove details...</Text>
			</Box>
		);
	}

	if (error) {
		return frame(
			<Box flexDirection="column" padding={1}>
				<Text color="red">Error: {error}</Text>
			</Box>
		);
	}

	if (resultMessage) {
		return frame(
			<Box flexDirection="column" padding={1}>
				<Text color="green">{resultMessage}</Text>
			</Box>
		);
	}

	if (uiMode.type === 'initLog') {
		return frame(
			<Box flexDirection="column" padding={1}>
				<Box marginBottom={1} flexDirection="column">
					<Text bold color="green">
						Init Actions Log
					</Text>
					{worktreeDetails[selectedIndex] && (
						<Text dimColor>{formatWorktreeRepo(worktreeDetails[selectedIndex].worktree)}</Text>
					)}
				</Box>

				<Box flexDirection="column" borderStyle="single" borderColor="gray" padding={1}>
					{uiMode.content.split('\n').map((line, index) => (
						<Text key={index}>{line}</Text>
					))}
				</Box>
			</Box>
		);
	}

	if (uiMode.type === 'asanaAttach') {
		const attachMode = uiMode;
		const attachingWorktree = worktreeDetails.find(
			(d) => d.worktree.worktreePath === attachMode.worktreePath
		)?.worktree;

		return frame(
			<Box flexDirection="column" padding={1}>
				<Box marginBottom={1}>
					<Text bold color="green">
						Attach Asana Task
					</Text>
				</Box>

				{attachingWorktree && (
					<Box marginBottom={1}>
						<Text dimColor>Worktree: {attachingWorktree.name || attachingWorktree.repositoryName}</Text>
					</Box>
				)}

				<Box marginBottom={1}>
					<Text>Paste the Asana task URL:</Text>
				</Box>

				<Box borderStyle="round" borderColor="cyan" paddingX={1} width="100%">
					<Text color="cyan">URL: </Text>
					{attachMode.busy ? (
						<Text dimColor>Verifying task…</Text>
					) : (
						<Box flexGrow={1}>
							<TextInput
								value={attachMode.input}
								onChange={(value) => {
									setUIMode((prev) =>
										prev.type === 'asanaAttach' ? { ...prev, input: value, error: '' } : prev
									);
								}}
								onSubmit={submitAttachAsana}
								placeholder="https://app.asana.com/..."
							/>
						</Box>
					)}
				</Box>

				{attachMode.error && (
					<Box marginTop={1}>
						<Text color="red">{attachMode.error}</Text>
					</Box>
				)}

				<Box marginTop={1}>
					<Text dimColor>Enter to verify &amp; link • ESC to cancel</Text>
				</Box>
			</Box>
		);
	}

	const selectedDetail = worktreeDetails[selectedIndex];
	const visibleIndices = worktreeDetails
		.map((_, i) => i)
		.filter((i) => showClosed || !worktreeDetails[i].worktree.closed);
	const { start, end } = scrollWindow(
		visibleIndices.length,
		Math.max(0, visibleIndices.indexOf(selectedIndex)),
		height - PANE_BORDER_ROWS
	);
	const windowIndices = visibleIndices.slice(start, end);

	const keyHints = (): KeyHintItem[] => {
		if (uiMode.type === 'claudeSubmenu') {
			return [
				{ keys: '↑↓', label: 'move' },
				{ keys: '⏎', label: 'select' },
				{ keys: 'esc', label: 'back' },
			];
		}
		return [
			{ keys: '↑↓', label: 'move' },
			{ keys: '⏎', label: listFocused ? 'open' : 'select' },
			detailFocused && !isSingleWorktreeMode && { keys: '←', label: 'worktrees' },
			groveKeysActive && { keys: 'a', label: 'add worktree' },
			groveKeysActive && { keys: 'c', label: 'close grove' },
			groveKeysActive && hasMerged && { keys: 'C', label: 'close merged' },
			groveKeysActive && hasClosed && { keys: 'd', label: showClosed ? 'hide closed' : 'show closed' },
			groveKeysActive && asanaEnabled && { keys: 'r', label: 'task' },
			onShowAllGroves ? { keys: 'G', label: 'all groves' } : { keys: 'esc', label: 'groves' },
		];
	};

	const hiddenNote = hasClosed && !showClosed ? ` · ${closedCount} closed hidden` : '';
	const emptyListText =
		worktreeDetails.length === 0
			? 'No worktrees in this grove'
			: 'No open worktrees. Press d to show closed.';

	return renderFrame(
		<>
			<Pane
				title="Worktrees"
				subtitle={`${visibleIndices.length}${hiddenNote}`}
				focused={listFocused}
				width={listWidth}
			>
				{visibleIndices.length === 0 ? (
					<Text dimColor>{emptyListText}</Text>
				) : (
					<SelectableRows
						count={windowIndices.length}
						onSelect={(row) => handleWorktreePress(windowIndices[row])}
						onActivate={(row) => handleWorktreeActivate(windowIndices[row])}
					>
						{windowIndices.map((index) => {
							const detail = worktreeDetails[index];
							return (
								<WorktreeListRow
									key={detail.worktree.worktreePath}
									detail={detail}
									selected={index === selectedIndex}
									focused={listFocused}
									sessions={agentsForWorktree(agentSessions, detail.worktree)}
									space={spaceOf(detail.worktree)}
								/>
							);
						})}
					</SelectableRows>
				)}
			</Pane>
			<Pane title={selectedDetail?.worktree.name ?? 'Worktree'} focused={detailFocused} flexGrow={1}>
				{selectedDetail && (
					<WorktreeInfo
						detail={selectedDetail}
						space={spaceOf(selectedDetail.worktree)}
						asanaEnabled={asanaEnabled}
						onAttachAsana={() => startAttachAsana(selectedDetail.worktree.worktreePath)}
					/>
				)}
				{renderDetailBody()}
			</Pane>
		</>,
		keyHints()
	);
}
