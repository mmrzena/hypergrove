import React from 'react';

import { Transform } from 'ink';

import { hyperlink } from '../../utils/links.js';

// Ink measures OSC 8 escapes as visible text, so it wraps/truncates mid-sequence and leaves
// an unterminated escape that swallows later output. Transform runs after layout instead.
export function Hyperlink({ url, children }: { url: string; children: React.ReactNode }) {
	return <Transform transform={(line) => hyperlink(line, url)}>{children}</Transform>;
}
