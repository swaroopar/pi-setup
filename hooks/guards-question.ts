import { readFileSync } from "node:fs";
import { guardsQuestionBefore } from "../policy/guards-switch.ts";
import { guardsSwitchesInTranscript, type HookInput } from "./lib/claude-io.ts";

const INTERACTIVE_ENTRYPOINT = "cli";

function questionFor(hookInput: HookInput): string | undefined {
	const prompt = { text: hookInput.prompt ?? "", isInteractive: process.env.CLAUDE_CODE_ENTRYPOINT === INTERACTIVE_ENTRYPOINT };
	return guardsQuestionBefore(prompt, guardsSwitchesInTranscript(hookInput.transcript_path));
}

try {
	const question = questionFor(JSON.parse(readFileSync(0, "utf8")));
	if (question) console.log(JSON.stringify({ decision: "block", reason: question }));
} catch (error) {
	console.error(`guards-question hook failed, so this message was let through: ${error instanceof Error ? error.message : error}`);
}
