import React, { useEffect, useState } from 'react';

import { Box, Text } from 'ink';

import type { ClaudeAgentInfo } from '../utils/claudeAgents.js';

// Grove-style loader frames, used to animate "busy" sessions. Ghostty draws ✽ from a
// fallback font wider than one cell, which the next cell clips into a broken shape, so a
// plain '*' takes its place (Ghostty can't be detected reliably inside tmux/screen).
const LOADER_FRAMES = ['·', '✢', '✳', '✶', '✻', '*'];

export type StatusGroup =
	| 'attention'
	| 'error'
	| 'busy'
	| 'idle'
	| 'done'
	| 'stopped'
	| 'suspended';

const GROUP_RANK: Record<StatusGroup, number> = {
	attention: 0,
	error: 1,
	busy: 2,
	idle: 3,
	done: 4,
	stopped: 5,
	suspended: 6,
};

interface StatusMeta {
	icon: string;
	color: string;
	group: StatusGroup;
	/** Whether to animate the icon (for in-progress sessions). */
	animate?: boolean;
}

/**
 * Direct mapping from the status reported by `claude agents --json` to a display
 * icon and color. The CLI returns the authoritative state, so this is a simple
 * lookup with no state derivation.
 */
const STATUS_META: Record<string, StatusMeta> = {
	busy: { icon: '✻', color: '#C15F3C', group: 'busy', animate: true },
	working: { icon: '✻', color: '#C15F3C', group: 'busy', animate: true },
	running: { icon: '✻', color: '#C15F3C', group: 'busy', animate: true },
	waiting: { icon: '▲', color: 'yellow', group: 'attention' },
	blocked: { icon: '▲', color: 'yellow', group: 'attention' },
	idle: { icon: '·', color: 'gray', group: 'idle' },
	completed: { icon: '✓', color: 'green', group: 'done' },
	done: { icon: '✓', color: 'green', group: 'done' },
	failed: { icon: '✗', color: 'red', group: 'error' },
	error: { icon: '✗', color: 'red', group: 'error' },
	stopped: { icon: '■', color: 'gray', group: 'stopped' },
	// Interactive session retained after its terminal closed; resume to reconnect.
	suspended: { icon: '‖', color: 'gray', group: 'suspended' },
};

const DEFAULT_META: StatusMeta = { icon: '•', color: 'gray', group: 'stopped' };

/**
 * Resolve the display metadata for a raw Claude session status.
 */
export function getAgentStatusMeta(status?: string): StatusMeta {
	return STATUS_META[(status ?? '').toLowerCase()] ?? DEFAULT_META;
}

// One app-wide animation clock shared by every animated icon. Separate per-icon
// timers fired out of phase, multiplying re-renders; each re-render of a screen
// taller than the terminal makes Ink clear and redraw everything (flicker).
const LOADER_INTERVAL_MS = 250;
let loaderFrame = 0;
let loaderTimer: ReturnType<typeof setInterval> | null = null;
const loaderListeners = new Set<(frame: number) => void>();

function subscribeLoader(listener: (frame: number) => void): () => void {
	loaderListeners.add(listener);
	if (!loaderTimer) {
		loaderTimer = setInterval(() => {
			loaderFrame = (loaderFrame + 1) % LOADER_FRAMES.length;
			for (const notify of loaderListeners) {
				notify(loaderFrame);
			}
		}, LOADER_INTERVAL_MS);
	}
	return () => {
		loaderListeners.delete(listener);
		if (loaderListeners.size === 0 && loaderTimer) {
			clearInterval(loaderTimer);
			loaderTimer = null;
		}
	};
}

/**
 * Drive the grove-style loader animation: while `active`, follows the shared
 * loader clock and returns the current frame; otherwise stays on the first.
 */
export function useAgentLoaderFrame(active: boolean): string {
	const [frameIndex, setFrameIndex] = useState(() => loaderFrame);

	useEffect(() => {
		if (!active) {
			return;
		}
		return subscribeLoader(setFrameIndex);
	}, [active]);

	return LOADER_FRAMES[active ? frameIndex : 0];
}

