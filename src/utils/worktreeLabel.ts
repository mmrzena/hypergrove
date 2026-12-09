export function formatWorktreeRepo(worktree: {
	repositoryName: string;
	projectPath?: string;
}): string {
	return worktree.projectPath
		? `${worktree.repositoryName}.${worktree.projectPath}`
		: worktree.repositoryName;
}
