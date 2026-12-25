import { createProxyServer, escapeHtml } from "portless";

type Options = {
	port: number;
	/** Receives every request for a registered hostname. */
	targetPort: number;
	/** Called for each request. */
	getHostnames: () => readonly string[];
};

export const createPortlessServer = ({ port, targetPort, getHostnames }: Options) =>
	createProxyServer({
		getRoutes: () => getHostnames().map((hostname) => ({ hostname, port: targetPort })),
		proxyPort: port,
		strict: true,
		loopbackOnly: true,
		// The built-in pages link to `proxyPort`, which is 0 when the system picks the port.
		renderPage: ({ message = "No service has this hostname." }) =>
			`<!doctype html><title>Upstream</title><p>${escapeHtml(message)}</p>\n`,
	});