/**
 * A single Claude session status icon, animated for in-progress (busy) states.
 */
export function AgentStatusIcon({ status }: { status?: string }) {
	const meta = getAgentStatusMeta(status);
	const frame = useAgentLoaderFrame(meta.animate ?? false);
	const icon = meta.animate ? frame : meta.icon;
	return <Text color={meta.color}>{icon}</Text>;
}

export function getAgentStatusLabel(session: { status?: string; waitingFor?: string }): string {
	const name = session.status ?? 'unknown';
	if (getAgentStatusMeta(name).group === 'attention' && session.waitingFor) {
		return `${name}: ${session.waitingFor}`;
	}
	return name;
}

export function agentDisplayStatus(session: ClaudeAgentInfo): { status?: string; label: string } {
	if (session.presence === 'suspended') {
		return { status: 'suspended', label: 'suspended' };
	}
	return { status: session.status, label: getAgentStatusLabel(session) };
}

export function getAgentStatusGroup(status?: string): StatusGroup {
	return getAgentStatusMeta(status).group;
}

export function agentStatusRank(status?: string): number {
	return GROUP_RANK[getAgentStatusMeta(status).group];
}

export function dominantAgentStatus(sessions: ClaudeAgentInfo[]): string | undefined {
	let best: string | undefined;
	let bestRank = Number.POSITIVE_INFINITY;
	for (const session of sessions) {
		const status = (session.status ?? '').toLowerCase();
		const rank = agentStatusRank(status);
		if (rank < bestRank) {
			best = status;
			bestRank = rank;
		}
	}
	return best;
}

export function DominantStatusCell({ sessions }: { sessions: ClaudeAgentInfo[] }) {
	const status = dominantAgentStatus(sessions);
	return (
		<Box width={2} flexShrink={0}>
			{status ? <AgentStatusIcon status={status} /> : <Text> </Text>}
		</Box>
	);
}

export function AgentSessionRow({
	session,
	cursor,
	selected = false,
	suffix,
	title,
}: {
	session: ClaudeAgentInfo;
	cursor?: React.ReactNode;
	selected?: boolean;
	suffix?: string;
	/** The session's topic, from Claude's own title for it */
	title?: string;
}) {
	const { status, label } = agentDisplayStatus(session);
	return (
		<Box height={1}>
			{cursor}
			<Box width={2} flexShrink={0}>
				<AgentStatusIcon status={status} />
			</Box>
			<Box flexShrink={1}>
				<Text bold={selected} color={selected ? 'cyan' : undefined} wrap="truncate-end">
					{session.name || suffix || 'claude'}
				</Text>
			</Box>
			<Box flexShrink={1} marginLeft={2}>
				<Text color={getAgentStatusMeta(status).color} wrap="truncate-end">
					{label}
				</Text>
			</Box>
			{session.name && suffix && (
				<Box flexShrink={0}>
					<Text dimColor> · {suffix}</Text>
				</Box>
			)}
			{title && (
				<Box flexShrink={1} marginLeft={2}>
					<Text wrap="truncate-end">{title}</Text>
				</Box>
			)}
		</Box>
	);
}

const SUMMARY_GROUPS: Array<{ group: StatusGroup; status: string; label: string }> = [
	{ group: 'busy', status: 'busy', label: 'busy' },
	{ group: 'attention', status: 'waiting', label: 'waiting' },
	{ group: 'idle', status: 'idle', label: 'idle' },
];

export function AgentSummary({ sessions }: { sessions: ClaudeAgentInfo[] }) {
	const counts = SUMMARY_GROUPS.map((entry) => ({
		...entry,
		count: sessions.filter((s) => getAgentStatusGroup(s.status) === entry.group).length,
	})).filter((entry) => entry.count > 0);
	if (counts.length === 0) {
		return null;
	}
	return (
		<Box gap={2}>
			{counts.map(({ status, label, count }) => (
				<Text key={status}>
					<AgentStatusIcon status={status} />
					<Text color={getAgentStatusMeta(status).color}>
						{' '}
						{count} {label}
					</Text>
				</Text>
			))}
		</Box>
	);
}
