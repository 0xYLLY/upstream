import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { PROTOCOL_VERSION } from "@upstreamhq/contracts";
import { App } from "../src/app";

it("shows that no runtime is connected", () => {
	const html = renderToStaticMarkup(<App />);

	expect(html).toContain("not connected to a runtime");
	expect(html).toContain(`Protocol version ${PROTOCOL_VERSION}`);
});
