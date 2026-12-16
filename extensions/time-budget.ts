import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ENTRY_TYPE = "time-budget";
const SUBAGENT_MARKER = "pi-subagent:thread:v1";

export const TIME_BUDGET_DEFAULTS = {
	subagentMinutes: 30,
	mainMinutes: 0,
	warnRatio: 0.8,
	bufferCalls: 5,
	bufferMinutes: 3,
	graceCalls: 3,
};

export type TimeBudgetConfig = typeof TIME_BUDGET_DEFAULTS;

export function loadConfig(agentDir: string): TimeBudgetConfig {
	try {
		const raw = JSON.parse(readFileSync(join(agentDir, "time-budget.json"), "utf8"));
		const merged = { ...TIME_BUDGET_DEFAULTS };
		for (const key of Object.keys(TIME_BUDGET_DEFAULTS) as (keyof TimeBudgetConfig)[]) {
			if (typeof raw?.[key] === "number" && Number.isFinite(raw[key]) && raw[key] >= 0) merged[key] = raw[key];
		}
		return merged;
	} catch {
		return { ...TIME_BUDGET_DEFAULTS };
	}
}

export function timeLine(elapsedS: number, budgetS: number, first: boolean, warn: boolean): string {
	let line = `[time budget] elapsed ${elapsedS}s of ${budgetS}s`;
	if (first) line += ". Pace your work to finish and hand over inside this budget.";
	if (warn) {
		const left = Math.max(1, Math.round((budgetS - elapsedS) / 60));
		line += `. About ${left} min left: finish the current step and start no new work. Then reply without tool calls with a handover that starts with HANDOVER: and says what is done, what is left, and the next concrete step.`;
	}
	return line;
}

export function bufferLine(elapsedS: number, budgetS: number, callsLeft: number, secondsLeft: number): string {
	if (callsLeft === 0 || secondsLeft === 0) {
		return `[time budget] elapsed ${elapsedS}s of ${budgetS}s: buffer used up. Further tool calls will be blocked. If the task is done, give your final answer now; otherwise reply without tool calls starting with HANDOVER: and say what is done, what is left, and the next concrete step.`;
	}
	return `[time budget] elapsed ${elapsedS}s of ${budgetS}s: OVER BUDGET. Buffer left: ${callsLeft} tool calls or ${secondsLeft}s. Only finish the step you are in, then give your final answer. If it is not done when the buffer ends, reply without tool calls starting with HANDOVER: and say what is done, what is left, and the next concrete step.`;
}

export function limitMessage(budgetS: number): string {
	return `TIME BUDGET USED UP (${Math.round(budgetS / 60)} min). This tool call was blocked and no further tool calls will run. Reply now without any tool call. Start the reply with HANDOVER: and say what is done, what is left, and the next concrete step for whoever continues.`;
}

export function restoreClock(entries: any[]): { startedAt: number; warned: boolean } {
	let startedAt = 0;
	let warned = false;
	for (const entry of entries) {
		if (entry?.type !== "custom" || entry.customType !== ENTRY_TYPE) continue;
		const event = entry.data?.event;
		if (event === "start" && !startedAt) {
			const time = Date.parse(entry.timestamp ?? "");
			if (Number.isFinite(time)) startedAt = time;
		}
		if (event === "warn") warned = true;
	}
	return { startedAt, warned };
}

export function isSubagentSession(entries: any[]): boolean {
	return entries.some((entry) => entry?.type === "custom" && entry.customType === SUBAGENT_MARKER);
}

export default function (pi: ExtensionAPI) {
	const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent");
	let budgetS = 0;
	let subagent = false;
	let startedAt = 0;
	let warned = false;
	let shownFirst = false;
	let overCalls = 0;
	let bufferUsed = 0;

	const elapsed = () => Math.round((Date.now() - startedAt) / 1000);
	const record = (event: string, extra: Record<string, unknown> = {}) => {
		try {
			pi.appendEntry(ENTRY_TYPE, { event, budgetS, subagent, elapsedS: startedAt ? elapsed() : 0, ...extra });
		} catch {}
	};

	pi.on("session_start", async (_event, ctx) => {
		const config = loadConfig(agentDir);
		const entries = ctx.sessionManager.getEntries();
		subagent = isSubagentSession(entries);
		budgetS = Math.round((subagent ? config.subagentMinutes : config.mainMinutes) * 60);
		// The clock runs once per session, not per run: loop-police and other
		// extensions restart the run, which must not reset the budget.
		const restored = restoreClock(entries);
		startedAt = restored.startedAt;
		warned = restored.warned;
		shownFirst = startedAt > 0;
	});

	pi.on("agent_start", async () => {
		if (!budgetS) return;
		if (startedAt) {
			record("resume");
			return;
		}
		startedAt = Date.now();
		record("start");
	});

	const inBuffer = (config: TimeBudgetConfig) =>
		bufferUsed < config.bufferCalls && elapsed() < budgetS + config.bufferMinutes * 60;

	pi.on("tool_call", async (_event, ctx) => {
		if (!budgetS || !startedAt || elapsed() < budgetS) return;
		const config = loadConfig(agentDir);
		if (inBuffer(config)) {
			if (bufferUsed === 0) record("buffer");
			bufferUsed++;
			return;
		}
		overCalls++;
		if (overCalls === 1) record("limit");
		if (overCalls > config.graceCalls) {
			if (overCalls === config.graceCalls + 1) record("abort", { overCalls });
			ctx.abort();
		}
		return { block: true, reason: limitMessage(budgetS) };
	});

	pi.on("tool_result", async (event) => {
		if (!budgetS || !startedAt) return;
		const seconds = elapsed();
		const config = loadConfig(agentDir);
		if (seconds >= budgetS) {
			const callsLeft = Math.max(0, config.bufferCalls - bufferUsed);
			const secondsLeft = Math.max(0, Math.round(budgetS + config.bufferMinutes * 60 - seconds));
			return {
				content: [...(event.content ?? []), { type: "text", text: `\n\n${bufferLine(seconds, budgetS, callsLeft, secondsLeft)}` }],
				structuredContent: event.structuredContent,
			};
		}
		const warn = !warned && seconds >= budgetS * config.warnRatio;
		if (warn) {
			warned = true;
			record("warn");
		}
		const line = timeLine(seconds, budgetS, !shownFirst, warn);
		shownFirst = true;
		return {
			content: [...(event.content ?? []), { type: "text", text: `\n\n${line}` }],
			structuredContent: event.structuredContent,
		};
	});

	pi.on("agent_end", async () => {
		if (budgetS && startedAt) record("end", { overBudget: elapsed() >= budgetS, bufferUsed });
	});
}
