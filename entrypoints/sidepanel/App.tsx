import { useEffect, useState } from "react";
import { CHECKLIST_TEMPLATE, type ChecklistItem, type PageAudit } from "@/lib/checklistSchema";
import { exportAuditToPdf } from "@/lib/pdfExport";
import "./style.css";

type Phase = "idle" | "auto" | "wizard" | "pagespeed" | "manual" | "done";

export default function App() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [items, setItems] = useState<ChecklistItem[]>(
    CHECKLIST_TEMPLATE.map((t) => ({ ...t, status: "pending" as const }))
  );
  const [pageInfo, setPageInfo] = useState({ url: "", name: "" });
  const [builtBy, setBuiltBy] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoError, setAutoError] = useState<string | null>(null);

  useEffect(() => {
    browser.storage.local.get(["builtBy"]).then((stored) => {
      if (stored.builtBy) setBuiltBy(stored.builtBy as string);
    });
  }, []);

  const autoItems = items.filter((i) => i.type === "auto");
  const aiItems = items.filter((i) => i.type === "ai");
  const manualItems = items.filter((i) => i.type === "manual");
  const autoHasIssues = autoItems.some((i) => i.status === "fail");
  const currentItem = phase === "manual" ? manualItems[stepIndex] : aiItems[stepIndex];

  // Step 1: auto. Steps 2…N: AI checks. Step N+1: PageSpeed. Steps N+2…: manual checks.
  const totalOverallSteps = 1 + aiItems.length + 1 + manualItems.length;
  const currentOverallStep =
    phase === "idle" ? 0
    : phase === "auto" ? 1
    : phase === "wizard" ? 2 + stepIndex
    : phase === "pagespeed" ? 1 + aiItems.length + 1
    : phase === "manual" ? 1 + aiItems.length + 1 + 1 + stepIndex
    : totalOverallSteps;
  const progressPct = Math.min(100, Math.round((currentOverallStep / totalOverallSteps) * 100));

  async function runAutoChecks() {
    setAutoRunning(true);
    setAutoError(null);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab.id) return;
      setPageInfo({ url: tab.url ?? "", name: tab.title ?? "" });
      const results = await browser.tabs.sendMessage(tab.id, { type: "RUN_AUTO_CHECKS" });
      if (!results || !Array.isArray(results) || results.length === 0) {
        setAutoError("The extension couldn't read this page. Try refreshing the page, then re-run the audit.");
        return;
      }
      setItems((prev) =>
        prev.map((item) => {
          const found = results.find((r: any) => r.id === item.id);
          return found
            ? { ...item, status: found.status, result: found.result, timestamp: new Date().toISOString() }
            : item;
        })
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setAutoError(`Could not run checks on this page: ${detail}`);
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
    if (phase === "wizard") {
      if (stepIndex + 1 < aiItems.length) {
        setStepIndex(stepIndex + 1);
      } else {
        setStepIndex(0);
        setPhase("pagespeed");
      }
    } else if (phase === "manual") {
      if (stepIndex + 1 < manualItems.length) {
        setStepIndex(stepIndex + 1);
      } else {
        setPhase("done");
      }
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

          {autoError && (
            <div className="result-box result-issue">
              <div>{autoError}</div>
              <button className="btn btn-secondary" style={{ marginTop: "12px" }} onClick={runAutoChecks}>
                Try Again
              </button>
            </div>
          )}

          {!autoRunning && !autoError && (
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

      {phase === "pagespeed" && (
        <PageSpeedStep
          stepNumber={totalOverallSteps}
          totalSteps={totalOverallSteps}
          pageUrl={pageInfo.url}
          onComplete={(desktop, mobile) => {
            const best = desktop.score ?? mobile.score;
            updateItem("images.lighthouse", {
              status: best !== null && best >= 90 ? "pass" : "fail",
              result: desktop.error
                ? `PageSpeed error: ${desktop.error}`
                : `Desktop: ${desktop.score}/100 | Mobile: ${mobile.score}/100`,
            });
            setStepIndex(0);
            setPhase("manual");
          }}
        />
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

      {phase === "manual" && currentItem && (
        <WizardStep
          key={currentItem.id}
          item={currentItem}
          stepNumber={1 + aiItems.length + 1 + 1 + stepIndex}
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

interface PageSpeedMetric { label: string; value: string; score: number | null; }
interface PageSpeedResult { score: number | null; metrics: PageSpeedMetric[]; error?: string; }

function PageSpeedStep({
  stepNumber,
  totalSteps,
  pageUrl,
  onComplete,
}: {
  stepNumber: number;
  totalSteps: number;
  pageUrl: string;
  onComplete: (desktop: PageSpeedResult, mobile: PageSpeedResult) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [desktop, setDesktop] = useState<PageSpeedResult | null>(null);
  const [mobile, setMobile] = useState<PageSpeedResult | null>(null);

  function runBoth() {
    setLoading(true);
    setDesktop(null);
    setMobile(null);
    const isStaging = /\.webflow\.io$|^staging\.|^preview\.|localhost/.test(new URL(pageUrl).hostname);
    if (isStaging) {
      const err: PageSpeedResult = { score: null, metrics: [], error: "Staging URL — PageSpeed only works on live domains." };
      setDesktop(err);
      setMobile(err);
      setLoading(false);
      return;
    }
    const url = pageUrl.split("?")[0].split("#")[0];
    Promise.all([
      browser.runtime.sendMessage({ type: "RUN_PAGESPEED", url, strategy: "desktop" }) as Promise<PageSpeedResult>,
      browser.runtime.sendMessage({ type: "RUN_PAGESPEED", url, strategy: "mobile" }) as Promise<PageSpeedResult>,
    ]).then(([d, m]) => {
      setDesktop(d);
      setMobile(m);
      setLoading(false);
    });
  }

  useEffect(() => { runBoth(); }, []);

  function scoreColor(s: number | null) {
    if (s === null) return "#888";
    if (s >= 90) return "#16a34a";
    if (s >= 50) return "#d97706";
    return "#dc2626";
  }

  function metricIcon(s: number | null) {
    if (s === null) return "—";
    if (s >= 0.9) return "✅";
    if (s >= 0.5) return "⚠️";
    return "❌";
  }

  const bothPassing = (desktop?.score ?? 0) >= 90 && (mobile?.score ?? 0) >= 90;
  const hasError = desktop?.error || mobile?.error;

  function ScoreBlock({ result, label }: { result: PageSpeedResult; label: string }) {
    return (
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 8 }}>
          <span style={{ fontSize: 40, fontWeight: 700, lineHeight: 1, color: scoreColor(result.score) }}>
            {result.score ?? "—"}
          </span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#444" }}>{label}</span>
        </div>
        <ul className="check-list">
          {result.metrics.map((m) => (
            <li key={m.label} className="check-row">
              <span className="check-icon">{metricIcon(m.score)}</span>
              <div>
                <div className="check-label">{m.label}</div>
                <div className="check-result">{m.value}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="step">
      <p className="step-meta">Step {stepNumber} of {totalSteps} — Performance</p>
      <h3 className="step-title">{loading ? "Running PageSpeed analysis…" : "PageSpeed Insights"}</h3>
      {loading && <p className="hint">Running desktop + mobile analysis in parallel, takes 15–20 seconds.</p>}

      {!loading && hasError && (
        <div className="result-box result-issue">
          <div>{desktop?.error || mobile?.error}</div>
          <button className="btn btn-primary btn-block" style={{ marginTop: 12 }}
            onClick={() => onComplete(desktop!, mobile!)}>
            Skip →
          </button>
        </div>
      )}

      {!loading && !hasError && desktop && mobile && (
        <>
          <ScoreBlock result={desktop} label="Desktop" />
          <ScoreBlock result={mobile} label="Mobile" />

          {!bothPassing && (
            <p className="hint">One or more scores are below 90 — review the metrics above before launch.</p>
          )}

          <div className="btn-row">
            <button className="btn btn-secondary" onClick={runBoth}>Re-run</button>
            <button className="btn btn-primary" onClick={() => onComplete(desktop, mobile)}>
              {bothPassing ? "All good — Finish →" : "Continue Anyway →"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
