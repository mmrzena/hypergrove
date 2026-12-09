import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import type { Worktree } from '../storage/types.js';
import { isPathInside } from '../utils/pathInside.js';
import { spawnCollect } from '../utils/spawnCollect.js';

// A worktree's Herdr space is recognised by its label (the worktree folder name) plus a pane
// whose cwd is inside the worktree. The label alone is not enough (two repos can share a folder
// name), nor is the cwd (Grove's main space holds Claude tabs that also run in the worktree).

export function isInsideHerdr(): boolean {
	return process.env.HERDR_ENV === '1';
}

export type HerdrExec = (args: string[]) => string | null;

const HERDR_TIMEOUT_MS = 5000;

export type HerdrExecAsync = (args: string[]) => Promise<string | null>;

function herdrBin(): string {
	return process.env.HERDR_BIN_PATH || 'herdr';
}

const defaultExecAsync: HerdrExecAsync = async (args) => {
	const result = await spawnCollect(herdrBin(), args, { timeoutMs: HERDR_TIMEOUT_MS });
	return result.error || result.timedOut ? null : result.stdout;
};

const defaultExec: HerdrExec = (args) => {
	const result = spawnSync(herdrBin(), args, {
		encoding: 'utf8',
		timeout: HERDR_TIMEOUT_MS,
	});
	return result.status === 0 ? result.stdout : null;
};

interface HerdrWorkspace {
	workspace_id: string;
	label?: string;
}

interface HerdrPane {
	pane_id: string;
	workspace_id: string;
	tab_id?: string;
	cwd?: string;
}

function parseHerdrReply<T>(out: string | null): T | null {
	if (!out) {
		return null;
	}
	try {
		return (JSON.parse(out) as { result?: T }).result ?? null;
	} catch {
		return null;
	}
}

function herdrResult<T>(exec: HerdrExec, args: string[]): T | null {
	return parseHerdrReply<T>(exec(args));
}

export function worktreeSpaceLabel(worktreePath: string): string {
	return path.basename(worktreePath) || worktreePath;
}

function checkoutRoot(dir: string): string {
	for (let current = path.resolve(dir); ; current = path.dirname(current)) {
		if (fs.existsSync(path.join(current, '.git'))) {
			return current;
		}
		if (path.dirname(current) === current) {
			return path.resolve(dir);
		}
	}
}

interface HerdrState {
	workspaces: HerdrWorkspace[];
	panes: HerdrPane[];
}

function toHerdrState(workspacesReply: string | null, panesReply: string | null): HerdrState {
	return {
		workspaces: parseHerdrReply<{ workspaces?: HerdrWorkspace[] }>(workspacesReply)?.workspaces ?? [],
		panes: parseHerdrReply<{ panes?: HerdrPane[] }>(panesReply)?.panes ?? [],
	};
}

function readHerdrState(exec: HerdrExec): HerdrState {
	return toHerdrState(exec(['workspace', 'list']), exec(['pane', 'list']));
}

function matchWorktreeSpace(state: HerdrState, root: string): string | null {
	const label = worktreeSpaceLabel(root);
	const ids = new Set(state.workspaces.filter((w) => w.label === label).map((w) => w.workspace_id));
	const match = state.panes.find(
		(p) => ids.has(p.workspace_id) && p.cwd !== undefined && isPathInside(p.cwd, root)
	);
	return match?.workspace_id ?? null;
}

// `dir` may be a folder inside the worktree (a monorepo project). Only the nearest checkout root
// is matched, never a parent repo, so a worktree without a space can't resolve to the main space.
export function findWorktreeSpace(dir: string, exec: HerdrExec = defaultExec): string | null {
	return isInsideHerdr() ? matchWorktreeSpace(readHerdrState(exec), checkoutRoot(dir)) : null;
}

type SpaceOwner = Pick<Worktree, 'worktreePath' | 'herdrWorkspaceId'>;

