import { describe, expect, it } from "vitest";

import { localizeCookie, localizeRedirect } from "../src/features/routing/localize";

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

	it("keeps an HTTP location on the gateway when the fallback uses HTTPS", () => {
		expect(redirect("http://dev.example/home", "https://dev.example")).toBe("/home");
		expect(redirect("http://dev.example/dev/home", "https://dev.example/dev")).toBe("/home");
		expect(redirect("http://dev.example:8443/home", "https://dev.example:8443")).toBe("/home");
		const otherPort = "http://dev.example:8080/home";
		expect(redirect(otherPort, "https://dev.example")).toBe(otherPort);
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

describe("localizeCookie", () => {
	it.each([
		["a=1; Path=/dev", "a=1; Path=/"],
		["a=1; Path=/dev/", "a=1; Path=/"],
		["a=1; Path=/dev/admin", "a=1; Path=/admin"],
		[
			"a=1; HttpOnly; path = /dev/admin ; Max-Age=60; SameSite=Lax",
			"a=1; HttpOnly; path = /admin; Max-Age=60; SameSite=Lax",
		],
	])("removes the fallback's path from %j", (cookie, expected) => {
		expect(localizeCookie(cookie, DEV)).toBe(expected);
		expect(localizeCookie(cookie, `${DEV}/`)).toBe(expected);
	});

	it.each([
		"a=1",
		"a=1; Path=/",
		"a=1; Path=/development",
		"a=1; Path=/other/dev",
		"path=/dev; Secure",
		"a=1; Path; Secure",
	])("leaves %j alone", (cookie) => {
		expect(localizeCookie(cookie, DEV)).toBe(cookie);
	});

	it("leaves paths alone when the fallback has none", () => {
		expect(localizeCookie("a=1; Path=/dev", "http://dev.example")).toBe("a=1; Path=/dev");
	});
});
