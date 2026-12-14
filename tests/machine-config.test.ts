import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";

const { syncMachineConfig } = createRequire(import.meta.url)("../scripts/lib/machine-config.js");

type Call = { command: string; args: string[]; cwd?: string };

const FORK = {
	name: "fork",
	url: "https://example.test/fork.git",
	branch: "feat",
	directory: "repositories/fork",
	packageEntry: "../../repositories/fork",
	replaces: "npm:fork",
};

function write(file: string, content: string) {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
}

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

function fixture(declared: Record<string, string> = {}, forks: object[] = [], retired: string[] = []) {
	const repoRoot = mkdtempSync(join(tmpdir(), "machine-config-repo-"));
	const home = mkdtempSync(join(tmpdir(), "machine-config-home-"));
	for (const [relative, content] of Object.entries(declared)) write(join(repoRoot, "machine-config", "home", relative), content);
	write(join(repoRoot, "machine-config", "forks.json"), JSON.stringify(forks));
	write(join(repoRoot, "machine-config", "retired-packages.json"), JSON.stringify(retired));
	const calls: Call[] = [];
	const answers: Record<string, string | Error> = {};
	const runCommand = (command: string, args: string[], options: { cwd?: string } = {}) => {
		calls.push({ command, args, cwd: options.cwd });
		const answer = answers[args.join(" ")] ?? "";
		if (answer instanceof Error) throw answer;
		return answer;
	};
	return { home, repoRoot, calls, answers, sync: () => syncMachineConfig({ home, repoRoot, runCommand }) };
}

describe("machine config: declared files", () => {
	test("repo values win only for declared keys, nested objects merge", () => {
		const { home, sync } = fixture({ ".pi/agent/a.json": JSON.stringify({ a: 2, nested: { x: 9 } }) });
		write(join(home, ".pi/agent/a.json"), JSON.stringify({ a: 1, keep: true, nested: { x: 1, y: 2 } }));
		sync();
		assert.deepEqual(readJson(join(home, ".pi/agent/a.json")), { a: 2, keep: true, nested: { x: 9, y: 2 } });
	});
	test("declared arrays replace existing arrays", () => {
		const { home, sync } = fixture({ ".pi/agent/a.json": JSON.stringify({ list: ["new"] }) });
		write(join(home, ".pi/agent/a.json"), JSON.stringify({ list: ["old", "older"] }));
		sync();
		assert.deepEqual(readJson(join(home, ".pi/agent/a.json")).list, ["new"]);
	});
	test("creates a missing json file from the declared keys", () => {
		const { home, sync } = fixture({ ".pi/agent/new/a.json": JSON.stringify({ a: 1 }) });
		const { written } = sync();
		assert.deepEqual(readJson(join(home, ".pi/agent/new/a.json")), { a: 1 });
		assert.deepEqual(written, [join(home, ".pi/agent/new/a.json")]);
	});
	test("fills the home placeholder in json and text files", () => {
		const { home, sync } = fixture({
			".pi/agent/a.json": JSON.stringify({ path: "{{HOME}}/x" }),
			".pi/agent/NOTE.md": "home is {{HOME}}\n",
		});
		sync();
		assert.equal(readJson(join(home, ".pi/agent/a.json")).path, `${home}/x`);
		assert.equal(readFileSync(join(home, ".pi/agent/NOTE.md"), "utf8"), `home is ${home}\n`);
	});
	test("text files are overwritten whole", () => {
		const { home, sync } = fixture({ ".pi/agent/NOTE.md": "declared\n" });
		write(join(home, ".pi/agent/NOTE.md"), "local edits\n");
		sync();
		assert.equal(readFileSync(join(home, ".pi/agent/NOTE.md"), "utf8"), "declared\n");
	});
	test("a second run writes nothing", () => {
		const { sync } = fixture({ ".pi/agent/a.json": JSON.stringify({ a: 1 }), ".pi/agent/NOTE.md": "x\n" });
		sync();
		assert.deepEqual(sync().written, []);
	});
	test("skips a file inside an npm package that is not installed, and warns", () => {
		const relative = ".pi/agent/npm/node_modules/pi-x/extensions/x.json";
		const { home, sync } = fixture({ [relative]: JSON.stringify({ a: 1 }) });
		const { written, warnings } = sync();
		assert.deepEqual(written, []);
		assert.equal(existsSync(join(home, relative)), false);
		assert.match(warnings.join("\n"), /pi-x is not installed/);
	});
	test("writes a file inside an npm package that is installed", () => {
		const relative = ".pi/agent/npm/node_modules/pi-x/extensions/x.json";
		const { home, sync } = fixture({ [relative]: JSON.stringify({ a: 1 }) });
		mkdirSync(join(home, ".pi/agent/npm/node_modules/pi-x"), { recursive: true });
		sync();
		assert.deepEqual(readJson(join(home, relative)), { a: 1 });
	});
});

