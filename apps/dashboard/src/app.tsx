import { Fragment, useState } from "react";

import type { Instance, Snapshot } from "@upstreamhq/contracts";
import { AddRepositoryForm } from "./components/add-repository-form";
import { CheckoutSection } from "./components/checkout-section";
import { InstanceRow } from "./components/instance-row";
import { LogPanel } from "./components/log-panel";
import { keepFilter, Navigation } from "./components/navigation";
import type { Filter } from "./components/navigation";
import { addRepository, controlInstance, refreshRepositories, useSnapshot } from "./runtime";

const matches = (instance: Instance, filter: Filter) => {
	if (filter === null) return true;
	return filter.kind === "repository"
		? instance.repositoryId === filter.id
		: instance.groupIds.includes(filter.id);
};

export function App() {
	const { snapshot, isConnected } = useSnapshot();

	if (snapshot === null) {
		return <p className={"empty"}>{isConnected ? "Loading…" : "Connecting to the runtime…"}</p>;
	}

	return <Dashboard isConnected={isConnected} snapshot={snapshot} />;
}

type DashboardProps = {
	isConnected: boolean;
	snapshot: Snapshot;
};

export function Dashboard(props: DashboardProps) {
	const { isConnected, snapshot } = props;

	const [filter, setFilter] = useState<Filter>(null);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);

	const keptFilter = keepFilter(filter, snapshot);
	// Store the reset, or the old filter would apply again when its group comes back.
	if (keptFilter !== filter) setFilter(keptFilter);

	const selected = snapshot.instances.find(({ id }) => id === selectedId);
	const visible = snapshot.instances.filter((instance) => matches(instance, filter));

	async function report(request: Promise<string | null>) {
		setFailure(await request);
	}

	return (
		<div className={"layout"} data-has-logs={selected !== undefined}>
			<header className={"top"}>
				<h1>Upstream</h1>
				<span className={"connection"} data-connected={isConnected} role={"status"}>
					{isConnected ? "Connected" : "Disconnected"}
				</span>
				<AddRepositoryForm onAdd={(path) => void report(addRepository(path))} />
				<button type={"button"} onClick={() => void report(refreshRepositories())}>
					Refresh
				</button>
			</header>

			<Navigation snapshot={snapshot} filter={filter} onFilter={setFilter} />

			<main>
				{failure !== null && (
					<p className={"problem"} role={"alert"}>
						{failure}
					</p>
				)}
				{snapshot.repositories.length === 0 && (
					<p className={"empty"}>
						No repositories yet. Add one above or run <code>upstream add</code>.
					</p>
				)}
				{snapshot.repositories.flatMap((repository) => {
					if (filter?.kind === "repository" && filter.id !== repository.id) return [];

					const sections = repository.checkouts.flatMap((checkout) => {
						const instances = visible.filter(
							({ checkoutId }) => checkoutId === checkout.id,
						);
						if (instances.length === 0 && filter?.kind === "group") return [];

						return (
							<CheckoutSection
								key={checkout.id}
								repository={repository}
								checkout={checkout}
							>
								{instances.map((instance) => (
									<InstanceRow
										key={instance.id}
										isSelected={instance.id === selectedId}
										instance={instance}
										onAction={(action) =>
											void report(controlInstance(instance.id, action))
										}
										onSelect={() =>
											setSelectedId(
												instance.id === selectedId ? null : instance.id,
											)
										}
									/>
								))}
							</CheckoutSection>
						);
					});
					if (sections.length === 0 && filter?.kind === "group") return [];

					return (
						<Fragment key={repository.id}>
							{repository.problem !== null && (
								<p className={"problem"}>
									{repository.name}: {repository.problem}
								</p>
							)}
							{sections}
						</Fragment>
					);
				})}
			</main>

			{selected !== undefined && (
				<LogPanel
					key={selected.id}
					instance={selected}
					onClose={() => setSelectedId(null)}
				/>
			)}
		</div>
	);
}
