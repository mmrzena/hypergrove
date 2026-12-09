import React, { useRef } from 'react';

import { Box, type DOMElement, Text } from 'ink';

import {
	type InkMouseEvent,
	getBoundingClientRect,
	useOnPress,
	useOnRelease,
} from '@ink-tools/ink-mouse';

type SelectableRowsProps = {
	count: number;
	onSelect?: (index: number) => void;
	onActivate?: (index: number) => void;
	offset?: number;
	children: React.ReactNode;
};

// One handler on the container maps the pointer's Y offset to a row. Per-row
// handlers misfire on one-line rows: ink-mouse hit-test bounds are inclusive on
// every edge, so adjacent rows share a line and one click hits two rows.
export function SelectableRows({
	count,
	onSelect,
	onActivate,
	offset = 0,
	children,
}: SelectableRowsProps) {
	const ref = useRef<DOMElement>(null);

	const rowFromEvent = (event: InkMouseEvent): number | null => {
		if (event.button !== 'left') {
			return null;
		}
		const rect = getBoundingClientRect(ref.current);
		if (!rect) {
			return null;
		}
		const row = event.y - rect.top;
		return row >= 0 && row < count ? row + offset : null;
	};

	useOnPress(ref, (event) => {
		const row = rowFromEvent(event);
		if (row !== null) {
			onSelect?.(row);
		}
	});
	useOnRelease(ref, (event) => {
		const row = rowFromEvent(event);
		if (row !== null) {
			onActivate?.(row);
		}
	});

	return (
		<Box ref={ref} flexDirection="column" flexShrink={0}>
			{children}
		</Box>
	);
}

export function RowCursor({ selected, focused = true }: { selected: boolean; focused?: boolean }) {
	return (
		<Box width={2} flexShrink={0}>
			<Text color={focused ? 'cyan' : 'gray'}>{selected ? '❯' : ' '}</Text>
		</Box>
	);
}

export function MenuList({
	labels,
	selectedIndex,
	focused = true,
	onSelect,
	onActivate,
}: {
	labels: string[];
	selectedIndex: number;
	focused?: boolean;
	onSelect?: (index: number) => void;
	onActivate?: (index: number) => void;
}) {
	return (
		<SelectableRows count={labels.length} onSelect={onSelect} onActivate={onActivate}>
			{labels.map((label, index) => {
				const selected = focused && selectedIndex === index;
				return (
					<Box key={label} height={1}>
						<RowCursor selected={selected} />
						<Text color={selected ? 'cyan' : undefined} wrap="truncate-end">
							{label}
						</Text>
					</Box>
				);
			})}
		</SelectableRows>
	);
}

export function cycleIndex(index: number, delta: number, length: number): number {
	if (length <= 0) {
		return 0;
	}
	return (((index + delta) % length) + length) % length;
}

export function scrollWindow(
	total: number,
	selected: number,
	height: number
): { start: number; end: number } {
	if (height <= 0) {
		return { start: 0, end: 0 };
	}
	if (total <= height) {
		return { start: 0, end: total };
	}
	const start = Math.max(0, Math.min(selected - Math.floor(height / 2), total - height));
	return { start, end: start + height };
}
