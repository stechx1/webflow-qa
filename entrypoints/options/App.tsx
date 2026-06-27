import { useEffect, useState } from "react";

type Provider = "anthropic" | "openai";

export default function App() {
  const [provider, setProvider] = useState<Provider>("anthropic");
  const [apiKey, setApiKey] = useState("");
  const [builtBy, setBuiltBy] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    browser.storage.local.get(["aiProvider", "apiKey", "builtBy"]).then((stored) => {
      if (stored.aiProvider) setProvider(stored.aiProvider as Provider);
      if (stored.apiKey) setApiKey(stored.apiKey as string);
      if (stored.builtBy) setBuiltBy(stored.builtBy as string);
    });
  }, []);

  async function handleSave() {
    await browser.storage.local.set({ aiProvider: provider, apiKey, builtBy });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div style={{ maxWidth: 480, margin: "40px auto", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20, marginBottom: 4 }}>Webflow QA Copilot</h1>
      <p style={{ color: "#666", marginBottom: 24 }}>
        Bring your own API key. It's stored locally on this device and only ever sent directly to
        the provider you choose below, never to any other server.
      </p>

      <label style={{ display: "block", marginBottom: 8, fontWeight: 600 }}>Your Name</label>
      <input
        type="text"
        value={builtBy}
        onChange={(e) => setBuiltBy(e.target.value)}
        placeholder="Used as 'Built by' on your QA reports"
        style={{ width: "100%", padding: 8, marginBottom: 20, boxSizing: "border-box" }}
      />

      <label style={{ display: "block", marginBottom: 8, fontWeight: 600 }}>AI Provider</label>
      <div style={{ display: "flex", gap: 12, marginBottom: 20 }}>
        <label>
          <input
            type="radio"
            checked={provider === "anthropic"}
            onChange={() => setProvider("anthropic")}
          />{" "}
          Anthropic (Claude)
        </label>
        <label>
          <input type="radio" checked={provider === "openai"} onChange={() => setProvider("openai")} />{" "}
          OpenAI
        </label>
      </div>

      <label style={{ display: "block", marginBottom: 8, fontWeight: 600 }}>API Key</label>
      <input
        type="password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={provider === "anthropic" ? "sk-ant-..." : "sk-..."}
        style={{ width: "100%", padding: 8, marginBottom: 20, boxSizing: "border-box" }}
      />

      <button onClick={handleSave} style={{ padding: "8px 16px" }}>
        Save
      </button>
      {saved && <span style={{ marginLeft: 12, color: "green" }}>Saved.</span>}
    </div>
  );
}
