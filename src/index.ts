#!/usr/bin/env node
// React's development build (picked when NODE_ENV is unset) records a performance.measure()
// for every render and Node keeps them all, so the heap grows until Grove crashes. React picks
// its build once, on load, so NODE_ENV is set only while it loads and then removed again:
// otherwise every child process (InitActions' `npm install`, terminals, Claude) would inherit it.
// This can't be a side-effect import at the top of main.tsx: Prettier's import sorting would
// move it below `react`.
const nodeEnv = process.env.NODE_ENV;
if (!nodeEnv) {
	process.env.NODE_ENV = 'production';
	await Promise.all([import('react'), import('react/jsx-runtime'), import('ink')]);
	if (nodeEnv === undefined) {
		delete process.env.NODE_ENV;
	} else {
		process.env.NODE_ENV = nodeEnv;
	}
}

await import('./main.js');

export {};
