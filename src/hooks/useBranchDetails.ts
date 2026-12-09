import { useEffect, useState } from 'react';

import { useService } from '../di/index.js';
import { GitServiceToken } from '../services/tokens.js';
import type { BranchDetails } from '../services/types.js';
import { setBounded } from '../utils/boundedSet.js';

const REFRESH_MS = 15000;

const CACHE_LIMIT = 50;

const cache = new Map<string, BranchDetails>();

// Git details for the one worktree on screen: shown from cache at once, then refreshed.
export function useBranchDetails(worktreePath: string | undefined): BranchDetails | undefined {
	const gitService = useService(GitServiceToken);
	const [details, setDetails] = useState(() => (worktreePath ? cache.get(worktreePath) : undefined));

	useEffect(() => {
		setDetails(worktreePath ? cache.get(worktreePath) : undefined);
		if (!worktreePath) {
			return;
		}
		let cancelled = false;
		const load = () => {
			void gitService
				.getBranchDetails(worktreePath)
				.then((found) => {
					setBounded(cache, worktreePath, found, CACHE_LIMIT);
					if (!cancelled) {
						setDetails(found);
					}
				})
				.catch(() => {});
		};
		load();
		const timer = setInterval(load, REFRESH_MS);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	}, [gitService, worktreePath]);

	return details;
}
