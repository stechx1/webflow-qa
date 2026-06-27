import { callClaude } from "./claudeClient";
import { callOpenAI } from "./openaiClient";

export type AiProvider = "anthropic" | "openai";

export interface PageStructure {
  headings: { level: string; text: string }[];
  navLinks: string[];
  bodyText: string;
  pageLinks?: { text: string; href: string }[];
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
  const { headings, navLinks, bodyText, pageLinks } = request.pageStructure;

  const lines = [
    "You are reviewing a webpage for a QA checklist. Respond ONLY with JSON, no preamble, no markdown fences.",
    `Check: ${request.instructions}`,
    "",
    "IMPORTANT CONTEXT ABOUT THIS PAGE'S STRUCTURE, READ CAREFULLY BEFORE JUDGING:",
    "- NAVIGATION below is sidebar/menu/nav labels, not body content claims. A word appearing once in navigation and once in a heading or body text is NORMAL and is NOT a duplicate, do not flag it as repeated content.",
    "- HEADINGS are titles, labels, and CTAs. Short fragments are normal and intentional in headings (e.g. 'Train for it.' as a heading is a stylistic choice, not a grammar error). Do not apply body-text grammar standards to headings.",
    "- PAGE CONTENT and HEADINGS are extracted via browser innerText. In Webflow, headings are often split across multiple styled <span> elements with no HTML whitespace between them — these render visually correct via CSS but the extracted text may show words joined together (e.g. 'job-readytraining' or 'builtbyTechnicians'). This is a DOM extraction artifact, NOT a real spelling or spacing error. Do NOT flag any heading for missing spaces between words.",
    "- LINKS lists all hyperlinks on the page. For citation/sourcing checks, if a claim has a nearby link in the LINKS list, treat it as sourced.",
    "- Only flag something as duplicated or inconsistent if it appears more than once WITHIN THE SAME category (e.g. two body sentences contradicting each other), not across categories (nav vs heading vs body).",
    "",
    `NAVIGATION (${navLinks.length} items): ${navLinks.join(", ") || "none"}`,
    "",
    `HEADINGS:\n${headings.map((h) => `[${h.level}] ${h.text}`).join("\n") || "none"}`,
    "",
    `PAGE CONTENT:\n${bodyText}`,
  ];

  if (pageLinks && pageLinks.length > 0) {
    lines.push(
      "",
      `LINKS (${pageLinks.length} hyperlinks on the page):`,
      pageLinks.map((l) => `- "${l.text}" → ${l.href}`).join("\n")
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
