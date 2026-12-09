import { describe, expect, it } from 'vitest';

import { isPathInside } from '../pathInside.js';

describe('isPathInside', () => {
	it('accepts the root and folders below it', () => {
		expect(isPathInside('/a/b', '/a/b')).toBe(true);
		expect(isPathInside('/a/b/c', '/a/b')).toBe(true);
		expect(isPathInside('/a/b/..foo', '/a/b')).toBe(true);
	});

	it('rejects siblings with a shared prefix and parents', () => {
		expect(isPathInside('/a/bc', '/a/b')).toBe(false);
		expect(isPathInside('/a', '/a/b')).toBe(false);
	});
});
