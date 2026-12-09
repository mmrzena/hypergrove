import React, { useState } from 'react';

import { render } from 'ink';

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';

import GroveTextInput from '../GroveTextInput.js';

const LEFT_ARROW = '\u001B[D';
const BACKSPACE = '\u007F';
const ENTER = '\r';

function createGhosttyLikeStdin() {
	const queue: string[] = [];
	const stdin = new EventEmitter() as unknown as NodeJS.ReadStream;
	stdin.isTTY = true;
	stdin.setEncoding = (() => stdin) as NodeJS.ReadStream['setEncoding'];
	stdin.setRawMode = (() => stdin) as NodeJS.ReadStream['setRawMode'];
	stdin.ref = (() => stdin) as NodeJS.ReadStream['ref'];
	stdin.unref = (() => stdin) as NodeJS.ReadStream['unref'];
	stdin.read = (() => (queue.length > 0 ? queue.shift() : null)) as NodeJS.ReadStream['read'];
	return {
		stdin,
		sendOneReadableEventPerChunkInOneTick(...chunks: string[]) {
			for (const chunk of chunks) {
				queue.push(chunk);
				stdin.emit('readable');
			}
		},
	};
}

const unmounts: Array<() => void> = [];

function mount() {
	const { stdin, sendOneReadableEventPerChunkInOneTick: send } = createGhosttyLikeStdin();
	const stdout = new PassThrough() as unknown as NodeJS.WriteStream;
	stdout.columns = 120;
	stdout.rows = 40;

	const seen = { value: '', submitted: undefined as string | undefined };
	function Harness() {
		const [value, setValue] = useState('');
		seen.value = value;
		return (
			<GroveTextInput
				value={value}
				onChange={setValue}
				onSubmit={(submitted) => {
					seen.submitted = submitted;
				}}
			/>
		);
	}

	const instance = render(<Harness />, { stdin, stdout, patchConsole: false });
	unmounts.push(() => instance.unmount());
	return { send, seen };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => {
	for (const unmount of unmounts.splice(0)) {
		unmount();
	}
});

describe('GroveTextInput', () => {
	it('keeps every chunk of a paste that arrives as several readable events in one tick', async () => {
		const paste = '2. Fix the Debian 12 image on the 6.12 kernel, and build it in Docker';
		const { send, seen } = mount();
		await flush();

		send(paste.slice(0, 64), paste.slice(64));
		await flush();

		expect(seen.value).toBe(paste);
	});

	it('submits the pasted value when Enter arrives in the same burst', async () => {
		const { send, seen } = mount();
		await flush();

		send('hello ', 'world', ENTER);
		await flush();

		expect(seen.value).toBe('hello world');
		expect(seen.submitted).toBe('hello world');
	});

	it('inserts at the cursor and backspaces', async () => {
		const { send, seen } = mount();
		await flush();

		send('abc');
		await flush();
		send(LEFT_ARROW);
		await flush();
		send('X');
		await flush();

		expect(seen.value).toBe('abXc');

		send(BACKSPACE);
		await flush();

		expect(seen.value).toBe('abc');
	});
});
