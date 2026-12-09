import { describe, expect, it } from 'vitest';

import {
	type SessionEntry,
	layoutSessionGrid,
	moveInGrid,
	sessionSection,
	tileColumns,
	visibleBlocks,
} from '../SessionTiles.js';

const entry = (status: string, presence?: 'open' | 'suspended'): SessionEntry => ({
	session: { sessionId: `${status}-${Math.random()}`, status, presence },
});

describe('sessionSection', () => {
	it('groups statuses by how much attention they need', () => {
		expect(sessionSection({ status: 'waiting' })).toBe('needs');
		expect(sessionSection({ status: 'failed' })).toBe('needs');
		expect(sessionSection({ status: 'idle' })).toBe('ready');
		expect(sessionSection({ status: 'busy' })).toBe('working');
		expect(sessionSection({ status: 'completed' })).toBe('done');
		expect(sessionSection({ status: 'idle', presence: 'suspended' })).toBe('stopped');
	});
});

describe('layoutSessionGrid', () => {
	it('emits a header per section followed by rows of tiles', () => {
		const entries = [entry('waiting'), entry('idle'), entry('idle'), entry('idle'), entry('busy')];
		expect(layoutSessionGrid(entries, 2)).toEqual([
			{ kind: 'header', section: 'needs', count: 1 },
			{ kind: 'tiles', indices: [0] },
			{ kind: 'header', section: 'ready', count: 3 },
			{ kind: 'tiles', indices: [1, 2] },
			{ kind: 'tiles', indices: [3] },
			{ kind: 'header', section: 'working', count: 1 },
			{ kind: 'tiles', indices: [4] },
		]);
	});
});

describe('moveInGrid', () => {
	const entries = [entry('waiting'), entry('idle'), entry('idle'), entry('idle'), entry('busy')];
	const blocks = layoutSessionGrid(entries, 2);

	it('moves up/down across rows and sections, clamping the column', () => {
		expect(moveInGrid(blocks, 0, 'down', 5)).toBe(1);
		expect(moveInGrid(blocks, 2, 'down', 5)).toBe(3);
		expect(moveInGrid(blocks, 3, 'down', 5)).toBe(4);
		expect(moveInGrid(blocks, 2, 'up', 5)).toBe(0);
		expect(moveInGrid(blocks, 0, 'up', 5)).toBe(0);
	});

	it('moves left/right through the flat order', () => {
		expect(moveInGrid(blocks, 1, 'right', 5)).toBe(2);
		expect(moveInGrid(blocks, 4, 'right', 5)).toBe(4);
		expect(moveInGrid(blocks, 0, 'left', 5)).toBe(0);
	});
});

describe('visibleBlocks', () => {
	it('keeps the selected row on screen when the grid is taller than the pane', () => {
		const entries = Array.from({ length: 6 }, () => entry('idle'));
		const blocks = layoutSessionGrid(entries, 1);
		const shown = visibleBlocks(blocks, 5, 12);
		expect(shown.at(-1)).toEqual({ kind: 'tiles', indices: [5] });
		expect(shown.length).toBe(2);
	});

	it('fits as many columns as the width allows', () => {
		expect(tileColumns(30)).toBe(1);
		expect(tileColumns(120)).toBe(3);
	});
});
