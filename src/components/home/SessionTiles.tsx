import React from 'react';

import { Box, Text } from 'ink';

import type { GroveReference, Worktree } from '../../storage/index.js';
import {
	type ClaudeAgentInfo,
	agentsForWorktree,
	sessionDisplayName,
} from '../../utils/claudeAgents.js';
import { formatShortAge } from '../../utils/time.js';
import {
	AgentStatusIcon,
	type StatusGroup,
	agentDisplayStatus,
	agentStatusRank,
	getAgentStatusGroup,
	getAgentStatusMeta,
} from '../AgentSessionIndicator.js';
import { ClickableTile } from './ClickableTile.js';

export interface SessionEntry {
	session: ClaudeAgentInfo;
	grove?: GroveReference;
	worktree?: Worktree;
}

type SessionSection = 'needs' | 'ready' | 'working' | 'done' | 'stopped';

const SECTION_OF_GROUP: Record<StatusGroup, SessionSection> = {
	attention: 'needs',
	error: 'needs',
	idle: 'ready',
	done: 'done',
	busy: 'working',
	stopped: 'stopped',
	suspended: 'stopped',
};

const SECTION_ORDER: SessionSection[] = ['needs', 'ready', 'working', 'done', 'stopped'];

const SECTION_META: Record<SessionSection, { label: string; color: string; hint: string }> = {
	needs: { label: 'Needs you', color: 'yellow', hint: 'blocked on a prompt or failed' },
	ready: { label: 'Your turn', color: 'white', hint: 'finished, waiting for your next message' },
	working: { label: 'Working', color: '#C15F3C', hint: 'busy, nothing to do yet' },
	done: { label: 'Done', color: 'green', hint: 'finished background jobs to review' },
	stopped: { label: 'Stopped', color: 'gray', hint: 'suspended or stopped' },
};

const TILE_HEIGHT = 6;
const MIN_TILE_WIDTH = 38;
const TILE_GAP = 1;

export function sessionSection(session: ClaudeAgentInfo): SessionSection {
	if (session.presence === 'suspended') {
		return 'stopped';
	}
	return SECTION_OF_GROUP[getAgentStatusGroup(session.status)];
}

export function buildSessionEntries(
	groveWorktrees: Array<{ grove: GroveReference; openWorktrees: Worktree[] }>,
	sessions: ClaudeAgentInfo[]
): SessionEntry[] {
	const matched = new Set<ClaudeAgentInfo>();
	const entries: SessionEntry[] = [];
	for (const { grove, openWorktrees } of groveWorktrees) {
		for (const worktree of openWorktrees) {
			for (const session of agentsForWorktree(sessions, worktree)) {
				if (!matched.has(session)) {
					matched.add(session);
					entries.push({ session, grove, worktree });
				}
			}
		}
	}
	for (const session of sessions) {
		if (!matched.has(session)) {
			entries.push({ session });
		}
	}
	return entries.sort(
		(a, b) =>
			SECTION_ORDER.indexOf(sessionSection(a.session)) -
				SECTION_ORDER.indexOf(sessionSection(b.session)) ||
			agentStatusRank(a.session.status) - agentStatusRank(b.session.status) ||
			(b.session.startedAt ?? 0) - (a.session.startedAt ?? 0)
	);
}

function sessionEntryLocation({ session, grove, worktree }: SessionEntry): string {
	if (!grove || !worktree) {
		return session.cwd ?? '';
	}
	return grove.name === worktree.name ? grove.name : `${grove.name} › ${worktree.name}`;
}

export type GridBlock =
	| { kind: 'header'; section: SessionSection; count: number }
	| { kind: 'tiles'; indices: number[] };

export function tileColumns(width: number): number {
	return Math.max(1, Math.floor((width + TILE_GAP) / (MIN_TILE_WIDTH + TILE_GAP)));
}

export function layoutSessionGrid(entries: SessionEntry[], columns: number): GridBlock[] {
	const bySection = new Map<SessionSection, number[]>();
	entries.forEach((entry, index) => {
		const section = sessionSection(entry.session);
		const indices = bySection.get(section);
		if (indices) {
			indices.push(index);
		} else {
			bySection.set(section, [index]);
		}
	});
	const blocks: GridBlock[] = [];
	for (const section of SECTION_ORDER) {
		const indices = bySection.get(section);
		if (!indices) {
			continue;
		}
		blocks.push({ kind: 'header', section, count: indices.length });
		for (let i = 0; i < indices.length; i += columns) {
			blocks.push({ kind: 'tiles', indices: indices.slice(i, i + columns) });
		}
	}
	return blocks;
}

function blockHeight(block: GridBlock): number {
	return block.kind === 'header' ? 1 : TILE_HEIGHT;
}

export type GridDirection = 'up' | 'down' | 'left' | 'right';

