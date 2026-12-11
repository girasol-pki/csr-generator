import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AboutPage } from "./routes/about-page";
import { CreatePFXPage } from "./routes/create-pfx-page";
import { GenerateCSRPage } from "./routes/generate-csr-page";

const router = createBrowserRouter([
	{
		path: "/",
		element: <GenerateCSRPage />,
	},
	{
		path: "/pfx",
		element: <CreatePFXPage />,
	},
	{
		path: "/about",
		element: <AboutPage />,
	},
]);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
	<React.StrictMode>
		<RouterProvider router={router} />
	</React.StrictMode>,
);
