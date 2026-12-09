import { spawn } from 'child_process';
import { Volume } from 'memfs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockFs } from '../../__tests__/helpers.js';
import type { Worktree } from '../../storage/types.js';
import type { IFileService } from '../FileService.js';
import type { IGitService } from '../GitService.js';
import { WorktreeSetupService } from '../WorktreeSetupService.js';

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
	...Object.fromEntries(
		Object.getOwnPropertyNames(Volume.prototype)
			.filter((key) => key !== 'constructor')
			.map((key) => [key, (...args: unknown[]) => vol?.[key as keyof Volume]?.(...args)])
	),
}));

vi.mock('child_process', async (importOriginal) => ({
	...(await importOriginal<typeof import('child_process')>()),
	spawn: vi.fn(() => ({ on: vi.fn(), unref: vi.fn() })),
}));

const WORKTREE: Worktree = {
	repositoryName: 'repo',
	repositoryPath: '/repos/repo',
	worktreePath: '/groves/g/repo.worktree',
	branch: 'grove/g',
};

function backgroundDeletedPaths(): string[] {
	return vi
		.mocked(spawn)
		.mock.calls.filter(([command]) => command === process.execPath)
		.map(([, args]) => (args as string[])[2]);
}

describe('WorktreeSetupService.teardownWorktree', () => {
	let removeWorktree: ReturnType<typeof vi.fn>;
	let service: WorktreeSetupService;

	beforeEach(() => {
		vol = createMockFs().vol;
		vol.mkdirSync(WORKTREE.worktreePath, { recursive: true });
		vol.writeFileSync(`${WORKTREE.worktreePath}/file.txt`, 'work');
		removeWorktree = vi.fn();
		service = new WorktreeSetupService(
			{ removeWorktree } as unknown as IGitService,
			{} as IFileService
		);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it('moves the folder aside before git runs, then deletes it in the background', async () => {
		let folderPresentDuringGit = true;
		removeWorktree.mockImplementation(async () => {
			folderPresentDuringGit = vol.existsSync(WORKTREE.worktreePath);
			return { success: true, stdout: '', stderr: '', exitCode: 0 };
		});

		const errors = await service.teardownWorktree(WORKTREE);

		expect(errors).toEqual([]);
		expect(folderPresentDuringGit).toBe(false);
		expect(removeWorktree).toHaveBeenCalledWith('/repos/repo', WORKTREE.worktreePath, true);
		expect(backgroundDeletedPaths()).toEqual([
			expect.stringMatching(/^\/groves\/g\/\.repo\.worktree\.deleting-\d+$/),
		]);
	});

	it('restores the files when git refuses to remove the worktree', async () => {
		removeWorktree.mockResolvedValue({
			success: false,
			stdout: '',
			stderr: 'fatal: cannot remove a locked working tree',
			exitCode: 128,
		});

		const errors = await service.teardownWorktree(WORKTREE);

		expect(errors).toEqual([expect.stringContaining('cannot remove a locked working tree')]);
		expect(vol.readFileSync(`${WORKTREE.worktreePath}/file.txt`, 'utf-8')).toBe('work');
		expect(backgroundDeletedPaths()).toEqual([]);
	});

	it('restores the files when git throws', async () => {
		removeWorktree.mockRejectedValue(new Error('spawn git ENOENT'));

		const errors = await service.teardownWorktree(WORKTREE);

		expect(errors).toEqual([expect.stringContaining('spawn git ENOENT')]);
		expect(vol.existsSync(`${WORKTREE.worktreePath}/file.txt`)).toBe(true);
		expect(backgroundDeletedPaths()).toEqual([]);
	});

	it('only unregisters when the folder is already gone', async () => {
		vol.rmSync(WORKTREE.worktreePath, { recursive: true });
		removeWorktree.mockResolvedValue({ success: true, stdout: '', stderr: '', exitCode: 0 });

		const errors = await service.teardownWorktree(WORKTREE);

		expect(errors).toEqual([]);
		expect(removeWorktree).toHaveBeenCalledTimes(1);
		expect(backgroundDeletedPaths()).toEqual([]);
	});
});
