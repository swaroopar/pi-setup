import { shellEffects } from "./shell.ts";
import type { Workspace } from "./workspace.ts";

const REQUIRED_SKILLS = [
	"codebase-design",
	"grill-me",
	"improve-codebase-architecture",
	"naming-analyzer",
	"code-review",
];
const REVIEW_SKILL = "code-review";
const GRILL_SKILL = "grill-me";
const SKILLS_THAT_ASK_THE_USER = new Set([GRILL_SKILL, "grilling", "codebase-design", "improve-codebase-architecture"]);

export type EditedPaths = string[] | "unknown";

export type SessionEvent =
	| { at: number; kind: "prompt" }
	| { at: number; kind: "edit"; paths: EditedPaths }
	| { at: number; kind: "skill"; name: string };

export type ToolAction =
	| { kind: "shell"; command: string; cwd: string }
	| { kind: "file-edit"; paths: EditedPaths }
	| { kind: "other" };

export type SessionInputs = {
	events: () => SessionEvent[];
	workspace: Workspace;
	requireGrill: boolean;
};

const HOW_TO_LOAD_SKILL =
	"Load each skill yourself: Claude Code -> call the Skill tool; pi -> use the read tool on the skill's SKILL.md (bash cat does not count). " +
	"Doing the steps without loading the skill doesn't count, and skills loaded before this branch started don't count. " +
	"Only if loading fails, ask the user to run /<skill> (pi: /skill:<skill>).";

export const GRILL_FIRST_MESSAGE =
	"No changes before grilling. Run the grill-me skill first and wait for the user's answers " +
	`before changing any file in this repository. ${HOW_TO_LOAD_SKILL}`;

const WORKFLOW_NAME_RE = /\bmeta\s*(?::\s*\w+\s*)?=\s*(?=\{)[\s\S]*?[{,]\s*name\s*:\s*(['"`])((?:(?!\1)[^\n])+)\1/;
const normalizedLabel = (label: string) => label.trim().toLowerCase().replace(/[\s_-]+/g, "-");

export function delegatedSkill(input: { script?: unknown; description?: unknown }): string | undefined {
	const workflowName = typeof input?.script === "string" ? input.script.match(WORKFLOW_NAME_RE)?.[2] : undefined;
	const label = workflowName ?? (typeof input?.description === "string" ? input.description : "");
	const normalized = normalizedLabel(label);
	return REQUIRED_SKILLS.find((skill) => normalized === skill || normalized.startsWith(`${skill}-`));
}

function mayTouchWorkspace(paths: EditedPaths, workspace: Workspace): boolean {
	return paths === "unknown" || paths.some((path) => workspace.contains(path));
}

function relevantEventsSince(events: SessionEvent[], since: number, workspace: Workspace): SessionEvent[] {
	return events.filter((event) => event.at > since && (event.kind !== "edit" || mayTouchWorkspace(event.paths, workspace)));
}

function requiredSkills(requireGrill: boolean): string[] {
	return requireGrill ? REQUIRED_SKILLS : REQUIRED_SKILLS.filter((skill) => skill !== GRILL_SKILL);
}

function missingSkills(events: SessionEvent[], required: string[], newestChange = 0): string[] {
	const lastEdit = Math.max(newestChange, ...events.filter((e) => e.kind === "edit").map((e) => e.at));
	if (!lastEdit) return [];
	const skillRuns = events.filter((e) => e.kind === "skill");
	const ran = new Set(skillRuns.map((e) => e.name));
	const missing = required.filter((skill) => !ran.has(skill));
	const reviewedAfterEdit = skillRuns.some((e) => e.name === REVIEW_SKILL && e.at >= lastEdit);
	if (ran.has(REVIEW_SKILL) && !reviewedAfterEdit) {
		missing.push(`${REVIEW_SKILL} (again: files changed after the last review — load the ${REVIEW_SKILL} skill again, then review; an inline re-review doesn't count)`);
	}
	return missing;
}

function grillAnswered(events: SessionEvent[]): boolean {
	const firstGrill = events.findIndex((e) => e.kind === "skill" && e.name === GRILL_SKILL);
	return firstGrill >= 0 && events.slice(firstGrill + 1).some((e) => e.kind === "prompt");
}

function askingSkillRanThisTurn(events: SessionEvent[]): boolean {
	const lastPrompt = events.map((e) => e.kind).lastIndexOf("prompt");
	return events.slice(lastPrompt + 1).some((e) => e.kind === "skill" && SKILLS_THAT_ASK_THE_USER.has(e.name));
}

function missingSkillsMessage(missing: string[], required: string[]): string {
	return (
		`Changes are not done. Run these skills first, in this order: ${missing.join(", ")}. ` +
		`Required order: ${required.join(" -> ")}. ` +
		HOW_TO_LOAD_SKILL
	);
}

function commitGateReason({ events, workspace, requireGrill }: SessionInputs): string | undefined {
	const since = workspace.windowStart();
	const required = requiredSkills(requireGrill);
	const missing = missingSkills(relevantEventsSince(events(), since, workspace), required, workspace.newestChangeTime(since));
	return missing.length ? missingSkillsMessage(missing, required) : undefined;
}

function grillGateReason({ events, workspace, requireGrill }: SessionInputs): string | undefined {
	if (!requireGrill) return undefined;
	return grillAnswered(relevantEventsSince(events(), workspace.windowStart(), workspace)) ? undefined : GRILL_FIRST_MESSAGE;
}

export function blockReasonForToolUse(action: ToolAction, inputs: SessionInputs): string | undefined {
	const { workspace } = inputs;
	if (action.kind === "shell") {
		const { commitDirs, writeTargets } = shellEffects(action.command, action.cwd);
		const commitReason = commitDirs.some((dir) => workspace.contains(dir)) ? commitGateReason(inputs) : undefined;
		return commitReason ?? (mayTouchWorkspace(writeTargets, workspace) ? grillGateReason(inputs) : undefined);
	}
	if (action.kind === "file-edit" && mayTouchWorkspace(action.paths, workspace)) return grillGateReason(inputs);
	return undefined;
}

export function blockReasonForStop({ events, workspace, requireGrill }: SessionInputs): string | undefined {
	const since = workspace.windowStart();
	const recent = relevantEventsSince(events(), since, workspace);
	if (askingSkillRanThisTurn(recent)) return undefined;
	const required = requiredSkills(requireGrill);
	const missing = missingSkills(recent, required, workspace.newestChangeTime(since));
	return missing.length ? missingSkillsMessage(missing, required) : undefined;
}
