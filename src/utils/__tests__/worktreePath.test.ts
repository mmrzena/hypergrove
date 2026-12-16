import { describe, expect, it } from 'vitest';

import { worktreeOpenPath } from '../worktreePath.js';

describe('worktreeOpenPath', () => {
	it('returns the worktree folder', () => {
		expect(worktreeOpenPath({ worktreePath: '/g/wt' })).toBe('/g/wt');
	});

	it('returns the project folder of a monorepo worktree', () => {
		expect(worktreeOpenPath({ worktreePath: '/g/wt', projectPath: 'apps/web' })).toBe(
			'/g/wt/apps/web'
		);
	});
});
