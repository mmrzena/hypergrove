import fs from 'fs';
import path from 'path';

import { setBounded } from './boundedSet.js';
import { getClaudeConfigDir } from './claudePlugin.js';

// Claude rewrites the title line often, so the end of a transcript almost always holds the
// latest one; reading only the tail keeps this cheap for long sessions.
const TAIL_BYTES = 256 * 1024;

const CACHE_LIMIT = 200;

const cache = new Map<string, { mtimeMs: number; size: number; title: string | null }>();

export function sessionTranscriptPath(sessionId: string, cwd: string): string {
	const projectDir = cwd.replace(/[^a-zA-Z0-9]/g, '-');
	return path.join(getClaudeConfigDir(), 'projects', projectDir, `${sessionId}.jsonl`);
}

// A title set with /rename (custom-title) wins over Claude's generated one (ai-title).
export function parseSessionTitle(transcript: string): string | null {
	let custom: string | null = null;
	let generated: string | null = null;
	for (const line of transcript.split('\n')) {
		if (!line.includes('-title"')) {
			continue;
		}
		try {
			const entry = JSON.parse(line) as { type?: string; customTitle?: string; aiTitle?: string };
			if (entry.type === 'custom-title' && entry.customTitle) {
				custom = entry.customTitle;
			} else if (entry.type === 'ai-title' && entry.aiTitle) {
				generated = entry.aiTitle;
			}
		} catch {
			// The tail read can start mid-line.
		}
	}
	return custom ?? generated;
}

export async function readSessionTitle(sessionId: string, cwd: string): Promise<string | null> {
	const file = sessionTranscriptPath(sessionId, cwd);
	try {
		const stat = await fs.promises.stat(file);
		const cached = cache.get(file);
		if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
			return cached.title;
		}
		const handle = await fs.promises.open(file, 'r');
		try {
			const length = Math.min(stat.size, TAIL_BYTES);
			const buffer = Buffer.alloc(length);
			await handle.read(buffer, 0, length, stat.size - length);
			const title = parseSessionTitle(buffer.toString('utf8'));
			setBounded(cache, file, { mtimeMs: stat.mtimeMs, size: stat.size, title }, CACHE_LIMIT);
			return title;
		} finally {
			await handle.close();
		}
	} catch {
		return null;
	}
}
