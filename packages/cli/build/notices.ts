import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The entry shape of Vite's `build.license` report. */
type Package = { name: string; version: string; identifier?: string; text?: string };

const PACKAGE_DIRECTORY = /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/;
const LEGAL_FILE = /^(?:licen[cs]e|copying|notice)/i;

const readPackage = (directory: string): Package => {
	const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
	return {
		name: manifest.name,
		version: manifest.version,
		identifier: manifest.license,
		text: readdirSync(directory)
			.filter((name) => LEGAL_FILE.test(name))
			.map((name) => readFileSync(join(directory, name), "utf8").trim())
			.join("\n\n"),
	};
};

/** Fails if a package has no license text, because its notice would be incomplete. */
export const renderNotices = (moduleIds: readonly string[], dashboardReport: string) => {
	const directories = new Set(moduleIds.flatMap((id) => PACKAGE_DIRECTORY.exec(id)?.[0] ?? []));
	const packages: Package[] = [
		...JSON.parse(readFileSync(dashboardReport, "utf8")),
		...[...directories].map(readPackage),
	];
	const sections = new Map(
		packages.map(({ name, version, identifier, text }) => {
			if (!text) throw new Error(`${name}@${version} has no license file.`);
			return [`${name}@${version}`, `## ${name}@${version} (${identifier})\n\n${text}\n`];
		}),
	);
	return [
		"# Third-party notices\n\nUpstream includes the packages below.\n",
		...[...sections].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, section]) => section),
	].join("\n");
};

/** Official Node.js downloads keep the license beside `node.exe`, or one level above `bin/node`. */
export const findNodeLicense = () => {
	const directory = dirname(process.execPath);
	for (const file of [join(directory, "LICENSE"), join(directory, "..", "LICENSE")]) {
		try {
			if (readFileSync(file, "utf8").startsWith("Node.js is licensed")) return file;
		} catch {}
	}
	throw new Error(
		`No Node.js license near ${process.execPath}. Use an official download from nodejs.org.`,
	);
};
