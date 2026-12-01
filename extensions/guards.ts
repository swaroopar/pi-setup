import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { guardsCommandMessage, parseGuardsSwitch, type GuardsSwitch } from "../policy/guards-switch.ts";
import { GUARDS_SWITCH_ENTRY, guardsSwitchesInSession } from "./lib/pi-gate.ts";

const GUARDS_CHOICES = ["on", "off"] as const;
const GRILL_CHOICES = ["yes", "no"] as const;

async function askGuardsSwitch(ui: { select(title: string, options: string[]): Promise<string | undefined> }): Promise<GuardsSwitch> {
	const guards = await ui.select("Guards on or off for this pi session?", [...GUARDS_CHOICES]);
	if (guards === undefined) return "on";
	if (guards === "off") return "off";
	const grill = await ui.select("Require grill-me before changes in this session?", [...GRILL_CHOICES]);
	return grill === "no" ? "no-grill" : "on";
}

export default function (pi: ExtensionAPI) {
	pi.registerCommand("guards", {
		description: "Turn the agent guards (require-skills, no-comments, no-auto-workflow) on, on without grill-me, or off in this pi session: /guards on | no-grill | off",
		handler: async (args, ctx) => {
			const guardsSwitch = parseGuardsSwitch(args);
			if (guardsSwitch) pi.appendEntry(GUARDS_SWITCH_ENTRY, guardsSwitch);
			ctx.ui.notify(guardsCommandMessage("pi", args), "info");
		},
	});

	pi.on("session_start", async (_event, ctx) => {
		if (!ctx.hasUI || guardsSwitchesInSession(ctx).length > 0) return;
		const guardsSwitch = await askGuardsSwitch(ctx.ui);
		pi.appendEntry(GUARDS_SWITCH_ENTRY, guardsSwitch);
		ctx.ui.notify(guardsCommandMessage("pi", guardsSwitch), "info");
	});
}
