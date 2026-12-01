import { guardsOn, parseGuardsSwitch, type GuardsSwitch } from "../../policy/guards-switch.ts";

export const GUARDS_SWITCH_ENTRY = "guards-switch";

type SessionEntry = { type?: string; customType?: string; data?: unknown };
type SessionContext = { sessionManager?: { getBranch(): SessionEntry[] } };

export function guardsSwitchesInSession(ctx: SessionContext | undefined): GuardsSwitch[] {
	return (ctx?.sessionManager?.getBranch() ?? []).flatMap((entry): GuardsSwitch[] => {
		const isSwitchEntry = entry.type === "custom" && entry.customType === GUARDS_SWITCH_ENTRY;
		const guardsSwitch = isSwitchEntry ? parseGuardsSwitch(String(entry.data ?? "")) : undefined;
		return guardsSwitch ? [guardsSwitch] : [];
	});
}

function guardsOnInSession(ctx: SessionContext | undefined): boolean {
	try {
		return guardsOn(guardsSwitchesInSession(ctx));
	} catch {
		return true;
	}
}

type ConfirmContext = { hasUI?: boolean; ui?: { confirm(title: string, message: string): Promise<boolean> } };
type Block = { block: true; reason: string };

export function failureReason(name: string, error: unknown): string {
	return `${name} extension failed, so it can't check this call: ${error instanceof Error ? error.message : error}`;
}

export async function blockUnlessConfirmed(ctx: ConfirmContext, guardName: string, reason: string): Promise<Block | undefined> {
	if (!ctx.hasUI || !ctx.ui) return { block: true, reason };
	const allowed = await ctx.ui.confirm(`${guardName}: allow this call anyway?`, reason);
	return allowed ? undefined : { block: true, reason: `The user declined. ${reason}` };
}

export function whenPiGuardsOn<Event, Context extends SessionContext, Result>(
	handler: (event: Event, ctx: Context) => Promise<Result>,
): (event: Event, ctx: Context) => Promise<Result | undefined> {
	return async (event, ctx) => (guardsOnInSession(ctx) ? handler(event, ctx) : undefined);
}