describe("machine config: text patches", () => {
	const PATCH = { file: ".pi/agent/x.ts", find: "LIMIT = 4;", replace: "LIMIT = Number.MAX_SAFE_INTEGER;" };
	const withPatch = (content?: string) => {
		const context = fixture();
		write(join(context.repoRoot, "machine-config", "patches.json"), JSON.stringify([PATCH]));
		if (content !== undefined) write(join(context.home, PATCH.file), content);
		return context;
	};

	test("replaces the text in the installed file", () => {
		const { home, sync } = withPatch("const LIMIT = 4;\n");
		const { written } = sync();
		assert.equal(readFileSync(join(home, PATCH.file), "utf8"), "const LIMIT = Number.MAX_SAFE_INTEGER;\n");
		assert.deepEqual(written, [join(home, PATCH.file)]);
	});
	test("a second run writes nothing", () => {
		const { sync } = withPatch("const LIMIT = 4;\n");
		sync();
		assert.deepEqual(sync().written, []);
	});
	test("warns when the text is no longer there", () => {
		const { home, sync } = withPatch("const LIMIT = 9;\n");
		const { written, warnings } = sync();
		assert.deepEqual(written, []);
		assert.equal(readFileSync(join(home, PATCH.file), "utf8"), "const LIMIT = 9;\n");
		assert.match(warnings.join("\n"), /not applied/);
	});
	test("warns when the file is missing", () => {
		const { warnings } = withPatch().sync();
		assert.match(warnings.join("\n"), /file not found/);
	});
});

describe("machine config: models overlay", () => {
	test("copies the private models.json with owner-only permissions", () => {
		const { home, sync } = fixture();
		write(join(home, ".pi-setup.local/models.json"), '{"providers":{}}');
		sync();
		const target = join(home, ".pi/agent/models.json");
		assert.equal(readFileSync(target, "utf8"), '{"providers":{}}');
		assert.equal(statSync(target).mode & 0o777, 0o600);
	});
	test("tightens the permissions of an existing models.json", () => {
		const { home, sync } = fixture();
		write(join(home, ".pi-setup.local/models.json"), "{}");
		write(join(home, ".pi/agent/models.json"), "{}");
		chmodSync(join(home, ".pi/agent/models.json"), 0o644);
		sync();
		assert.equal(statSync(join(home, ".pi/agent/models.json")).mode & 0o777, 0o600);
	});
	test("warns when there is no overlay and no models.json", () => {
		const { sync } = fixture();
		assert.match(sync().warnings[0], /no models\.json/);
	});
	test("stays quiet when models.json already exists", () => {
		const { home, sync } = fixture();
		write(join(home, ".pi/agent/models.json"), "{}");
		assert.deepEqual(sync().warnings, []);
	});
});

