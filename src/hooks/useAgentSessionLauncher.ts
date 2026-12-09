import { useCallback } from 'react';

import { useService } from '../di/index.js';
import { resolveTerminalId } from '../services/index.js';
import { SessionLauncherServiceToken, SettingsServiceToken } from '../services/tokens.js';
import type { ClaudeSessionResult } from '../services/types.js';
import { type ClaudeAgentInfo, shortSessionId } from '../utils/claudeAgents.js';

export interface AgentSessionLocation {
	workingDir: string;
	repositoryPath?: string;
	projectPath?: string;
	groveName?: string;
	worktreeName?: string;
}

export function agentSessionOpenLabel(session: ClaudeAgentInfo): string {
	return session.kind === 'background' ? 'Attach' : 'Resume';
}

export function agentSessionOpenVerb(session: ClaudeAgentInfo): string {
	return session.kind === 'background' ? 'Attaching to' : 'Resuming';
}

export function useAgentSessionLauncher(): (
	session: ClaudeAgentInfo,
	location: AgentSessionLocation
) => Promise<ClaudeSessionResult> {
	const sessionLauncherService = useService(SessionLauncherServiceToken);
	const settingsService = useService(SettingsServiceToken);

	return useCallback(
		async (session, location) => {
			const sessionId = session.sessionId ?? '';
			if (session.kind === 'background') {
				return sessionLauncherService.attachSession(
					shortSessionId(sessionId),
					location.workingDir,
					location.repositoryPath ?? location.workingDir,
					location.projectPath,
					undefined,
					location.groveName,
					location.worktreeName
				);
			}
			const terminal = await resolveTerminalId(settingsService.readSettings());
			if (!terminal) {
				return {
					success: false,
					message: 'No supported terminal found. Configure one in Settings → Terminal.',
				};
			}
			return sessionLauncherService.resumeSession(
				sessionId,
				location.workingDir,
				terminal,
				location.groveName,
				location.worktreeName
			);
		},
		[sessionLauncherService, settingsService]
	);
}
