import { isSea } from "node:sea";
import { fileURLToPath } from "node:url";

const MODE = "__portless";
const COMMANDS = ["alias", "proxy"];

/** The program and arguments that run the bundled Portless command line in a new process. */
export const portlessCommand = (args: readonly string[]) => ({
	command: process.execPath,
	args: [
		// A single executable starts its own bundle.
		...(isSea() ? [] : [fileURLToPath(new URL("./main.mjs", import.meta.url))]),
		MODE,
		...args,
	],
});

export const isPortlessProcess = () =>
	process.argv[2] === MODE && COMMANDS.includes(process.argv[3] ?? "");

/** Turns this process into the Portless command line. */
export const runPortless = async () => {
	const [, , , command] = process.argv;
	const entry = new URL("./portless/cli.js", import.meta.url);
	process.argv.splice(1, 2, fileURLToPath(entry));
	if (command === "proxy") {
		// The pipe also closes when the runtime is killed, which would leave the proxy running.
		process.stdin.once("close", () => {
			if (!process.emit("SIGTERM")) process.exit();
		});
		process.stdin.on("error", () => process.stdin.destroy());
		process.stdin.resume();
	}
	await import(entry.href);
};
