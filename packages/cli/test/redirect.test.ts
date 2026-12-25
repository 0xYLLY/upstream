import { describe, expect, it } from "vitest";

import { localizeRedirect } from "../src/features/routing/redirect";

const DEV = "http://127.0.0.1:4000/dev";

const redirect = (location: string, fallback = DEV, requestUrl = "/login") =>
	localizeRedirect({ location, fallback, requestUrl });

describe("localizeRedirect", () => {
	it.each([
		["/dev/account", "/account"],
		["/dev/account?next=%2Fdev#top", "/account?next=%2Fdev#top"],
		["http://127.0.0.1:4000/dev/account", "/account"],
		["//127.0.0.1:4000/dev/account", "/account"],
		["/dev", "/"],
		["/dev?a=1#top", "/?a=1#top"],
		["/dev/", "/"],
	])("removes the fallback's path from %s", (location, expected) => {
		expect(redirect(location)).toBe(expected);
		expect(redirect(location, `${DEV}/`)).toBe(expected);
	});

	it.each([
		"/development/account",
		"/other",
		"/dev/../other",
		"http://127.0.0.1:4000/other",
		"http://127.0.0.1:5000/dev/account",
		"https://127.0.0.1:4000/dev/account",
		"//example.com/dev/account",
		"account",
		"../account",
		"?a=1",
		"#top",
		"mailto:me@example.com",
		"http://",
		"",
	])("leaves %j alone", (location) => {
		expect(redirect(location)).toBe(location);
	});

	it("handles a fallback without a path", () => {
		const fallback = "http://[::1]:4000";
		expect(redirect("http://[::1]:4000/landing?a=1", fallback)).toBe("/landing?a=1");
		expect(redirect("/landing?a=1", fallback)).toBe("/landing?a=1");
	});

	it("lets an upgrade to HTTPS leave the gateway", () => {
		const location = "https://dev.example/login";
		expect(redirect(location, "http://dev.example")).toBe(location);
	});

	it("does not repeat a redirect that only changes the fallback's trailing slash", () => {
		expect(redirect("/dev/", DEV, "/?a=1")).toBe("http://127.0.0.1:4000/dev/");
		expect(redirect("/dev", `${DEV}/`, "/")).toBe("http://127.0.0.1:4000/dev");
		expect(redirect("/dev", DEV, "/")).toBe("/");
	});

	it("does not turn a path into another host", () => {
		const location = redirect("/dev//example.com");
		expect(new URL(location, "http://api.localhost:4781").href).toBe(
			"http://api.localhost:4781//example.com",
		);
	});
});
