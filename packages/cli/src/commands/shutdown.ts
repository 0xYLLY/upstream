import { Command } from "effect/cli";

import { portFlag } from "./flags";
import { withClient } from "./with-client";

export const shutdown = Command.make("shutdown", { port: portFlag }, ({ port }) =>
	withClient(port, (client) => client.runtime.shutdown()),
).pipe(Command.withDescription("Stop the runtime and every process it started"));
