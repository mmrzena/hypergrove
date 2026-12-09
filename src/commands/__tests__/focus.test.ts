import { describe, expect, it, vi } from 'vitest';

import type { GroveReference } from '../../storage/types.js';
import { resolveFocusGrove } from '../focus.js';

function grove(id: string, name: string): GroveReference {
	return {
		id,
		name,
		path: `/groves/${id}`,
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-01T00:00:00.000Z',
	};
}

const groves = [grove('g1', 'Scanner'), grove('g2', 'Translations')];

vi.mock('../../di/index.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../di/index.js')>()),
	getContainer: () => ({
		resolve: () => ({
			getAllGroves: () => groves,
			getGroveById: (id: string) => groves.find((g) => g.id === id) ?? null,
		}),
	}),
}));

describe('resolveFocusGrove', () => {
	it('resolves an explicit grove by id or name', () => {
		expect(resolveFocusGrove('g2', '/anywhere')).toEqual({ groveId: 'g2' });
		expect(resolveFocusGrove('Scanner', '/anywhere')).toEqual({ groveId: 'g1' });
	});

	it('reports an unknown grove', () => {
		expect(resolveFocusGrove('nope', '/anywhere')).toEqual({
			error: expect.stringContaining("Grove 'nope' not found"),
		});
	});

	it('uses the grove the folder is in when no grove is given', () => {
		expect(resolveFocusGrove(undefined, '/groves/g1/monorepo-33fa9/apps')).toEqual({
			groveId: 'g1',
		});
		expect(resolveFocusGrove(undefined, '/groves/g2')).toEqual({ groveId: 'g2' });
	});

	it('returns null outside every grove', () => {
		expect(resolveFocusGrove(undefined, '/groves')).toBeNull();
		expect(resolveFocusGrove(undefined, '/groves/g10')).toBeNull();
	});
});
