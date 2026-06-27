import { defineConfig } from "wxt";

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Webflow QA Copilot",
    description: "Guided pre-launch QA checklist for Webflow pages: automated checks, AI-assisted checks, and a step-by-step manual flow, ending in a downloadable PDF report.",
    version: "0.1.0",
    permissions: ["storage", "activeTab", "scripting", "sidePanel"],
    // Both AI providers are optional dial-ins, the user supplies their own key.
    // host_permissions let the extension call these directly without a backend proxy.
    host_permissions: [
      "https://api.anthropic.com/*",
      "https://api.openai.com/*",
      "https://www.googleapis.com/*", // PageSpeed Insights
      "<all_urls>" // needed for broken-link HEAD requests from background
    ],
    action: {}
  }
});
