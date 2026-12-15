import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { REPO_ROOT } from "./helpers.ts";

const AGENT_DIR_PREFIX = "{{HOME}}/.pi/agent/";
const NPM_PATH = /^npm\/node_modules\/((?:@[^/]+\/)?[^/]+)\//;
const GIT_PATH = /^git\/(github\.com\/[^/]+\/[^/]+)\//;

const readJson = (relative: string) => JSON.parse(readFileSync(join(REPO_ROOT, relative), "utf8"));

function packageSourceOf(extensionPath: string): string | undefined {
	if (!extensionPath.startsWith(AGENT_DIR_PREFIX)) return undefined;
	const relative = extensionPath.slice(AGENT_DIR_PREFIX.length);
	const npmName = relative.match(NPM_PATH)?.[1];
	if (npmName) return `npm:${npmName}`;
	const gitRepository = relative.match(GIT_PATH)?.[1];
	return gitRepository ? `git:${gitRepository}` : undefined;
}

describe("subagent extensions", () => {
	const declaredSources: string[] = readJson("extensions/packages.json").map((entry: { source: string }) => entry.source);
	const extensionPaths: string[] = readJson("machine-config/home/.pi/agent/subagent-manager/settings.json").subagentExtensions;

	test("every path points into a package that extensions/packages.json declares", () => {
		const undeclared = extensionPaths.filter((extensionPath) => {
			const source = packageSourceOf(extensionPath);
			return !source || !declaredSources.includes(source);
		});
		assert.deepEqual(undeclared, []);
	});
});
