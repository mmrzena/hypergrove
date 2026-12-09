import path from 'path';

import { getContainer } from '../di/index.js';
import { GrovesServiceToken, SessionLauncherServiceToken } from '../services/tokens.js';
import type { GroveMetadata, GroveReference, Worktree } from '../storage/types.js';
import { isPathInside } from '../utils/pathInside.js';
import { findGroveForPath } from './worktreeLookup.js';

/**
 * Result of grove claude command
 */
export interface ClaudeResult {
	success: boolean;
	message: string;
}

/**
 * Find which worktree matches the current directory
 * Returns the worktree if we're inside one, null otherwise
 */
export function findCurrentWorktree(resolvedCwd: string, metadata: GroveMetadata): Worktree | null {
	return metadata.worktrees.find((w) => isPathInside(resolvedCwd, w.worktreePath)) ?? null;
}

/**
 * Open Claude session for a grove
 * @param groveId - Optional grove ID. If not provided, detects grove from cwd.
 * @returns Result indicating success or failure
 */
export async function openClaude(groveId?: string): Promise<ClaudeResult> {
	try {
		// Get services from DI container
		const container = getContainer();
		const grovesService = container.resolve(GrovesServiceToken);
		const sessionLauncherService = container.resolve(SessionLauncherServiceToken);

		// Get all known groves from the index
		const allGroves = grovesService.getAllGroves();

		let groveRef: GroveReference | null = null;
		let currentDir: string | null = null;

		if (groveId) {
			// Find grove by ID
			groveRef = allGroves.find((g) => g.id === groveId) || null;
			if (!groveRef) {
				return {
					success: false,
					message: `Grove with ID '${groveId}' not found.`,
				};
			}
		} else {
			// Detect grove from current directory
			currentDir = path.resolve(process.cwd());
			groveRef = findGroveForPath(currentDir, allGroves);
			if (!groveRef) {
				return {
					success: false,
					message: 'Not in a grove folder. Navigate to a grove or provide a grove ID.',
				};
			}
		}

		// Read grove metadata
		const metadata = grovesService.readGroveMetadata(groveRef.path);
		if (!metadata) {
			return {
				success: false,
				message: `Could not read grove metadata from ${groveRef.path}`,
			};
		}

		// Check if there are any worktrees
		if (metadata.worktrees.length === 0) {
			return {
				success: false,
				message: 'Grove has no worktrees',
			};
		}

		// Determine which worktree to use
		let targetWorktree: Worktree;

		// If we detected grove from cwd, check if we're inside a specific worktree
		if (currentDir) {
			const currentWorktree = findCurrentWorktree(currentDir, metadata);
			if (currentWorktree) {
				targetWorktree = currentWorktree;
			} else if (metadata.worktrees.length === 1) {
				targetWorktree = metadata.worktrees[0];
			} else {
				const worktreeNames = metadata.worktrees
					.map((w) => `  - ${w.repositoryName}${w.projectPath ? `/${w.projectPath}` : ''}`)
					.join('\n');
				return {
					success: false,
					message: `Grove has multiple worktrees. Navigate to a specific worktree or specify which one:\n${worktreeNames}`,
				};
			}
		} else {
			// Grove ID provided - use first worktree if only one, else error
			if (metadata.worktrees.length === 1) {
				targetWorktree = metadata.worktrees[0];
			} else {
				const worktreeNames = metadata.worktrees
					.map((w) => `  - ${w.repositoryName}${w.projectPath ? `/${w.projectPath}` : ''}`)
					.join('\n');
				return {
					success: false,
					message: `Grove has multiple worktrees:\n${worktreeNames}`,
				};
			}
		}

		// Determine working directory (project path if monorepo, otherwise worktree root)
		const workingDir = targetWorktree.projectPath
			? path.join(targetWorktree.worktreePath, targetWorktree.projectPath)
			: targetWorktree.worktreePath;

		// Open Claude session
		const result = await sessionLauncherService.openSession(
			workingDir,
			targetWorktree.repositoryPath,
			targetWorktree.projectPath,
			undefined, // Use default terminal
			metadata.name,
			targetWorktree.name
		);

		if (!result.success) {
			return {
				success: false,
				message: result.message,
			};
		}

		const displayName = targetWorktree.projectPath
			? `${targetWorktree.repositoryName}/${targetWorktree.projectPath}`
			: targetWorktree.repositoryName;

		return {
			success: true,
			message: `Opened Claude session for ${displayName} in grove '${metadata.name}'`,
		};
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
		return {
			success: false,
			message: `Failed to open Claude session: ${errorMessage}`,
		};
	}
}
