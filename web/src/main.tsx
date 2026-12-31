import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import TripPage from "./TripPage.tsx";

// The app has only two pages, so we read the address directly instead of adding a routing library.
// Links between them are normal links that reload the page, so this only needs to run once.
const tripId = window.location.pathname.match(/^\/trips\/([^/]+)\/?$/)?.[1];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {tripId ? <TripPage tripId={tripId} /> : <App />}
  </StrictMode>,
);
