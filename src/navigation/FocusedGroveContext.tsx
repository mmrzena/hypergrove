import React, { createContext, useContext, useMemo, useState } from 'react';

interface FocusedGrove {
	groveId: string | null;
	/** A path inside the worktree to select on start (the Herdr space's own worktree) */
	worktreePath: string | null;
	leave: () => void;
}

const FocusedGroveContext = createContext<FocusedGrove>({
	groveId: null,
	worktreePath: null,
	leave: () => {},
});

export function FocusedGroveProvider({
	groveId: initialGroveId,
	worktreePath,
	children,
}: {
	groveId?: string;
	worktreePath?: string;
	children: React.ReactNode;
}) {
	const [groveId, setGroveId] = useState(initialGroveId ?? null);
	const value = useMemo(
		() => ({ groveId, worktreePath: worktreePath ?? null, leave: () => setGroveId(null) }),
		[groveId, worktreePath]
	);
	return <FocusedGroveContext.Provider value={value}>{children}</FocusedGroveContext.Provider>;
}

export function useFocusedGrove(): FocusedGrove {
	return useContext(FocusedGroveContext);
}
