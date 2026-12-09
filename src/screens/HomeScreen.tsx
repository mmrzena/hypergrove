import React, { useEffect, useMemo, useState } from 'react';

import { Box, Text, useApp, useInput } from 'ink';

import { useAgentSessions } from '../components/AgentSessionsContext.js';
import { GroveList, type HomeListItem } from '../components/home/GroveList.js';
import { GrovePanes } from '../components/home/GrovePanes.js';
import { GrovePreview } from '../components/home/GrovePreview.js';
import { HomeTabs, homeBodyHeight } from '../components/home/HomeTabs.js';
import { useAppMenu } from '../components/home/MenuModal.js';
import type { SessionEntry } from '../components/home/SessionTiles.js';
import { SessionsView } from '../components/home/SessionsView.js';
import { KeyBar, type KeyHintItem } from '../components/ui/KeyBar.js';
import { PANE_BORDER_ROWS, Pane, homeLayout } from '../components/ui/Pane.js';
import { cycleIndex } from '../components/ui/SelectableRows.js';
import { useService } from '../di/index.js';
import { useScreenSize } from '../hooks/useTerminalSize.js';
import { useFocusedGrove } from '../navigation/FocusedGroveContext.js';
import type { HomeView } from '../navigation/types.js';
import { useNavigation } from '../navigation/useNavigation.js';
import { parseGrovePurpose } from '../services/ContextService.js';
import { findAdoptableWorktrees } from '../services/adoptableWorktrees.js';
import {
	ContextServiceToken,
	GitServiceToken,
	GrovesServiceToken,
	RepositoryServiceToken,
} from '../services/tokens.js';
import { agentsForWorktree } from '../utils/claudeAgents.js';
import { isPathInside } from '../utils/pathInside.js';

interface HomeScreenProps {
	selectedGroveId?: string;
	view?: HomeView;
	selectedSessionId?: string;
	groveFocus?: { worktreeName?: string; actionIndex?: number };
}

const PREVIEW_SETTLE_MS = 150;
const FOCUS_GONE_EXIT_MS = 1500;
const PURPOSE_ROWS = 1;

function FocusedGroveGone() {
	const { exit } = useApp();
	useEffect(() => {
		const timer = setTimeout(exit, FOCUS_GONE_EXIT_MS);
		return () => clearTimeout(timer);
	}, [exit]);
	return (
		<Box padding={1}>
			<Text>This grove was closed. Exiting…</Text>
		</Box>
	);
}

function previewTitle(item: HomeListItem | undefined): string {
	if (item?.kind === 'grove') {
		return item.grove.name;
	}
	return item?.kind === 'adopt' ? 'Adopt worktrees' : 'New grove';
}

