type Generation = 1 | 2;

// "exited" means the process is gone but the runtime has not handled its exit yet.
type ProcessState = "absent" | "starting" | "ready" | "exited" | "reaped";

let original: ProcessState = "ready";
let replacement: ProcessState = "absent";

// `null` sends the route to the shared fallback.
let routeOwner: Generation | null = 1;

export const startReplacement = () => {
	if (replacement !== "absent") return;
	replacement = "starting";
};

export const replacementBecomesReady = () => {
	if (replacement !== "starting") return;
	replacement = "ready";
	routeOwner = 2;
};

export const processExits = (generation: Generation) => {
	if (generation === 1) {
		if (original !== "ready") return;
		original = "exited";
		return;
	}
	if (replacement !== "starting" && replacement !== "ready") return;
	replacement = "exited";
};

export const handleExit = (generation: Generation) => {
	if (generation === 1) {
		if (original !== "exited") return;
		original = "reaped";
	} else {
		if (replacement !== "exited") return;
		replacement = "reaped";
	}
	// An exit can be handled after a newer generation has claimed the route.
	if (routeOwner === generation) routeOwner = null;
};

export const readyReplacementOwnsRoute = () => replacement !== "ready" || routeOwner === 2;

export const reapedProcessOwnsNoRoute = () =>
	(original !== "reaped" || routeOwner !== 1) && (replacement !== "reaped" || routeOwner !== 2);
