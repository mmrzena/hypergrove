import React, { useState } from 'react';

import { Box, type Key, Text, useApp } from 'ink';

import { useNavigation } from '../../navigation/useNavigation.js';
import { cycleIndex } from '../ui/SelectableRows.js';

export type MenuOption = {
	label: string;
	action: () => void;
};

type MenuModalProps = {
	title: string;
	options: MenuOption[];
	selectedIndex: number;
	helpText?: string;
};

export function MenuModal({ title, options, selectedIndex, helpText }: MenuModalProps) {
	return (
		<Box flexDirection="column">
			<Box marginBottom={1}>
				<Text bold>{title}</Text>
			</Box>

			{options.map((option, index) => (
				<Box key={index}>
					<Text color={selectedIndex === index ? 'cyan' : undefined}>
						{selectedIndex === index ? '❯ ' : '  '}
						{option.label}
					</Text>
				</Box>
			))}

			{helpText && (
				<Box marginTop={1}>
					<Text dimColor>{helpText}</Text>
				</Box>
			)}
		</Box>
	);
}

export interface AppMenu {
	isOpen: boolean;
	open: () => void;
	handleInput: (input: string, key: Key) => boolean;
	modal: React.ReactNode;
}

export function useAppMenu(): AppMenu {
	const { navigate } = useNavigation();
	const { exit } = useApp();
	const [isOpen, setIsOpen] = useState(false);
	const [selectedIndex, setSelectedIndex] = useState(0);
	const options: MenuOption[] = [
		{ label: 'Background Tasks', action: () => navigate('activity', {}) },
		{ label: 'Settings', action: () => navigate('settings', {}) },
		{ label: 'Quit', action: () => exit() },
	];

	const open = () => {
		setIsOpen(true);
		setSelectedIndex(0);
	};

	const handleInput = (input: string, key: Key): boolean => {
		if (!isOpen) {
			return false;
		}
		if (key.upArrow) {
			setSelectedIndex((prev) => cycleIndex(prev, -1, options.length));
		} else if (key.downArrow) {
			setSelectedIndex((prev) => cycleIndex(prev, 1, options.length));
		} else if (key.return) {
			options[selectedIndex].action();
			setIsOpen(false);
		} else if (key.escape || input === 'm') {
			setIsOpen(false);
		}
		return true;
	};

	const modal = isOpen ? (
		<Box flexDirection="column" paddingX={1} paddingTop={1}>
			<MenuModal
				title="Menu"
				options={options}
				selectedIndex={selectedIndex}
				helpText="Press ESC or 'm' to close"
			/>
		</Box>
	) : null;

	return { isOpen, open, handleInput, modal };
}
