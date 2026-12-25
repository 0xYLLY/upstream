import type { Snapshot } from "@upstreamhq/contracts";

/** Null shows every service. */
export type Filter = { kind: "repository" | "group"; id: string } | null;

type Props = {
	snapshot: Snapshot;
	filter: Filter;
	onFilter: (filter: Filter) => void;
};

export function Navigation(props: Props) {
	const { snapshot, filter, onFilter } = props;

	const { repositories, groups, instances } = snapshot;

	return (
		<nav aria-label={"Services"}>
			<button type={"button"} aria-current={filter === null} onClick={() => onFilter(null)}>
				All services <span className={"count"}>{instances.length}</span>
			</button>

			<h2>Repositories</h2>
			{repositories.map(({ id, name, namespace, path }) => (
				<button
					key={id}
					type={"button"}
					title={path}
					aria-current={filter?.id === id}
					onClick={() => onFilter({ kind: "repository", id })}
				>
					<span>
						{namespace !== null && <span className={"muted"}>{namespace}/</span>}
						{name}
					</span>
					<span className={"count"}>
						{instances.filter(({ repositoryId }) => repositoryId === id).length}
					</span>
				</button>
			))}

			{groups.length > 0 && <h2>Groups</h2>}
			{groups.map(({ id, name, owner }) => (
				<button
					key={id}
					type={"button"}
					aria-current={filter?.id === id}
					onClick={() => onFilter({ kind: "group", id })}
				>
					<span>
						{name} <span className={"muted"}>{owner ?? "global"}</span>
					</span>
					<span className={"count"}>
						{instances.filter(({ groupIds }) => groupIds.includes(id)).length}
					</span>
				</button>
			))}
		</nav>
	);
}
