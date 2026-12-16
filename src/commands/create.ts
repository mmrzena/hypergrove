import path from 'path';

import { getContainer } from '../di/index.js';
import { findCheckoutRootSync, findMainRepoRootSync, getRepoProjectsSync } from '../git/index.js';
import { canonicalPath } from '../services/adoptableWorktrees.js';
import {
	GroveServiceToken,
	GrovesServiceToken,
	RepositoryServiceToken,
	SessionLauncherServiceToken,
	WorkspaceServiceToken,
} from '../services/tokens.js';
import type { GroveMetadata, Repository, RepositorySelection, Worktree } from '../storage/types.js';
import { claimOwnSpace, isInsideHerdr } from '../terminals/herdrSpace.js';
import { isPathInside } from '../utils/pathInside.js';
import { worktreeOpenPath } from '../utils/worktreePath.js';
import type { CreateSource } from './types.js';

/**
 * Result of grove create command
 */
export interface CreateResult {
	success: boolean;
	message: string;
	grovePath?: string;
	groveId?: string;
	grove?: GroveMetadata;
}

/**
 * Parse repository argument into repository name and optional project path
 * Supports formats:
 * - "reponame" - whole repository
 * - "reponame.projectfolder" - monorepo project
 */
function parseRepositoryArg(repoArg: string): { repoName: string; projectPath?: string } {
	const parts = repoArg.split('.');
	if (parts.length === 1) {
		return { repoName: parts[0] };
	}
	// First part is repo name, rest is project path (in case project has dots)
	const repoName = parts[0];
	const projectPath = parts.slice(1).join('.');
	return { repoName, projectPath };
}

function availableRepositories(repositories: Repository[]): string {
	return (
		repositories.map((r) => r.name).join(', ') ||
		'none (register with "grove workspace add-repository")'
	);
}

/**
 * The registered repository `dir` is in (also from inside one of its worktrees) and, for a
 * monorepo, the project folder `dir` is in. Undefined outside a registered repository.
 */
export function selectionForDir(
	dir: string,
	repositories: Repository[]
): RepositorySelection | undefined {
	const mainRoot = findMainRepoRootSync(dir);
	const repository =
		mainRoot && repositories.find((r) => canonicalPath(r.path) === canonicalPath(mainRoot));
	if (!repository) {
		return undefined;
	}
	if (!repository.isMonorepo) {
		return { repository };
	}
	const checkout = findCheckoutRootSync(dir) ?? repository.path;
	const projectPath = getRepoProjectsSync(repository.path).find((p) =>
		isPathInside(dir, path.join(checkout, p))
	);
	return { repository, projectPath };
}

/**
 * Create a new grove from the command line
 * @param name - Name of the grove
 * @returns Result with grove path and ID on success
 */
