import { Flag } from "effect/cli";

const DEFAULT_CONTROL_PORT = 4780;

export const portFlag = Flag.Int("port").pipe(
	Flag.withDescription("Port of the dashboard and its control API"),
	Flag.withDefault(DEFAULT_CONTROL_PORT),
);

export const jsonFlag = Flag.Boolean("json").pipe(
	Flag.withDescription("Print machine-readable output"),
	Flag.withDefault(false),
);
