import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ENTRY_TYPE = "spawn-gate";
const CONFIG_FILE = "spawn-gate.json";

export const SPAWN_GATE_DEFAULTS = {
	enabled: true,
	gatedTypes: ["coder", "tasker", "task", "sonic", "shipper", "beader-worker", "designer"],
	planType: "architect",
	maxFiles: 3,
	maxChars: 2500,
	maxSizeBlocks: 2,
};

export type SpawnGateConfig = typeof SPAWN_GATE_DEFAULTS;

export function loadConfig(agentDir: string): SpawnGateConfig {
	const config = { ...SPAWN_GATE_DEFAULTS };
	try {
		const raw = JSON.parse(readFileSync(join(agentDir, CONFIG_FILE), "utf8"));
		if (typeof raw?.enabled === "boolean") config.enabled = raw.enabled;
		if (Array.isArray(raw?.gatedTypes)) config.gatedTypes = raw.gatedTypes.filter((t: unknown) => typeof t === "string");
		if (typeof raw?.planType === "string" && raw.planType) config.planType = raw.planType;
		for (const key of ["maxFiles", "maxChars", "maxSizeBlocks"] as const) {
			if (typeof raw?.[key] === "number" && Number.isFinite(raw[key]) && raw[key] >= 0) config[key] = raw[key];
		}
	} catch {}
	return config;
}

function field(task: string, name: string): string | null {
	const match = task.match(new RegExp(`^[\\s>*_-]*${name}\\s*:[*_]*[ \\t]*(.*)$`, "im"));
	return match ? match[1].trim() : null;
}

export function listedFiles(value: string): string[] {
	if (/^none\b/i.test(value)) return [];
	return value
		.split(/[,;]/)
		.map((part) => part.replace(/\(new\)/gi, "").replace(/[`*]/g, "").trim())
		.filter(Boolean);
}

export type TaskCheck = { missing: string[]; size: string[]; files: number };

export function checkTask(task: string, config: SpawnGateConfig): TaskCheck {
	const missing: string[] = [];
	const size: string[] = [];
	const goal = field(task, "Goal");
	const files = field(task, "Files");
	const done = field(task, "Done when");
	if (!goal) missing.push("Goal:");
	if (files === null) missing.push("Files:");
	if (!done) missing.push("Done when:");
	const count = files ? listedFiles(files).length : 0;
	if (count > config.maxFiles) size.push(`${count} files listed (max ${config.maxFiles})`);
	if (task.length > config.maxChars) size.push(`${task.length} characters (max ${config.maxChars})`);
	return { missing, size, files: count };
}

const TEMPLATE = [
	"Goal: <one sentence, one deliverable>",
	"Files: <up to 3 paths, mark new ones with (new), or none>",
	"Done when: <one concrete check, e.g. a test command that passes>",
].join("\n");

export function blockMessage(check: TaskCheck, config: SpawnGateConfig): string {
	if (check.missing.length) {
		return `SPAWN BLOCKED: the task is missing ${check.missing.join(", ")}. Put these lines in the task text, then spawn again:\n${TEMPLATE}\nAdd any other context below them.`;
	}
	return `SPAWN BLOCKED: task too big: ${check.size.join("; ")}. Split it:\n1. Spawn type "${config.planType}" with wait:true and this task. Ask it for a list of small tasks, each with Goal:, Files: (max ${config.maxFiles}) and Done when:.\n2. Then spawn one worker per item from that list.`;
}

export default function (pi: ExtensionAPI) {
	const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent");
	let sizeBlocks = 0;

	const record = (data: Record<string, unknown>) => {
		try {
			pi.appendEntry(ENTRY_TYPE, data);
		} catch {}
	};

	pi.registerCommand("spawn-gate", {
		description: "Turn the agent_spawn size gate on or off: /spawn-gate on | off",
		handler: async (args, ctx) => {
			const value = String(args ?? "").trim().toLowerCase();
			const config = loadConfig(agentDir);
			if (value === "on" || value === "off") {
				config.enabled = value === "on";
				try {
					writeFileSync(join(agentDir, CONFIG_FILE), `${JSON.stringify(config, null, "\t")}\n`);
				} catch (error) {
					ctx.ui.notify(`spawn-gate: could not write ${CONFIG_FILE}: ${error}`, "error");
					return;
				}
				record({ event: value });
			}
			ctx.ui.notify(`spawn-gate is ${config.enabled ? "on" : "off"}`, "info");
		},
	});

	pi.on("tool_call", async (event: any) => {
		if (event.toolName !== "agent_spawn") return;
		const config = loadConfig(agentDir);
		const type = String(event.input?.type ?? "");
		if (!config.enabled || !config.gatedTypes.includes(type)) return;
		const task = String(event.input?.task ?? "");
		const check = checkTask(task, config);
		const path = event.input?.path ?? null;
		if (check.missing.length) {
			record({ event: "block", reason: "missing", type, path, missing: check.missing, chars: task.length });
			return { block: true, reason: blockMessage(check, config) };
		}
		if (check.size.length && sizeBlocks < config.maxSizeBlocks) {
			sizeBlocks++;
			record({ event: "block", reason: "size", type, path, size: check.size, files: check.files, chars: task.length });
			return { block: true, reason: blockMessage(check, config) };
		}
		record({ event: check.size.length ? "allow-oversize" : "pass", type, path, files: check.files, chars: task.length });
		sizeBlocks = 0;
	});
}
