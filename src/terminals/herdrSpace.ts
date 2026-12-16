import { spawn, spawnSync } from 'child_process';
import path from 'path';

import { findCheckoutRootSync } from '../git/utils.js';
import { readJsonFileCached } from '../storage/jsonFileCache.js';
import type { GroveMetadata, Worktree } from '../storage/types.js';
import { isPathInside } from '../utils/pathInside.js';
import { spawnCollect } from '../utils/spawnCollect.js';

// A worktree's Herdr space is a space with a pane whose cwd is inside the worktree that has the id
// Grove saved on the worktree, or the worktree folder label (spaces made before they were named
// after the grove), or else whose panes are all inside the worktree (a space the user renamed). A
// pane alone is not enough: Grove's main space holds Claude tabs that also run in the worktree, but
// it has panes elsewhere. Only ids Grove saved make it close a space, so a space found by the last
// rule is focused but never closed with the worktree.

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
	/** cwd of the pane's foreground process, e.g. Grove after `grove create` moved into a worktree. */
	foreground_cwd?: string;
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

const GROVE_TAB_LABEL = 'grove';

export function worktreeSpaceLabel(worktreePath: string): string {
	return path.basename(worktreePath) || worktreePath;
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

function cwdInside(cwd: string | undefined, root: string): boolean {
	return cwd !== undefined && isPathInside(cwd, root);
}

function paneInside(pane: HerdrPane, root: string): boolean {
	return cwdInside(pane.cwd, root) || cwdInside(pane.foreground_cwd, root);
}

function spacesWithPaneIn(state: HerdrState, root: string): Set<string> {
	return new Set(state.panes.filter((p) => paneInside(p, root)).map((p) => p.workspace_id));
}

function matchWorktreeSpace(
	state: HerdrState,
	root: string,
	...savedIds: Array<string | undefined>
): string | null {
	const ids = spacesWithPaneIn(state, root);
	const candidates = state.workspaces.filter((w) => ids.has(w.workspace_id));
	const label = worktreeSpaceLabel(root);
	const onlyInWorktree = (id: string) =>
		state.panes.every((p) => p.workspace_id !== id || paneInside(p, root));
	const match =
		candidates.find((w) => savedIds.includes(w.workspace_id)) ??
		candidates.find((w) => w.label === label) ??
		candidates.find((w) => onlyInWorktree(w.workspace_id));
	return match?.workspace_id ?? null;
}

// The space id saved on the worktree at `root`, read from grove.json in the grove folder that
// holds it. Worktrees elsewhere (adopted ones) have none here.
function savedSpaceId(root: string): string | undefined {
	try {
		const metadata = readJsonFileCached<GroveMetadata>(path.join(path.dirname(root), 'grove.json'));
		return metadata?.worktrees?.find((w) => path.resolve(w.worktreePath) === root)?.herdrWorkspaceId;
	} catch {
		return undefined;
	}
}

// A path may be a folder inside the worktree (a monorepo project). Only the nearest checkout root
// is matched, never a parent repo, so a worktree without a space can't resolve to the main space.
// The saved space id is also read from the grove's grove.json: a worktree object loaded before
// its space was saved doesn't carry it yet.
export function findWorktreeSpace(
	target: string | SpaceOwner,
	exec: HerdrExec = defaultExec
): string | null {
	if (!isInsideHerdr()) {
		return null;
	}
	const owner =
		typeof target === 'string'
			? { worktreePath: findCheckoutRootSync(target) ?? path.resolve(target) }
			: target;
	return matchWorktreeSpace(readHerdrState(exec), owner.worktreePath, ...savedIdsOf(owner));
}

function savedIdsOf(owner: SpaceOwner): Array<string | undefined> {
	return [owner.herdrWorkspaceId, savedSpaceId(owner.worktreePath)];
}

export type SpaceOwner = Pick<Worktree, 'worktreePath' | 'herdrWorkspaceId'>;

// Only ids Grove saved count here, never the match rules for finding a space to focus: closing a
// space the user renamed and set up must not happen.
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
		const id = matchWorktreeSpace(
			state,
			worktreePath,
			...savedIdsOf({ worktreePath, herdrWorkspaceId })
		);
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
	| {
			success: true;
			workspaceId: string;
			created: boolean;
			/** Save `workspaceId` on the worktree: a space Grove created, or one named after the
			 * grove whose id isn't the saved one (saved before Grove lost track of it). */
			save: boolean;
	  }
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

	const state = readHerdrState(exec);
	const savedIds = savedIdsOf(worktree);
	const existing = matchWorktreeSpace(state, worktree.worktreePath, ...savedIds);
	if (existing) {
		exec(['workspace', 'focus', existing]);
		const namedAfterGrove =
			state.workspaces.find((w) => w.workspace_id === existing)?.label === label.trim();
		return {
			success: true,
			workspaceId: existing,
			created: false,
			save: namedAfterGrove && !savedIds.includes(existing),
		};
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
		exec(['tab', 'rename', pane.tab_id, GROVE_TAB_LABEL]);
	}
	if (pane?.pane_id) {
		exec(['pane', 'run', pane.pane_id, command]);
	}
	return { success: true, workspaceId, created: true, save: true };
}

// Rename the space Grove runs in to `label` (the grove name) and its tab to "grove", as a space
// made by openWorktreeSpace looks. A space with other tabs (one in use, like Grove's main space)
// or that is already another worktree's space is left alone. Returns the space id, or null when it was not claimed.
export function claimOwnSpace(
	label: string,
	otherOwners: SpaceOwner[],
	exec: HerdrExec = defaultExec
): string | null {
	const workspaceId = process.env.HERDR_WORKSPACE_ID;
	if (!isInsideHerdr() || !workspaceId) {
		return null;
	}
	const state = readHerdrState(exec);
	const tabs = new Set(
		state.panes.filter((p) => p.workspace_id === workspaceId).map((p) => p.tab_id)
	);
	if (
		tabs.size > 1 ||
		otherOwners.some(
			(o) => matchWorktreeSpace(state, o.worktreePath, ...savedIdsOf(o)) === workspaceId
		)
	) {
		return null;
	}
	if (exec(['workspace', 'rename', workspaceId, label]) === null) {
		return null;
	}
	const tabId = process.env.HERDR_TAB_ID;
	if (tabId) {
		exec(['tab', 'rename', tabId, GROVE_TAB_LABEL]);
	}
	return workspaceId;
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
