import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import type { Worktree } from '../storage/types.js';
import { isPathInside } from '../utils/pathInside.js';
import { spawnCollect } from '../utils/spawnCollect.js';

// A worktree's Herdr space is a space with a pane whose cwd is inside the worktree that either has
// the id Grove saved on the worktree or the worktree folder label (spaces made before they were
// named after the grove). A pane alone is not enough: Grove's main space holds Claude tabs that
// also run in the worktree. The label alone is not enough either: users rename spaces.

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

function spacesWithPaneIn(state: HerdrState, root: string): Set<string> {
	return new Set(
		state.panes
			.filter((p) => p.cwd !== undefined && isPathInside(p.cwd, root))
			.map((p) => p.workspace_id)
	);
}

function matchWorktreeSpace(state: HerdrState, root: string, savedId?: string): string | null {
	const ids = spacesWithPaneIn(state, root);
	const candidates = state.workspaces.filter((w) => ids.has(w.workspace_id));
	const label = worktreeSpaceLabel(root);
	const match =
		candidates.find((w) => w.workspace_id === savedId) ?? candidates.find((w) => w.label === label);
	return match?.workspace_id ?? null;
}

// The space id saved on the worktree at `root`, read from grove.json in the grove folder that
// holds it. Worktrees elsewhere (adopted ones) have none here.
function savedSpaceId(root: string): string | undefined {
	try {
		const metadata = JSON.parse(
			fs.readFileSync(path.join(path.dirname(root), 'grove.json'), 'utf8')
		) as { worktrees?: SpaceOwner[] };
		return metadata.worktrees?.find((w) => path.resolve(w.worktreePath) === root)?.herdrWorkspaceId;
	} catch {
		return undefined;
	}
}

// A path may be a folder inside the worktree (a monorepo project). Only the nearest checkout root
// is matched, never a parent repo, so a worktree without a space can't resolve to the main space.
// For a path, the saved space id is read from the grove's grove.json.
export function findWorktreeSpace(
	target: string | SpaceOwner,
	exec: HerdrExec = defaultExec
): string | null {
	if (!isInsideHerdr()) {
		return null;
	}
	if (typeof target === 'string') {
		const root = checkoutRoot(target);
		return matchWorktreeSpace(readHerdrState(exec), root, savedSpaceId(root));
	}
	return matchWorktreeSpace(readHerdrState(exec), target.worktreePath, target.herdrWorkspaceId);
}

export type SpaceOwner = Pick<Worktree, 'worktreePath' | 'herdrWorkspaceId'>;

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
		.filter((w) => spacesWithPaneIn(state, w.worktreePath).has(w.workspaceId))
		.map((w) => w.workspaceId);
}

// Worktree path → id of its open Herdr space, for worktrees that have one. Non-blocking, for the UI.
export async function listWorktreeSpaces(
	worktrees: SpaceOwner[],
	exec: HerdrExecAsync = defaultExecAsync
): Promise<Map<string, string>> {
	const spaces = new Map<string, string>();
	if (!isInsideHerdr() || worktrees.length === 0) {
		return spaces;
	}
	const [workspaces, panes] = await Promise.all([
		exec(['workspace', 'list']),
		exec(['pane', 'list']),
	]);
	const state = toHerdrState(workspaces, panes);
	for (const { worktreePath, herdrWorkspaceId } of worktrees) {
		const id = matchWorktreeSpace(state, worktreePath, herdrWorkspaceId);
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

export interface OpenSpaceOptions {
	/** Where the space's first tab starts. */
	cwd: string;
	/** Run in the first tab. */
	command: string;
	/** Label of a new space (the grove name). An existing space keeps its label, which may be
	 * one the user chose. */
	label: string;
}

export function openWorktreeSpace(
	worktree: SpaceOwner,
	{ cwd, command, label }: OpenSpaceOptions,
	exec: HerdrExec = defaultExec
): OpenSpaceResult {
	if (!isInsideHerdr()) {
		return { success: false, message: 'Herdr spaces work only when Grove runs inside Herdr' };
	}

	const existing = findWorktreeSpace(worktree, exec);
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
		label.trim() || worktreeSpaceLabel(worktree.worktreePath),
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
