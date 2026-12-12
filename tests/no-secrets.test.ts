import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, test } from "node:test";
import { REPO_ROOT } from "./helpers.ts";

const SECRET_PATTERNS: Record<string, RegExp> = {
	"sk- api key": /\bsk-[A-Za-z0-9_-]{16,}/,
	"github token": /\bgh[pousr]_[A-Za-z0-9]{20,}/,
	"gitlab token": /\bglpat-[A-Za-z0-9_-]{16,}/,
	"bearer token": /\bBearer\s+[A-Za-z0-9._-]{24,}/,
};
const PRIVATE_FILE_NAMES = ["models.json", "auth.json"];
const MAX_SCANNED_BYTES = 1_000_000;

const trackedFiles = execFileSync("git", ["-C", REPO_ROOT, "ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);

describe("tracked files in this public repo", () => {
	test("none is a private pi file", () => {
		const tracked = trackedFiles.filter((file) => PRIVATE_FILE_NAMES.includes(basename(file)));
		assert.deepEqual(tracked, []);
	});
	test("none contains an api key or token", () => {
		const leaks: string[] = [];
		for (const file of trackedFiles) {
			const path = join(REPO_ROOT, file);
			let content: string;
			try {
				if (statSync(path).size > MAX_SCANNED_BYTES) continue;
				content = readFileSync(path, "utf8");
			} catch {
				continue;
			}
			for (const [name, pattern] of Object.entries(SECRET_PATTERNS)) {
				if (pattern.test(content)) leaks.push(`${file}: ${name}`);
			}
		}
		assert.deepEqual(leaks, []);
	});
});
