import React, { useRef } from 'react';

import { Box, type DOMElement, Text } from 'ink';

import { useOnRelease } from '@ink-tools/ink-mouse';

import { useTasks } from '../hooks/useTasks.js';
import { useFocusedGrove } from '../navigation/FocusedGroveContext.js';
import { useNavigation } from '../navigation/useNavigation.js';
import { UNKNOWN_VERSION } from '../utils/version.js';
import { AgentSummary } from './AgentSessionIndicator.js';
import { useAgentSessions } from './AgentSessionsContext.js';
import { useUpdateStatus } from './UpdateStatusContext.js';

interface StatusBarProps {
	workspaceName?: string | null;
}

export function StatusBar({ workspaceName }: StatusBarProps) {
	const runningTasks = useTasks({ status: 'running' });
	const runningCount = runningTasks.length;
	const { current, latest, updateAvailable } = useUpdateStatus();
	const { sessions } = useAgentSessions();
	const { goHome, replace, current: navState } = useNavigation();
	// Focus mode runs in a Herdr space, whose sidebar already lists the agents.
	const focusedGroveId = useFocusedGrove().groveId;
	const summaryRef = useRef<DOMElement>(null);
	useOnRelease(summaryRef, (event) => {
		if (event.button !== 'left') {
			return;
		}
		if (navState.screen === 'home') {
			replace('home', { ...navState.params, view: 'sessions' });
		} else {
			goHome({ view: 'sessions' });
		}
	});

	return (
		<Box paddingX={1} width="100%" height={1} flexShrink={0} overflow="hidden">
			<Box flexGrow={1} gap={2}>
				<Text wrap="truncate-end">
					<Text color="green" bold>
						🌳 Grove
					</Text>
					{workspaceName && (
						<>
							<Text dimColor> › </Text>
							<Text color="cyan" bold>
								{workspaceName}
							</Text>
						</>
					)}
				</Text>
				{!focusedGroveId && (
					<Box ref={summaryRef}>
						<AgentSummary sessions={sessions} />
					</Box>
				)}
				{runningCount > 0 && (
					<Text color="yellow">
						● {runningCount} task{runningCount === 1 ? '' : 's'}
					</Text>
				)}
			</Box>
			{current !== UNKNOWN_VERSION && (
				<Box flexShrink={0}>
					<Text dimColor>v{current}</Text>
					{updateAvailable && latest && <Text color="yellow"> → {latest}</Text>}
				</Box>
			)}
		</Box>
	);
}
