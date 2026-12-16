import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, test } from "node:test";
import { REPO_ROOT } from "./helpers.ts";

const { sourceOf, packageIdentity } = createRequire(import.meta.url)("../scripts/lib/package-source.js");

const AGENT_DIR_PREFIX = "$PI_CODING_AGENT_DIR/";
const NPM_PATH = /^npm\/node_modules\/((?:@[^/]+\/)?[^/]+)\//;
const GIT_PATH = /^git\/(github\.com\/[^/]+\/[^/]+)\//;

const readJson = (relative: string) => JSON.parse(readFileSync(join(REPO_ROOT, relative), "utf8"));

const LOCAL_SETUP_PREFIX = "{{HOME}}/repositories/pi-setup/";

function packageSourceOf(extensionPath: string): string | undefined {
	if (extensionPath.startsWith(LOCAL_SETUP_PREFIX)) return "../../repositories/pi-setup";
	if (!extensionPath.startsWith(AGENT_DIR_PREFIX)) return undefined;
	const relative = extensionPath.slice(AGENT_DIR_PREFIX.length);
	const npmName = relative.match(NPM_PATH)?.[1];
	if (npmName) return `npm:${npmName}`;
	const gitRepository = relative.match(GIT_PATH)?.[1];
	return gitRepository ? `git:${gitRepository}` : undefined;
}

describe("subagent extensions", () => {
	const declaredIdentities: string[] = readJson("machine-config/home/.pi/agent/settings.json").packages.map(
		(entry: string | { source: string }) => packageIdentity(sourceOf(entry)),
	);
	const { allow, deny }: { allow: string[]; deny: string[] } = readJson(
		"machine-config/home/.pi/agent/subagent-manager/settings.json",
	).subagentExtensions;

	test("every path points into a package that the declared pi settings list", () => {
		const undeclared = [...allow, ...deny].filter((extensionPath) => {
			const source = packageSourceOf(extensionPath);
			return !source || !declaredIdentities.includes(source);
		});
		assert.deepEqual(undeclared, []);
	});
});
