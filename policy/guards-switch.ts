export type GuardedTool = "claude" | "pi";

const TOOL_DISPLAY_NAMES: Record<GuardedTool, string> = { claude: "Claude Code", pi: "pi" };

export type GuardsSwitch = "on" | "off";

const GUARDS_COMMAND = "guards";

export function parseGuardsSwitch(argument: string): GuardsSwitch | undefined {
	const choice = argument.trim().toLowerCase();
	return choice === "on" || choice === "off" ? choice : undefined;
}

export function guardsOn(switchesInSession: GuardsSwitch[]): boolean {
	return switchesInSession.at(-1) !== "off";
}

export function guardsSwitchesFromCommands(commands: { name: string; args: string }[]): GuardsSwitch[] {
	return commands.flatMap((command) => {
		const guardsSwitch = command.name === GUARDS_COMMAND ? parseGuardsSwitch(command.args) : undefined;
		return guardsSwitch ? [guardsSwitch] : [];
	});
}

export function guardsCommandMessage(tool: GuardedTool, argument: string): string {
	const name = TOOL_DISPLAY_NAMES[tool];
	const guardsSwitch = parseGuardsSwitch(argument);
	if (guardsSwitch === "off") {
		return `Guards are OFF in this ${name} session until /guards on. Other sessions are not affected.`;
	}
	if (guardsSwitch === "on") return `Guards are ON in this ${name} session.`;
	const unknown = argument.trim() ? `Unknown argument "${argument.trim()}". ` : "";
	return `${unknown}Use /guards off or /guards on. It only affects this ${name} session; new sessions start with the guards on.`;
}

export const GUARDS_QUESTION =
	"Guards on or off for this session? Type /guards on or /guards off, then send your message again.";

export type SubmittedPrompt = { text: string; isInteractive: boolean };

export function guardsQuestionBefore(prompt: SubmittedPrompt, switchesInSession: GuardsSwitch[]): string | undefined {
	const answered = switchesInSession.length > 0;
	const isGuardsCommand = new RegExp(`^/${GUARDS_COMMAND}(\\s|$)`).test(prompt.text.trimStart());
	return !prompt.isInteractive || answered || isGuardsCommand ? undefined : GUARDS_QUESTION;
}
