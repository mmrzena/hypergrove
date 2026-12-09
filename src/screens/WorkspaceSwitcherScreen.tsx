import React, { useEffect, useMemo, useState } from 'react';

import { Box, Text, useApp, useInput } from 'ink';

import path from 'path';

import { AgentSessionRow, agentStatusRank } from '../components/AgentSessionIndicator.js';
import { useAgentSessions } from '../components/AgentSessionsContext.js';
import { StatusListRow } from '../components/home/GroveList.js';
import { useAppMenu } from '../components/home/MenuModal.js';
import { KEYBAR_ROWS, KeyBar } from '../components/ui/KeyBar.js';
import { PANE_BORDER_ROWS, Pane, PaneSection, splitListWidth } from '../components/ui/Pane.js';
import { SelectableRows, cycleIndex, scrollWindow } from '../components/ui/SelectableRows.js';
import { useService } from '../di/index.js';
import { useScreenSize } from '../hooks/useTerminalSize.js';
import { useNavigation } from '../navigation/useNavigation.js';
import {
	SessionsServiceToken,
	SettingsServiceToken,
	WorkspaceServiceToken,
} from '../services/tokens.js';
import { readGrovesIndexAt } from '../storage/index.js';
import type { WorkspaceContext } from '../storage/types.js';
import { type ClaudeAgentInfo, isWithinDirectory } from '../utils/claudeAgents.js';
import { pluralize } from '../utils/plural.js';

const PREVIEW_HEADER_ROWS = 4;

const WORKSPACE_GROVE_FOLDER = '.grove';

interface SwitcherLocation {
	type: 'workspace' | 'repo';
	name: string;
	path: string;
	groveCount: number;
}

/**
 * Global "home" shown when Grove is launched outside any workspace and outside a
 * git repository. It does NOT allow creating groves; instead it lists every
 * known workspace and repo (with a grove count) so the user can switch into one.
 * Selecting a location switches the active context to that location and opens its
 * normal home screen (where creation is available).
 */
interface WorkspaceSwitcherScreenProps {
	/** Location to pre-select on mount (e.g. when returning from its home screen). */
	selectedLocationPath?: string;
}

