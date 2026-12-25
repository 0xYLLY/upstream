import { useLayoutEffect, useRef } from "react";

import type { Instance } from "@upstreamhq/contracts";
import { useLogs } from "../runtime";

type Props = {
	instance: Instance;
	onClose: () => void;
};

const BOTTOM_TOLERANCE = 8;

export function LogPanel(props: Props) {
	const { instance, onClose } = props;

	const entries = useLogs(instance.id);
	const outputRef = useRef<HTMLDivElement>(null);
	const isAtBottomRef = useRef(true);

	useLayoutEffect(() => {
		const output = outputRef.current;
		if (output !== null && isAtBottomRef.current) output.scrollTop = output.scrollHeight;
	});

	function handleScroll() {
		const output = outputRef.current;
		if (output === null) return;
		const distance = output.scrollHeight - output.scrollTop - output.clientHeight;
		isAtBottomRef.current = distance < BOTTOM_TOLERANCE;
	}

	return (
		<aside aria-label={`Logs of ${instance.service}`}>
			<header>
				<h2>{instance.service} logs</h2>
				<button type={"button"} onClick={onClose}>
					Close
				</button>
			</header>
			<div
				ref={outputRef}
				className={"output"}
				role={"log"}
				tabIndex={0}
				onScroll={handleScroll}
			>
				{entries.length === 0 && <p className={"muted"}>No output yet.</p>}
				{entries.map(({ sequence, timestamp, stream, text }) => (
					<div key={sequence} data-stream={stream}>
						<time>{new Date(timestamp).toLocaleTimeString()}</time>
						<span>{text}</span>
					</div>
				))}
			</div>
		</aside>
	);
}
