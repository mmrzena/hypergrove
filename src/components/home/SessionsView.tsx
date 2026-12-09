import React, { useEffect, useMemo, useRef, useState } from 'react';

import { Box, type Key, Text, useInput } from 'ink';

import { useService } from '../../di/index.js';
import {
	agentSessionOpenLabel,
	agentSessionOpenVerb,
	useAgentSessionLauncher,
} from '../../hooks/useAgentSessionLauncher.js';
import { useSessionTtys } from '../../hooks/useSessionTtys.js';
import { ClaudeSessionServiceToken } from '../../services/tokens.js';
import type { GroveReference, Worktree } from '../../storage/index.js';
import { focusSessionTerminal, ttyLabel } from '../../terminals/focus.js';
import { sessionDisplayName } from '../../utils/claudeAgents.js';
import { useAgentSessions } from '../AgentSessionsContext.js';
import { KeyBar } from '../ui/KeyBar.js';
import { homeBodyHeight } from './HomeTabs.js';
import {
	type GridDirection,
	type SessionEntry,
	SessionTiles,
	buildSessionEntries,
	layoutSessionGrid,
	moveInGrid,
	tileColumns,
} from './SessionTiles.js';

const NOTICE_MS = 3000;
const GRID_PADDING_X = 1;

type Notice = { text: string; tone: 'info' | 'error' };

type SessionsViewProps = {
	groveWorktrees: Array<{ grove: GroveReference; openWorktrees: Worktree[] }>;
	tabs: React.ReactNode;
	rows: number;
	columns: number;
	selectedSessionId?: string;
	onShowGroves: () => void;
	onOpenWorktree: (entry: SessionEntry) => void;
	onMenu: () => void;
	isActive: boolean;
};

function arrowDirection(input: string, key: Key): GridDirection | undefined {
	if (key.upArrow || input === 'k') return 'up';
	if (key.downArrow || input === 'j') return 'down';
	if (key.leftArrow || input === 'h') return 'left';
	if (key.rightArrow || input === 'l') return 'right';
	return undefined;
}

