import { Context, Deferred, Layer } from "effect";

/** Completes when a client asks the runtime to stop. */
export class ShutdownSignal extends Context.Service<ShutdownSignal, Deferred.Deferred<void>>()(
	"@upstreamhq/cli/control/ShutdownSignal",
) {
	static readonly layer = Layer.effect(ShutdownSignal, Deferred.make<void>());
}
