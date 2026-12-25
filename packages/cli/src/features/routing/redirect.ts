type Options = {
	location: string;
	fallback: string;
	/** The path and query that the client asked the gateway for. */
	requestUrl: string;
};

/**
 * Turns a redirect from the dev target into one that keeps the client on the instance's hostname.
 * Returns the location unchanged if it leads outside the fallback URL, or already works as it is.
 */
export const localizeRedirect = ({ location, fallback, requestUrl }: Options) => {
	// The client resolves a location relative to the current path by itself.
	if (!/^(?:\/|https?:\/\/)/i.test(location)) return location;

	const base = new URL(fallback);
	const url = URL.parse(location, fallback);
	// A change of scheme must reach the client. Hiding it would repeat an upgrade to HTTPS forever.
	if (url === null || url.origin !== base.origin) return location;

	const prefix = base.pathname.replace(/\/$/, "");
	if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) return location;

	const path = url.pathname.slice(prefix.length) || "/";
	// `/dev` and `/dev/` are both `/` here, so a redirect between them would repeat forever.
	if (path === "/" && url.pathname !== base.pathname && requestUrl.split("?")[0] === "/")
		return url.href;
	// Two leading slashes would name another host.
	return `${path.startsWith("//") ? "/." : ""}${path}${url.search}${url.hash}`;
};
