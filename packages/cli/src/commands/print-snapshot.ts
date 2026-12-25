import { Console, Effect, Schema } from "effect";

import { SnapshotSchema } from "@upstreamhq/contracts";
import type { Snapshot } from "@upstreamhq/contracts";

const encodeSnapshot = Schema.encodeEffect(Schema.fromJsonString(SnapshotSchema));

const formatSnapshot = (snapshot: Snapshot) => {
	const lines = snapshot.repositories.flatMap((repository) => [
		`${repository.name}  ${repository.path}`,
		...(repository.problem === null ? [] : [`  ! ${repository.problem}`]),
		...repository.checkouts.flatMap((checkout) => [
			`  ${checkout.name} (${checkout.branch ?? "detached"})`,
			...(checkout.problem === null ? [] : [`    ! ${checkout.problem}`]),
			...snapshot.instances.flatMap((instance) =>
				instance.checkoutId === checkout.id
					? [
							`    ${instance.id}`,
							`      ${instance.process.status}, served by ${instance.target.kind} (${instance.target.url})`,
							`      ${instance.url}`,
							...(instance.configurationProblem === null
								? []
								: [
										"      cannot start or restart until you fix the problem above",
									]),
						]
					: [],
			),
		]),
	]);
	return lines.length === 0
		? "No repositories. Add one with `upstream add <directory>`."
		: lines.join("\n");
};

export const printSnapshot = Effect.fnUntraced(function* (snapshot: Snapshot, isJson: boolean) {
	yield* Console.log(isJson ? yield* encodeSnapshot(snapshot) : formatSnapshot(snapshot));
});
