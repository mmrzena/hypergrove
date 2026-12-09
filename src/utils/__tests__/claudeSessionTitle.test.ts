import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	parseSessionTitle,
	readSessionTitle,
	sessionTranscriptPath,
} from '../claudeSessionTitle.js';

describe('claudeSessionTitle', () => {
	it('prefers a /rename title over the generated one, latest wins', () => {
		const transcript = [
			'{"type":"ai-title","aiTitle":"First"}',
			'{"type":"user","message":"hi"}',
			'{"type":"custom-title","customTitle":"Mine"}',
			'{"type":"ai-title","aiTitle":"Later"}',
		].join('\n');
		expect(parseSessionTitle(transcript)).toBe('Mine');
	});

	it('uses the latest generated title and skips a cut first line', () => {
		const transcript = [
			'tle","aiTitle":"Cut"}',
			'{"type":"ai-title","aiTitle":"Datadog report"}',
		].join('\n');
		expect(parseSessionTitle(transcript)).toBe('Datadog report');
		expect(parseSessionTitle('{"type":"user"}')).toBeNull();
	});

	it('finds the transcript in the project folder named after the cwd', () => {
		expect(sessionTranscriptPath('abc', '/Users/me/monorepo/.grove/groves/g')).toMatch(
			/projects\/-Users-me-monorepo--grove-groves-g\/abc\.jsonl$/
		);
	});
});

describe('readSessionTitle', () => {
	let configDir: string;

	beforeEach(() => {
		configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grove-title-'));
		vi.stubEnv('CLAUDE_CONFIG_DIR', configDir);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		fs.rmSync(configDir, { recursive: true, force: true });
	});

	function writeTranscript(lines: string[]): void {
		const file = sessionTranscriptPath('s1', '/work/w');
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, lines.join('\n'));
	}

	it('reads the title and picks up a later rename', async () => {
		writeTranscript(['{"type":"ai-title","aiTitle":"First"}']);
		expect(await readSessionTitle('s1', '/work/w')).toBe('First');

		writeTranscript([
			'{"type":"ai-title","aiTitle":"First"}',
			'{"type":"custom-title","customTitle":"Renamed"}',
		]);
		expect(await readSessionTitle('s1', '/work/w')).toBe('Renamed');
	});

	it('returns null when there is no transcript', async () => {
		expect(await readSessionTitle('missing', '/work/w')).toBeNull();
	});
});
