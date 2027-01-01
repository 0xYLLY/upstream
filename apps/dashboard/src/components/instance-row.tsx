import type { Instance, ProcessState } from "@upstreamhq/contracts";
import type { InstanceAction } from "../runtime";

type Props = {
	isSelected: boolean;
	instance: Instance;
	onAction: (action: InstanceAction) => void;
	onSelect: () => void;
};

const describeProcess = (process: ProcessState) =>
	process.status === "exited"
		? `exited (${process.exitCode === null ? "signal" : `code ${process.exitCode}`})`
		: process.status;

export function InstanceRow(props: Props) {
	const { isSelected, instance, onAction, onSelect } = props;

	const { service, url, target, process, command, configurationProblem } = instance;
	const isBlocked = configurationProblem !== null;
	const isActive = process.status === "starting" || process.status === "running";

	return (
		<li className={"instance"} data-selected={isSelected}>
			<div className={"instance-main"}>
				<div className={"instance-title"}>
					<strong>{service}</strong>
					<span className={"badge"} data-target={target.kind} title={target.url}>
						{target.kind === "local" ? "Local" : "Dev"}
					</span>
					<span className={"muted"} data-status={process.status}>
						{describeProcess(process)}
					</span>
				</div>
				<a href={url} target={"_blank"} rel={"noreferrer"}>
					{url}
				</a>
				<code>{command}</code>
				{isBlocked && (
					<span className={"muted"}>
						To start or restart this service, fix the problem above and refresh.
					</span>
				)}
			</div>
			<div className={"actions"}>
				{isActive ? (
					<>
						<button
							type={"button"}
							disabled={isBlocked}
							onClick={() => onAction("restart")}
						>
							Restart
						</button>
						<button type={"button"} onClick={() => onAction("stop")}>
							Stop
						</button>
					</>
				) : (
					<button
						className={"primary"}
						type={"button"}
						disabled={isBlocked || process.status === "stopping"}
						onClick={() => onAction("start")}
					>
						Start
					</button>
				)}
				<button type={"button"} aria-pressed={isSelected} onClick={onSelect}>
					Logs
				</button>
			</div>
		</li>
	);
}
