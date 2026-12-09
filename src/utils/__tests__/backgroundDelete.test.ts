import { spawn } from 'child_process';
import { Volume } from 'memfs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteDirectory, deleteInBackground, stageDeletion } from '../backgroundDelete.js';

let vol: Volume;

vi.mock('fs', () => {
	return {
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
	};
});

vi.mock('child_process', () => ({
	spawn: vi.fn(() => ({ on: vi.fn(), unref: vi.fn() })),
}));

function backgroundDeletedPaths(): string[] {
	return vi.mocked(spawn).mock.calls.map(([, args]) => (args as string[])[2]);
}

describe('backgroundDelete', () => {
	beforeEach(() => {
		vol = new Volume();
		vol.mkdirSync('/groves/my-grove/repo', { recursive: true });
		vol.writeFileSync('/groves/my-grove/repo/file.txt', 'x');
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('stageDeletion', () => {
		it('moves the folder to a hidden sibling, freeing the original path', () => {
			const staged = stageDeletion('/groves/my-grove');

			expect(staged?.trashPath).toMatch(/^\/groves\/\.my-grove\.deleting-\d+$/);
			expect(vol.existsSync('/groves/my-grove')).toBe(false);
			expect(vol.existsSync(`${staged?.trashPath}/repo/file.txt`)).toBe(true);
			expect(spawn).not.toHaveBeenCalled();
		});

		it('commit deletes the moved folder in a detached process', () => {
			const staged = stageDeletion('/groves/my-grove');
			staged?.commit();

			expect(backgroundDeletedPaths()).toEqual([staged?.trashPath]);
			expect(spawn).toHaveBeenCalledWith(process.execPath, expect.any(Array), {
				detached: true,
				stdio: 'ignore',
			});
		});

		it('restore moves the folder back', () => {
			const staged = stageDeletion('/groves/my-grove');

			expect(staged?.restore()).toBe(true);
			expect(vol.existsSync('/groves/my-grove/repo/file.txt')).toBe(true);
			expect(spawn).not.toHaveBeenCalled();
		});

		it('restore reports failure when the folder cannot be moved back', () => {
			const staged = stageDeletion('/groves/my-grove');
			vi.spyOn(vol, 'renameSync').mockImplementation(() => {
				throw Object.assign(new Error('directory not empty'), { code: 'ENOTEMPTY' });
			});

			expect(staged?.restore()).toBe(false);
			expect(vol.existsSync(`${staged?.trashPath}/repo/file.txt`)).toBe(true);
		});

		it('returns null when the folder does not exist', () => {
			expect(stageDeletion('/groves/missing')).toBeNull();
		});

		it('sweeps leftovers older than an hour from the same folder', () => {
			const now = Date.now();
			vol.mkdirSync(`/groves/.old-grove.deleting-${now - 2 * 60 * 60 * 1000}`);
			vol.mkdirSync(`/groves/.recent-grove.deleting-${now - 60 * 1000}`);

			stageDeletion('/groves/my-grove');

			expect(backgroundDeletedPaths()).toEqual([
				`/groves/.old-grove.deleting-${now - 2 * 60 * 60 * 1000}`,
			]);
		});
	});

	describe('deleteDirectory', () => {
		it('deletes in the background when the folder can be moved', () => {
			deleteDirectory('/groves/my-grove');

			expect(vol.existsSync('/groves/my-grove')).toBe(false);
			expect(backgroundDeletedPaths()).toHaveLength(1);
		});

		it('deletes in place when the folder cannot be moved', () => {
			vi.spyOn(vol, 'renameSync').mockImplementation(() => {
				throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' });
			});

			deleteDirectory('/groves/my-grove');

			expect(vol.existsSync('/groves/my-grove')).toBe(false);
			expect(spawn).not.toHaveBeenCalled();
		});
	});

	describe('deleteInBackground', () => {
		it('passes the path as an argument, not inside the script', () => {
			deleteInBackground("/groves/it's here");

			const [command, args] = vi.mocked(spawn).mock.calls[0];
			expect(command).toBe(process.execPath);
			expect((args as string[])[0]).toBe('-e');
			expect((args as string[])[2]).toBe("/groves/it's here");
		});
	});
});
