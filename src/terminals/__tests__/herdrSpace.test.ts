import { Volume } from 'memfs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockFs } from '../../__tests__/helpers.js';
import {
	type HerdrExec,
	closeHerdrSpaces,
	findOwnedWorktreeSpaces,
	findWorktreeSpace,
	listWorktreeSpaces,
	openWorktreeSpace,
} from '../herdrSpace.js';

let vol: Volume;

vi.mock('fs', () => ({
	default: new Proxy(
		{},
		{
			get(_target, prop) {
				return vol?.[prop as keyof Volume];
			},
		}
	),
}));

const WT = '/groves/g1/monorepo-33fa9';

function reply(result: unknown): string {
	return JSON.stringify({ id: 'x', result });
}

function fakeHerdr(
	workspaces: Array<{ workspace_id: string; label: string }>,
	panes: Array<{ pane_id: string; workspace_id: string; cwd: string }>
) {
	const calls: string[][] = [];
	const exec: HerdrExec = (args) => {
		calls.push(args);
		const cmd = args.slice(0, 2).join(' ');
		if (cmd === 'workspace list') {
			return reply({ workspaces });
		}
		if (cmd === 'pane list') {
			return reply({ panes });
		}
		if (cmd === 'workspace create') {
			return reply({
				workspace: { workspace_id: 'wN', label: args[4] },
				root_pane: { pane_id: 'wN:p1', tab_id: 'wN:t1', workspace_id: 'wN', cwd: args[2] },
			});
		}
		return reply({ type: 'ok' });
	};
	return { exec, calls };
}

