import { describe, expect, it } from 'vitest';

import { groveFocusCommand } from '../groveFocusCommand.js';

describe('groveFocusCommand', () => {
	it('runs this Grove build from the current folder', () => {
		const command = groveFocusCommand("it's", '/w');
		expect(command.startsWith(`(cd '${process.cwd()}' && `)).toBe(true);
		expect(command.endsWith(`'focus' 'it'\\''s' '--worktree' '/w')`)).toBe(true);
	});
});
