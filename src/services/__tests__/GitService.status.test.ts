import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GitService } from '../GitService.js';
import type { GitCommandResult } from '../types.js';

function stubGit(service: GitService, stdoutByArgs: Record<string, string>) {
	const executeGitCommand = vi.fn(
		async (_repoPath: string, args: string[]): Promise<GitCommandResult> => {
			const stdout = stdoutByArgs[args.join(' ')];
			return stdout === undefined
				? { success: false, stdout: '', stderr: 'fatal', exitCode: 128 }
				: { success: true, stdout, stderr: '', exitCode: 0 };
		}
	);
	vi
		.spyOn(service as unknown as { executeGitCommand: typeof executeGitCommand }, 'executeGitCommand')
		.mockImplementation(executeGitCommand);
	return executeGitCommand;
}

const BRANCH = 'rev-parse --abbrev-ref HEAD';
const TRACKING = 'for-each-ref --format=%(upstream)%09%(upstream:track) refs/heads/feature';
const STATUS = '-c core.untrackedCache=true status --porcelain';
const NOT_ON_REMOTES = 'rev-list -n 1 HEAD --not --remotes';

describe('GitService upstream and status', () => {
	let service: GitService;

	beforeEach(() => {
		service = new GitService();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('getBranchUpstreamStatus', () => {
		it('reads only the current branch ref', async () => {
			const git = stubGit(service, {
				[BRANCH]: 'feature',
				[TRACKING]: 'refs/remotes/origin/feature\t[gone]',
			});

			expect(await service.getBranchUpstreamStatus('/wt')).toBe('gone');
			expect(git.mock.calls.map(([, args]) => args.join(' '))).toEqual([BRANCH, TRACKING]);
		});

		it('returns none for a detached HEAD without querying refs', async () => {
			const git = stubGit(service, { [BRANCH]: 'HEAD' });

			expect(await service.getBranchUpstreamStatus('/wt')).toBe('none');
			expect(git).toHaveBeenCalledTimes(1);
		});

		it('returns none when for-each-ref fails', async () => {
			stubGit(service, { [BRANCH]: 'feature' });

			expect(await service.getBranchUpstreamStatus('/wt')).toBe('none');
		});
	});

	describe('hasUnpushedCommits', () => {
		it('is false when the upstream is gone (merged)', async () => {
			stubGit(service, {
				[BRANCH]: 'feature',
				[TRACKING]: 'refs/remotes/origin/feature\t[gone]',
			});

			expect(await service.hasUnpushedCommits('/wt')).toBe(false);
		});

		it('uses the ahead count of a tracked branch', async () => {
			stubGit(service, {
				[BRANCH]: 'feature',
				[TRACKING]: 'refs/remotes/origin/feature\t[ahead 1, behind 4]',
			});
			expect(await service.hasUnpushedCommits('/wt')).toBe(true);

			stubGit(service, {
				[BRANCH]: 'feature',
				[TRACKING]: 'refs/remotes/origin/feature\t[behind 4]',
			});
			expect(await service.hasUnpushedCommits('/wt')).toBe(false);
		});

		it('without an upstream, is true when HEAD has commits on no remote', async () => {
			stubGit(service, { [BRANCH]: 'feature', [TRACKING]: '\t', [NOT_ON_REMOTES]: 'abc123' });

			expect(await service.hasUnpushedCommits('/wt')).toBe(true);
		});

		it('without an upstream, is false when HEAD is on a remote branch', async () => {
			stubGit(service, { [BRANCH]: 'feature', [TRACKING]: '\t', [NOT_ON_REMOTES]: '' });

			expect(await service.hasUnpushedCommits('/wt')).toBe(false);
		});

		it('without an upstream, treats a failing check as unpushed', async () => {
			stubGit(service, { [BRANCH]: 'feature', [TRACKING]: '\t' });

			expect(await service.hasUnpushedCommits('/wt')).toBe(true);
		});
	});

	describe('getWorktreeStatus', () => {
		it('gathers everything running each git command once', async () => {
			const git = stubGit(service, {
				[BRANCH]: 'feature',
				[TRACKING]: 'refs/remotes/origin/feature\t[ahead 2]',
				[STATUS]: ' M a.ts\n?? b.ts',
			});

			expect(await service.getWorktreeStatus('/wt')).toEqual({
				branch: 'feature',
				fileStats: { modified: 1, added: 0, deleted: 0, untracked: 1, total: 2 },
				hasUnpushedCommits: true,
				upstreamStatus: 'active',
			});
			expect(git.mock.calls.map(([, args]) => args.join(' ')).sort()).toEqual(
				[BRANCH, STATUS, TRACKING].sort()
			);
		});
	});
});
