import type { Group } from "@upstreamhq/contracts";
import type { UpstreamConfig } from "../repositories";

type Options = {
	repositoryId: string;
	repositoryName: string;
	config: UpstreamConfig;
	name: string;
};

/** Services share a group when their scope, its owner and the group name all match. */
export const makeGroup = (options: Options): Group => {
	const { repositoryId, repositoryName, config, name } = options;

	switch (config.groups?.scope ?? "repo") {
		case "repo":
			return {
				id: `repo:${repositoryId}/${name}`,
				name,
				scope: "repo",
				owner: repositoryName,
			};
		case "namespace":
			return {
				id: `namespace:${config.namespace}/${name}`,
				name,
				scope: "namespace",
				owner: config.namespace ?? null,
			};
		case "global":
			return { id: `global:${name}`, name, scope: "global", owner: null };
	}
};
