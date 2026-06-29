import { callClaude } from "./claudeClient";
import { callOpenAI } from "./openaiClient";

export type AiProvider = "anthropic" | "openai";

export interface PageStructure {
  headings: { level: string; text: string }[];
  navLinks: string[];
  bodyText: string;
  hiddenText?: string; // text from display:none tabs, modals, accordions
  pageLinks?: { text: string; href: string; context?: string }[];
}

export interface AiCheckRequest {
  checkId: string;
  instructions: string;
  pageStructure: PageStructure;
}

export interface AiCheckVerdict {
  status: "pass" | "warning" | "fail";
  issues: string[];
  suggestions: string[];
  raw?: string;
}


export async function runAiCheck(request: AiCheckRequest): Promise<AiCheckVerdict> {
  const settings = await browser.storage.local.get(["aiProvider", "apiKey", "aiModel"]);
  const provider = settings.aiProvider as AiProvider | undefined;
  const apiKey = settings.apiKey as string | undefined;
  const model = settings.aiModel as string | undefined;

  if (!provider || !apiKey) {
    return {
      status: "warning",
      issues: ["No API key configured."],
      suggestions: ["Add an Anthropic or OpenAI API key in the extension's options page to enable AI checks."],
    };
  }

  const prompt = buildPrompt(request);

  // TEMP DEBUG — remove after inspecting
  if (request.checkId === "geo.quotable") {
    console.log(`[geo.quotable] prompt sent to AI (${prompt.length} chars):\n`, prompt);
  }

  try {
    const raw = provider === "anthropic"
      ? await callClaude(apiKey, prompt, model)
      : await callOpenAI(apiKey, prompt, model);
    return parseVerdict(raw);
  } catch (err) {
    return {
      status: "warning",
      issues: [`AI call failed: ${err instanceof Error ? err.message : String(err)}`],
      suggestions: ["Check your API key, or mark this check manually."],
    };
  }
}

function buildPrompt(request: AiCheckRequest): string {
  const { headings, navLinks, bodyText, hiddenText, pageLinks } = request.pageStructure;

  const isProofread = request.checkId === "content.proofread";

  const lines = [
    "You are reviewing a webpage for a QA checklist. Respond ONLY with JSON, no preamble, no markdown fences.",
    `Check: ${request.instructions}`,
    "",
    "IMPORTANT CONTEXT ABOUT THIS PAGE'S STRUCTURE, READ CAREFULLY BEFORE JUDGING:",
    ...(isProofread ? [] : [
      "- NAVIGATION below is sidebar/menu/nav labels, not body content claims. A word appearing once in navigation and once in a heading or body text is NORMAL and is NOT a duplicate, do not flag it as repeated content.",
    ]),
    "- HEADINGS are titles, labels, and CTAs. Short fragments are normal and intentional in headings (e.g. 'Train for it.' as a heading is a stylistic choice, not a grammar error). Do not apply body-text grammar standards to headings. However DO flag genuine spelling errors in headings.",
    "- PAGE CONTENT and HEADINGS are extracted via browser innerText. In Webflow, headings are often split across multiple styled <span> elements with no HTML whitespace between them — these render visually correct via CSS but the extracted text may show words joined together (e.g. 'job-readytraining' or 'builtbyTechnicians'). This is a DOM extraction artifact, NOT a real spelling or spacing error. Do NOT flag any heading for missing spaces between words.",
    "- HIDDEN CONTENT contains text from tab panels, modals, and accordions that are not currently visible. Treat this content as part of the page — if it contains claims, sourcing requirements apply to it too.",
    "- Links are annotated inline in PAGE CONTENT and HIDDEN CONTENT as [→href] immediately after the link text. If a stat or claim has a [→href] annotation nearby in the text, it is sourced — the href IS the source. Do not flag it as unsourced.",
    "- Only flag something as duplicated or inconsistent if it appears more than once WITHIN THE SAME category (e.g. two body sentences contradicting each other), not across categories (nav vs heading vs body).",
    "",
  ];

  if (!isProofread) {
    lines.push(`NAVIGATION (${navLinks.length} items): ${navLinks.join(", ") || "none"}`, "");
  }

  lines.push(
    `HEADINGS:\n${headings.map((h) => `[${h.level}] ${h.text}`).join("\n") || "none"}`,
    "",
    `PAGE CONTENT:\n${bodyText}`,
  );

  if (hiddenText) {
    lines.push(
      "",
      "HIDDEN CONTENT (tabs, modals, accordions — not visible by default but part of the page):",
      hiddenText
    );
  }

  if (pageLinks && pageLinks.length > 0) {
    lines.push(
      "",
      `LINKS (${pageLinks.length} hyperlinks on the page):`,
      pageLinks.map((l) => {
        const base = `- "${l.text}" → ${l.href}`;
        return l.context ? `${base} [near: "${l.context}"]` : base;
      }).join("\n")
    );
  }

  lines.push(
    "",
    'Respond with this exact JSON shape: {"status": "pass" | "warning" | "fail", "issues": string[], "suggestions": string[]}',
    "Each issue/suggestion should be a short, standalone sentence. Don't repeat the same point in both issues and suggestions.",
  );

  return lines.join("\n");
}

function parseVerdict(raw: string): AiCheckVerdict {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned);
    return {
      status: parsed.status ?? "warning",
      issues: parsed.issues ?? [],
      suggestions: parsed.suggestions ?? [],
      raw,
    };
  } catch {
    return {
      status: "warning",
      issues: ["Could not parse AI response as JSON."],
      suggestions: [],
      raw,
    };
  }
}
