import { stableHash } from "../repositories";
import type { DiscoveredCheckout } from "../repositories";

const MAX_LABEL_LENGTH = 63;

/** A valid DNS label. The hash keeps it unique when names repeat or are cut short. */
export const makeInstanceId = (service: string, checkout: DiscoveredCheckout) => {
	const hash = stableHash(`${checkout.path}\0${service}`);
	const name = `${service}-${checkout.name}`
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, "-")
		.replace(/^-/, "")
		.slice(0, MAX_LABEL_LENGTH - hash.length - 1)
		.replace(/-$/, "");
	return `${name}-${hash}`;
};