export function SessionsView({
	groveWorktrees,
	tabs,
	rows,
	columns,
	selectedSessionId,
	onShowGroves,
	onOpenWorktree,
	onMenu,
	isActive,
}: SessionsViewProps) {
	const claudeSessionService = useService(ClaudeSessionServiceToken);
	const { sessions, refresh, removeSession } = useAgentSessions();
	const openAgentSession = useAgentSessionLauncher();
	const { ttyOf, rescan } = useSessionTtys(sessions);

	const [showSuspended, setShowSuspended] = useState(false);
	const [confirmTerminate, setConfirmTerminate] = useState(false);
	const [notice, setNotice] = useState<Notice | null>(null);
	const busy = useRef(false);

	useEffect(() => {
		if (!notice) {
			return;
		}
		const timer = setTimeout(() => setNotice(null), NOTICE_MS);
		return () => clearTimeout(timer);
	}, [notice]);

	const entries = useMemo(
		() => buildSessionEntries(groveWorktrees, sessions),
		[groveWorktrees, sessions]
	);
	const suspendedCount = entries.filter((e) => e.session.presence === 'suspended').length;
	const visible = useMemo(
		() => (showSuspended ? entries : entries.filter((e) => e.session.presence !== 'suspended')),
		[entries, showSuspended]
	);

	const gridWidth = columns - GRID_PADDING_X * 2;
	const gridHeight = homeBodyHeight(rows);
	const gridColumns = tileColumns(gridWidth);
	const blocks = useMemo(() => layoutSessionGrid(visible, gridColumns), [visible, gridColumns]);

	const [selectedId, setSelectedId] = useState(selectedSessionId);
	const selectedIndex = Math.max(
		0,
		visible.findIndex((e) => e.session.sessionId === selectedId)
	);
	const selected = visible[selectedIndex];
	const selectedTty = ttyOf(selected?.session.sessionId);
	const canAttachNew = Boolean(selectedTty) && selected?.session.kind === 'background';

	const select = (index: number) => {
		setSelectedId(visible[index]?.session.sessionId);
		setConfirmTerminate(false);
	};

	const launchNew = async (entry: SessionEntry) => {
		const verb = agentSessionOpenVerb(entry.session);
		const name = sessionDisplayName(entry.session);
		setNotice({ text: `${verb} ${name}…`, tone: 'info' });
		const { worktree } = entry;
		const result = await openAgentSession(entry.session, {
			workingDir: worktree?.worktreePath ?? entry.session.cwd ?? process.cwd(),
			repositoryPath: worktree?.repositoryPath,
			projectPath: worktree?.projectPath,
			groveName: entry.grove?.name,
			worktreeName: worktree?.name,
		});
		setNotice(
			result.success
				? { text: `${verb} ${name} in a new terminal`, tone: 'info' }
				: { text: result.message, tone: 'error' }
		);
		refresh();
		rescan();
	};

	const openOrFocus = async (entry: SessionEntry) => {
		const name = sessionDisplayName(entry.session);
		const tty = ttyOf(entry.session.sessionId);
		if (!tty) {
			await launchNew(entry);
			return;
		}
		const app = await focusSessionTerminal(tty);
		if (app) {
			setNotice({ text: `Focused ${name} in ${app}`, tone: 'info' });
		} else if (entry.session.kind === 'background') {
			await launchNew(entry);
		} else {
			setNotice({
				text: `${name} runs on ${ttyLabel(tty)}, but no Ghostty window owns it`,
				tone: 'error',
			});
		}
	};

	const runExclusive = (task: () => Promise<void>) => {
		if (busy.current) {
			return;
		}
		busy.current = true;
		void task().finally(() => {
			busy.current = false;
		});
	};

	const terminate = (entry: SessionEntry | undefined) => {
		setConfirmTerminate(false);
		const sessionId = entry?.session.sessionId;
		if (!sessionId) {
			return;
		}
		void claudeSessionService.archiveSession(sessionId);
		removeSession(sessionId);
		setNotice({ text: `Terminated ${sessionDisplayName(entry.session)}`, tone: 'info' });
	};

	useInput(
		(input, key) => {
			if (confirmTerminate) {
				if (input === 'y') {
					terminate(selected);
				} else if (input === 'n' || key.escape) {
					setConfirmTerminate(false);
				}
				return;
			}
			const direction = arrowDirection(input, key);
			if (direction) {
				select(moveInGrid(blocks, selectedIndex, direction, visible.length));
			} else if (key.return && selected) {
				runExclusive(() => openOrFocus(selected));
			} else if (input === 'a' && canAttachNew && selected) {
				runExclusive(() => launchNew(selected));
			} else if (input === 'g' && selected?.grove) {
				onOpenWorktree(selected);
			} else if (input === 'x' && selected) {
				setConfirmTerminate(true);
			} else if (input === 'u' && suspendedCount > 0) {
				setShowSuspended((prev) => !prev);
			} else if (key.tab || input === 's' || key.escape) {
				onShowGroves();
			} else if (input === 'm') {
				onMenu();
			}
		},
		{ isActive }
	);

	const openLabel = selectedTty
		? 'focus'
		: selected
			? agentSessionOpenLabel(selected.session)
			: undefined;
	const hints = confirmTerminate
		? [
				{ keys: 'y', label: `terminate ${selected ? sessionDisplayName(selected.session) : ''}` },
				{ keys: 'n', label: 'cancel' },
			]
		: [
				{ keys: '←↑↓→', label: 'move' },
				openLabel && { keys: '⏎', label: openLabel.toLowerCase() },
				canAttachNew && { keys: 'a', label: 'attach in new terminal' },
				selected?.grove && { keys: 'g', label: 'worktree' },
				selected && { keys: 'x', label: 'terminate' },
				suspendedCount > 0 && {
					keys: 'u',
					label: showSuspended ? 'hide suspended' : `${suspendedCount} suspended`,
				},
				{ keys: 'tab', label: 'groves' },
				{ keys: 'm', label: 'menu' },
			];

	return (
		<Box flexDirection="column" height={rows}>
			{tabs}
			<Box height={gridHeight} paddingX={GRID_PADDING_X} flexDirection="column" overflow="hidden">
				<SessionTiles
					entries={visible}
					blocks={blocks}
					columns={gridColumns}
					selectedIndex={selectedIndex}
					width={gridWidth}
					height={gridHeight}
					isOpen={(entry) => Boolean(ttyOf(entry.session.sessionId))}
					onSelect={select}
					onActivate={(index) => {
						select(index);
						const entry = visible[index];
						if (entry) {
							runExclusive(() => openOrFocus(entry));
						}
					}}
				/>
			</Box>
			{notice ? (
				<Box paddingX={1} height={1}>
					<Text color={notice.tone === 'error' ? 'red' : 'cyan'} wrap="truncate-end">
						{notice.text}
					</Text>
				</Box>
			) : (
				<KeyBar hints={hints} />
			)}
		</Box>
	);
}
