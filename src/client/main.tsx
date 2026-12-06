import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { FixProvider } from "./hooks/FixContext";
import "./styles.css";

const MAX_RETRIES = 3;
const MAX_RETRY_DELAY_MS = 8000;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: MAX_RETRIES,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS),
    },
  },
});

/** The view lives in the address, so showing a fix is going to #fix/<id>. */
function showFix(id?: string): void {
  window.location.hash = id ? `fix/${id}` : "fix";
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <FixProvider onShow={showFix}>
          <App />
        </FixProvider>
      </QueryClientProvider>
    </StrictMode>
  );
}
