import { homedir } from "node:os";
import { basename, isAbsolute, resolve } from "node:path";

export type ShellEffects = { commitDirs: string[]; writeTargets: string[] | "unknown" };

type Word = { kind: "word"; text: string; dynamic: boolean; tildeExpandable: boolean };
type Operator = { kind: "op"; text: string };
type Token = Word | Operator;
type Target = string | undefined;
type CommandEffects = { commitDirs: string[]; targets: Target[] };

const OPERATORS = ["<<<", "&>>", "&&", "||", ">>", ">|", "&>", ">&", "<<", ";", "|", "&", "(", ")", ">", "<", "\n"];
const SEQUENCE_SEPARATORS = new Set(["&&", "||", ";", "&", "\n"]);
const FILE_REDIRECTS = new Set([">", ">>", ">|", "&>", "&>>"]);
const INPUT_REDIRECTS = new Set(["<", "<<<"]);
const FD_DUPLICATE_RE = /^(\d+|-)$/;

const PLAIN_PREFIXES = new Set(["rtk", "proxy", "command", "exec", "nohup", "time", "builtin"]);
const SUDO_OPTIONS_WITH_VALUE = new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-U", "-r", "-t"]);
const ENV_OPTIONS_WITH_VALUE = new Set(["-u", "--unset", "-C", "--chdir"]);
const UV_RUN_OPTIONS_WITH_VALUE = new Set(["--with", "--python", "-p", "--project", "--directory", "--package"]);
const XARGS_OPTIONS_WITH_VALUE = new Set(["-n", "-I", "-L", "-P", "-d", "-s", "-E", "-a", "-J", "-R", "-S", "--max-args", "--max-lines", "--max-procs", "--delimiter", "--max-chars", "--arg-file", "--process-slot-var"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish", "ash"]);
const COMMAND_RUNNERS = new Set(["xargs", "find", "eval", "watch"]);
const FIND_EXEC_FLAGS = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const FIND_PLACEHOLDER = "{}";
const FIND_EXEC_TERMINATORS = new Set([";", "+"]);
type WrapperSpec = { optionsWithValue: Set<string>; leadingOperands: number };
const COMMAND_WRAPPERS: Record<string, WrapperSpec> = {
	timeout: { optionsWithValue: new Set(["-s", "--signal", "-k", "--kill-after"]), leadingOperands: 1 },
	nice: { optionsWithValue: new Set(["-n", "--adjustment"]), leadingOperands: 0 },
	ionice: { optionsWithValue: new Set(["-c", "--class", "-n", "--classdata", "-p", "--pid", "-P", "--pgid", "-u", "--uid"]), leadingOperands: 0 },
	stdbuf: { optionsWithValue: new Set(["-i", "--input", "-o", "--output", "-e", "--error"]), leadingOperands: 0 },
};

const WRITES_EVERY_ARGUMENT = new Set(["rm", "rmdir", "touch", "mkdir", "truncate", "tee", "mv"]);
const WRITES_LAST_ARGUMENT = new Set(["cp", "ln", "install", "rsync"]);
const IN_PLACE_EDITORS = new Set(["sed", "perl"]);
const OPAQUE_WRITERS = new Set(["patch", "dd"]);
const OPTIONS_WITH_VALUE: Record<string, Set<string>> = {
	truncate: new Set(["-s", "--size", "-r", "--reference"]),
	touch: new Set(["-t", "-d", "-r", "--reference", "--date"]),
	mkdir: new Set(["-m", "--mode"]),
	install: new Set(["-m", "-o", "-g", "--mode", "--owner", "--group"]),
	cp: new Set(["-t", "--target-directory"]),
	mv: new Set(["-t", "--target-directory"]),
	sed: new Set(["-e", "-f", "-E", "--expression", "--file"]),
	perl: new Set(["-e", "-E", "-I", "-M"]),
};
const TARGET_DIRECTORY_OPTIONS = new Set(["-t", "--target-directory"]);
const SCRIPT_OPTIONS = new Set(["-e", "-f", "-E", "--expression", "--file"]);
const IN_PLACE_FLAG_RE = /^-\w*i|^--in-place/;
const GIT_READ_ONLY_SUBCOMMANDS = new Set(["log", "status", "diff", "show", "ls-files", "ls-tree", "rev-parse", "rev-list", "blame", "grep", "describe", "cat-file", "shortlog"]);
const SED_COMMAND_WRITE_RE = /(?:^|[\d$!,;{}\s\/])\s*[wWe](?:\s|$)/;
const SED_EXPRESSION_OPTION_RE = /^(?:--expression=|-e)/;
const SED_SUBSTITUTE_WRITE_RE = /^s(.).*\1.*\1[a-zA-Z0-9]*[we]/;
const SED_SCRIPT_FILE_OPTION_RE = /^(?:-[a-zA-Z]*f|--file)/;
const GIT_OUTPUT_OR_PAGER_OPTION_RE = /^(?:-o|-O|--ou|--open)/;
const SHORT_OPTION_CLUSTER_RE = /^-[A-Za-z0-9]{2,}$/;
const SHELL_SCRIPT_OPTION_RE = /^-[A-Za-z]*c$/;
const ENV_ASSIGNMENT_RE = /^\w+=/;

const GIT_WRITE_SUBCOMMANDS = new Set(["apply", "checkout", "restore", "reset", "stash", "mv", "rm", "am", "cherry-pick", "merge", "rebase", "pull", "switch", "clean"]);
const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);

const PYTHON_RE = /^(?:\S*\/)?python3?(?:\.\d+)?$/;
const PYTHON_WRITE_RE =
	/open\(.*?,\s*(?:mode\s*=\s*)?['"](?:[wax]|r\+)[bt+]*['"]|\.write_text\(|\.write_bytes\(|os\.(?:remove|unlink|rename|replace|makedirs|mkdir|rmdir)\(|\.unlink\(|shutil\.|subprocess|os\.(?:system|popen|exec\w*|spawn\w*)\(/;
const HOME_VARIABLE_RE = /^\$(?:HOME|\{HOME\})(?=\/|$)/;
const DYNAMIC_RE = /[$`]/;
const DOUBLE_QUOTE_ESCAPABLE = new Set(['"', "\\", "$", "`"]);

function readHeredocDelimiter(command: string, start: number): { delimiter: string; allowsTabs: boolean; end: number } {
	const match = /^(-?)\s*(['"]?)(\w+)\2/.exec(command.slice(start));
	if (!match) return { delimiter: "", allowsTabs: false, end: start };
	return { delimiter: match[3], allowsTabs: match[1] === "-", end: start + match[0].length };
}

function skipHeredocBodies(command: string, start: number, heredocs: { delimiter: string; allowsTabs: boolean }[]): number {
	let position = start;
	for (const { delimiter, allowsTabs } of heredocs) {
		const closing = new RegExp(`^${allowsTabs ? "\\t*" : ""}${delimiter}$`, "m").exec(command.slice(position));
		position = closing ? position + closing.index + closing[0].length + 1 : command.length;
	}
	return position;
}

function tokenize(command: string): Token[] {
	const tokens: Token[] = [];
	const pendingHeredocs: { delimiter: string; allowsTabs: boolean }[] = [];
	let word = "";
	let inWord = false;
	let dynamic = false;
	let tildeExpandable = false;
	const startWord = (unquoted: boolean) => {
		if (!inWord) tildeExpandable = unquoted;
		inWord = true;
	};
	const flush = () => {
		if (inWord) tokens.push({ kind: "word", text: word, dynamic, tildeExpandable });
		word = "";
		inWord = false;
		dynamic = false;
		tildeExpandable = false;
	};
	let i = 0;
	while (i < command.length) {
		const char = command[i];
		if (char === " " || char === "\t") {
			flush();
			i++;
		} else if (char === "\\" && command[i + 1] === "\n") {
			i += 2;
		} else if (char === "\\") {
			startWord(false);
			word += command[i + 1] ?? "";
			i += 2;
		} else if (char === "'") {
			startWord(false);
			const end = command.indexOf("'", i + 1);
			word += command.slice(i + 1, end < 0 ? undefined : end);
			i = end < 0 ? command.length : end + 1;
		} else if (char === '"') {
			startWord(false);
			i++;
			while (i < command.length && command[i] !== '"') {
				if (command[i] === "\\" && DOUBLE_QUOTE_ESCAPABLE.has(command[i + 1])) {
					word += command[i + 1];
					i += 2;
				} else {
					dynamic ||= DYNAMIC_RE.test(command[i]);
					word += command[i++];
				}
			}
			i++;
		} else {
			const operator = OPERATORS.find((op) => command.startsWith(op, i));
			if (!operator) {
				startWord(true);
				dynamic ||= DYNAMIC_RE.test(char);
				word += char;
				i++;
				continue;
			}
			if ((operator.startsWith(">") || operator.startsWith("&>")) && /^\d+$/.test(word)) {
				word = "";
				inWord = false;
			}
			flush();
			tokens.push({ kind: "op", text: operator });
			i += operator.length;
			if (operator === "<<") {
				const heredoc = readHeredocDelimiter(command, i);
				if (heredoc.delimiter) pendingHeredocs.push(heredoc);
				i = heredoc.end;
			} else if (operator === "\n" && pendingHeredocs.length) {
				i = skipHeredocBodies(command, i, pendingHeredocs.splice(0));
			}
		}
	}
	flush();
	return tokens;
}

function expandPath(word: Word | undefined, dir: string | undefined): Target {
	if (!word) return undefined;
	let text = word.text;
	if (word.tildeExpandable && (text === "~" || text.startsWith("~/"))) text = homedir() + text.slice(1);
	if (word.dynamic) text = text.replace(HOME_VARIABLE_RE, homedir());
	if (word.dynamic && DYNAMIC_RE.test(text)) return undefined;
	if (text.includes(FIND_PLACEHOLDER)) return undefined;
	if (isAbsolute(text)) return text;
	return dir === undefined ? undefined : resolve(dir, text);
}

function splitOptions(args: Word[], optionsWithValue: Set<string> = new Set()) {
	const positional: Word[] = [];
	const values = new Map<string, Word>();
	for (let i = 0; i < args.length; i++) {
		const text = args[i].text;
		if (text === "--") {
			positional.push(...args.slice(i + 1));
			break;
		}
		const [flag, attached] = text.startsWith("--") ? text.split("=", 2) : [text, undefined];
		if (optionsWithValue.has(flag)) {
			const value = attached !== undefined ? { ...args[i], text: attached } : args[++i];
			if (value) values.set(flag, value);
		} else if (!text.startsWith("-") || text === "-") positional.push(args[i]);
	}
	return { positional, values };
}

function countLeadingOptions(args: Word[], optionsWithValue: Set<string>): number {
	let i = 0;
	while (i < args.length && args[i].text.startsWith("-") && args[i].text !== "-") {
		i += takesSeparateValue(args[i].text, optionsWithValue) ? 2 : 1;
	}
	return i;
}

function takesSeparateValue(option: string, optionsWithValue: Set<string>): boolean {
	if (optionsWithValue.has(option)) return true;
	return SHORT_OPTION_CLUSTER_RE.test(option) && optionsWithValue.has(`-${option.at(-1)}`);
}

function shellScriptOptionIndex(args: Word[]): number {
	return args.findIndex((arg) => SHELL_SCRIPT_OPTION_RE.test(arg.text));
}

function stripPrefixes(words: Word[]): Word[] {
	let rest = words;
	for (;;) {
		const name = rest[0]?.text;
		if (name === undefined) return rest;
		if (PLAIN_PREFIXES.has(name) || ENV_ASSIGNMENT_RE.test(name)) rest = rest.slice(1);
		else if (name === "sudo" || name === "env") {
			const optionsWithValue = name === "sudo" ? SUDO_OPTIONS_WITH_VALUE : ENV_OPTIONS_WITH_VALUE;
			let i = 1;
			while (i < rest.length && (rest[i].text.startsWith("-") || (name === "env" && ENV_ASSIGNMENT_RE.test(rest[i].text)))) {
				i += optionsWithValue.has(rest[i].text) ? 2 : 1;
			}
			rest = rest.slice(i);
		} else if (COMMAND_WRAPPERS[basename(name)]) {
			const spec = COMMAND_WRAPPERS[basename(name)];
			const operandsStart = 1 + countLeadingOptions(rest.slice(1), spec.optionsWithValue);
			rest = rest.slice(operandsStart + spec.leadingOperands);
		} else if (name === "uv" && rest[1]?.text === "run") {
			let i = 2;
			while (i < rest.length && rest[i].text.startsWith("-")) i += UV_RUN_OPTIONS_WITH_VALUE.has(rest[i].text) ? 2 : 1;
			rest = rest.slice(i);
		} else return rest;
	}
}

function gitEffects(args: Word[], dir: string | undefined, cwd: string): CommandEffects {
	let gitDir = dir;
	let workTree: Target | null = null;
	let i = 0;
	while (i < args.length && args[i].text.startsWith("-")) {
		const text = args[i].text;
		if (text === "-C") gitDir = expandPath(args[i + 1], gitDir);
		else if (text.startsWith("-C")) gitDir = expandPath({ ...args[i], text: text.slice(2) }, gitDir);
		else if (text === "--work-tree") workTree = expandPath(args[i + 1], gitDir);
		else if (text.startsWith("--work-tree=")) workTree = expandPath({ ...args[i], text: text.slice(12) }, gitDir);
		i += GIT_OPTIONS_WITH_VALUE.has(text) ? 2 : 1;
	}
	const subcommand = args[i]?.text ?? "";
	if (subcommand === "commit") return { commitDirs: [gitDir ?? cwd], targets: [] };
	if (GIT_WRITE_SUBCOMMANDS.has(subcommand)) return { commitDirs: [], targets: [workTree === null ? gitDir : workTree] };
	return { commitDirs: [], targets: [] };
}

function inPlaceTargets(name: string, args: Word[], dir: string | undefined): Target[] {
	if (!args.some((arg) => IN_PLACE_FLAG_RE.test(arg.text))) return [];
	const files = splitOptions(args, OPTIONS_WITH_VALUE[name]).positional.filter((arg) => arg.text !== "");
	const hasScriptOption = args.some((arg) => SCRIPT_OPTIONS.has(arg.text));
	return (hasScriptOption ? files : files.slice(1)).map((arg) => expandPath(arg, dir));
}

function alwaysWrites(words: Word[]): boolean {
	const name = basename(words[0].text);
	const editsInPlace = IN_PLACE_EDITORS.has(name) && words.slice(1).some((arg) => IN_PLACE_FLAG_RE.test(arg.text));
	const runsSedProgram = name === "sed" && words.slice(1).some((arg) => SED_COMMAND_WRITE_RE.test(arg.text.replace(SED_EXPRESSION_OPTION_RE, "")) || SED_SUBSTITUTE_WRITE_RE.test(arg.text) || SED_SCRIPT_FILE_OPTION_RE.test(arg.text));
	const runsPython = PYTHON_RE.test(name);
	return WRITES_EVERY_ARGUMENT.has(name) || WRITES_LAST_ARGUMENT.has(name) || OPAQUE_WRITERS.has(name) || editsInPlace || runsSedProgram || runsPython;
}

const WATCH_OPTIONS_WITH_VALUE = new Set(["-n", "--interval"]);

function joinedWord(words: Word[]): Word {
	return { kind: "word", text: words.map((word) => word.text).join(" "), dynamic: words.some((word) => word.dynamic), tildeExpandable: false };
}

function customReplaceString(xargsArgs: Word[]): string | undefined {
	for (let i = 0; i < xargsArgs.length; i++) {
		const text = xargsArgs[i].text;
		if (text === "-I" || text === "-J" || text === "--replace") return xargsArgs[i + 1]?.text;
		if (text.startsWith("-I") || text.startsWith("-J") || text.startsWith("-i") || text.startsWith("--replace=")) return text.replace(/^(-I|-J|-i|--replace=)/, "") || FIND_PLACEHOLDER;
	}
	return undefined;
}

function mergeEffects(effects: CommandEffects[]): CommandEffects {
	return { commitDirs: effects.flatMap((effect) => effect.commitDirs), targets: effects.flatMap((effect) => effect.targets) };
}

function findExecPayloads(findArgs: Word[]): Word[][] {
	const payloads: Word[][] = [];
	for (let i = 0; i < findArgs.length; i++) {
		if (!FIND_EXEC_FLAGS.has(findArgs[i].text)) continue;
		const end = findArgs.findIndex((arg, index) => index > i && FIND_EXEC_TERMINATORS.has(arg.text));
		payloads.push(findArgs.slice(i + 1, end < 0 ? undefined : end));
		if (end < 0) break;
		i = end;
	}
	return payloads;
}

const UNKNOWN_WRITE_EFFECTS: CommandEffects = { commitDirs: [], targets: [undefined] };

function nestedScriptEffects(script: Word | undefined, dir: string | undefined, cwd: string): CommandEffects {
	if (!script || script.dynamic) return { commitDirs: [cwd], targets: [undefined] };
	const nested = analyze(script.text, dir, cwd);
	return { commitDirs: nested.commitDirs, targets: nested.targets };
}

function delegatedGitEffects(gitArgs: Word[], dir: string | undefined, cwd: string): CommandEffects {
	const effects = gitEffects(gitArgs, dir, cwd);
	if (effects.commitDirs.length) return effects;
	const subcommand = gitArgs[countLeadingOptions(gitArgs, GIT_OPTIONS_WITH_VALUE)]?.text ?? "";
	const writesOutputFile = gitArgs.some((arg) => GIT_OUTPUT_OR_PAGER_OPTION_RE.test(arg.text));
	return GIT_READ_ONLY_SUBCOMMANDS.has(subcommand) && !writesOutputFile ? effects : UNKNOWN_WRITE_EFFECTS;
}

function delegatedCommandEffects(payload: Word[], dir: string | undefined, cwd: string, fullCommand: string, placeholder?: string): CommandEffects {
	const inner = stripPrefixes(payload);
	if (!inner.length) return { commitDirs: [], targets: [] };
	const name = basename(inner[0].text);
	const commandWords = payload.slice(0, payload.length - inner.length + 1);
	const commandIsUnknown = inner[0].dynamic || inner[0].text === FIND_PLACEHOLDER || commandWords.some((word) => word.text === placeholder);
	const runnerTakesPlaceholder = COMMAND_RUNNERS.has(name) && inner.some((word) => word.text === placeholder);
	if (commandIsUnknown || runnerTakesPlaceholder) return UNKNOWN_WRITE_EFFECTS;
	if (name === "eval" || name === "watch") return UNKNOWN_WRITE_EFFECTS;
	if (SHELLS.has(name) && shellScriptOptionIndex(inner) < 0) return UNKNOWN_WRITE_EFFECTS;
	if (SHELLS.has(name) || COMMAND_RUNNERS.has(name)) return commandEffects(inner, dir, cwd, fullCommand);
	if (alwaysWrites(inner)) return UNKNOWN_WRITE_EFFECTS;
	if (name === "git") return delegatedGitEffects(inner.slice(1), dir, cwd);
	const effects = commandEffects(inner, dir, cwd, fullCommand);
	return { commitDirs: effects.commitDirs, targets: effects.targets.length ? [undefined] : [] };
}

function commandEffects(words: Word[], dir: string | undefined, cwd: string, fullCommand: string): CommandEffects {
	const none: CommandEffects = { commitDirs: [], targets: [] };
	const name = basename(words[0].text);
	const args = words.slice(1);

	if (name === "git") return gitEffects(args, dir, cwd);
	if (SHELLS.has(name)) {
		const scriptOptionIndex = shellScriptOptionIndex(args);
		if (scriptOptionIndex < 0) return args.length ? UNKNOWN_WRITE_EFFECTS : none;
		const scriptIndex = scriptOptionIndex + 1 + countLeadingOptions(args.slice(scriptOptionIndex + 1), new Set());
		const script = args[scriptIndex];
		return nestedScriptEffects(script, dir, cwd);
	}
	if (name === "eval") return nestedScriptEffects(joinedWord(args), dir, cwd);
	if (name === "watch") {
		const commandWords = args.slice(countLeadingOptions(args, WATCH_OPTIONS_WITH_VALUE));
		return nestedScriptEffects(joinedWord(commandWords), dir, cwd);
	}
	if (name === "xargs") {
		const replaceString = customReplaceString(args);
		const effects = delegatedCommandEffects(args.slice(countLeadingOptions(args, XARGS_OPTIONS_WITH_VALUE)), dir, cwd, fullCommand, replaceString);
		const hasCustomPlaceholder = replaceString !== undefined && replaceString !== FIND_PLACEHOLDER;
		return hasCustomPlaceholder && effects.targets.length ? { ...effects, targets: [undefined] } : effects;
	}
	if (name === "find") {
		if (args.some((arg) => arg.text === "-delete")) return UNKNOWN_WRITE_EFFECTS;
		return mergeEffects(findExecPayloads(args).map((payload) => delegatedCommandEffects(payload, dir, cwd, fullCommand)));
	}
	if (name === "dd") {
		const output = args.find((arg) => arg.text.startsWith("of="));
		return output ? { commitDirs: [], targets: [expandPath({ ...output, text: output.text.slice(3) }, dir)] } : none;
	}
	if (OPAQUE_WRITERS.has(name)) return UNKNOWN_WRITE_EFFECTS;
	if (PYTHON_RE.test(name)) return PYTHON_WRITE_RE.test(fullCommand) ? UNKNOWN_WRITE_EFFECTS : none;
	if (IN_PLACE_EDITORS.has(name)) return { commitDirs: [], targets: inPlaceTargets(name, args, dir) };

	const { positional, values } = splitOptions(args, OPTIONS_WITH_VALUE[name]);
	const targetDirectory = [...TARGET_DIRECTORY_OPTIONS].map((option) => values.get(option)).find(Boolean);
	if (WRITES_EVERY_ARGUMENT.has(name)) {
		return { commitDirs: [], targets: [...positional, ...(targetDirectory ? [targetDirectory] : [])].map((arg) => expandPath(arg, dir)) };
	}
	if (WRITES_LAST_ARGUMENT.has(name)) {
		const destination = targetDirectory ?? positional.at(-1);
		return { commitDirs: [], targets: destination ? [expandPath(destination, dir)] : [] };
	}
	return none;
}

function findClosingParenthesis(command: string, start: number): number {
	let depth = 1;
	let i = start;
	while (i < command.length) {
		const char = command[i];
		if (char === "\\") i++;
		else if (char === "'") i = command.indexOf("'", i + 1) < 0 ? command.length : command.indexOf("'", i + 1);
		else if (char === "(") depth++;
		else if (char === ")" && --depth === 0) return i;
		i++;
	}
	return command.length;
}

function substitutionBodies(command: string): string[] {
	const bodies: string[] = [];
	let i = 0;
	let inDoubleQuotes = false;
	while (i < command.length) {
		const char = command[i];
		if (char === "\\") i += 2;
		else if (char === '"') {
			inDoubleQuotes = !inDoubleQuotes;
			i++;
		} else if (char === "'" && !inDoubleQuotes) i = command.indexOf("'", i + 1) < 0 ? command.length : command.indexOf("'", i + 1) + 1;
		else if (command[i + 1] === "(" && (char === "$" || char === "<" || char === ">")) {
			const end = findClosingParenthesis(command, i + 2);
			bodies.push(command.slice(i + 2, end));
			i += 2;
		} else if (char === "`") {
			let end = i + 1;
			while (end < command.length && command[end] !== "`") end += command[end] === "\\" ? 2 : 1;
			bodies.push(command.slice(i + 1, end));
			i = end + 1;
		} else i++;
	}
	return bodies;
}

function analyze(command: string, startDir: string | undefined, cwd: string): { commitDirs: string[]; targets: Target[] } {
	const commitDirs: string[] = [];
	const targets: Target[] = [];
	const dirStack: (string | undefined)[] = [];
	let dir = startDir;
	let words: Word[] = [];
	let previousSeparator = "";
	const tokens = tokenize(command);
	for (const body of substitutionBodies(command)) {
		const nested = analyze(body, startDir, cwd);
		commitDirs.push(...nested.commitDirs);
		targets.push(...nested.targets);
	}

	const finishCommand = (nextSeparator: string) => {
		const current = stripPrefixes(words);
		words = [];
		if (!current.length) return;
		if (basename(current[0].text) === "cd") {
			const inPipeline = previousSeparator === "|" || nextSeparator === "|";
			if (inPipeline) return;
			const destination = current[1];
			const changedTo = !destination ? homedir() : destination.text === "-" ? undefined : expandPath(destination, dir);
			dir = nextSeparator === "||" ? undefined : changedTo;
			return;
		}
		const effects = commandEffects(current, dir, cwd, command);
		commitDirs.push(...effects.commitDirs);
		targets.push(...effects.targets);
	};

	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.kind === "word") {
			words.push(token);
		} else if (FILE_REDIRECTS.has(token.text) || token.text === ">&") {
			const target = tokens[i + 1];
			if (target?.kind !== "word") continue;
			i++;
			if (token.text === ">&" && FD_DUPLICATE_RE.test(target.text)) continue;
			if (!target.text.startsWith("/dev/")) targets.push(expandPath(target, dir));
		} else if (INPUT_REDIRECTS.has(token.text)) {
			i++;
		} else if (token.text === "(") {
			finishCommand("(");
			dirStack.push(dir);
			previousSeparator = "(";
		} else if (token.text === ")") {
			finishCommand(")");
			if (dirStack.length) dir = dirStack.pop();
			previousSeparator = ")";
		} else if (token.text === "|" || SEQUENCE_SEPARATORS.has(token.text)) {
			finishCommand(token.text);
			previousSeparator = token.text;
		}
	}
	finishCommand("");
	return { commitDirs, targets };
}

export function shellEffects(command: string, cwd: string): ShellEffects {
	const { commitDirs, targets } = analyze(command, cwd, cwd);
	return { commitDirs, writeTargets: targets.includes(undefined) ? "unknown" : (targets as string[]) };
}