export function findOwnedWorktreeSpaces(
	worktrees: SpaceOwner[],
	exec: HerdrExec = defaultExec
): string[] {
	const saved = worktrees.flatMap((w) =>
		w.herdrWorkspaceId ? [{ worktreePath: w.worktreePath, workspaceId: w.herdrWorkspaceId }] : []
	);
	if (saved.length === 0) {
		return [];
	}
	const state = readHerdrState(exec);
	return saved
		.filter((w) => matchWorktreeSpace(state, w.worktreePath) === w.workspaceId)
		.map((w) => w.workspaceId);
}

// Worktree path → id of its open Herdr space, for worktrees that have one. Non-blocking, for the UI.
export async function listWorktreeSpaces(
	worktreePaths: string[],
	exec: HerdrExecAsync = defaultExecAsync
): Promise<Map<string, string>> {
	const spaces = new Map<string, string>();
	if (!isInsideHerdr() || worktreePaths.length === 0) {
		return spaces;
	}
	const [workspaces, panes] = await Promise.all([
		exec(['workspace', 'list']),
		exec(['pane', 'list']),
	]);
	const state = toHerdrState(workspaces, panes);
	for (const worktreePath of worktreePaths) {
		const id = matchWorktreeSpace(state, worktreePath);
		if (id) {
			spaces.set(worktreePath, id);
		}
	}
	return spaces;
}

export function isOwnHerdrSpace(workspaceId: string | undefined): boolean {
	return workspaceId !== undefined && workspaceId === process.env.HERDR_WORKSPACE_ID;
}

export type OpenSpaceResult =
	| { success: true; workspaceId: string; created: boolean }
	| { success: false; message: string };

export function openWorktreeSpace(
	worktreePath: string,
	cwd: string,
	command: string,
	exec: HerdrExec = defaultExec
): OpenSpaceResult {
	if (!isInsideHerdr()) {
		return { success: false, message: 'Herdr spaces work only when Grove runs inside Herdr' };
	}

	const existing = findWorktreeSpace(worktreePath, exec);
	if (existing) {
		exec(['workspace', 'focus', existing]);
		return { success: true, workspaceId: existing, created: false };
	}

	const created = herdrResult<{ workspace?: HerdrWorkspace; root_pane?: HerdrPane }>(exec, [
		'workspace',
		'create',
		'--cwd',
		cwd,
		'--label',
		worktreeSpaceLabel(worktreePath),
		'--focus',
	]);
	const workspaceId = created?.workspace?.workspace_id;
	if (!workspaceId) {
		return { success: false, message: 'Herdr did not create the space' };
	}
	const pane = created.root_pane;
	if (pane?.tab_id) {
		exec(['tab', 'rename', pane.tab_id, 'grove']);
	}
	if (pane?.pane_id) {
		exec(['pane', 'run', pane.pane_id, command]);
	}
	return { success: true, workspaceId, created: true };
}

export type HerdrCloseLater = (workspaceId: string) => void;

const CLOSE_OWN_DELAY_S = 4;

// Closing the space Grove runs in ends this process, so that one closes from a detached process
// once the result screen (2s) and the focus-mode "grove closed" exit (1.5s) are done. Batches
// close the own worktree last for this.
const defaultCloseLater: HerdrCloseLater = (workspaceId) => {
	const child = spawn(
		'sh',
		[
			'-c',
			`sleep ${CLOSE_OWN_DELAY_S}; "\${HERDR_BIN_PATH:-herdr}" workspace close "$1"`,
			'grove-herdr',
			workspaceId,
		],
		{ detached: true, stdio: 'ignore' }
	);
	child.on('error', () => {});
	child.unref();
};

export function closeHerdrSpaces(
	workspaceIds: string[],
	exec: HerdrExec = defaultExec,
	closeLater: HerdrCloseLater = defaultCloseLater
): void {
	for (const id of new Set(workspaceIds)) {
		if (isOwnHerdrSpace(id)) {
			closeLater(id);
		} else {
			exec(['workspace', 'close', id]);
		}
	}
}
