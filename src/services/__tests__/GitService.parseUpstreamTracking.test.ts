import { describe, expect, it } from 'vitest';

import { parseUpstreamTracking } from '../GitService.js';

describe('parseUpstreamTracking', () => {
	it('returns none when the branch has no upstream', () => {
		expect(parseUpstreamTracking('\t\n')).toEqual({ status: 'none', ahead: 0 });
		expect(parseUpstreamTracking('')).toEqual({ status: 'none', ahead: 0 });
	});

	it('returns active with zero ahead for a tracked branch in sync', () => {
		expect(parseUpstreamTracking('refs/remotes/origin/feature\t\n')).toEqual({
			status: 'active',
			ahead: 0,
		});
	});

	it('returns the ahead count for a tracked branch that is ahead/behind', () => {
		expect(parseUpstreamTracking('refs/remotes/origin/feature\t[ahead 2, behind 1]')).toEqual({
			status: 'active',
			ahead: 2,
		});
		expect(parseUpstreamTracking('refs/remotes/origin/feature\t[behind 3]')).toEqual({
			status: 'active',
			ahead: 0,
		});
	});

	it('returns gone when the upstream was deleted', () => {
		expect(parseUpstreamTracking('refs/remotes/origin/feature\t[gone]\n')).toEqual({
			status: 'gone',
			ahead: 0,
		});
	});
});
