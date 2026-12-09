import fs from 'fs';
import os from 'os';

import { type ClaudeAgentInfo, shortSessionId } from '../utils/claudeAgents.js';
import { spawnCollect } from '../utils/spawnCollect.js';
import { osa } from './adapters.js';

const PS_TIMEOUT_MS = 5000;
const FOCUS_TIMEOUT_MS = 5000;

export interface PsProcess {
	pid: number;
	tty?: string;
	args: string;
}

export function parsePsOutput(stdout: string): PsProcess[] {
	const processes: PsProcess[] = [];
	for (const line of stdout.split('\n')) {
		const match = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(line);
		if (!match) {
			continue;
		}
		const tty = match[2];
		processes.push({
			pid: Number(match[1]),
			tty: tty === '??' || tty === '-' ? undefined : tty,
			args: match[3],
		});
	}
	return processes;
}

function ttyPath(tty: string): string {
	return tty.startsWith('/dev/') ? tty : `/dev/${tty}`;
}

export function matchSessionTtys(
	sessions: ClaudeAgentInfo[],
	processes: PsProcess[]
): Map<string, string> {
	const byPid = new Map(processes.map((p) => [p.pid, p]));
	const result = new Map<string, string>();
	for (const { sessionId, pid, presence } of sessions) {
		if (!sessionId || presence === 'suspended') {
			continue;
		}
		if (typeof pid === 'number') {
			const tty = byPid.get(pid)?.tty;
			if (tty) {
				result.set(sessionId, ttyPath(tty));
				continue;
			}
		}
		const short = shortSessionId(sessionId);
		const attach = new RegExp(`\\bclaude\\b.*\\battach\\s+(${short}|${sessionId})\\b`);
		const client = processes.find((p) => p.tty && attach.test(p.args));
		if (client?.tty) {
			result.set(sessionId, ttyPath(client.tty));
		}
	}
	return result;
}

export async function findSessionTtys(sessions: ClaudeAgentInfo[]): Promise<Map<string, string>> {
	const hasCandidate = sessions.some((s) => s.sessionId && s.presence !== 'suspended');
	if (os.platform() !== 'darwin' || !hasCandidate) {
		return new Map();
	}
	const { stdout, error } = await spawnCollect('ps', ['-axo', 'pid=,tty=,args='], {
		timeoutMs: PS_TIMEOUT_MS,
	});
	if (error) {
		return new Map();
	}
	return matchSessionTtys(sessions, parsePsOutput(stdout));
}

export function buildGhosttyFocusScript(tty: string): string {
	const t = osa(ttyPath(tty));
	return [
		'if application "Ghostty" is not running then return "no"',
		'tell application "Ghostty"',
		'repeat with term in terminals',
		`if tty of term is "${t}" then`,
		'focus term',
		'activate',
		'return "ok"',
		'end if',
		'end repeat',
		'end tell',
		'return "no"',
	].join('\n');
}

export function ttyLabel(tty: string): string {
	return tty.replace(/^\/dev\//, '');
}

let ghosttyInstalled: boolean | undefined;

function isGhosttyInstalled(): boolean {
	ghosttyInstalled ??= fs.existsSync('/Applications/Ghostty.app');
	return ghosttyInstalled;
}

export async function focusSessionTerminal(tty: string): Promise<string | null> {
	if (os.platform() !== 'darwin' || !isGhosttyInstalled()) {
		return null;
	}
	const { stdout, error, timedOut } = await spawnCollect(
		'osascript',
		['-e', buildGhosttyFocusScript(tty)],
		{ timeoutMs: FOCUS_TIMEOUT_MS }
	);
	return !error && !timedOut && stdout.trim() === 'ok' ? 'Ghostty' : null;
}
