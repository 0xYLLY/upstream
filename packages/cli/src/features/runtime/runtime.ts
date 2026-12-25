import { Context, Effect, Exit, Layer, Scope, Semaphore, Stream, SubscriptionRef } from "effect";
import type { FileSystem, Path } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { InstanceNotFound, PROTOCOL_VERSION, RepositoryError } from "@upstreamhq/contracts";
import type {
	Checkout,
	ConfigurationError,
	Group,
	Instance,
	LogEntry,
	Snapshot,
	StartError,
} from "@upstreamhq/contracts";
import packageJson from "../../../package.json" with { type: "json" };
import { makeInstance } from "../instances";
import type { LocalPorts, SupervisedInstance } from "../instances";
import { discoverRepository } from "../repositories";
import type { DiscoveredCheckout, DiscoveredRepository, UpstreamConfig } from "../repositories";
import { Gateway, RouteTable } from "../routing";
import { makeGroup } from "./groups";
import { makeInstanceId } from "./instance-id";

type RegisteredRepository = DiscoveredRepository & { problem: string | null };

type RegisteredInstance = {
	id: string;
	repositoryId: string;
	checkout: DiscoveredCheckout;
	service: string;
	config: UpstreamConfig;
	definition: UpstreamConfig["services"][string];
	scope: Scope.Closeable;
	supervisor: SupervisedInstance;
};

const nameOf = (repository: DiscoveredRepository) => {
	const main = repository.checkouts.find((checkout) => checkout.isMain);
	const configured = main?.config ?? repository.checkouts.find(({ config }) => config)?.config;
	return configured?.name ?? main?.name ?? repository.path;
};

const toCheckout = (discovered: DiscoveredCheckout): Checkout => {
	const { id, name, path, branch, isMain, problem } = discovered;
	return { id, name, path, branch, isMain, problem };
};

export class Runtime extends Context.Service<
	Runtime,
	{
		readonly snapshot: Effect.Effect<Snapshot>;
		/** Emits the current snapshot, then a new one after each change. */
		readonly changes: Stream.Stream<Snapshot>;
		/** Adds the repository that contains the directory, with all of its worktrees. */
		register(directory: string): Effect.Effect<Snapshot, RepositoryError>;
		/**
		 * Reads worktrees and configuration again. Instances whose service is gone are stopped.
		 * What cannot be read keeps its instances, but they cannot start until a later refresh.
		 */
		readonly refresh: Effect.Effect<Snapshot>;
		start(
			id: string,
		): Effect.Effect<Instance, InstanceNotFound | ConfigurationError | StartError>;
		stop(id: string): Effect.Effect<Instance, InstanceNotFound>;
		restart(
			id: string,
		): Effect.Effect<Instance, InstanceNotFound | ConfigurationError | StartError>;
		logs(
			id: string,
			options: { isFollowing: boolean },
		): Effect.Effect<Stream.Stream<LogEntry>, InstanceNotFound>;
	}
