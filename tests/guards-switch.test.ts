import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, test } from "node:test";
import { GUARDS_QUESTION, guardsCommandMessage, guardsOn, guardsQuestionBefore, guardsSwitchesFromCommands, parseGuardsSwitch } from "../policy/guards-switch.ts";
import { AFTER_COMMIT, appendedEntries, isoAt, loadPiExtension, makeRepo, REPO_ROOT, runClaudeHook, writeTranscript } from "./helpers.ts";

describe("guards switch", async () => {
	const requireSkillsHandlers = await loadPiExtension("require-skills.ts");
	const noCommentsHandlers = await loadPiExtension("no-comments.ts");
	const guardsHandlers = await loadPiExtension("guards.ts");

	test("the last switch in the session wins, and the default is on", () => {
		assert.equal(guardsOn([]), true);
		assert.equal(guardsOn(["off"]), false);
		assert.equal(guardsOn(["off", "on"]), true);
		assert.equal(guardsOn(["on", "off"]), false);
	});
	test("only /guards on|off commands count as switches", () => {
		assert.equal(parseGuardsSwitch(" OFF "), "off");
		assert.equal(parseGuardsSwitch("maybe"), undefined);
		const commands = [{ name: "guards", args: "off" }, { name: "grill-me", args: "off" }, { name: "guards", args: "" }, { name: "guards", args: "on" }];
		assert.deepEqual(guardsSwitchesFromCommands(commands), ["off", "on"]);
	});
	test("the first message of a session asks about the guards until /guards is answered", () => {
		const typed = (text: string) => ({ text, isInteractive: true });
		assert.equal(guardsQuestionBefore(typed("fix the bug"), []), GUARDS_QUESTION);
		assert.equal(guardsQuestionBefore(typed("/code-review main"), []), GUARDS_QUESTION);
		assert.equal(guardsQuestionBefore(typed("/guardsman"), []), GUARDS_QUESTION);
		assert.equal(guardsQuestionBefore(typed("  /guards off"), []), undefined);
		assert.equal(guardsQuestionBefore(typed("fix the bug"), ["on"]), undefined);
		assert.equal(guardsQuestionBefore({ text: "fix the bug", isInteractive: false }, []), undefined);
	});
	test("the Claude guards-question hook holds the first message and lets it through once answered", () => {
		const prompt = (text: string, transcript: object[], entrypoint = "cli") => {
			const previousEntrypoint = process.env.CLAUDE_CODE_ENTRYPOINT;
			process.env.CLAUDE_CODE_ENTRYPOINT = entrypoint;
			try {
				return runClaudeHook("guards-question.ts", { hook_event_name: "UserPromptSubmit", prompt: text, transcript_path: writeTranscript(transcript) });
			} finally {
				if (previousEntrypoint === undefined) delete process.env.CLAUDE_CODE_ENTRYPOINT;
				else process.env.CLAUDE_CODE_ENTRYPOINT = previousEntrypoint;
			}
		};
		const answered = { timestamp: isoAt(AFTER_COMMIT), type: "user", message: { content: "<command-name>/guards</command-name><command-args>on</command-args>" } };
		assert.match(prompt("fix the bug", []), /"decision":"block".*Guards on or off/);
		assert.equal(prompt("/guards on", []), "");
		assert.equal(prompt("fix the bug", [answered]), "");
		assert.equal(prompt("fix the bug", [], "sdk-cli"), "");
	});
	test("messages say the switch only affects this session", () => {
		assert.match(guardsCommandMessage("claude", "off"), /OFF in this Claude Code session.*Other sessions are not affected/);
		assert.match(guardsCommandMessage("pi", "on"), /ON in this pi session/);
		assert.match(guardsCommandMessage("claude", ""), /Use \/guards off or \/guards on/);
		assert.match(guardsCommandMessage("claude", "maybe"), /Unknown argument "maybe"/);
	});
	test("the guards script used by the Claude /guards command reports", () => {
		const run = (argument: string) => execFileSync(process.execPath, ["--no-warnings", join(REPO_ROOT, "scripts", "guards.ts"), argument], { encoding: "utf8" });
		assert.match(run("off"), /OFF in this Claude Code session/);
		assert.match(run("on"), /ON in this Claude Code session/);
	});
	test("Claude hooks follow the /guards commands in their own session's transcript", () => {
		const repo = makeRepo();
		const file = join(repo, "f.py");
		const prompt = { timestamp: isoAt(AFTER_COMMIT), type: "user", message: { content: "go" } };
		const guardsCommand = (args: string, at: number) => ({ timestamp: isoAt(at), type: "user", message: { content: `<command-name>/guards</command-name>\n<command-message>guards</command-message>\n<command-args>${args}</command-args>` } });
		const editedFile = { timestamp: isoAt(AFTER_COMMIT + 5), type: "assistant", message: { content: [{ type: "tool_use", id: "e", name: "Edit", input: { file_path: file } }] } };
		const calls = (switches: object[]) => {
			const transcript = writeTranscript([prompt, ...switches, editedFile]);
			const edit = { hook_event_name: "PreToolUse", cwd: repo, tool_name: "Edit", transcript_path: transcript };
			return [
				runClaudeHook("require-skills.ts", { ...edit, tool_input: { file_path: file } }),
				runClaudeHook("no-comments.ts", { ...edit, tool_input: { file_path: file, old_string: "a", new_string: "a  # note" } }),
				runClaudeHook("require-skills.ts", { hook_event_name: "Stop", cwd: repo, transcript_path: transcript }),
			];
		};
		const [editOutput, commentOutput, stopOutput] = calls([]);
		assert.match(editOutput, /"permissionDecision":"ask"/);
		assert.match(commentOutput, /"permissionDecision":"deny"/);
		assert.match(stopOutput, /"decision":"block"/);
		assert.deepEqual(calls([guardsCommand("off", AFTER_COMMIT + 1)]), ["", "", ""]);
		const [editAfterOn] = calls([guardsCommand("off", AFTER_COMMIT + 1), guardsCommand("on", AFTER_COMMIT + 2)]);
		assert.match(editAfterOn, /"permissionDecision":"ask"/);
		const [editAfterMetaOff] = calls([{ ...guardsCommand("off", AFTER_COMMIT + 1), isMeta: true }]);
		assert.match(editAfterMetaOff, /"permissionDecision":"ask"/);
	});
	test("pi /guards records the switch in the session, and the extensions follow it", async () => {
		const notes: string[] = [];
		const commandCtx = { ui: { notify: (message: string) => notes.push(message) } };
		await guardsHandlers["/guards"]("off", commandCtx);
		await guardsHandlers["/guards"]("maybe", commandCtx);
		assert.deepEqual(appendedEntries.splice(0), [{ type: "custom", customType: "guards-switch", data: "off" }]);
		assert.match(notes[0], /OFF in this pi session/);
		const repo = makeRepo();
		const piPrompt = { type: "message", timestamp: isoAt(AFTER_COMMIT), message: { role: "user", content: [{ type: "text", text: "go" }] } };
		const piWrite = { type: "message", timestamp: isoAt(AFTER_COMMIT + 1), message: { role: "assistant", content: [{ type: "toolCall", id: "w", name: "write", arguments: { path: join(repo, "f.py"), content: "" } }] } };
		const switchEntry = (data: string) => ({ type: "custom", customType: "guards-switch", data });
		const ctxWith = (switches: object[]) => ({ cwd: repo, sessionManager: { getBranch: () => [piPrompt, ...switches, piWrite] } });
		const off = ctxWith([switchEntry("off")]);
		assert.equal(await requireSkillsHandlers.tool_call({ toolName: "edit", input: { path: "f.py", edits: [] } }, off), undefined);
		assert.equal(await requireSkillsHandlers.agent_before_settle({ entries: [] }, off), undefined);
		assert.equal(await noCommentsHandlers.tool_call({ toolName: "write", input: { path: "x.py", content: "# note\n" } }, off), undefined);
		const onAgain = ctxWith([switchEntry("off"), switchEntry("on")]);
		assert.ok(await requireSkillsHandlers.tool_call({ toolName: "edit", input: { path: "f.py", edits: [] } }, onAgain));
		assert.ok(await noCommentsHandlers.tool_call({ toolName: "write", input: { path: "x.py", content: "# note\n" } }, onAgain));
	});
	test("pi asks on session start when the session has no switch yet", async () => {
		const asked: string[] = [];
		const ctxAnswering = (answer: string | undefined, branch: object[]) => ({
			hasUI: true,
			sessionManager: { getBranch: () => branch },
			ui: { select: async (title: string) => (asked.push(title), answer), notify: () => {} },
		});
		await guardsHandlers.session_start({ type: "session_start", reason: "startup" }, ctxAnswering("off", []));
		assert.deepEqual(appendedEntries.splice(0), [{ type: "custom", customType: "guards-switch", data: "off" }]);
		await guardsHandlers.session_start({ type: "session_start", reason: "startup" }, ctxAnswering(undefined, []));
		assert.deepEqual(appendedEntries.splice(0), [{ type: "custom", customType: "guards-switch", data: "on" }]);
		await guardsHandlers.session_start({ type: "session_start", reason: "resume" }, ctxAnswering("off", [{ type: "custom", customType: "guards-switch", data: "on" }]));
		await guardsHandlers.session_start({ type: "session_start", reason: "startup" }, { hasUI: false });
		assert.deepEqual(appendedEntries.splice(0), []);
		assert.equal(asked.length, 2);
	});
});
