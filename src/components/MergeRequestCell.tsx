import React, { useRef } from 'react';

import { Box, type DOMElement, Text } from 'ink';

import { useOnRelease } from '@ink-tools/ink-mouse';

import type { MergeRequestStatus, MergeRequestStatusKind } from '../plugins/gitlab/index.js';
import { openUrl } from '../utils/links.js';
import { pluralize } from '../utils/plural.js';
import { Hyperlink } from './ui/Hyperlink.js';

/**
 * Per-entity merge request cell state.
 */
export type MrCellState =
	| { state: 'loading' }
	| { state: 'none' }
	| { state: 'error' }
	| { state: 'loaded'; info: MergeRequestStatus };

/** Human-readable label for each derived MR status. */
const MR_STATUS_LABEL: Record<MergeRequestStatusKind, string> = {
	open: 'open',
	draft: 'draft',
	in_review: 'in review',
	changes_requested: 'changes requested',
	merged: 'merged',
	closed: 'closed',
};

/** Color for each derived MR status. */
const MR_STATUS_COLOR: Record<MergeRequestStatusKind, string> = {
	open: 'green',
	draft: 'gray',
	in_review: 'white',
	changes_requested: 'red',
	merged: 'blue',
	closed: 'gray',
};

/** Statuses for which an approval count is meaningful (i.e. the MR is still open). */
const MR_OPEN_STATUSES: ReadonlySet<MergeRequestStatusKind> = new Set([
	'open',
	'draft',
	'in_review',
	'changes_requested',
]);

/**
 * Renders the merge request indicator (e.g. `MR !123 [in review] 2/3`).
 *
 * The MR id is clickable: it is rendered as an OSC 8 hyperlink and also opens
 * in-app on click.
 *
 * Renders nothing until a status is known.
 */
export function MergeRequestCell({
	mr,
	marginLeft = 0,
}: {
	mr?: MrCellState;
	marginLeft?: number;
}) {
	const ref = useRef<DOMElement>(null);
	const url = mr && mr.state === 'loaded' ? mr.info.webUrl : undefined;

	useOnRelease(ref, (event) => {
		if (event.button === 'left' && url) {
			openUrl(url);
		}
	});

	if (!mr) {
		return null;
	}

	if (mr.state === 'loading') {
		return (
			<Box ref={ref} marginLeft={marginLeft}>
				<Text dimColor>MR …</Text>
			</Box>
		);
	}

	if (mr.state === 'none') {
		return (
			<Box ref={ref} marginLeft={marginLeft}>
				<Text dimColor>no MR</Text>
			</Box>
		);
	}

	if (mr.state === 'error') {
		return (
			<Box ref={ref} marginLeft={marginLeft}>
				<Text dimColor>MR ?</Text>
			</Box>
		);
	}

	const { info } = mr;
	const showApprovals = MR_OPEN_STATUSES.has(info.status);
	const approvalsSatisfied = info.approvalsGiven >= info.approvalsRequired;

	return (
		<Box ref={ref} marginLeft={marginLeft}>
			<Text dimColor>MR </Text>
			<Hyperlink url={info.webUrl}>
				<Text color="cyan" underline>
					!{info.iid}
				</Text>
			</Hyperlink>
			<Text color={MR_STATUS_COLOR[info.status]}> [{MR_STATUS_LABEL[info.status]}]</Text>
			{showApprovals && info.approvalsRequired > 0 && (
				<Text color={approvalsSatisfied ? 'green' : undefined} dimColor={!approvalsSatisfied}>
					{' '}
					{info.approvalsGiven}/{info.approvalsRequired}
				</Text>
			)}
			{showApprovals && info.approvalsRequired === 0 && info.approvalsGiven > 0 && (
				<Text color="green"> {info.approvalsGiven}✓</Text>
			)}
		</Box>
	);
}

type KnownMergeStatus =
	| 'mergeable'
	| 'ci_must_pass'
	| 'ci_still_running'
	| 'discussions_not_resolved'
	| 'not_approved'
	| 'need_rebase'
	| 'conflict'
	| 'blocked_status'
	| 'checking'
	| 'unchecked';

const MERGE_STATUS_TEXT: Record<KnownMergeStatus, { label: string; color: string }> = {
	mergeable: { label: 'ready to merge', color: 'green' },
	ci_must_pass: { label: 'pipeline must pass', color: 'yellow' },
	ci_still_running: { label: 'pipeline running', color: 'yellow' },
	discussions_not_resolved: { label: 'unresolved threads', color: 'yellow' },
	not_approved: { label: 'needs approval', color: 'gray' },
	need_rebase: { label: 'needs rebase', color: 'yellow' },
	conflict: { label: 'conflicts', color: 'red' },
	blocked_status: { label: 'blocked', color: 'red' },
	checking: { label: 'checking', color: 'gray' },
	unchecked: { label: 'checking', color: 'gray' },
};

function mergeStatusText(
	mergeStatus: string | undefined,
	hasConflicts: boolean | undefined
): { label: string; color: string } | null {
	if (hasConflicts) {
		return MERGE_STATUS_TEXT.conflict;
	}
	if (!mergeStatus || mergeStatus === 'draft_status') {
		return null;
	}
	if (Object.hasOwn(MERGE_STATUS_TEXT, mergeStatus)) {
		return MERGE_STATUS_TEXT[mergeStatus as KnownMergeStatus];
	}
	return { label: mergeStatus.replace(/_/g, ' '), color: 'gray' };
}

/**
 * Renders why an open merge request can or can't merge (e.g. `pipeline running · 4 comments`).
 * Renders nothing for closed/merged MRs or when GitLab reports nothing useful.
 */
export function MergeabilityCell({ mr }: { mr?: MrCellState }) {
	if (mr?.state !== 'loaded' || !MR_OPEN_STATUSES.has(mr.info.status)) {
		return null;
	}
	const { mergeStatus, hasConflicts, notesCount } = mr.info;
	const status = mergeStatusText(mergeStatus, hasConflicts);
	if (!status && !notesCount) {
		return null;
	}
	return (
		<Text wrap="truncate-end">
			{status && <Text color={status.color}>{status.label}</Text>}
			{status && notesCount ? <Text dimColor> · </Text> : null}
			{notesCount ? <Text dimColor>{pluralize(notesCount, 'comment')}</Text> : null}
		</Text>
	);
}
