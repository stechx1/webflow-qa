import { useEffect, useState } from "react";
import { CHECKLIST_TEMPLATE, type ChecklistItem, type PageAudit } from "@/lib/checklistSchema";
import { exportAuditToPdf } from "@/lib/pdfExport";
import "./style.css";

type Phase = "idle" | "auto" | "wizard" | "done";

export default function App() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [items, setItems] = useState<ChecklistItem[]>(
    CHECKLIST_TEMPLATE.map((t) => ({ ...t, status: "pending" as const }))
  );
  const [pageInfo, setPageInfo] = useState({ url: "", name: "" });
  const [builtBy, setBuiltBy] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [autoRunning, setAutoRunning] = useState(false);

  useEffect(() => {
    browser.storage.local.get(["builtBy"]).then((stored) => {
      if (stored.builtBy) setBuiltBy(stored.builtBy as string);
    });
  }, []);

  const autoItems = items.filter((i) => i.type === "auto");
  const guidedItems = items.filter((i) => i.type !== "auto");
  const autoHasIssues = autoItems.some((i) => i.status === "fail");
  const currentItem = guidedItems[stepIndex];

  // 1 conceptual step for the whole automated bucket, plus one per guided item.
  const totalOverallSteps = 1 + guidedItems.length;
  const currentOverallStep =
    phase === "idle" ? 0 : phase === "auto" ? 1 : phase === "wizard" ? 2 + stepIndex : totalOverallSteps;
  const progressPct = Math.min(100, Math.round((currentOverallStep / totalOverallSteps) * 100));

  async function runAutoChecks() {
    setAutoRunning(true);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab.id) return;
      setPageInfo({ url: tab.url ?? "", name: tab.title ?? "" });
      const results = await browser.tabs.sendMessage(tab.id, { type: "RUN_AUTO_CHECKS" });
      setItems((prev) =>
        prev.map((item) => {
          const found = results?.find((r: any) => r.id === item.id);
          return found
            ? { ...item, status: found.status, result: found.result, timestamp: new Date().toISOString() }
            : item;
        })
      );
    } finally {
      setAutoRunning(false);
    }
  }

  async function handleStartAudit() {
    setPhase("auto");
    await runAutoChecks();
  }

  function updateItem(id: string, patch: Partial<ChecklistItem>) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch, timestamp: new Date().toISOString() } : i)));
  }

  function goNext() {
    if (stepIndex + 1 < guidedItems.length) {
      setStepIndex(stepIndex + 1);
    } else {
      setPhase("done");
    }
  }

  function resolveCurrent(status: "pass" | "fail", notes?: string) {
    updateItem(currentItem.id, { status, notes });
    goNext();
  }

  function skipCurrent() {
    updateItem(currentItem.id, { status: "skipped" });
    goNext();
  }

  function handleExport() {
    const audit: PageAudit = {
      pageUrl: pageInfo.url,
      pageName: pageInfo.name,
      builtBy,
      date: new Date().toLocaleDateString(),
      items,
      overallStatus: "complete",
    };
    exportAuditToPdf(audit);
  }

  function handleRestart() {
    setItems(CHECKLIST_TEMPLATE.map((t) => ({ ...t, status: "pending" as const })));
    setStepIndex(0);
    setPhase("idle");
  }

  return (
    <div className="container">
      <div className="app-header">
        <h2 className="app-title">🧭 Webflow QA Copilot</h2>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {phase === "idle" && (
        <div className="step">
          <p className="hint">
            {builtBy ? (
              <>
                Auditing as <strong>{builtBy}</strong>. Change this anytime in the extension's Options page.
              </>
            ) : (
              <>Tip: add your name in the extension's Options page so reports show who built the page.</>
            )}
          </p>
          <button className="btn btn-primary btn-block" onClick={handleStartAudit}>
            Run Audit on This Page
          </button>
        </div>
      )}

      {phase === "auto" && (
        <div className="step">
          <p className="step-meta">Step 1 of {totalOverallSteps} — Automated Checks</p>
          <h3 className="step-title">
            {autoRunning ? "Scanning the page…" : "Here's what the automated scan found"}
          </h3>

          {!autoRunning && (
            <>
              <ul className="check-list">
                {autoItems.map((i) => (
                  <li key={i.id} className="check-row">
                    <span className="check-icon">{i.status === "fail" ? "❌" : i.status === "pending" ? "⏳" : "✅"}</span>
                    <div>
                      <div className="check-label">{i.label}</div>
                      {i.result ? (
                        <div className="check-result">{i.result}</div>
                      ) : i.status === "pending" ? (
                        <div className="check-result">Not checked yet, this automated check isn't implemented.</div>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>

              {autoHasIssues ? (
                <>
                  <p className="hint">Fix what's flagged above on the page, then re-check.</p>
                  <div className="btn-row">
                    <button className="btn btn-secondary" onClick={runAutoChecks}>
                      Re-check
                    </button>
                    <button className="btn btn-primary" onClick={() => setPhase("wizard")}>
                      Continue →
                    </button>
                  </div>
                </>
              ) : (
                <button className="btn btn-primary btn-block" onClick={() => setPhase("wizard")}>
                  All clear — Continue →
                </button>
              )}
            </>
          )}
        </div>
      )}

      {phase === "wizard" && currentItem && (
        <WizardStep
          key={currentItem.id}
          item={currentItem}
          stepNumber={2 + stepIndex}
          totalSteps={totalOverallSteps}
          onResolve={resolveCurrent}
          onSkip={skipCurrent}
        />
      )}

      {phase === "done" && (
        <div className="step">
          <h3 className="step-title">Audit complete</h3>
          <div className="summary">
            <div className="badge badge-pass">{items.filter((i) => i.status === "pass").length} Pass</div>
            <div className="badge badge-fail">{items.filter((i) => i.status === "fail").length} Fail</div>
            <div className="badge badge-skip">{items.filter((i) => i.status === "skipped").length} Skipped</div>
            <div className="badge badge-skip">{items.filter((i) => i.status === "pending").length} Not Checked</div>
          </div>
          <div className="btn-row">
            <button className="btn btn-secondary" onClick={handleRestart}>
              Start New Audit
            </button>
            <button className="btn btn-primary" onClick={handleExport}>
              Download PDF Report
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function WizardStep({
  item,
  stepNumber,
  totalSteps,
  onResolve,
  onSkip,
}: {
  item: ChecklistItem;
  stepNumber: number;
  totalSteps: number;
  onResolve: (status: "pass" | "fail", notes?: string) => void;
  onSkip: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{ issues: string[]; suggestions: string[]; hasIssues: boolean } | null>(
    null
  );
  const [notes, setNotes] = useState("");
  const [manualHasIssue, setManualHasIssue] = useState(false);

  async function runAi() {
    setLoading(true);
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    const pageStructure = tab.id
      ? await browser.tabs
          .sendMessage(tab.id, { type: "GET_PAGE_STRUCTURE" })
          .catch(() => ({ headings: [], navLinks: [], bodyText: "" }))
      : { headings: [], navLinks: [], bodyText: "" };

    const verdict = await browser.runtime.sendMessage({
      type: "RUN_AI_CHECK",
      payload: { checkId: item.id, instructions: item.prompt ?? item.label, pageStructure },
    });

    const issues: string[] = verdict.issues ?? [];
    const suggestions: string[] = verdict.suggestions ?? [];
    const hasIssues = verdict.status !== "pass" || issues.length > 0;

    setAiResult({ issues, suggestions, hasIssues });
    setLoading(false);
  }

  function handleManualDecision(pass: boolean) {
    if (pass) {
      onResolve("pass", notes);
    } else {
      setManualHasIssue(true);
    }
  }

  return (
    <div className="step">
      <p className="step-meta">
        Step {stepNumber} of {totalSteps} — {item.section}
      </p>
      <h3 className="step-title">{item.label}</h3>

      {item.type === "ai" && (
        <>
          {!aiResult && (
            <div className="btn-row">
              <button className="btn btn-primary" disabled={loading} onClick={runAi}>
                {loading ? "Asking AI…" : "Run AI Check"}
              </button>
              <button className="btn btn-ghost" onClick={onSkip}>
                Skip
              </button>
            </div>
          )}

          {aiResult && (
            <div className={`result-box ${aiResult.hasIssues ? "result-issue" : "result-clean"}`}>
              {!aiResult.hasIssues && <div>✅ No issues flagged.</div>}
              {aiResult.issues.length > 0 && (
                <>
                  <div className="result-section-label">Issues</div>
                  <ul className="result-list">
                    {aiResult.issues.map((issue, idx) => (
                      <li key={idx}>{issue}</li>
                    ))}
                  </ul>
                </>
              )}
              {aiResult.suggestions.length > 0 && (
                <>
                  <div className="result-section-label">Suggestions</div>
                  <ul className="result-list">
                    {aiResult.suggestions.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {aiResult && aiResult.hasIssues && (
            <>
              <p className="hint">Fix what's flagged on the page, then re-check.</p>
              <div className="btn-row">
                <button className="btn btn-secondary" disabled={loading} onClick={runAi}>
                  {loading ? "Re-checking…" : "Re-check"}
                </button>
                <button className="btn btn-primary" onClick={() => onResolve("fail")}>
                  Continue Anyway →
                </button>
              </div>
            </>
          )}

          {aiResult && !aiResult.hasIssues && (
            <button className="btn btn-primary btn-block" onClick={() => onResolve("pass")}>
              Continue →
            </button>
          )}
        </>
      )}

      {item.type === "manual" && (
        <>
          <textarea
            className="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)"
          />

          {!manualHasIssue && (
            <div className="btn-row">
              <button className="btn btn-primary" onClick={() => handleManualDecision(true)}>
                ✅ Pass
              </button>
              <button className="btn btn-danger" onClick={() => handleManualDecision(false)}>
                ❌ Fail
              </button>
            </div>
          )}

          {manualHasIssue && (
            <>
              <p className="hint">Fix what's wrong, then re-check.</p>
              <div className="btn-row">
                <button className="btn btn-secondary" onClick={() => setManualHasIssue(false)}>
                  Re-check
                </button>
                <button className="btn btn-primary" onClick={() => onResolve("fail", notes)}>
                  Continue Anyway →
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
