import { Effect, Schema } from "effect";
import { Yaml } from "effect/encoding";

import { GroupScopeSchema } from "@upstreamhq/contracts";

export const CONFIG_FILE = "upstream.yaml";

const NameSchema = Schema.String.check(
	Schema.isPattern(/^[a-z0-9][a-z0-9._-]*$/i, {
		message: "Expected letters, digits, '.', '_' or '-', starting with a letter or digit",
	}),
);

const FallbackSchema = Schema.String.check(
	Schema.makeFilter((value: string) => {
		const url = URL.parse(value);
		if (url === null || !["http:", "https:"].includes(url.protocol))
			return "Expected an http or https URL";
		if (url.username !== "" || url.password !== "") return "Expected a URL without credentials";
		return undefined;
	}),
);

const ServiceSchema = Schema.Struct({
	command: Schema.NonEmptyString,
	fallback: FallbackSchema,
	groups: Schema.optionalKey(Schema.Array(NameSchema)),
});

const ConfigSchema = Schema.Struct({
	name: NameSchema,
	namespace: Schema.optionalKey(NameSchema),
	groups: Schema.optionalKey(Schema.Struct({ scope: Schema.optionalKey(GroupScopeSchema) })),
	services: Schema.Record(NameSchema, ServiceSchema),
}).check(
	Schema.makeFilter((config) =>
		config.groups?.scope === "namespace" && config.namespace === undefined
			? "The namespace group scope needs a namespace"
			: undefined,
	),
);

export type UpstreamConfig = typeof ConfigSchema.Type;

const decodeConfig = Schema.decodeUnknownEffect(ConfigSchema, { onExcessProperty: "error" });

export const parseConfig = Effect.fnUntraced(function* (text: string) {
	return yield* decodeConfig(yield* Effect.fromResult(Yaml.parse(text)));
});
