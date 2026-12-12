import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

const { readJson, writeJson } = createRequire(import.meta.url)("../scripts/lib/json-file.js");

describe("json file", () => {
	const directory = mkdtempSync(join(tmpdir(), "json-file-"));

	test("returns the fallback for a missing file", () => {
		assert.deepEqual(readJson(join(directory, "missing.json"), { a: 1 }), { a: 1 });
	});
	test("throws for a missing file when no fallback is given", () => {
		assert.throws(() => readJson(join(directory, "missing.json")));
	});
	test("reads an existing file even when a fallback is given", () => {
		const file = join(directory, "present.json");
		writeFileSync(file, '{"a":2}');
		assert.deepEqual(readJson(file, {}), { a: 2 });
	});
	test("writes two-space json with a trailing newline, creating parent folders", () => {
		const file = join(directory, "nested", "deep", "out.json");
		writeJson(file, { a: 1 });
		assert.equal(readFileSync(file, "utf8"), '{\n  "a": 1\n}\n');
	});
	test("leaves no staging file behind", () => {
		const folder = join(directory, "clean");
		writeJson(join(folder, "out.json"), {});
		assert.deepEqual(readdirSync(folder), ["out.json"]);
	});
});