export function WorkspaceSwitcherScreen({ selectedLocationPath }: WorkspaceSwitcherScreenProps) {
	const { navigate, replace } = useNavigation();
	const { exit } = useApp();
	const workspaceService = useService(WorkspaceServiceToken);
	const settingsService = useService(SettingsServiceToken);
	const sessionsService = useService(SessionsServiceToken);
	const { sessions } = useAgentSessions();
	const { columns, rows } = useScreenSize();

	// Build the list of switchable locations once. A location is skipped when it
	// has no grove data (missing folder or zero groves) — this silently handles
	// repos/workspaces that were deleted or never produced a grove. Order is
	// stable (workspaces then repos, as stored); we intentionally do NOT reorder
	// by recent use so locations stay in a predictable place.
	const [locations] = useState<SwitcherLocation[]>(() => {
		const result: SwitcherLocation[] = [];

		const add = (type: 'workspace' | 'repo', name: string, locPath: string) => {
			const groveFolder = path.join(locPath, WORKSPACE_GROVE_FOLDER);
			const groveCount = readGrovesIndexAt(groveFolder).length;
			if (groveCount > 0) {
				result.push({ type, name, path: locPath, groveCount });
			}
		};

		for (const ref of workspaceService.readGlobalWorkspaces().workspaces) {
			add(ref.type === 'repo' ? 'repo' : 'workspace', ref.name, ref.path);
		}

		return result;
	});

	// Pre-select the requested location; fall back to the first location when it's
	// missing or none was requested.
	const [selectedIndex, setSelectedIndex] = useState(() => {
		if (!selectedLocationPath) {
			return 0;
		}
		const index = locations.findIndex((location) => location.path === selectedLocationPath);
		return index >= 0 ? index : 0;
	});
	const menu = useAppMenu();

	const applyContext = (context: WorkspaceContext) => {
		workspaceService.setCurrentContext(context);
		settingsService.setContext(context);
		sessionsService.setSessionsPath(settingsService.getStorageConfig().sessionsPath);
	};

	// Ensure the active context is the global one whenever this screen is shown
	// (e.g. after switching into a workspace and navigating back).
	useEffect(() => {
		applyContext(workspaceService.getGlobalContext());
	}, []);

	const openLocation = (location: SwitcherLocation) => {
		// Build the target context from the location type (no git/workspace re-detection,
		// which could fail and silently fall back to global), then open the normal
		// home screen for it.
		const context =
			location.type === 'repo'
				? workspaceService.buildRepoContext(location.path)
				: workspaceService.resolveContext(location.path);
		applyContext(context);
		// Stamp the selection into our own params first so returning via goBack()
		// re-selects this location instead of the first one.
		replace('globalHome', { selectedLocationPath: location.path });
		navigate('home', {});
	};

	useInput((input, key) => {
		if (menu.handleInput(input, key)) {
			return;
		}

		if (input === 'm') {
			menu.open();
		} else if (input === 'q') {
			exit();
		} else if (locations.length > 0) {
			if (key.upArrow || input === 'k') {
				setSelectedIndex((prev) => cycleIndex(prev, -1, locations.length));
			} else if (key.downArrow || input === 'j') {
				setSelectedIndex((prev) => cycleIndex(prev, 1, locations.length));
			} else if (key.return || key.rightArrow || input === 'l') {
				openLocation(locations[selectedIndex]);
			}
		}
	});

	const sessionsByPath = useMemo(
		() =>
			new Map(
				locations.map((location): [string, ClaudeAgentInfo[]] => [
					location.path,
					sessions.filter((s) => s.cwd && isWithinDirectory(s.cwd, location.path)),
				])
			),
		[locations, sessions]
	);

	if (menu.modal) {
		return menu.modal;
	}

	if (locations.length === 0) {
		return (
			<Box flexDirection="column" paddingX={1} paddingTop={1}>
				<Text dimColor>No groves found in any workspace or repository yet.</Text>
				<Box marginTop={1} flexDirection="column">
					<Text dimColor>To get started:</Text>
					<Text dimColor>
						• <Text color="cyan">cd</Text> into a git repository and run <Text color="cyan">grove</Text>
					</Text>
					<Text dimColor>
						• or run <Text color="cyan">grove workspace init</Text> to create a workspace
					</Text>
				</Box>
			</Box>
		);
	}

	const paneHeight = rows - KEYBAR_ROWS;
	const listWidth = splitListWidth(columns);
	const split = listWidth !== undefined;
	const { start, end } = scrollWindow(
		locations.length,
		selectedIndex,
		paneHeight - PANE_BORDER_ROWS
	);
	const selected = locations[selectedIndex];
	const selectedSessions = selected
		? (sessionsByPath.get(selected.path) ?? [])
				.filter((session) => session.presence !== 'suspended')
				.sort((a, b) => agentStatusRank(a.status) - agentStatusRank(b.status))
		: [];

	return (
		<Box flexDirection="column" height={rows}>
			<Box height={paneHeight}>
				<Pane title="Workspaces & repos" focused width={listWidth} flexGrow={split ? 0 : 1}>
					<SelectableRows
						count={end - start}
						offset={start}
						onSelect={setSelectedIndex}
						onActivate={(index) => {
							const location = locations[index];
							if (location) {
								openLocation(location);
							}
						}}
					>
						{locations.slice(start, end).map((location, i) => {
							return (
								<StatusListRow
									key={location.path}
									selected={start + i === selectedIndex}
									sessions={sessionsByPath.get(location.path) ?? []}
									name={location.name}
									meta={pluralize(location.groveCount, 'grove')}
								/>
							);
						})}
					</SelectableRows>
				</Pane>
				{split && selected && (
					<Pane title={selected.name} flexGrow={1}>
						<Text dimColor wrap="truncate-start">
							{selected.path}
						</Text>
						<Text>
							{selected.type === 'workspace' ? 'Workspace' : 'Repository'}
							<Text dimColor> · </Text>
							<Text color="green">{pluralize(selected.groveCount, 'grove')}</Text>
						</Text>
						<PaneSection label="Sessions" />
						{selectedSessions.length === 0 ? (
							<Text dimColor>No Claude sessions running here.</Text>
						) : (
							selectedSessions
								.slice(0, Math.max(1, paneHeight - PANE_BORDER_ROWS - PREVIEW_HEADER_ROWS))
								.map((session) => (
									<AgentSessionRow key={session.sessionId ?? session.name} session={session} />
								))
						)}
					</Pane>
				)}
			</Box>
			<KeyBar
				hints={[
					{ keys: '↑↓', label: 'move' },
					{ keys: '⏎', label: 'open' },
					{ keys: 'm', label: 'menu' },
					{ keys: 'q', label: 'quit' },
				]}
			/>
		</Box>
	);
}
