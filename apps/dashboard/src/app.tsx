import { PROTOCOL_VERSION } from "@upstreamhq/contracts";

export function App() {
	return (
		<main>
			<h1>Upstream</h1>
			<p>This dashboard is not connected to a runtime.</p>
			<p>Protocol version {PROTOCOL_VERSION}</p>
		</main>
	);
}
