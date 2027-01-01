import { createRoot } from "react-dom/client";

import { StrictMode } from "react";

import { App } from "./app";

import "./styles/app.css";

const root = document.getElementById("root");
if (root === null) throw new Error("The page has no #root element.");

createRoot(root).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
