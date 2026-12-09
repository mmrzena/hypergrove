import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const TRASH_NAME = /^\..+\.deleting-(\d+)$/;
const STALE_TRASH_MS = 60 * 60 * 1000;

export interface StagedDeletion {
	trashPath: string;
	commit(): void;
	restore(): boolean;
}

/**
 * Rename `target` to a hidden sibling so its original path is free immediately, then
 * `commit()` to delete it in the background or `restore()` to move it back (false if that
 * fails). Returns null when the rename is not possible (missing path, cross-device,
 * permissions); the caller then deletes in place instead. Also clears out leftovers of
 * earlier deletions in the same folder whose background process never finished.
 */
export function stageDeletion(target: string): StagedDeletion | null {
	const dir = path.dirname(target);
	const trashPath = path.join(dir, `.${path.basename(target)}.deleting-${Date.now()}`);
	try {
		fs.renameSync(target, trashPath);
	} catch {
		return null;
	}
	sweepStaleTrash(dir);
	return {
		trashPath,
		commit: () => deleteInBackground(trashPath),
		restore: () => {
			try {
				fs.renameSync(trashPath, target);
				return true;
			} catch {
				return false;
			}
		},
	};
}

/**
 * Delete `target` in the background when it can be moved aside, otherwise in place.
 * Throws when the in-place deletion fails.
 */
export function deleteDirectory(target: string): void {
	const staged = stageDeletion(target);
	if (staged) {
		staged.commit();
		return;
	}
	fs.rmSync(target, { recursive: true, force: true });
}

function sweepStaleTrash(dir: string): void {
	let names: string[];
	try {
		names = fs.readdirSync(dir);
	} catch {
		return;
	}
	for (const name of names) {
		const stagedAt = TRASH_NAME.exec(name)?.[1];
		if (stagedAt && Date.now() - Number(stagedAt) > STALE_TRASH_MS) {
			deleteInBackground(path.join(dir, name));
		}
	}
}

/**
 * Recursively delete `target` in a detached Node process that outlives Grove.
 * Worktrees in large repos hold 100k+ files (node_modules etc.), which takes many
 * seconds to remove; doing it in-process would block the UI.
 */
export function deleteInBackground(target: string): void {
	const child = spawn(
		process.execPath,
		[
			'-e',
			'require("fs").rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 3 })',
			target,
		],
		{ detached: true, stdio: 'ignore' }
	);
	child.on('error', () => {});
	child.unref();
}
