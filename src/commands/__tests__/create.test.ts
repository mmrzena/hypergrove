import { Volume } from 'memfs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockFs } from '../../__tests__/helpers.js';
import type { Repository } from '../../storage/types.js';
import { selectionForDir } from '../create.js';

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

const MONO = '/repos/monorepo';
const WT = '/groves/task/monorepo-ab12';

function repo(overrides: Partial<Repository>): Repository {
	return { path: MONO, name: 'monorepo', registeredAt: '2026-01-01', ...overrides };
}

describe('selectionForDir', () => {
	beforeEach(() => {
		vol = createMockFs().vol;
		vol.fromJSON({
			[`${MONO}/.git/HEAD`]: '',
			[`${MONO}/apps/web/package.json`]: '{}',
			[`${MONO}/apps/api/package.json`]: '{}',
			[`${WT}/.git`]: `gitdir: ${MONO}/.git/worktrees/monorepo-ab12`,
			[`${WT}/apps/web/src/x.ts`]: '',
			'/elsewhere/x': '',
		});
	});

	afterEach(() => {
		vol.reset();
	});

	it('takes the repository the folder is in', () => {
		const plain = repo({ isMonorepo: false });
		expect(selectionForDir(`${MONO}/apps/web`, [plain])).toEqual({ repository: plain });
	});

	it('takes the monorepo project the folder is in, also inside a worktree', () => {
		const mono = repo({ isMonorepo: true });
		expect(selectionForDir(`${WT}/apps/web/src`, [mono])).toEqual({
			repository: mono,
			projectPath: 'apps/web',
		});
	});

	it('takes the whole monorepo at its root', () => {
		const mono = repo({ isMonorepo: true });
		expect(selectionForDir(MONO, [mono])).toEqual({ repository: mono, projectPath: undefined });
	});

	it('takes a plain repository from inside its worktree, among several repositories', () => {
		const other = repo({ path: '/repos/other', name: 'other', isMonorepo: false });
		const plain = repo({ isMonorepo: false });
		expect(selectionForDir(`${WT}/apps/web`, [other, plain])).toEqual({ repository: plain });
	});

	it('takes the whole monorepo at a worktree root', () => {
		const mono = repo({ isMonorepo: true });
		expect(selectionForDir(WT, [mono])).toEqual({ repository: mono, projectPath: undefined });
	});

	it('returns nothing outside a registered repository', () => {
		expect(selectionForDir('/elsewhere', [repo({})])).toBeUndefined();
	});
});
