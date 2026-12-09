import { afterEach, describe, expect, it, vi } from 'vitest';

import { GitService, parseAheadBehind, parseChangedFiles, parseLastCommit } from '../GitService.js';
import type { GitCommandResult } from '../types.js';

function stubGit(service: GitService, stdoutByArgs: Record<string, string>) {
	vi
		.spyOn(
			service as unknown as {
				executeGitCommand: (repoPath: string, args: string[]) => Promise<GitCommandResult>;
			},
			'executeGitCommand'
		)
		.mockImplementation(async (_repoPath, args) => {
			const stdout = stdoutByArgs[args.join(' ')];
			return stdout === undefined
				? { success: false, stdout: '', stderr: 'fatal', exitCode: 128 }
				: { success: true, stdout, stderr: '', exitCode: 0 };
		});
}

const BRANCH = 'rev-parse --abbrev-ref HEAD';
const TRACKING = 'for-each-ref --format=%(upstream)%09%(upstream:track) refs/heads/feature';
const STATUS = '-c core.untrackedCache=true status --porcelain';
const LOG = 'log -1 --format=%s%x1f%cr';
const HAS_MASTER = 'rev-parse --verify --quiet refs/heads/master';
const HAS_ORIGIN_MASTER = 'rev-parse --verify --quiet refs/remotes/origin/master';

describe('GitService branch details', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe('parsers', () => {
		it('reads ahead/behind with base on the left', () => {
			expect(parseAheadBehind('12\t3\n')).toEqual({ ahead: 3, behind: 12 });
			expect(parseAheadBehind('')).toEqual({ ahead: 0, behind: 0 });
		});

		it('keeps the path whole when the output was trimmed', () => {
			expect(parseChangedFiles('M CLAUDE.md\n M README.md')).toEqual([
				{ status: 'M', path: 'CLAUDE.md' },
				{ status: 'M', path: 'README.md' },
			]);
		});

		it('reads porcelain lines into changed files', () => {
			expect(parseChangedFiles(' M src/a.ts\n?? new.txt\nR  old.ts -> new.ts\n')).toEqual([
				{ status: 'M', path: 'src/a.ts' },
				{ status: '??', path: 'new.txt' },
				{ status: 'R', path: 'old.ts -> new.ts' },
			]);
		});

		it('reads the last commit', () => {
			expect(parseLastCommit('Fix scanner\x1f3 hours ago\n')).toEqual({
				subject: 'Fix scanner',
				relativeDate: '3 hours ago',
			});
			expect(parseLastCommit('')).toBeNull();
		});
	});

	describe('getBranchDetails', () => {
		it('compares to the remote main branch and counts unpushed commits', async () => {
			const service = new GitService();
			stubGit(service, {
				[BRANCH]: 'feature',
				[TRACKING]: 'refs/remotes/origin/feature\t[ahead 2]',
				[STATUS]: ' M src/a.ts\n',
				[LOG]: 'Fix scanner\x1f3 hours ago',
				[HAS_MASTER]: 'abc',
				[HAS_ORIGIN_MASTER]: 'abc',
				'rev-list --left-right --count origin/master...HEAD': '4\t7',
			});

			expect(await service.getBranchDetails('/wt')).toEqual({
				baseRef: 'origin/master',
				aheadOfBase: 7,
				behindBase: 4,
				unpushed: 2,
				lastCommit: { subject: 'Fix scanner', relativeDate: '3 hours ago' },
				changedFiles: [{ status: 'M', path: 'src/a.ts' }],
			});
		});

		it('has no base on the main branch itself and no unpushed count without upstream', async () => {
			const service = new GitService();
			stubGit(service, {
				[BRANCH]: 'master',
				'for-each-ref --format=%(upstream)%09%(upstream:track) refs/heads/master': '\t',
				[STATUS]: '',
				[LOG]: '',
				[HAS_MASTER]: 'abc',
			});

			expect(await service.getBranchDetails('/wt')).toEqual({
				baseRef: null,
				aheadOfBase: 0,
				behindBase: 0,
				unpushed: null,
				lastCommit: null,
				changedFiles: [],
			});
		});
	});
});
