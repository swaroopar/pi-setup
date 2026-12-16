import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ENTRY_TYPE = "harness-stamp";
const IGNORED_SETTINGS = new Set(["lastChangelogVersion", "extensionChangelogVersions"]);
const MODEL_FIELDS = ["contextWindow", "maxTokens", "reasoning", "samplingParams", "samplingParamsByThinkingLevel", "thinkingFormat", "compat"];

type Model = { id?: string; provider?: string } | undefined;

export function hashOf(value: unknown): string {
	return createHash("sha1").update(typeof value === "string" ? value : JSON.stringify(value) ?? "").digest("hex").slice(0, 10);
}

function readText(file: string): string | null {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return null;
	}
}

function readJson(file: string): any {
	const text = readText(file);
	if (text === null) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function run(command: string, args: string[], cwd?: string): string | null {
	try {
		return execFileSync(command, args, { cwd, encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return null;
	}
}

function gitState(dir: string) {
	if (!existsSync(join(dir, ".git"))) return null;
	const commit = run("git", ["rev-parse", "--short=10", "HEAD"], dir);
	const status = run("git", ["status", "--porcelain", "--untracked-files=no"], dir);
	return { commit, dirty: Boolean(status) };
}

function modelConfig(agentDir: string, model: Model) {
	const config = readJson(join(agentDir, "models.json"));
	const provider = model?.provider ? config?.providers?.[model.provider] : undefined;
	const entry = provider?.models?.find((m: any) => m.id === model?.id);
	if (!entry) return { baseUrl: provider?.baseUrl ?? null, settings: null };
	const settings = Object.fromEntries(MODEL_FIELDS.filter((key) => key in entry).map((key) => [key, entry[key]]));
	return { baseUrl: provider.baseUrl ?? null, settings };
}

export function splashFlags(baseUrl: string | null, processList: string | null) {
	const port = baseUrl?.match(/:(\d+)(\/|$)/)?.[1];
	if (!port || !processList) return null;
	const line = processList
		.split("\n")
		.find((l) => l.includes("server.server") && new RegExp(`--port[= ]${port}(\\s|$)`).test(l));
	if (!line) return null;
	const flags: Record<string, string> = {};
	for (const match of line.matchAll(/--(max-context|thinking-token-budget|sampling-default|max-memory)[= ](\S+)/g)) {
		if (match[1] === "sampling-default") {
			const [key, value] = match[2].split("=");
			flags[key] = value;
		} else {
			flags[match[1]] = match[2];
		}
	}
	return flags;
}

export function buildStamp(agentDir: string, setupDir: string, model: Model, processList: string | null) {
	const settings = readJson(join(agentDir, "settings.json")) ?? {};
	const piSettings = Object.fromEntries(Object.entries(settings).filter(([key]) => !IGNORED_SETTINGS.has(key)));
	const loopPoliceDir = join(agentDir, "git/github.com/swaroopar/pi-loop-police");
	const blackhole = readJson(join(agentDir, "pi-blackhole/pi-blackhole-config.json"));
	const { baseUrl, settings: modelSettings } = modelConfig(agentDir, model);
	const splash = splashFlags(baseUrl, processList);
	const components = {
		piSettings: hashOf(piSettings),
		appendSystem: hashOf(readText(join(agentDir, "APPEND_SYSTEM.md")) ?? ""),
		globalAgents: hashOf(readText(join(agentDir, "AGENTS.md")) ?? ""),
		blackhole: hashOf(blackhole ?? {}),
		subagentManager: hashOf(readJson(join(agentDir, "subagent-manager/settings.json")) ?? {}),
		loopPoliceConfig: hashOf(readJson(join(loopPoliceDir, "extensions/loop-police.json")) ?? {}),
		loopPoliceCode: gitState(loopPoliceDir)?.commit ?? null,
		piSetupCode: hashOf(run("git", ["rev-parse", "HEAD:extensions", "HEAD:policy", "HEAD:skills"], setupDir) ?? ""),
		model: hashOf({ model: model?.id ?? null, provider: model?.provider ?? null, modelSettings }),
		server: hashOf(splash ?? {}),
		timeBudget: hashOf(readJson(join(agentDir, "time-budget.json")) ?? {}),
		spawnGate: hashOf(readJson(join(agentDir, "spawn-gate.json")) ?? {}),
	};
	return {
		version: hashOf(components),
		components,
		model: model?.id ?? null,
		provider: model?.provider ?? null,
		piSetupCommit: gitState(setupDir)?.commit ?? null,
		piSetupDirty: gitState(setupDir)?.dirty ?? null,
		compactAfterTokens: blackhole?.compactAfterTokens ?? null,
		timeBudget: readJson(join(agentDir, "time-budget.json")),
		spawnGate: readJson(join(agentDir, "spawn-gate.json")),
		modelSettings,
		server: splash,
	};
}

export default function (pi: ExtensionAPI) {
	const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent");
	const setupDir = dirname(dirname(fileURLToPath(import.meta.url)));
	let lastVersion = "";

	const stamp = (model: Model) => {
		try {
			const data = buildStamp(agentDir, setupDir, model, run("ps", ["-axo", "args="]));
			if (data.version === lastVersion) return;
			lastVersion = data.version;
			pi.appendEntry(ENTRY_TYPE, data);
		} catch {}
	};

	pi.on("session_start", async (_event, ctx) => stamp(ctx.model as Model));
	pi.on("model_select", async (event: any, ctx) => stamp((event?.model ?? ctx.model) as Model));
}