export function HomeScreen({
	selectedGroveId,
	view: requestedView = 'groves',
	selectedSessionId,
	groveFocus,
}: HomeScreenProps) {
	const focusedGrove = useFocusedGrove();
	const focusedId = focusedGrove.groveId;
	const view = focusedId ? 'groves' : requestedView;
	const inGrove = groveFocus !== undefined || focusedId !== null;
	const { navigate, replace, goBack, canGoBack } = useNavigation();
	const { columns, rows } = useScreenSize();

	const grovesService = useService(GrovesServiceToken);
	const gitService = useService(GitServiceToken);
	const repositoryService = useService(RepositoryServiceToken);
	const [allGroves] = useState(() => grovesService.getAllGroves());
	const groves = useMemo(
		() => (focusedId ? allGroves.filter((g) => g.id === focusedId) : allGroves),
		[allGroves, focusedId]
	);
	const contextService = useService(ContextServiceToken);
	const focusedPurpose = useMemo(() => {
		const focusedPath = focusedId ? groves[0]?.path : undefined;
		const markdown = focusedPath ? contextService.readContextFile(focusedPath) : null;
		return markdown ? parseGrovePurpose(markdown) : null;
	}, [focusedId, groves, contextService]);
	const groveWorktrees = useMemo(
		() =>
			groves.map((grove) => {
				const worktrees = grovesService.readGroveMetadata(grove.path)?.worktrees ?? [];
				const openWorktrees = worktrees.filter((w) => !w.closed);
				return { grove, openWorktrees, closedCount: worktrees.length - openWorktrees.length };
			}),
		[groves, grovesService]
	);

	const [adoptableCount, setAdoptableCount] = useState(0);
	useEffect(() => {
		if (focusedId) {
			return;
		}
		let cancelled = false;
		void findAdoptableWorktrees(
			gitService,
			grovesService,
			repositoryService.getAllRepositories()
		).then((found) => {
			if (!cancelled) {
				setAdoptableCount(found.length);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [gitService, grovesService, repositoryService, focusedId]);

	const { sessions: agentSessions } = useAgentSessions();

	const items = useMemo<HomeListItem[]>(
		() => [
			...groveWorktrees.map(
				(entry): HomeListItem => ({
					kind: 'grove',
					...entry,
					sessions: entry.openWorktrees.flatMap((w) => agentsForWorktree(agentSessions, w)),
				})
			),
			{ kind: 'create' },
			...(adoptableCount > 0 ? [{ kind: 'adopt', count: adoptableCount } as const] : []),
		],
		[groveWorktrees, agentSessions, adoptableCount]
	);

	const [selectedIndex, setSelectedIndex] = useState(() => {
		const index = selectedGroveId ? groves.findIndex((g) => g.id === selectedGroveId) : -1;
		return index >= 0 ? index : 0;
	});
	useEffect(() => {
		const index = selectedGroveId ? groves.findIndex((g) => g.id === selectedGroveId) : -1;
		if (index >= 0) {
			setSelectedIndex(index);
		}
	}, [groves, selectedGroveId]);
	const clampedIndex = Math.min(selectedIndex, items.length - 1);
	const [previewIndex, setPreviewIndex] = useState(clampedIndex);
	useEffect(() => {
		const timer = setTimeout(() => setPreviewIndex(clampedIndex), PREVIEW_SETTLE_MS);
		return () => clearTimeout(timer);
	}, [clampedIndex]);
	const previewAt = inGrove ? clampedIndex : previewIndex;
	const previewItem = items[Math.min(previewAt, items.length - 1)];

	const menu = useAppMenu();

	const current = items[clampedIndex];
	const currentGroveId = current?.kind === 'grove' ? current.grove.id : undefined;

	const enterGrove = (groveId: string) => replace('groveDetail', { groveId });
	const focusGroves = (groveId = currentGroveId) =>
		replace('home', { selectedGroveId: groveId, view: 'groves' });

	const showView = (next: HomeView) => {
		replace('home', { selectedGroveId: currentGroveId, view: next, selectedSessionId });
	};

	const openSessionWorktree = (entry: SessionEntry) => {
		if (!entry.grove || !entry.worktree) {
			return;
		}
		replace('home', {
			selectedGroveId: entry.grove.id,
			view: 'sessions',
			selectedSessionId: entry.session.sessionId,
		});
		navigate('groveDetail', { groveId: entry.grove.id, focusWorktreeName: entry.worktree.name });
	};

	const activateItem = (index: number) => {
		const item = items[index];
		if (!item) {
			return;
		}
		if (item.kind === 'create') {
			navigate('createGrove', {});
		} else if (item.kind === 'adopt') {
			navigate('adoptWorktree', {});
		} else {
			enterGrove(item.grove.id);
		}
	};

	useInput((input, key) => {
		if (menu.handleInput(input, key) || view !== 'groves' || inGrove) {
			return;
		}

		if (key.upArrow || input === 'k') {
			setSelectedIndex(cycleIndex(clampedIndex, -1, items.length));
		} else if (key.downArrow || input === 'j') {
			setSelectedIndex(cycleIndex(clampedIndex, 1, items.length));
		} else if (key.return || key.rightArrow || input === 'l') {
			activateItem(clampedIndex);
		} else if (key.tab || input === 's') {
			showView('sessions');
		} else if (input === 'n') {
			navigate('createGrove', {});
		} else if (input === 'a' && adoptableCount > 0) {
			navigate('adoptWorktree', {});
		} else if (input === 'm') {
			menu.open();
		} else if (key.escape && canGoBack) {
			goBack();
		}
	});

	if (menu.modal) {
		return menu.modal;
	}

	const paneHeight = homeBodyHeight(rows) - (focusedPurpose ? PURPOSE_ROWS : 0);
	const layout = homeLayout(columns);

	const focusedEntry = focusedId && items[0]?.kind === 'grove' ? items[0] : undefined;
	if (focusedId && !focusedEntry) {
		return <FocusedGroveGone />;
	}
	const liveSessionCount = agentSessions.filter((s) => s.presence !== 'suspended').length;

	const tabs = (
		<HomeTabs
			view={view}
			groveLabel={focusedEntry?.grove.name}
			groveCount={focusedEntry ? focusedEntry.openWorktrees.length : groves.length}
			sessionCount={focusedId ? undefined : liveSessionCount}
			onChange={showView}
		/>
	);

	const header = (
		<>
			{tabs}
			{focusedPurpose && (
				<Box height={PURPOSE_ROWS} paddingX={1}>
					<Text dimColor wrap="truncate-end">
						{focusedPurpose}
					</Text>
				</Box>
			)}
		</>
	);

	if (view === 'sessions') {
		return (
			<SessionsView
				groveWorktrees={groveWorktrees}
				tabs={tabs}
				rows={rows}
				columns={columns}
				selectedSessionId={selectedSessionId}
				onShowGroves={() => showView('groves')}
				onOpenWorktree={openSessionWorktree}
				onMenu={menu.open}
				isActive={!menu.isOpen}
			/>
		);
	}

	const groveHints: KeyHintItem[] = [
		{ keys: '↑↓', label: 'move' },
		{ keys: '⏎', label: 'open' },
		{ keys: 'n', label: 'new grove' },
		{ keys: 'tab', label: 'sessions' },
		adoptableCount > 0 && { keys: 'a', label: 'adopt' },
		{ keys: 'm', label: 'menu' },
		canGoBack && { keys: 'esc', label: 'workspaces' },
	];
	const grovesPane = (
		<Pane
			title="Groves"
			focused={!inGrove}
			width={layout.list}
			flexGrow={layout.kind === 'single' ? 1 : 0}
		>
			<GroveList
				items={items}
				selectedIndex={clampedIndex}
				height={paneHeight - PANE_BORDER_ROWS}
				focused={!inGrove}
				onSelect={(index) => {
					setSelectedIndex(index);
					if (inGrove) {
						const item = items[index];
						focusGroves(item?.kind === 'grove' ? item.grove.id : undefined);
					}
				}}
				onActivate={(index) => {
					setSelectedIndex(index);
					activateItem(index);
				}}
			/>
		</Pane>
	);
	const renderFrame = (body: React.ReactNode, hints: KeyHintItem[]) => (
		<Box flexDirection="column" height={rows}>
			{header}
			<Box height={paneHeight}>{body}</Box>
			<KeyBar hints={hints} />
		</Box>
	);

	const embeddedGrove = previewItem?.kind === 'grove' ? previewItem.grove : undefined;
	if (embeddedGrove && (layout.kind === 'miller' || inGrove)) {
		const restored = embeddedGrove.id === selectedGroveId ? groveFocus : undefined;
		const leading = layout.kind === 'miller' && !focusedId ? grovesPane : null;
		const herePath = focusedGrove.worktreePath;
		const hereWorktreeName = herePath
			? focusedEntry?.openWorktrees.find((w) => isPathInside(herePath, w.worktreePath))?.name
			: undefined;
		return (
			<GrovePanes
				key={embeddedGrove.id}
				groveId={embeddedGrove.id}
				focusWorktreeName={restored?.worktreeName ?? hereWorktreeName}
				focusActionIndex={restored?.actionIndex}
				active={inGrove && !menu.isOpen}
				height={paneHeight}
				listWidth={layout.worktrees}
				onExit={focusedId ? undefined : () => focusGroves(embeddedGrove.id)}
				onFocus={() => {
					if (!inGrove) {
						enterGrove(embeddedGrove.id);
					}
				}}
				onShowAllGroves={
					focusedId
						? () => {
								focusedGrove.leave();
								focusGroves(focusedId);
							}
						: undefined
				}
				renderFrame={(panes, hints) =>
					renderFrame(
						<>
							{leading}
							{panes}
						</>,
						inGrove ? hints : groveHints
					)
				}
			/>
		);
	}

	return renderFrame(
		<>
			{grovesPane}
			{layout.kind === 'split' && (
				<Pane title={previewTitle(previewItem)} flexGrow={1}>
					<GrovePreview item={previewItem} />
				</Pane>
			)}
		</>,
		groveHints
	);
}