export async function createGrove(name: string, source: CreateSource): Promise<CreateResult> {
	try {
		// Get services from DI container
		const container = getContainer();
		const repositoryService = container.resolve(RepositoryServiceToken);
		const groveService = container.resolve(GroveServiceToken);
		const workspaceService = container.resolve(WorkspaceServiceToken);

		// Groves can only be created inside a workspace or a git repository.
		// In global mode (no workspace, no repo) Grove is a read-only switcher.
		if (workspaceService.getCurrentContext()?.type === 'global') {
			return {
				success: false,
				message:
					'Cannot create a grove here. Run grove inside a git repository or a workspace (or run "grove workspace init").',
			};
		}

		const repositories = repositoryService.getAllRepositories();
		let selections: RepositorySelection[] = [];

		if ('repository' in source) {
			// Parse repository argument
			const { repoName, projectPath } = parseRepositoryArg(source.repository);

			// Find the repository by name
			const repository = repositories.find((r) => r.name.toLowerCase() === repoName.toLowerCase());

			if (!repository) {
				return {
					success: false,
					message: `Repository '${repoName}' not found (if it is part of the grove name, quote the name). Available: ${availableRepositories(repositories)}`,
				};
			}

			// If project path specified, verify the repository is a monorepo
			if (projectPath && !repository.isMonorepo) {
				return {
					success: false,
					message: `Repository '${repoName}' is not marked as a monorepo. Use '${repoName}' without project path or mark it as a monorepo first.`,
				};
			}

			// Create repository selection
			selections = [
				{
					repository,
					projectPath,
				},
			];
		} else if ('fromCwd' in source) {
			const selection = selectionForDir(process.cwd(), repositories);
			if (!selection) {
				return {
					success: false,
					message: `Not inside a registered repository. Pass one: grove new "<name>" <repository> (available: ${availableRepositories(repositories)})`,
				};
			}
			selections = [selection];
			const project = selection.projectPath ? `.${selection.projectPath}` : '';
			console.log('  ', `Repository: ${selection.repository.name}${project}`);
		}

		// Create the grove with progress logging to console
		const metadata = await groveService.createGrove(name, selections, (message) => {
			console.log('  ', message);
		});

		// Get the grove path from the first worktree's parent directory,
		// or use the settings working folder for empty groves
		const grovePath =
			metadata.worktrees.length > 0
				? metadata.worktrees[0].worktreePath.replace(/\/[^/]+$/, '')
				: undefined;

		const worktreeCount = metadata.worktrees.length;
		const suffix = worktreeCount === 0 ? ' (empty, add worktrees with: grove add-worktree)' : '';

		return {
			success: true,
			message: `Grove '${metadata.name}' created successfully${suffix}`,
			grovePath,
			groveId: metadata.id,
			grove: metadata,
		};
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
		return {
			success: false,
			message: `Failed to create grove: ${errorMessage}`,
		};
	}
}

export interface FocusTarget {
	groveId: string;
	/** Selects the worktree that contains this path. */
	worktreePath?: string;
}

export interface EnteredGrove {
	focus: FocusTarget;
	/** Set when this Herdr space was claimed: when the UI quits, a shell takes over the tab here,
	 * so the space keeps a pane in the worktree and is still found as the worktree's space. */
	shellDir?: string;
	/** Why the Claude tab didn't open, to show once the UI quits. */
	warning?: string;
}

/**
 * Make the terminal `grove create` ran in the new grove's home before its focus UI opens: inside
 * Herdr, rename this space to the grove and save it as the worktree's space (so closing the
 * grove closes it), open Claude in a second tab of it (unless `claude` is false), then move into
 * the worktree. An empty grove has no worktree to own the space, so it leaves the space as it is.
 */
export async function enterCreatedGrove(
	grove: GroveMetadata,
	{ claude }: { claude: boolean }
): Promise<EnteredGrove> {
	const worktree = grove.worktrees[0];
	if (!worktree) {
		return { focus: { groveId: grove.id } };
	}
	const container = getContainer();
	const spaceId = isInsideHerdr() ? claimOwnSpace(grove.name, otherWorktrees(grove.id)) : null;
	const openPath = worktreeOpenPath(worktree);
	process.chdir(openPath);
	const focus = { groveId: grove.id, worktreePath: openPath };
	if (!spaceId) {
		return {
			focus,
			warning: isInsideHerdr()
				? "This Herdr space was not renamed and no Claude tab was opened: it has other tabs or is already another worktree's space (or Herdr refused the rename). Run grove create in a new space."
				: undefined,
		};
	}
	try {
		container
			.resolve(GroveServiceToken)
			.setWorktreeHerdrSpace(grove.id, worktree.worktreePath, spaceId);
	} catch {
		// Without the saved id the space just isn't closed with the worktree.
	}
	if (!claude) {
		return { focus, shellDir: openPath };
	}
	const result = await container
		.resolve(SessionLauncherServiceToken)
		.openSession(
			openPath,
			worktree.repositoryPath,
			worktree.projectPath,
			'herdr',
			grove.name,
			worktree.name
		);
	return {
		focus,
		shellDir: openPath,
		warning: result.success ? undefined : `Claude tab not opened: ${result.message}`,
	};
}

function otherWorktrees(groveId: string): Worktree[] {
	const grovesService = getContainer().resolve(GrovesServiceToken);
	return grovesService
		.getAllGroves()
		.filter((ref) => ref.id !== groveId)
		.flatMap((ref) => grovesService.readGroveMetadata(ref.path)?.worktrees ?? []);
}
