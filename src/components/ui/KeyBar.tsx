import React from 'react';

import { Box, Text } from 'ink';

export const KEYBAR_ROWS = 1;

export interface KeyHint {
	keys: string;
	label: string;
}

export type KeyHintItem = KeyHint | false | '' | null | undefined;

export function KeyBar({ hints }: { hints: KeyHintItem[] }) {
	const visible = hints.filter((hint): hint is KeyHint => Boolean(hint));
	// Ink keeps a Text's measured width when its nested children change, so a
	// longer hint line would be truncated to the old width. Remount on change.
	const signature = visible.map((hint) => hint.keys + hint.label).join('|');
	return (
		<Box flexShrink={0} paddingX={1} height={KEYBAR_ROWS} width="100%" overflow="hidden">
			<Text key={signature} wrap="truncate-end">
				{visible.map((hint, i) => (
					<Text key={hint.keys + hint.label}>
						{i > 0 && '   '}
						<Text bold color="cyan">
							{hint.keys}
						</Text>
						<Text dimColor> {hint.label}</Text>
					</Text>
				))}
			</Text>
		</Box>
	);
}
