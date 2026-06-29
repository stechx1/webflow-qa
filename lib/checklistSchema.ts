export type CheckType = "auto" | "ai" | "manual" | "pagespeed";
export type CheckStatus = "pending" | "pass" | "fail" | "skipped";

export interface ChecklistItem {
  id: string;
  section: string;
  label: string;
  prompt?: string; // AI instruction when it differs from the display label
  type: CheckType;
  status: CheckStatus;
  result?: string; // what the auto-check found, or the AI's verdict text
  notes?: string; // user's manual notes
  timestamp?: string;
}

export interface PageAudit {
  pageUrl: string;
  pageName: string;
  builtBy: string;
  date: string;
  items: ChecklistItem[];
  overallStatus: "in_progress" | "complete";
}

// The full checklist, ported from the Pre-Launch Checklist PDF.
// "auto" items get filled in by the content script automatically.
// "ai" and "manual" items are walked one at a time by the sidepanel wizard.
export const CHECKLIST_TEMPLATE: Omit<ChecklistItem, "status" | "result" | "notes" | "timestamp">[] = [
  // Content & copy
  { id: "content.proofread", section: "Content & copy", label: "Proofread end to end, no spelling/grammar mistakes", type: "ai" },
  { id: "content.duplicates", section: "Content & copy", label: "No duplicate or repeated cards (exact text match within a component group)", type: "auto" },
  { id: "content.placeholder", section: "Content & copy", label: "No lorem ipsum / PLACEHOLDER / temp copy", type: "auto" },
  { id: "content.numbers_consistent", section: "Content & copy", label: "Stated counts match actual counts on the page", type: "auto" },
  { id: "content.numbers_correct", section: "Content & copy", label: "Numbers/claims/names/prices factually correct (ground truth)", type: "manual" },
  { id: "content.disclaimers", section: "Content & copy", label: "Employment disclaimer present if needed", prompt: "Does this page make employment or job-placement claims? If yes, verify a disclaimer stating employment is not guaranteed is present. If it only discusses jobs or careers in a general educational context without promising outcomes, return pass.", type: "ai" },
  { id: "content.trademark_symbols", section: "Content & copy", label: "Trademark symbols (™/®) applied consistently (configured list)", type: "auto" },
  { id: "content.trademark_review", section: "Content & copy", label: "Review the page manually: are there any brand names, product names, or phrases that need a ™ or ® symbol that aren't covered by the auto-check above?", type: "manual" },
  { id: "content.brand_voice", section: "Content & copy", label: "Brand voice / tone consistent", type: "ai" },

  // Structure / HTML
  { id: "structure.one_h1", section: "Structure / HTML", label: "Exactly one H1 on the page", type: "auto" },
  { id: "structure.hierarchy", section: "Structure / HTML", label: "Headings hierarchical: H1 → H2 → H3", type: "auto" },
  { id: "structure.eyebrows", section: "Structure / HTML", label: "Eyebrow labels / stat numbers are not headings", type: "auto" },
  { id: "structure.table_cells", section: "Structure / HTML", label: "Table cells / comparison values are not headings", type: "auto" },
  { id: "structure.cta", section: "Structure / HTML", label: "One clear primary CTA, real links, no dead '#' links", type: "auto" },

  // SEO
  { id: "seo.title", section: "SEO basics", label: "SEO title set, ~50–60 chars", type: "auto" },
  { id: "seo.description", section: "SEO basics", label: "Meta description set, ~150–160 chars", type: "auto" },
  { id: "seo.canonical", section: "SEO basics", label: "Canonical points to this page's own URL", type: "auto" },
  { id: "seo.slug", section: "SEO basics", label: "Slug is clean, lowercase, hyphenated", type: "auto" },
  { id: "seo.indexed", section: "SEO basics", label: "Page is indexed (no accidental noindex)", type: "auto" },
  { id: "seo.og_image", section: "SEO basics", label: "Open Graph + Twitter image set (1200x630)", type: "auto" },
  { id: "seo.sitemap", section: "SEO basics", label: "Page appears in sitemap", type: "auto" },

  // AEO / GEO
  { id: "geo.jsonld_present", section: "AEO / GEO", label: "Page-specific JSON-LD added before </body>", type: "auto" },
  { id: "geo.schema_type", section: "AEO / GEO", label: "Correct schema type (Article, FAQPage, etc.)", type: "auto" },
  { id: "geo.faq_match", section: "AEO / GEO", label: "FAQ schema matches visible on-page text (exact compare)", type: "auto" },
  { id: "geo.rich_results", section: "AEO / GEO", label: "Schema validated in Google Rich Results Test, zero errors", type: "manual" },
  { id: "geo.quotable", section: "AEO / GEO", label: "Key facts/stats are sourced", prompt: "From PAGE CONTENT and HIDDEN CONTENT, identify specific numbers, statistics, percentages, or dollar amounts used as factual claims (e.g. '$58k salary', '94% placement', '500+ employers'). Ignore copyright years, step numbers, and nav labels. If none exist, return pass. To check sourcing: look at the text IMMEDIATELY surrounding each claim — links appear inline as [→href] right after the link text. If a [→href] annotation appears within the same block as the claim, the claim IS sourced — do not flag it. Only flag claims where no [→href] appears anywhere in the same text block.", type: "ai" },

  // Broken links
  { id: "links.status_codes", section: "Broken links", label: "No broken links / 404s (internal + external)", type: "auto" },
  { id: "links.staging", section: "Broken links", label: "No links to staging / webflow.io URLs", type: "auto" },
  { id: "links.placeholder", section: "Broken links", label: "No '#' placeholder links on buttons/CTAs", type: "auto" },
  { id: "links.external_open", section: "Broken links", label: "External links open correctly", type: "manual" },

  // Images & performance
  { id: "images.alt_text", section: "Images & performance", label: "Every meaningful image has descriptive alt text", type: "auto" },
  { id: "images.format", section: "Images & performance", label: "Images compressed, served as WebP, responsive sizes on", type: "auto" },
  { id: "images.loading", section: "Images & performance", label: "Hero image eager/high priority, rest lazy-loaded", type: "auto" },
  { id: "images.lighthouse", section: "Images & performance", label: "Lighthouse Performance ≥90 mobile (PageSpeed Insights)", type: "pagespeed" },

  // Responsive & cross-browser
  { id: "responsive.breakpoints", section: "Responsive & cross-browser", label: "Correct at desktop / tablet / mobile breakpoints", type: "manual" },
  { id: "responsive.overflow", section: "Responsive & cross-browser", label: "No horizontal scroll or overflow on mobile", type: "auto" },
  { id: "responsive.browsers", section: "Responsive & cross-browser", label: "Checked in Chrome + Safari + a real phone", type: "manual" },
  { id: "responsive.forms", section: "Responsive & cross-browser", label: "Forms submit and show success/error states", type: "manual" },

  // Accessibility
  { id: "a11y.contrast", section: "Accessibility", label: "Text/background contrast passes WCAG AA (4.5:1 body)", type: "auto" },
  { id: "a11y.keyboard", section: "Accessibility", label: "Links/buttons keyboard-focusable with visible focus state", type: "manual" },
  { id: "a11y.tap_targets", section: "Accessibility", label: "Tap targets large enough on mobile (~44px)", type: "auto" },

  // Final publish
  { id: "publish.live_retest", section: "Final publish", label: "Re-tested canonical + schema on the LIVE URL", type: "auto" },
  { id: "publish.gsc", section: "Final publish", label: "Requested indexing in Google Search Console", type: "manual" },
];