describe('herdrSpace', () => {
	beforeEach(() => {
		vol = createMockFs().vol;
		vol.fromJSON({ [`${WT}/.git`]: 'gitdir: /repo/.git/worktrees/x', [`${WT}/apps/web/x`]: '' });
		vi.stubEnv('HERDR_ENV', '1');
		vi.stubEnv('HERDR_WORKSPACE_ID', 'wMain');
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vol.reset();
	});

	describe('findWorktreeSpace', () => {
		it('finds the space by label and a pane inside the worktree', () => {
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: `${WT}/apps/web` }]
			);
			expect(findWorktreeSpace(WT, exec)).toBe('w5');
		});

		it('resolves a project folder inside the worktree to the worktree space', () => {
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(findWorktreeSpace(`${WT}/apps/web`, exec)).toBe('w5');
		});

		it('ignores a space with the label whose panes are elsewhere', () => {
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: '/elsewhere' }]
			);
			expect(findWorktreeSpace(WT, exec)).toBeNull();
		});

		it('finds a space named after the grove by the id saved in grove.json', () => {
			vol.fromJSON({
				'/groves/g1/grove.json': JSON.stringify({
					worktrees: [{ worktreePath: WT, herdrWorkspaceId: 'w5' }],
				}),
			});
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'My grove' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(findWorktreeSpace(`${WT}/apps/web`, exec)).toBe('w5');
		});

		it('ignores a renamed space without a saved id', () => {
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'My grove' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(findWorktreeSpace(WT, exec)).toBeNull();
		});

		it('ignores the main space when Grove runs in another space', () => {
			vi.stubEnv('HERDR_WORKSPACE_ID', 'wOther');
			const { exec } = fakeHerdr(
				[{ workspace_id: 'wMain', label: 'monorepo' }],
				[{ pane_id: 'wMain:p2', workspace_id: 'wMain', cwd: WT }]
			);
			expect(findWorktreeSpace(WT, exec)).toBeNull();
		});

		it('prefers the folder-labelled space to another space with a tab in the worktree', () => {
			const { exec } = fakeHerdr(
				[
					{ workspace_id: 'w4', label: 'other' },
					{ workspace_id: 'w5', label: 'monorepo-33fa9' },
				],
				[
					{ pane_id: 'w4:p1', workspace_id: 'w4', cwd: WT },
					{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT },
				]
			);
			expect(findWorktreeSpace(WT, exec)).toBe('w5');
		});

		it('ignores the main space even when it holds a tab in the worktree', () => {
			const { exec } = fakeHerdr(
				[{ workspace_id: 'wMain', label: 'monorepo' }],
				[{ pane_id: 'wMain:p2', workspace_id: 'wMain', cwd: WT }]
			);
			expect(findWorktreeSpace(WT, exec)).toBeNull();
		});

		it('returns null outside Herdr without calling it', () => {
			vi.stubEnv('HERDR_ENV', '');
			const { exec, calls } = fakeHerdr([], []);
			expect(findWorktreeSpace(WT, exec)).toBeNull();
			expect(calls).toEqual([]);
		});
	});

	describe('findOwnedWorktreeSpaces', () => {
		it('keeps saved ids that still match, from one Herdr lookup', () => {
			const { exec, calls } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(
				findOwnedWorktreeSpaces(
					[
						{ worktreePath: WT, herdrWorkspaceId: 'w5' },
						{ worktreePath: WT, herdrWorkspaceId: 'w9' },
						{ worktreePath: WT },
					],
					exec
				)
			).toEqual(['w5']);
			expect(calls).toHaveLength(2);
		});

		it('keeps a saved space the user renamed', () => {
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'SOTI' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(findOwnedWorktreeSpaces([{ worktreePath: WT, herdrWorkspaceId: 'w5' }], exec)).toEqual([
				'w5',
			]);
		});

		it('works from outside Herdr, e.g. the CLI in a plain shell', () => {
			vi.stubEnv('HERDR_ENV', '');
			const { exec } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(findOwnedWorktreeSpaces([{ worktreePath: WT, herdrWorkspaceId: 'w5' }], exec)).toEqual([
				'w5',
			]);
		});

		it('does not call Herdr when no worktree has a saved space', () => {
			const { exec, calls } = fakeHerdr([], []);
			expect(findOwnedWorktreeSpaces([{ worktreePath: WT }], exec)).toEqual([]);
			expect(calls).toEqual([]);
		});
	});

	describe('openWorktreeSpace', () => {
		it('focuses an existing space', () => {
			const { exec, calls } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			expect(
				openWorktreeSpace({ worktreePath: WT }, { cwd: WT, command: 'grove', label: 'My grove' }, exec)
			).toEqual({
				success: true,
				workspaceId: 'w5',
				created: false,
			});
			expect(calls).toContainEqual(['workspace', 'focus', 'w5']);
			expect(calls.some((c) => c[1] === 'create' || c[1] === 'rename')).toBe(false);
		});

		it('focuses the saved space, even when it is the space Grove runs in', () => {
			const { exec, calls } = fakeHerdr(
				[
					{ workspace_id: 'w4', label: 'other' },
					{ workspace_id: 'wMain', label: 'My grove' },
				],
				[
					{ pane_id: 'w4:p1', workspace_id: 'w4', cwd: WT },
					{ pane_id: 'wMain:p1', workspace_id: 'wMain', cwd: WT },
				]
			);
			const result = openWorktreeSpace(
				{ worktreePath: WT, herdrWorkspaceId: 'wMain' },
				{ cwd: WT, command: 'grove', label: 'My grove' },
				exec
			);
			expect(result).toEqual({ success: true, workspaceId: 'wMain', created: false });
			expect(calls).toContainEqual(['workspace', 'focus', 'wMain']);
		});

		it('creates a space, names its tab and runs the command', () => {
			const { exec, calls } = fakeHerdr([], []);
			expect(
				openWorktreeSpace(
					{ worktreePath: WT },
					{ cwd: `${WT}/apps/web`, command: 'grove focus g1', label: 'My grove' },
					exec
				)
			).toEqual({
				success: true,
				workspaceId: 'wN',
				created: true,
			});
			expect(calls).toContainEqual([
				'workspace',
				'create',
				'--cwd',
				`${WT}/apps/web`,
				'--label',
				'My grove',
				'--focus',
			]);
			expect(calls).toContainEqual(['tab', 'rename', 'wN:t1', 'grove']);
			expect(calls).toContainEqual(['pane', 'run', 'wN:p1', 'grove focus g1']);
		});

		it('fails outside Herdr', () => {
			vi.stubEnv('HERDR_ENV', '');
			expect(
				openWorktreeSpace(
					{ worktreePath: WT },
					{ cwd: WT, command: 'grove', label: 'g' },
					fakeHerdr([], []).exec
				).success
			).toBe(false);
		});

		it('labels the space with the folder name when the grove name is empty', () => {
			const { exec, calls } = fakeHerdr([], []);
			openWorktreeSpace({ worktreePath: WT }, { cwd: WT, command: 'grove', label: ' ' }, exec);
			expect(calls).toContainEqual([
				'workspace',
				'create',
				'--cwd',
				WT,
				'--label',
				'monorepo-33fa9',
				'--focus',
			]);
		});
	});

	describe('closeHerdrSpaces', () => {
		it('closes other spaces now and its own space later', () => {
			const { exec, calls } = fakeHerdr([], []);
			const later: string[] = [];
			closeHerdrSpaces(['wMain', 'w5', 'w5'], exec, (id) => later.push(id));
			expect(calls).toEqual([['workspace', 'close', 'w5']]);
			expect(later).toEqual(['wMain']);
		});
	});

	describe('listWorktreeSpaces', () => {
		it('maps worktrees to their open spaces from one lookup', async () => {
			const { exec, calls } = fakeHerdr(
				[{ workspace_id: 'w5', label: 'monorepo-33fa9' }],
				[{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT }]
			);
			const spaces = await listWorktreeSpaces(
				[{ worktreePath: WT }, { worktreePath: '/groves/g1/other' }],
				async (args) => exec(args)
			);
			expect([...spaces]).toEqual([[WT, 'w5']]);
			expect(calls).toHaveLength(2);
		});

		it('prefers the saved space to a folder-labelled one', async () => {
			const { exec } = fakeHerdr(
				[
					{ workspace_id: 'w5', label: 'monorepo-33fa9' },
					{ workspace_id: 'w6', label: 'My grove' },
				],
				[
					{ pane_id: 'w5:p1', workspace_id: 'w5', cwd: WT },
					{ pane_id: 'w6:p1', workspace_id: 'w6', cwd: WT },
				]
			);
			const spaces = await listWorktreeSpaces(
				[{ worktreePath: WT, herdrWorkspaceId: 'w6' }],
				async (args) => exec(args)
			);
			expect([...spaces]).toEqual([[WT, 'w6']]);
		});

		it('does nothing outside Herdr', async () => {
			vi.stubEnv('HERDR_ENV', '');
			const { exec, calls } = fakeHerdr([], []);
			expect((await listWorktreeSpaces([{ worktreePath: WT }], async (args) => exec(args))).size).toBe(
				0
			);
			expect(calls).toEqual([]);
		});
	});
});
