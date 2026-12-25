/** Null when the path is not below the fallback's path. */
const removeFallbackPath = (path: string, fallback: URL) => {
	const prefix = fallback.pathname.replace(/\/$/, "");
	if (path !== prefix && !path.startsWith(`${prefix}/`)) return null;
	return path.slice(prefix.length) || "/";
};

type RedirectOptions = {
	location: string;
	fallback: string;
	/** The path and query that the client asked the gateway for. */
	requestUrl: string;
};

/**
 * Turns a redirect from the dev target into one that keeps the client on the instance's hostname.
 * Returns the location unchanged if it leads outside the fallback URL, or already works as it is.
 */
export const localizeRedirect = ({ location, fallback, requestUrl }: RedirectOptions) => {
	// The client resolves a location relative to the current path by itself.
	if (!/^(?:\/|https?:\/\/)/i.test(location)) return location;

	const base = new URL(fallback);
	const url = URL.parse(location, fallback);
	if (url === null || url.host !== base.host) return location;
	// An upgrade to HTTPS must reach the client, or it would repeat forever. The opposite change is
	// common behind a proxy that ends TLS, where the server does not know its public scheme.
	if (base.protocol === "http:" && url.protocol === "https:") return location;

	const path = removeFallbackPath(url.pathname, base);
	if (path === null) return location;
	// `/dev` and `/dev/` are both `/` here, so a redirect between them would repeat forever.
	if (path === "/" && url.pathname !== base.pathname && requestUrl.split("?")[0] === "/")
		return url.href;
	// Two leading slashes would name another host.
	return `${path.startsWith("//") ? "/." : ""}${path}${url.search}${url.hash}`;
};

/** Moves the path of a `Set-Cookie` header in the same way as a redirect. */
export const localizeCookie = (cookie: string, fallback: string) =>
	cookie.replaceAll(/(;\s*path\s*=\s*)([^;]*)/gi, (attribute, name: string, value: string) => {
		const path = removeFallbackPath(value.trimEnd(), new URL(fallback));
		return path === null ? attribute : `${name}${path}`;
	});