>()("@upstreamhq/cli/runtime/Runtime") {
	static readonly layer = Layer.effect(
		Runtime,
		Effect.gen(function* () {
			const gateway = yield* Gateway;
			const routes = yield* RouteTable;
			const platform = yield* Effect.context<
				| ChildProcessSpawner.ChildProcessSpawner
				| FileSystem.FileSystem
				| LocalPorts
				| Path.Path
			>();
			// Stop processes together, so that shutdown takes as long as the slowest one.
			const instancesScope = yield* Scope.fork(yield* Effect.scope, "parallel");

			const revision = yield* SubscriptionRef.make(0);
			const notify = SubscriptionRef.update(revision, (value) => value + 1);
			const registration = yield* Semaphore.make(1);
			const repositories = new Map<string, RegisteredRepository>();
			const instances = new Map<string, RegisteredInstance>();

			const groupsOf = (instance: RegisteredInstance) => {
				const repository = repositories.get(instance.repositoryId);
				if (repository === undefined) return [];
				const names = new Set(instance.definition.groups);
				return [...names].map((name) =>
					makeGroup({
						repositoryId: repository.id,
						repositoryName: nameOf(repository),
						config: instance.config,
						name,
					}),
				);
			};

			const configurationProblemOf = (id: string) => {
				const instance = instances.get(id);
				// A request can still hold an instance that a refresh has just removed.
				if (instance === undefined) return "The service is no longer configured";
				return (
					repositories.get(instance.repositoryId)?.problem ?? instance.checkout.problem
				);
			};

			const describe = Effect.fnUntraced(function* (instance: RegisteredInstance) {
				return {
					id: instance.id,
					repositoryId: instance.repositoryId,
					checkoutId: instance.checkout.id,
					groupIds: groupsOf(instance).map((group) => group.id),
					service: instance.service,
					command: instance.definition.command,
					fallback: instance.definition.fallback,
					url: gateway.urlOf(instance.id),
					target: yield* instance.supervisor.target,
					process: yield* instance.supervisor.process,
					configurationProblem: configurationProblemOf(instance.id),
				} satisfies Instance;
			});

			const snapshot = Effect.gen(function* () {
				const registered = [...instances.values()];
				const groups = new Map<string, Group>(
					registered.flatMap(groupsOf).map((group) => [group.id, group]),
				);
				return {
					runtime: { protocolVersion: PROTOCOL_VERSION, version: packageJson.version },
					repositories: [...repositories.values()].map((repository) => ({
						id: repository.id,
						name: nameOf(repository),
						namespace:
							repository.checkouts.find(({ config }) => config?.namespace)?.config
								?.namespace ?? null,
						path: repository.path,
						checkouts: repository.checkouts.map(toCheckout),
						problem: repository.problem,
					})),
					groups: [...groups.values()],
					instances: yield* Effect.forEach(registered, describe),
				} satisfies Snapshot;
			});

			const removeInstance = Effect.fnUntraced(function* (instance: RegisteredInstance) {
				instances.delete(instance.id);
				yield* routes.unregister(gateway.hostnameOf(instance.id));
				yield* Scope.close(instance.scope, Exit.void);
			});

			const putInstance = Effect.fnUntraced(function* (
				details: Omit<RegisteredInstance, "scope" | "supervisor">,
			) {
				const { command, fallback } = details.definition;
				const definition = { command, fallback, cwd: details.checkout.path };
				const existing = instances.get(details.id);
				if (existing !== undefined) {
					yield* existing.supervisor.redefine(definition);
					instances.set(details.id, { ...existing, ...details });
					return;
				}

				const scope = yield* Scope.fork(instancesScope);
				const supervisor = yield* makeInstance({
					definition,
					configurationProblem: Effect.sync(() => configurationProblemOf(details.id)),
					onChange: notify,
				}).pipe(Scope.provide(scope));
				instances.set(details.id, { ...details, scope, supervisor });
				yield* routes.register(gateway.hostnameOf(details.id), supervisor.target);
			});

			const putRepository = Effect.fnUntraced(function* (discovered: DiscoveredRepository) {
				const previous = repositories.get(discovered.id);
				const checkouts = discovered.checkouts.map((checkout) => {
					const known = previous?.checkouts.find(({ id }) => id === checkout.id);
					// An unreadable file must not stop services that already run.
					return checkout.config === null && known !== undefined
						? { ...checkout, config: known.config }
						: checkout;
				});
				const definitions = checkouts.flatMap((checkout) => {
					const { config } = checkout;
					if (config === null) return [];
					return Object.entries(config.services).map(([service, definition]) => ({
						id: makeInstanceId(service, checkout),
						repositoryId: discovered.id,
						checkout,
						service,
						config,
						definition,
					}));
				});
				const currentIds = new Set(definitions.map(({ id }) => id));
				const removed = [...instances.values()].filter(
					({ id, repositoryId }) => repositoryId === discovered.id && !currentIds.has(id),
				);
				yield* Effect.forEach(definitions, putInstance);
				// Clearing the problem allows starts, so every instance needs its new command first.
				repositories.set(discovered.id, { ...discovered, checkouts, problem: null });
				yield* Effect.forEach(removed, removeInstance, { concurrency: "unbounded" });
			});

			const refreshRepository = (repository: RegisteredRepository) =>
				discoverRepository(repository.path).pipe(
					// Without its own `.git`, Git answers for a repository in a parent directory.
					Effect.filterOrFail(
						({ id }) => id === repository.id,
						({ path }) =>
							new RepositoryError({
								message: `${repository.path} is no longer a Git repository of its own. Git found ${path} instead.`,
							}),
					),
					Effect.flatMap(putRepository),
					Effect.catch((error) =>
						Effect.sync(() =>
							repositories.set(repository.id, {
								...repository,
								problem: error.message,
							}),
						),
					),
				);

			const find = (id: string) =>
				Effect.suspend(() => {
					const instance = instances.get(id);
					return instance === undefined
						? Effect.fail(
								new InstanceNotFound({ message: `No instance has the id ${id}` }),
							)
						: Effect.succeed(instance);
				});

			const control = <E>(
				id: string,
				action: (supervisor: SupervisedInstance) => Effect.Effect<void, E>,
			) =>
				find(id).pipe(
					Effect.tap(({ supervisor }) => action(supervisor)),
					Effect.flatMap(describe),
				);

			return Runtime.of({
				snapshot,
				changes: SubscriptionRef.changes(revision).pipe(
					Stream.buffer({ capacity: 1, strategy: "sliding" }),
					Stream.mapEffect(() => snapshot),
				),
				register: (directory) =>
					discoverRepository(directory).pipe(
						Effect.flatMap(putRepository),
						Effect.uninterruptible,
						registration.withPermit,
						Effect.andThen(notify),
						Effect.andThen(snapshot),
						Effect.provide(platform),
					),
				refresh: Effect.suspend(() =>
					Effect.forEach([...repositories.values()], refreshRepository),
				).pipe(
					Effect.uninterruptible,
					registration.withPermit,
					Effect.andThen(notify),
					Effect.andThen(snapshot),
					Effect.provide(platform),
				),
				start: (id) => control(id, (supervisor) => supervisor.start),
				stop: (id) => control(id, (supervisor) => supervisor.stop),
				restart: (id) => control(id, (supervisor) => supervisor.restart),
				logs: (id, options) =>
					find(id).pipe(Effect.map(({ supervisor }) => supervisor.logs(options))),
			});
		}),
	);
}
