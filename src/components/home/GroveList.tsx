import React from 'react';

import { Box, Text } from 'ink';

import type { GroveReference, Worktree } from '../../storage/index.js';
import type { ClaudeAgentInfo } from '../../utils/claudeAgents.js';
import { formatShortAge } from '../../utils/time.js';
import { DominantStatusCell } from '../AgentSessionIndicator.js';
import { RowCursor, SelectableRows, scrollWindow } from '../ui/SelectableRows.js';

export type HomeListItem =
	| {
			kind: 'grove';
			grove: GroveReference;
			openWorktrees: Worktree[];
			closedCount: number;
			sessions: ClaudeAgentInfo[];
	  }
	| { kind: 'create' }
	| { kind: 'adopt'; count: number };

type GroveListProps = {
	items: HomeListItem[];
	selectedIndex: number;
	height: number;
	focused?: boolean;
	onSelect: (index: number) => void;
	onActivate: (index: number) => void;
};

export function GroveList({
	items,
	selectedIndex,
	height,
	focused = true,
	onSelect,
	onActivate,
}: GroveListProps) {
	const { start, end } = scrollWindow(items.length, selectedIndex, height);
	const visible = items.slice(start, end);

	return (
		<SelectableRows count={visible.length} offset={start} onSelect={onSelect} onActivate={onActivate}>
			{visible.map((item, i) => (
				<GroveListRow
					key={item.kind === 'grove' ? item.grove.id : item.kind}
					item={item}
					selected={start + i === selectedIndex}
					focused={focused}
				/>
			))}
		</SelectableRows>
	);
}

function GroveListRow({
	item,
	selected,
	focused,
}: {
	item: HomeListItem;
	selected: boolean;
	focused: boolean;
}) {
	if (item.kind !== 'grove') {
		const label =
			item.kind === 'create'
				? '+ New grove'
				: `» Adopt ${item.count} worktree${item.count === 1 ? '' : 's'}`;
		return (
			<Box height={1}>
				<RowCursor selected={selected} focused={focused} />
				<Text color={selected ? 'cyan' : 'green'} bold={selected}>
					{label}
				</Text>
			</Box>
		);
	}

	return (
		<StatusListRow
			selected={selected}
			focused={focused}
			sessions={item.sessions}
			name={item.grove.name}
			meta={`${item.openWorktrees.length}wt ${formatShortAge(item.grove.createdAt).padStart(3)}`}
		/>
	);
}

export function StatusListRow({
	selected,
	focused = true,
	sessions,
	name,
	meta,
}: {
	selected: boolean;
	focused?: boolean;
	sessions: ClaudeAgentInfo[];
	name: string;
	meta: string;
}) {
	return (
		<Box height={1}>
			<RowCursor selected={selected} focused={focused} />
			<DominantStatusCell sessions={sessions} />
			<Box flexGrow={1} flexShrink={1} flexBasis={0}>
				<Text color={selected && focused ? 'cyan' : undefined} bold={selected} wrap="truncate-end">
					{name}
				</Text>
			</Box>
			<Box flexShrink={0} marginLeft={1}>
				<Text dimColor>{meta}</Text>
			</Box>
		</Box>
	);
}
