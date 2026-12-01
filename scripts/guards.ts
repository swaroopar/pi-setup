import { guardsCommandMessage } from "../policy/guards-switch.ts";

console.log(guardsCommandMessage("claude", process.argv.slice(2).join(" ")));
