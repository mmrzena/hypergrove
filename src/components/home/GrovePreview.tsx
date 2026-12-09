import React from 'react';

import { Box, Text } from 'ink';

import { useMergeRequestStatus } from '../../hooks/useMergeRequestStatus.js';
import type { Worktree } from '../../storage/index.js';
import { type ClaudeAgentInfo, agentsForWorktree } from '../../utils/claudeAgents.js';
import { formatTimeAgo } from '../../utils/time.js';
import { formatWorktreeRepo } from '../../utils/worktreeLabel.js';
import { AgentSessionRow, getAgentStatusMeta } from '../AgentSessionIndicator.js';
import { MergeRequestCell } from '../MergeRequestCell.js';
import { PaneSection } from '../ui/Pane.js';
import type { HomeListItem } from './GroveList.js';

export function GrovePreview({ item }: { item: HomeListItem | undefined }) {
	if (!item) {
		return null;
	}

	if (item.kind === 'create') {
		return (
			<Box flexDirection="column">
				<Text>Start a new grove for a task or feature.</Text>
				<Text dimColor>Pick repositories (or monorepo projects) and a name; Grove creates a</Text>
				<Text dimColor>worktree for each, copies config files and runs init actions.</Text>
				<Box marginTop={1}>
					<Text dimColor>Press </Text>
					<Text bold color="cyan">
						⏎
					</Text>
					<Text dimColor> to start.</Text>
				</Box>
			</Box>
		);
	}

	if (item.kind === 'adopt') {
		return (
			<Box flexDirection="column">
				<Text>
					{item.count} git worktree{item.count === 1 ? '' : 's'} on disk{' '}
					{item.count === 1 ? 'is' : 'are'} not tracked by any grove.
				</Text>
				<Text dimColor>Adopt them to manage them (and their Claude sessions) from Grove.</Text>
			</Box>
		);
	}

	const { grove, openWorktrees, closedCount, sessions } = item;

	return (
		<Box flexDirection="column">
			<Text dimColor wrap="truncate-start">
				{grove.path}
			</Text>
			<Text dimColor>
				created {formatTimeAgo(grove.createdAt)} · {openWorktrees.length} worktree
				{openWorktrees.length === 1 ? '' : 's'}
				{closedCount > 0 && ` · ${closedCount} closed`}
			</Text>

			<PaneSection label="Worktrees" />
			{openWorktrees.length === 0 && <Text dimColor>No open worktrees</Text>}
			{openWorktrees.map((worktree) => (
				<WorktreePreview
					key={worktree.worktreePath}
					worktree={worktree}
					sessions={agentsForWorktree(sessions, worktree)}
				/>
			))}
		</Box>
	);
}

function WorktreePreview({
	worktree,
	sessions,
}: {
	worktree: Worktree;
	sessions: ClaudeAgentInfo[];
}) {
	const mr = useMergeRequestStatus(worktree.repositoryPath, worktree.branch, true);
	const live = sessions.filter((session) => session.presence !== 'suspended');
	const suspendedCount = sessions.length - live.length;

	return (
		<Box flexDirection="column" flexShrink={0}>
			<Box>
				<Box flexShrink={1}>
					<Text bold wrap="truncate-end">
						{formatWorktreeRepo(worktree)}
					</Text>
				</Box>
				<Box flexShrink={1} marginLeft={2}>
					<Text color="yellow" wrap="truncate-end">
						{worktree.branch}
					</Text>
				</Box>
				<Box flexShrink={0}>
					<MergeRequestCell mr={mr} marginLeft={2} />
				</Box>
			</Box>
			{live.map((session, i) => (
				<Box key={session.sessionId ?? i} marginLeft={2}>
					<AgentSessionRow session={session} />
				</Box>
			))}
			{suspendedCount > 0 && (
				<Box marginLeft={2} height={1}>
					<Text dimColor>
						{getAgentStatusMeta('suspended').icon} {suspendedCount} suspended session
						{suspendedCount === 1 ? '' : 's'}
					</Text>
				</Box>
			)}
		</Box>
	);
}
