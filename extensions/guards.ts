import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { guardsCommandMessage, parseGuardsSwitch, type GuardsSwitch } from "../policy/guards-switch.ts";
import { GUARDS_SWITCH_ENTRY, guardsSwitchesInSession } from "./lib/pi-gate.ts";

const GUARDS_CHOICES: GuardsSwitch[] = ["on", "off"];

export default function (pi: ExtensionAPI) {
	pi.registerCommand("guards", {
		description: "Turn the agent guards (require-skills, no-comments, no-auto-workflow) on or off in this pi session: /guards on | off",
		handler: async (args, ctx) => {
			const guardsSwitch = parseGuardsSwitch(args);
			if (guardsSwitch) pi.appendEntry(GUARDS_SWITCH_ENTRY, guardsSwitch);
			ctx.ui.notify(guardsCommandMessage("pi", args), "info");
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI || guardsSwitchesInSession(ctx).length > 0) return;
		const choice = await ctx.ui.select("Guards on or off for this pi session?", GUARDS_CHOICES);
		const guardsSwitch = parseGuardsSwitch(choice ?? "") ?? "on";
		pi.appendEntry(GUARDS_SWITCH_ENTRY, guardsSwitch);
		ctx.ui.notify(guardsCommandMessage("pi", guardsSwitch), "info");
	});
}
