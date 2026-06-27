import { useEffect, useState } from "react";

type Provider = "anthropic" | "openai";

interface ModelOption {
  id: string;
  label: string;
  costPerAudit: string;
  badge?: string;
}

const MODELS: Record<Provider, ModelOption[]> = {
  anthropic: [
    {
      id: "claude-haiku-4-5-20251001",
      label: "Claude Haiku 4.5",
      costPerAudit: "~$0.02 / audit",
      badge: "Recommended",
    },
    {
      id: "claude-sonnet-4-6",
      label: "Claude Sonnet 4.6",
      costPerAudit: "~$0.07 / audit",
    },
  ],
  openai: [
    {
      id: "gpt-4o-mini",
      label: "GPT-4o mini",
      costPerAudit: "~$0.003 / audit",
      badge: "Recommended",
    },
    {
      id: "gpt-4o",
      label: "GPT-4o",
      costPerAudit: "~$0.04 / audit",
    },
  ],
};

const DEFAULT_MODEL: Record<Provider, string> = {
  anthropic: "claude-haiku-4-5-20251001",
  openai: "gpt-4o-mini",
};

export default function App() {
  const [provider, setProvider] = useState<Provider>("openai");
  const [model, setModel] = useState<string>(DEFAULT_MODEL.openai);
  const [apiKey, setApiKey] = useState("");
  const [builtBy, setBuiltBy] = useState("Sana Saeed");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    browser.storage.local.get(["aiProvider", "apiKey", "builtBy", "aiModel"]).then((stored) => {
      const savedProvider = (stored.aiProvider as Provider) ?? "openai";
      setProvider(savedProvider);
      if (stored.apiKey) setApiKey(stored.apiKey as string);
      if (stored.builtBy) setBuiltBy(stored.builtBy as string);
      // Fall back to the recommended model for the provider if nothing saved yet
      setModel((stored.aiModel as string) ?? DEFAULT_MODEL[savedProvider]);
    });
  }, []);

  function handleProviderChange(p: Provider) {
    setProvider(p);
    setModel(DEFAULT_MODEL[p]); // auto-select recommended when switching providers
  }

  async function handleSave() {
    await browser.storage.local.set({ aiProvider: provider, apiKey, builtBy, aiModel: model });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const modelOptions = MODELS[provider];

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
            onChange={() => handleProviderChange("anthropic")}
          />{" "}
          Anthropic (Claude)
        </label>
        <label>
          <input type="radio" checked={provider === "openai"} onChange={() => handleProviderChange("openai")} />{" "}
          OpenAI
        </label>
      </div>

      <label style={{ display: "block", marginBottom: 8, fontWeight: 600 }}>Model</label>
      <div style={{ marginBottom: 20, display: "flex", flexDirection: "column", gap: 10 }}>
        {modelOptions.map((m) => (
          <label
            key={m.id}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 12px",
              border: `1.5px solid ${model === m.id ? "#2563eb" : "#ddd"}`,
              borderRadius: 6,
              cursor: "pointer",
              background: model === m.id ? "#eff6ff" : "#fff",
            }}
          >
            <input
              type="radio"
              checked={model === m.id}
              onChange={() => setModel(m.id)}
              style={{ margin: 0 }}
            />
            <span style={{ flex: 1 }}>
              <strong>{m.label}</strong>
              {m.badge && (
                <span
                  style={{
                    marginLeft: 8,
                    fontSize: 11,
                    padding: "2px 6px",
                    borderRadius: 4,
                    background: "#dcfce7",
                    color: "#166534",
                    fontWeight: 600,
                  }}
                >
                  {m.badge}
                </span>
              )}
            </span>
            <span style={{ fontSize: 13, color: "#555", whiteSpace: "nowrap" }}>{m.costPerAudit}</span>
          </label>
        ))}
      </div>
      <p style={{ fontSize: 12, color: "#888", marginTop: -12, marginBottom: 20 }}>
        Cost estimate per full audit (5 AI checks × ~3k tokens each). Both recommended models produce
        the same quality for structured QA tasks — the pricier ones are only worth it if you notice
        actual quality gaps.
      </p>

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
