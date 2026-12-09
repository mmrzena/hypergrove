import React from 'react';

import { Box, Text } from 'ink';

export const PANE_BORDER_ROWS = 2;

const MIN_SPLIT_COLUMNS = 80;
const MIN_MILLER_COLUMNS = 110;

function clampWidth(columns: number, ratio: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, Math.floor(columns * ratio)));
}

export function splitListWidth(columns: number): number | undefined {
	if (columns < MIN_SPLIT_COLUMNS) {
		return undefined;
	}
	return clampWidth(columns, 0.38, 32, 56);
}

export interface HomeLayout {
	kind: 'miller' | 'split' | 'single';
	list?: number;
	worktrees: number;
}

export function homeLayout(columns: number): HomeLayout {
	if (columns >= MIN_MILLER_COLUMNS) {
		return {
			kind: 'miller',
			list: clampWidth(columns, 0.26, 28, 44),
			worktrees: clampWidth(columns, 0.22, 26, 40),
		};
	}
	const list = splitListWidth(columns);
	if (list === undefined) {
		return { kind: 'single', worktrees: clampWidth(columns, 0.4, 20, 32) };
	}
	return { kind: 'split', list, worktrees: list };
}

type PaneProps = {
	title?: React.ReactNode;
	subtitle?: string;
	focused?: boolean;
	width?: number;
	height?: number;
	flexGrow?: number;
	children: React.ReactNode;
};

export function Pane({
	title,
	subtitle,
	focused = false,
	width,
	height,
	flexGrow,
	children,
}: PaneProps) {
	const color = focused ? 'cyan' : 'gray';
	return (
		<Box
			borderStyle="round"
			borderColor={color}
			flexDirection="column"
			width={width}
			height={height}
			flexGrow={flexGrow}
			flexShrink={width === undefined ? 1 : 0}
			paddingX={1}
		>
			{title && (
				<Box marginTop={-1} flexShrink={0}>
					<Text color={color} bold={focused} wrap="truncate-end">
						{' '}
						{title}
						{subtitle && <Text dimColor> {subtitle}</Text>}{' '}
					</Text>
				</Box>
			)}
			<Box flexDirection="column" flexGrow={1} overflow="hidden">
				{children}
			</Box>
		</Box>
	);
}

export function PaneSection({ label, first = false }: { label: string; first?: boolean }) {
	return (
		<Box marginTop={first ? 0 : 1} flexShrink={0}>
			<Text dimColor bold>
				{label}
			</Text>
		</Box>
	);
}
