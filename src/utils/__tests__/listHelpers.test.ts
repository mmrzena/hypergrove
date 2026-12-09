import { describe, expect, it } from 'vitest';

import { cycleIndex, scrollWindow } from '../../components/ui/SelectableRows.js';
import { type ClaudeAgentInfo, agentsForWorktree } from '../claudeAgents.js';
import { formatShortAge } from '../time.js';
import { formatWorktreeRepo } from '../worktreeLabel.js';

describe('formatShortAge', () => {
	const now = new Date('2026-11-03T12:00:00Z');
	const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
	const MIN = 60_000;
	const HOUR = 60 * MIN;
	const DAY = 24 * HOUR;

	it.each([
		[10_000, 'now'],
		[5 * MIN, '5m'],
		[3 * HOUR, '3h'],
		[2 * DAY, '2d'],
		[15 * DAY, '2w'],
		[65 * DAY, '2mo'],
		[400 * DAY, '1y'],
	])('formats %i ms as %s', (ms, expected) => {
		expect(formatShortAge(ago(ms), now)).toBe(expected);
	});

	it('returns an empty string for an invalid timestamp', () => {
		expect(formatShortAge('not a date', now)).toBe('');
	});
});

describe('formatWorktreeRepo', () => {
	it('uses the repository name for plain repos', () => {
		expect(formatWorktreeRepo({ repositoryName: 'api' })).toBe('api');
	});

	it('appends the full project path for monorepo projects', () => {
		expect(formatWorktreeRepo({ repositoryName: 'mono', projectPath: 'packages/app' })).toBe(
			'mono.packages/app'
		);
	});
});

describe('agentsForWorktree', () => {
	const agents: ClaudeAgentInfo[] = [
		{ sessionId: 'aaaaaaaa-1111', cwd: '/groves/g/wt' },
		{ sessionId: 'bbbbbbbb-2222', cwd: '/groves/g/wt/packages/app' },
		{ sessionId: 'cccccccc-3333', cwd: '/elsewhere' },
	];

	it('matches sessions running inside the worktree directory', () => {
		const result = agentsForWorktree(agents, { worktreePath: '/groves/g/wt' });
		expect(result.map((a) => a.sessionId)).toEqual(['aaaaaaaa-1111', 'bbbbbbbb-2222']);
	});

	it('matches a background session by its short id', () => {
		const result = agentsForWorktree(agents, {
			worktreePath: '/groves/other',
			bgSessionId: 'cccccccc',
		});
		expect(result.map((a) => a.sessionId)).toEqual(['cccccccc-3333']);
	});
});

describe('cycleIndex', () => {
	it('wraps in both directions', () => {
		expect(cycleIndex(0, -1, 3)).toBe(2);
		expect(cycleIndex(2, 1, 3)).toBe(0);
		expect(cycleIndex(1, 1, 3)).toBe(2);
	});

	it('returns 0 for an empty list', () => {
		expect(cycleIndex(0, 1, 0)).toBe(0);
	});
});

describe('scrollWindow', () => {
	it('shows everything when the list fits', () => {
		expect(scrollWindow(5, 4, 10)).toEqual({ start: 0, end: 5 });
	});

	it('keeps the selection in view, roughly centred', () => {
		expect(scrollWindow(100, 50, 10)).toEqual({ start: 45, end: 55 });
	});

	it('clamps at the start and end of the list', () => {
		expect(scrollWindow(100, 2, 10)).toEqual({ start: 0, end: 10 });
		expect(scrollWindow(100, 99, 10)).toEqual({ start: 90, end: 100 });
	});

	it('returns an empty window for a non-positive height', () => {
		expect(scrollWindow(10, 3, 0)).toEqual({ start: 0, end: 0 });
	});
});
