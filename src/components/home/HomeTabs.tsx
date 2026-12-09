import React, { useRef } from 'react';

import { Box, type DOMElement, Text } from 'ink';

import { useOnRelease } from '@ink-tools/ink-mouse';

import type { HomeView } from '../../navigation/types.js';
import { KEYBAR_ROWS } from '../ui/KeyBar.js';

export const HOME_TABS_ROWS = 1;

export function homeBodyHeight(rows: number): number {
	return rows - HOME_TABS_ROWS - KEYBAR_ROWS;
}

function Tab({
	label,
	count,
	active,
	onPress,
}: {
	label: string;
	count: number;
	active: boolean;
	onPress: () => void;
}) {
	const ref = useRef<DOMElement>(null);
	useOnRelease(ref, (event) => {
		if (event.button === 'left' && !active) {
			onPress();
		}
	});
	return (
		<Box ref={ref} flexShrink={0}>
			<Text inverse={active} bold={active} color={active ? 'cyan' : 'gray'}>
				{' '}
				{label} <Text dimColor={!active}>{count}</Text>{' '}
			</Text>
		</Box>
	);
}

export function HomeTabs({
	view,
	groveCount,
	sessionCount,
	onChange,
	groveLabel = 'Groves',
}: {
	view: HomeView;
	groveCount: number;
	/** Omitted in focus mode: Herdr lists the agents, so there is no Sessions tab. */
	sessionCount?: number;
	onChange: (view: HomeView) => void;
	groveLabel?: string;
}) {
	return (
		<Box height={HOME_TABS_ROWS} paddingX={1} gap={2} flexShrink={0}>
			<Tab
				label={groveLabel}
				count={groveCount}
				active={view === 'groves'}
				onPress={() => onChange('groves')}
			/>
			{sessionCount !== undefined && (
				<>
					<Tab
						label="Sessions"
						count={sessionCount}
						active={view === 'sessions'}
						onPress={() => onChange('sessions')}
					/>
					<Text dimColor>tab to switch</Text>
				</>
			)}
		</Box>
	);
}