describe("machine config: forks", () => {
	const settingsPath = (home: string) => join(home, ".pi/agent/settings.json");

	test("clones, builds and swaps the npm entry for the local entry in place", () => {
		const { home, calls, sync } = fixture({}, [FORK]);
		write(settingsPath(home), JSON.stringify({ packages: ["npm:a", "npm:fork", "npm:b"] }));
		sync();
		const directory = join(home, FORK.directory);
		assert.deepEqual(calls, [
			{ command: "git", args: ["clone", "--branch", "feat", FORK.url, directory], cwd: undefined },
			{ command: "npm", args: ["install"], cwd: directory },
			{ command: "npm", args: ["run", "build"], cwd: directory },
		]);
		assert.deepEqual(readJson(settingsPath(home)).packages, ["npm:a", FORK.packageEntry, "npm:b"]);
	});
	test("appends the local entry when the npm entry was never there", () => {
		const { home, sync } = fixture({}, [FORK]);
		write(settingsPath(home), JSON.stringify({ packages: ["npm:a"] }));
		sync();
		assert.deepEqual(readJson(settingsPath(home)).packages, ["npm:a", FORK.packageEntry]);
	});
	test("follows the remote branch of an existing clean checkout and rebuilds", () => {
		const { home, calls, sync } = fixture({}, [FORK]);
		const directory = join(home, FORK.directory);
		mkdirSync(join(directory, ".git"), { recursive: true });
		sync();
		assert.deepEqual(
			calls.map(({ args }) => args.join(" ")),
			[
				`-C ${directory} status --porcelain`,
				`-C ${directory} fetch origin`,
				`-C ${directory} checkout --detach origin/feat`,
				"install",
				"run build",
			],
		);
	});
	test("leaves a checkout with local changes alone, warns, and still lists the package", () => {
		const { home, calls, answers, sync } = fixture({}, [FORK]);
		const directory = join(home, FORK.directory);
		mkdirSync(join(directory, ".git"), { recursive: true });
		answers[`-C ${directory} status --porcelain`] = " M src/index.ts\n";
		const { warnings } = sync();
		assert.equal(calls.length, 1);
		assert.match(warnings.join("\n"), /local changes/);
		assert.deepEqual(readJson(settingsPath(home)).packages, [FORK.packageEntry]);
	});
	test("a failing clone becomes a warning instead of an exception", () => {
		const { home, answers, sync } = fixture({}, [FORK]);
		answers[`clone --branch feat ${FORK.url} ${join(home, FORK.directory)}`] = new Error("network down");
		write(settingsPath(home), JSON.stringify({ packages: ["npm:fork"] }));
		const { warnings } = sync();
		assert.match(warnings.join("\n"), /fork: network down/);
		assert.deepEqual(readJson(settingsPath(home)).packages, ["npm:fork"]);
	});
	test("a second run leaves settings.json untouched", () => {
		const { home, sync } = fixture({}, [FORK]);
		sync();
		const before = readFileSync(settingsPath(home), "utf8");
		sync();
		assert.equal(readFileSync(settingsPath(home), "utf8"), before);
	});
});

describe("machine config: retired packages", () => {
	const settingsPath = (home: string) => join(home, ".pi/agent/settings.json");

	test("removes a retired string entry and keeps the others in order", () => {
		const { home, sync } = fixture({}, [], ["npm:old"]);
		write(settingsPath(home), JSON.stringify({ packages: ["npm:a", "npm:old", "npm:b"], theme: "dark" }));
		sync();
		assert.deepEqual(readJson(settingsPath(home)), { packages: ["npm:a", "npm:b"], theme: "dark" });
	});
	test("removes a retired entry in the object form with filters", () => {
		const { home, sync } = fixture({}, [], ["../../repositories/old"]);
		write(settingsPath(home), JSON.stringify({ packages: [{ source: "../../repositories/old", skills: [] }, "npm:a"] }));
		sync();
		assert.deepEqual(readJson(settingsPath(home)).packages, ["npm:a"]);
	});
	test("changes nothing when no retired entry is present", () => {
		const { home, sync } = fixture({}, [], ["npm:old"]);
		write(settingsPath(home), JSON.stringify({ packages: ["npm:a"] }));
		assert.deepEqual(sync().written, []);
		assert.deepEqual(readJson(settingsPath(home)).packages, ["npm:a"]);
	});
	test("does nothing when settings.json does not exist", () => {
		const { home, sync } = fixture({}, [], ["npm:old"]);
		assert.deepEqual(sync().written, []);
		assert.equal(existsSync(settingsPath(home)), false);
	});
});
