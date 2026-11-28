import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { blockReasonForWorkflowCall } from "../policy/no-auto-workflow.ts";
import { loadPiExtension, REPO_ROOT } from "./helpers.ts";

const userMessage = { type: "message", message: { role: "user" } };
const assistantMessage = { type: "message", message: { role: "assistant" } };
const workflowRun = { type: "custom_message", customType: "workflow-run" };
const workflowResult = { type: "custom_message", customType: "workflow-result" };

describe("no-auto-workflow policy", () => {
	test("other tools are never blocked", () => {
		assert.equal(blockReasonForWorkflowCall("bash", [userMessage]), undefined);
	});
	test("workflow call in a plain user turn is blocked", () => {
		assert.match(blockReasonForWorkflowCall("workflow", [userMessage, assistantMessage])!, /\/workflows run/);
	});
	test("workflow call in a /workflows run turn is allowed", () => {
		assert.equal(blockReasonForWorkflowCall("workflow", [userMessage, workflowRun, assistantMessage]), undefined);
	});
	test("a later plain user turn blocks again", () => {
		assert.ok(blockReasonForWorkflowCall("workflow", [workflowRun, assistantMessage, userMessage]));
	});
	test("a workflow-result turn does not unlock the tool", () => {
		assert.ok(blockReasonForWorkflowCall("workflow", [workflowRun, assistantMessage, workflowResult]));
	});
	test("empty branch is blocked", () => {
		assert.ok(blockReasonForWorkflowCall("workflow", []));
	});
});

describe("no-auto-workflow pi adapter", async () => {
	const handlers = await loadPiExtension("no-auto-workflow.ts");
	const call = (toolName: string, branch: object[]) =>
		handlers.tool_call({ toolName, input: {} }, { cwd: REPO_ROOT, sessionManager: { getBranch: () => branch } });

	test("blocks an unrequested workflow call", async () => {
		assert.equal((await call("workflow", [userMessage]))?.block, true);
	});
	test("allows a /workflows run call", async () => {
		assert.equal(await call("workflow", [workflowRun]), undefined);
	});
});
