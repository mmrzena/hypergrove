import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Settings } from '../../storage/types.js';
import { clearCommandExistsCache } from '../../utils/commandExists.js';
import { detectAvailableTerminals, resolveTerminalId } from '../TerminalService.js';

// Controlled platform value and set of "installed" commands per test.
let mockPlatform: NodeJS.Platform = 'linux';
let installedCommands: Set<string> = new Set();

vi.mock('os', () => ({
	default: {
		platform: () => mockPlatform,
	},
	platform: () => mockPlatform,
}));

// Mock spawn so `which <cmd>` "succeeds" (exit 0) only for installed commands.
vi.mock('child_process', () => ({
	spawn: vi.fn((_cmd: string, args: string[]) => {
		const emitter = new EventEmitter() as EventEmitter & { unref: () => void };
		emitter.unref = () => {};
		const target = args[0];
		// Defer the close event so listeners attach first.
		queueMicrotask(() => {
			emitter.emit('close', installedCommands.has(target) ? 0 : 1);
		});
		return emitter;
	}),
}));

describe('TerminalService.detectAvailableTerminals', () => {
	beforeEach(() => {
		mockPlatform = 'linux';
		installedCommands = new Set();
		clearCommandExistsCache();
	});

	afterEach(() => {
		vi.clearAllMocks();
		clearCommandExistsCache();
	});

	it('returns only installed terminals on linux, in preference order', async () => {
		installedCommands = new Set(['konsole', 'alacritty']);

		const result = await detectAvailableTerminals();

		// Preference order: konsole appears before alacritty in the registry.
		expect(result).toEqual(['konsole', 'alacritty']);
		expect(result[0]).toBe('konsole');
	});

	it('returns an empty list on linux when no terminal is installed', async () => {
		installedCommands = new Set();

		const result = await detectAvailableTerminals();

		expect(result).toEqual([]);
	});

	it('returns Terminal.app on macOS without probing', async () => {
		mockPlatform = 'darwin';

		const result = await detectAvailableTerminals();

		// terminal-app is app-based (no PATH probe) and always present on darwin.
		expect(result).toContain('terminal-app');
	});

	it('returns cmd on Windows', async () => {
		mockPlatform = 'win32';

		const result = await detectAvailableTerminals();

		expect(result).toEqual(['cmd']);
	});
});

describe('TerminalService.resolveTerminalId', () => {
	beforeEach(() => {
		mockPlatform = 'linux';
		installedCommands = new Set(['kitty']);
		clearCommandExistsCache();
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		clearCommandExistsCache();
	});

	it('returns the selected terminal', async () => {
		await expect(resolveTerminalId({ selectedTerminal: 'konsole' } as Settings)).resolves.toBe(
			'konsole'
		);
	});

	it('falls back to the first detected terminal', async () => {
		await expect(resolveTerminalId({} as Settings)).resolves.toBe('kitty');
	});

	it('prefers a Herdr tab over the selected terminal inside Herdr', async () => {
		vi.stubEnv('HERDR_ENV', '1');
		await expect(resolveTerminalId({ selectedTerminal: 'ghostty' } as Settings)).resolves.toBe(
			'herdr'
		);
	});
});
