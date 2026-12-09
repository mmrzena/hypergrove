import { useEffect, useState } from 'react';

import { useStdout } from 'ink';

// Status bar + one spare row. Once Ink's output is as tall as the terminal it
// clears and redraws the whole screen on every render, which flickers, so
// screens must stay at least one row short of the terminal height.
export const APP_CHROME_ROWS = 2;

export interface TerminalSize {
	columns: number;
	rows: number;
}

export function useTerminalSize(): TerminalSize {
	const { stdout } = useStdout();
	const [size, setSize] = useState<TerminalSize>(() => ({
		columns: stdout?.columns || 80,
		rows: stdout?.rows || 24,
	}));

	useEffect(() => {
		if (!stdout) {
			return;
		}
		const onResize = () => {
			const columns = stdout.columns || 80;
			const rows = stdout.rows || 24;
			setSize((prev) => (prev.columns === columns && prev.rows === rows ? prev : { columns, rows }));
		};
		stdout.on('resize', onResize);
		return () => {
			stdout.off('resize', onResize);
		};
	}, [stdout]);

	return size;
}

export function useScreenSize(): TerminalSize {
	const { columns, rows } = useTerminalSize();
	return { columns, rows: Math.max(8, rows - APP_CHROME_ROWS) };
}
