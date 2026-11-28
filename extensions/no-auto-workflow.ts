import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { blockReasonForWorkflowCall } from "../policy/no-auto-workflow.ts";
import { whenPiGuardsOn } from "./lib/pi-gate.ts";

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", whenPiGuardsOn(async (event, ctx) => {
		const reason = blockReasonForWorkflowCall(event.toolName, ctx.sessionManager.getBranch());
		if (reason) return { block: true, reason };
	}));
}
