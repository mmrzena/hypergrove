import { describe, expect, it } from 'vitest';

import { buildGhosttyFocusScript, matchSessionTtys, parsePsOutput } from '../focus.js';

const PS = [
	'  18603 ttys002  claude --name stations-9f',
	'  4603 ??       /Applications/Ghostty.app/Contents/MacOS/ghostty',
	'  5000 ttys007  claude attach baf366c4',
	'garbage',
].join('\n');

describe('parsePsOutput', () => {
	it('parses pid, tty and args, treating ?? as detached', () => {
		const processes = parsePsOutput(PS);
		expect(processes).toEqual([
			{ pid: 18603, tty: 'ttys002', args: 'claude --name stations-9f' },
			{ pid: 4603, tty: undefined, args: '/Applications/Ghostty.app/Contents/MacOS/ghostty' },
			{ pid: 5000, tty: 'ttys007', args: 'claude attach baf366c4' },
		]);
	});
});

describe('matchSessionTtys', () => {
	const processes = parsePsOutput(PS);

	it('maps interactive sessions by pid', () => {
		const map = matchSessionTtys(
			[{ sessionId: 'afde54bb-f5b2-4865-b421-fe7c79816cca', pid: 18603, kind: 'interactive' }],
			processes
		);
		expect(map.get('afde54bb-f5b2-4865-b421-fe7c79816cca')).toBe('/dev/ttys002');
	});

	it('maps background sessions through a running attach client', () => {
		const map = matchSessionTtys(
			[{ sessionId: 'baf366c4-609d-4b52-b499-5d92a9106e58', kind: 'background' }],
			processes
		);
		expect(map.get('baf366c4-609d-4b52-b499-5d92a9106e58')).toBe('/dev/ttys007');
	});

	it('skips suspended sessions and unknown pids', () => {
		const map = matchSessionTtys(
			[
				{ sessionId: 'a', pid: 18603, presence: 'suspended' },
				{ sessionId: 'b', pid: 999 },
			],
			processes
		);
		expect(map.size).toBe(0);
	});
});

describe('buildGhosttyFocusScript', () => {
	it('matches the full tty path', () => {
		expect(buildGhosttyFocusScript('ttys002')).toContain('if tty of term is "/dev/ttys002" then');
		expect(buildGhosttyFocusScript('/dev/ttys002')).toContain('"/dev/ttys002"');
	});
});
