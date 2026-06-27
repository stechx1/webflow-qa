import { runAiCheck } from "@/lib/aiClient";
import { PAGESPEED_API_KEY } from "@/lib/siteConfig";

export default defineBackground(() => {
  // Without this, clicking the toolbar icon won't reliably open the side panel.
  browser.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true });

  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.type === "RUN_AI_CHECK") {
      return runAiCheck(message.payload);
    }
    if (message?.type === "RUN_PAGESPEED") {
      return runPageSpeed(message.url, message.strategy ?? "mobile");
    }
    if (message?.type === "CHECK_LINKS") {
      return checkLinks(message.urls);
    }
    if (message?.type === "FETCH_LIVE_PAGE") {
      return fetchLivePage(message.url);
    }
  });
});

export interface LinkCheckResult { url: string; status: number | null; error?: string; }

async function checkLinks(urls: string[]): Promise<LinkCheckResult[]> {
  return Promise.all(urls.map(checkSingleLink));
}

async function checkSingleLink(url: string): Promise<LinkCheckResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { method: "HEAD", signal: controller.signal, redirect: "follow" });
    clearTimeout(timer);
    return { url, status: res.status };
  } catch {
    clearTimeout(timer);
    // Fallback: some servers reject HEAD — try a range GET to avoid downloading the body
    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { Range: "bytes=0-0" },
        signal: controller2.signal,
        redirect: "follow",
      });
      clearTimeout(timer2);
      // 206 = server honored range, 200 = server sent full body but that's fine
      return { url, status: res.status === 206 ? 200 : res.status };
    } catch (err2) {
      clearTimeout(timer2);
      return { url, status: null, error: err2 instanceof Error ? err2.message : String(err2) };
    }
  }
}

export interface LivePageResult { status: "pass" | "fail"; result: string; }

async function fetchLivePage(url: string): Promise<LivePageResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: "follow" });
    clearTimeout(timer);
    if (!res.ok) {
      return { status: "fail", result: `Live URL returned HTTP ${res.status} — page may not be published yet (${url})` };
    }
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");

    // Canonical check — resolve relative hrefs against the fetched URL
    const canonAttr = doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "";
    const resolvedCanon = canonAttr ? new URL(canonAttr, url).href.split("#")[0].split("?")[0].replace(/\/+$/, "") : "";
    const cleanUrl = url.split("#")[0].split("?")[0].replace(/\/+$/, "");
    const canonOk = !!canonAttr && resolvedCanon === cleanUrl;

    // Schema check
    const hasSchema = doc.querySelectorAll('script[type="application/ld+json"]').length > 0;

    const issues: string[] = [];
    if (!canonAttr) issues.push("canonical tag missing on live page");
    else if (!canonOk) issues.push(`canonical is ${canonAttr} (not self-referencing)`);
    if (!hasSchema) issues.push("no JSON-LD schema found on live page");

    if (issues.length === 0) {
      return { status: "pass", result: `Live URL verified (${url}): canonical is self-referencing and schema is present.` };
    }
    return { status: "fail", result: issues.join("; ") };
  } catch (err) {
    clearTimeout(timer);
    return { status: "fail", result: `Could not reach live URL (${url}): ${err instanceof Error ? err.message : String(err)}` };
  }
}

const PAGESPEED_METRICS = [
  { key: "first-contentful-paint",    label: "First Contentful Paint" },
  { key: "largest-contentful-paint",  label: "Largest Contentful Paint" },
  { key: "total-blocking-time",       label: "Total Blocking Time" },
  { key: "cumulative-layout-shift",   label: "Cumulative Layout Shift" },
  { key: "speed-index",               label: "Speed Index" },
  { key: "interactive",               label: "Time to Interactive" },
];

export interface PageSpeedMetric { label: string; value: string; score: number | null; }
export interface PageSpeedResult {
  score: number | null;
  metrics: PageSpeedMetric[];
  error?: string;
}

async function runPageSpeed(url: string, strategy: "mobile" | "desktop" = "mobile"): Promise<PageSpeedResult> {
  try {
    const endpoint = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}&key=${PAGESPEED_API_KEY}`;
    const res = await fetch(endpoint);
    if (!res.ok) {
      const body = await res.text();
      return { score: null, metrics: [], error: `PageSpeed API returned ${res.status}: ${body.slice(0, 200)}` };
    }
    const data = await res.json();
    const rawScore = data?.lighthouseResult?.categories?.performance?.score;
    const audits = data?.lighthouseResult?.audits ?? {};
    const metrics: PageSpeedMetric[] = PAGESPEED_METRICS.map(({ key, label }) => ({
      label,
      value: audits[key]?.displayValue ?? "—",
      score: audits[key]?.score ?? null,
    }));
    return { score: rawScore !== undefined ? Math.round(rawScore * 100) : null, metrics };
  } catch (err) {
    return { score: null, metrics: [], error: err instanceof Error ? err.message : String(err) };
  }
}