export function moveInGrid(
	blocks: GridBlock[],
	selected: number,
	direction: GridDirection,
	total: number
): number {
	if (total === 0) {
		return 0;
	}
	if (direction === 'left' || direction === 'right') {
		return Math.max(0, Math.min(total - 1, selected + (direction === 'left' ? -1 : 1)));
	}
	const tileRows = blocks.flatMap((b) => (b.kind === 'tiles' ? [b.indices] : []));
	const rowIndex = tileRows.findIndex((row) => row.includes(selected));
	const target = tileRows[rowIndex + (direction === 'up' ? -1 : 1)];
	if (rowIndex < 0 || !target) {
		return selected;
	}
	const column = tileRows[rowIndex].indexOf(selected);
	return target[Math.min(column, target.length - 1)];
}

export function visibleBlocks(blocks: GridBlock[], selected: number, height: number): GridBlock[] {
	const selectedBlock = Math.max(
		0,
		blocks.findIndex((b) => b.kind === 'tiles' && b.indices.includes(selected))
	);
	let start = selectedBlock;
	let used = blockHeight(blocks[selectedBlock] ?? { kind: 'tiles', indices: [] });
	while (start > 0 && used + blockHeight(blocks[start - 1]) <= height) {
		start -= 1;
		used += blockHeight(blocks[start]);
	}
	let end = selectedBlock + 1;
	while (end < blocks.length && used + blockHeight(blocks[end]) <= height) {
		used += blockHeight(blocks[end]);
		end += 1;
	}
	return blocks.slice(start, end);
}

function tileBorderColor(selected: boolean, section: SessionSection): string {
	if (selected) {
		return 'cyan';
	}
	return section === 'needs' ? 'yellow' : 'gray';
}

function SessionTile({
	entry,
	width,
	selected,
	open,
}: {
	entry: SessionEntry;
	width: number;
	selected: boolean;
	open: boolean;
}) {
	const { session, worktree } = entry;
	const { status, label } = agentDisplayStatus(session);
	const age = session.startedAt ? formatShortAge(new Date(session.startedAt).toISOString()) : '';
	const kind = session.kind ?? 'interactive';
	return (
		<Box
			borderStyle="round"
			borderColor={tileBorderColor(selected, sessionSection(session))}
			flexDirection="column"
			width={width}
			height={TILE_HEIGHT}
			paddingX={1}
		>
			<Box>
				<Box flexGrow={1} flexShrink={1} flexBasis={0}>
					<Text wrap="truncate-end">
						<AgentStatusIcon status={status} />
						<Text color={getAgentStatusMeta(status).color}> {label}</Text>
					</Text>
				</Box>
				{open && (
					<Box flexShrink={0} marginLeft={1}>
						<Text color="green">◂ open</Text>
					</Box>
				)}
			</Box>
			<Text bold color={selected ? 'cyan' : undefined} wrap="truncate-end">
				{sessionDisplayName(session)}
			</Text>
			<Text dimColor wrap="truncate-start">
				{sessionEntryLocation(entry) || 'unknown location'}
			</Text>
			<Box>
				<Box flexGrow={1} flexShrink={1} flexBasis={0}>
					<Text color="yellow" wrap="truncate-end">
						{worktree?.branch ?? ''}
					</Text>
				</Box>
				<Box flexShrink={0} marginLeft={1}>
					<Text dimColor>
						{kind}
						{age && ` · ${age}`}
					</Text>
				</Box>
			</Box>
		</Box>
	);
}

export function SessionTiles({
	entries,
	blocks,
	columns,
	selectedIndex,
	width,
	height,
	isOpen,
	onSelect,
	onActivate,
}: {
	entries: SessionEntry[];
	blocks: GridBlock[];
	columns: number;
	selectedIndex: number;
	width: number;
	height: number;
	isOpen: (entry: SessionEntry) => boolean;
	onSelect: (index: number) => void;
	onActivate: (index: number) => void;
}) {
	if (entries.length === 0) {
		return <Text dimColor>No running Claude sessions. They appear here as soon as one starts.</Text>;
	}
	const tileWidth = Math.floor((width - TILE_GAP * (columns - 1)) / columns);
	return (
		<Box flexDirection="column">
			{visibleBlocks(blocks, selectedIndex, height).map((block) => {
				if (block.kind === 'header') {
					const meta = SECTION_META[block.section];
					return (
						<Box key={`h-${block.section}`} height={1}>
							<Text bold color={meta.color}>
								{meta.label} {block.count}
							</Text>
							<Text dimColor> · {meta.hint}</Text>
						</Box>
					);
				}
				return (
					<Box key={`r-${block.indices[0]}`} height={TILE_HEIGHT}>
						{block.indices.map((index, i) => {
							const entry = entries[index];
							const sessionId = entry.session.sessionId;
							return (
								<ClickableTile
									key={sessionId ?? `t-${index}`}
									marginLeft={i > 0 ? TILE_GAP : 0}
									onPress={() => onSelect(index)}
									onRelease={() => onActivate(index)}
								>
									<SessionTile
										entry={entry}
										width={tileWidth}
										selected={index === selectedIndex}
										open={isOpen(entry)}
									/>
								</ClickableTile>
							);
						})}
					</Box>
				);
			})}
		</Box>
	);
}
