import { describe, expect, it } from 'vitest';

import { setBounded } from '../boundedSet.js';

describe('setBounded', () => {
	it('adds entries while under the limit', () => {
		const map = new Map<string, number>();
		setBounded(map, 'a', 1, 2);
		setBounded(map, 'b', 2, 2);
		expect([...map]).toEqual([
			['a', 1],
			['b', 2],
		]);
	});

	it('drops the oldest entry past the limit', () => {
		const map = new Map<string, number>();
		setBounded(map, 'a', 1, 2);
		setBounded(map, 'b', 2, 2);
		setBounded(map, 'c', 3, 2);
		expect([...map.keys()]).toEqual(['b', 'c']);
	});

	it('treats an updated key as the newest', () => {
		const map = new Map<string, number>();
		setBounded(map, 'a', 1, 2);
		setBounded(map, 'b', 2, 2);
		setBounded(map, 'a', 10, 2);
		setBounded(map, 'c', 3, 2);
		expect([...map]).toEqual([
			['a', 10],
			['c', 3],
		]);
	});
});
