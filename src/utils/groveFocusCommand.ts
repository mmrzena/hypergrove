import { shellQuoteArg } from './sessionName.js';

// Grove resolves its workspace/repo context from the cwd, and a worktree's folder can resolve to
// a different context than the one this grove lives in. So the focused Grove runs from this
// process's cwd, in a subshell, leaving the pane's own shell in the worktree.
export function groveFocusCommand(groveId: string, worktreePath: string): string {
	const [node, script] = process.argv;
	const focusArgs = [node, script, 'focus', groveId, '--worktree', worktreePath]
		.map(shellQuoteArg)
		.join(' ');
	return `(cd ${shellQuoteArg(process.cwd())} && ${focusArgs})`;
}
