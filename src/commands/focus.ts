import path from 'path';

import { getContainer } from '../di/index.js';
import { GrovesServiceToken } from '../services/tokens.js';
import { findGroveByIdOrName, findGroveForPath } from './worktreeLookup.js';

export type FocusGroveResult = { groveId: string } | { error: string } | null;

export function resolveFocusGrove(groveArg: string | undefined, cwd: string): FocusGroveResult {
	const grovesService = getContainer().resolve(GrovesServiceToken);
	if (groveArg) {
		const resolved = findGroveByIdOrName(grovesService, groveArg);
		return 'error' in resolved ? resolved : { groveId: resolved.groveRef.id };
	}
	const grove = findGroveForPath(path.resolve(cwd), grovesService.getAllGroves());
	return grove ? { groveId: grove.id } : null;
}
