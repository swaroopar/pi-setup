type SessionEntry = { type?: string; customType?: string; message?: { role?: string } };

const WORKFLOW_TOOL = "workflow";
const WORKFLOW_RUN_CUSTOM_TYPE = "workflow-run";

const UNREQUESTED_WORKFLOW_REASON =
	"The user did not start a workflow with /workflows run. Do this work in the main session. Do not call the workflow tool.";

function startsTurn(entry: SessionEntry): boolean {
	return (entry.type === "message" && entry.message?.role === "user") || entry.type === "custom_message";
}

function lastTurnStart(branch: SessionEntry[]): SessionEntry | undefined {
	return [...branch].reverse().find(startsTurn);
}

export function blockReasonForWorkflowCall(toolName: string, branch: SessionEntry[]): string | undefined {
	if (toolName !== WORKFLOW_TOOL) return undefined;
	const turnStart = lastTurnStart(branch);
	return turnStart?.customType === WORKFLOW_RUN_CUSTOM_TYPE ? undefined : UNREQUESTED_WORKFLOW_REASON;
}
