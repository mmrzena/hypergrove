import React, { useEffect, useRef, useState } from 'react';

import { Text, useInput } from 'ink';

import { useTextInputActivity } from './TextInputActivityContext.js';

export type Props = {
	/** Value to display in the text input. */
	readonly value: string;
	/** Called when the value updates. */
	readonly onChange: (value: string) => void;
	/** Called when Enter is pressed, with the current value. */
	readonly onSubmit?: (value: string) => void;
	/** Text to display while the value is empty. */
	readonly placeholder?: string;
	/**
	 * Whether this input receives keyboard input. Useful when several inputs are
	 * mounted at once and input must be routed to one of them.
	 */
	readonly focus?: boolean;
	/** Replace every character with this one (password inputs). */
	readonly mask?: string;
	/** Whether to show the cursor and allow arrow-key navigation. */
	readonly showCursor?: boolean;
};

/**
 * Text input for Grove, replacing ink-text-input.
 *
 * Why not ink-text-input: a paste arrives as several stdin chunks, and the
 * terminal delivers each in its own 'readable' event (Ghostty splits at 64
 * bytes) without React re-rendering in between. ink-text-input derives the next
 * value from its `value` prop and its `cursorOffset` state, so every chunk of a
 * burst reads the same pre-paste value and the last chunk wins — pasting a
 * 69-character name left only "ocker". Here the value and cursor are mirrored in
 * refs updated synchronously inside the key handler, so each chunk builds on the
 * previous one's result. `onSubmit` reads the same ref, so an Enter arriving in
 * the same burst submits the pasted value rather than the stale one.
 *
 * It also reports to the app while focused, so the app can pause mouse capture
 * and the right-click→Esc gesture, which would otherwise corrupt the text.
 */
export default function GroveTextInput({
	value,
	onChange,
	onSubmit,
	placeholder = '',
	focus = true,
	mask,
	showCursor = true,
}: Props) {
	const { register, unregister } = useTextInputActivity();
	const [cursorOffset, setCursorOffset] = useState(value.length);

	// Props and state are authoritative on render (a render only happens once
	// React has flushed); between renders these refs carry the truth.
	const cursor = Math.min(cursorOffset, value.length);
	const valueRef = useRef(value);
	const cursorRef = useRef(cursor);
	valueRef.current = value;
	cursorRef.current = cursor;

	useEffect(() => {
		if (!focus) {
			return;
		}
		register();
		return () => unregister();
	}, [focus, register, unregister]);

	useInput(
		(input, key) => {
			if (key.upArrow || key.downArrow || key.tab || (key.ctrl && input === 'c')) {
				return;
			}

			const current = valueRef.current;
			const offset = cursorRef.current;

			if (key.return) {
				onSubmit?.(current);
				return;
			}

			let nextValue = current;
			let nextOffset = offset;

			if (key.leftArrow) {
				if (showCursor) {
					nextOffset = Math.max(0, offset - 1);
				}
			} else if (key.rightArrow) {
				if (showCursor) {
					nextOffset = Math.min(current.length, offset + 1);
				}
			} else if (key.backspace || key.delete) {
				if (offset > 0) {
					nextValue = current.slice(0, offset - 1) + current.slice(offset);
					nextOffset = offset - 1;
				}
			} else {
				nextValue = current.slice(0, offset) + input + current.slice(offset);
				nextOffset = offset + input.length;
			}

			valueRef.current = nextValue;
			cursorRef.current = nextOffset;
			setCursorOffset(nextOffset);
			if (nextValue !== current) {
				onChange(nextValue);
			}
		},
		{ isActive: focus }
	);

	const displayValue = mask ? mask.repeat(value.length) : value;
	const withCursor = focus && showCursor;

	if (displayValue.length === 0 && placeholder.length > 0) {
		return withCursor ? (
			<Text>
				<Text inverse>{placeholder.slice(0, 1)}</Text>
				<Text dimColor>{placeholder.slice(1)}</Text>
			</Text>
		) : (
			<Text dimColor>{placeholder}</Text>
		);
	}

	if (!withCursor) {
		return <Text>{displayValue}</Text>;
	}

	// The cursor is a fake inverse block; dealing with the real cursor and ansi
	// escapes across a re-rendered frame is not worth it.
	return (
		<Text>
			{displayValue.slice(0, cursor)}
			<Text inverse>{displayValue.slice(cursor, cursor + 1) || ' '}</Text>
			{displayValue.slice(cursor + 1)}
		</Text>
	);
}
