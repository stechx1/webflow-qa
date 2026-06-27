import { runAiCheck } from "@/lib/aiClient";

export default defineBackground(() => {
  // Without this, clicking the toolbar icon won't reliably open the side panel.
  browser.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });

  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === "RUN_AI_CHECK") {
      return runAiCheck(message.payload);
    }
  });
});
