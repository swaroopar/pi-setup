import { readFileSync } from "node:fs";

export type ContentBlock = { type?: string; text?: string; id?: string; name?: string; input?: any; tool_use_id?: string; is_error?: boolean };
export type TranscriptEntry = { type?: string; isMeta?: boolean; isSidechain?: boolean; timestamp?: string; message?: { content?: unknown } };
export type SlashCommand = { name: string; args: string };

const COMMAND_START = "<command-name>";
const COMMAND_NAME_RE = /^\/?([\w:.-]+)<\/command-name>/;
const COMMAND_ARGS_RE = /<command-args>([\s\S]*?)<\/command-args>/;

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

export function blocksOf(entry: TranscriptEntry): ContentBlock[] {
	const content = entry.message?.content;
	if (Array.isArray(content)) return content.filter(isObject);
	return [{ type: "text", text: typeof content === "string" ? content : "" }];
}

export function readTranscript(path: string): TranscriptEntry[] {
	let text = "";
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return [];
	}
	return text.split("\n").flatMap((line) => {
		try {
			const entry: unknown = JSON.parse(line);
			return isObject(entry) && !(entry as TranscriptEntry).isSidechain ? [entry as TranscriptEntry] : [];
		} catch {
			return [];
		}
	});
}

function commandsInText(text: string): SlashCommand[] {
	return text.split(COMMAND_START).slice(1).flatMap((chunk) => {
		const name = chunk.match(COMMAND_NAME_RE)?.[1];
		return name ? [{ name, args: chunk.match(COMMAND_ARGS_RE)?.[1] ?? "" }] : [];
	});
}

export function slashCommandsIn(entry: TranscriptEntry): SlashCommand[] {
	if (entry.type !== "user" || entry.isMeta) return [];
	return blocksOf(entry).flatMap((block) => (block.type === "text" ? commandsInText(String(block.text ?? "")) : []));
}
