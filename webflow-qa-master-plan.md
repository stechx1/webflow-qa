# Webflow QA Copilot — Master Plan

This is the canonical reference for this project. It traces every item back to the
two original source documents (`Webflow-Pre-Launch-Checklist.pdf` and
`Webflow-QA-and-Audit-Guide.pdf`), records what's actually built vs. not, and
documents the architecture decisions made along the way so nothing has to be
re-explained from scratch.

---

## 1. What this is

A Chrome extension that walks through the Webflow Pre-Launch Checklist page by
page: automated checks run instantly, AI-assisted checks call the user's own
Anthropic or OpenAI key, manual checks are gated one at a time, and everything
exports to a downloadable PDF at the end. Built for internal team use across
multiple Webflow sites (Unmudl, Technicians of America, Technician Economy).

---

## 2. Architecture decisions

| Decision | Choice | Why |
|---|---|---|
| Extension framework | **WXT** (not Plasmo) | Plasmo is in maintenance mode as of 2026, WXT is Vite-based and actively maintained |
| UI | React + TypeScript, hand-rolled CSS | Tailwind was originally planned but never actually wired up, plain CSS with variables was simpler and got built instead |
| AI provider | **Both** Anthropic and OpenAI, user picks in Options | `lib/aiClient.ts` is a shared interface, `claudeClient.ts` / `openaiClient.ts` implement it |
| API key | **Bring your own**, per user, stored in `chrome.storage.local` | No backend, no shared cost, no server in between |
| Backend | **None.** Pure client-side extension | All AI calls go directly browser → provider API |
| Export | **PDF**, generated client-side via `jsPDF` | No ClickUp API integration, user attaches the PDF manually |
| Distribution | Unpacked `.output/chrome-mv3` build, loaded manually | Internal team tool, no Chrome Web Store listing needed |
| Wizard flow | Sequential, gated. Auto-checks bundled into one "Step 1" screen, AI/manual checks one at a time after | Auto-checks need no human decision, bundling them avoids forcing clicks through non-decisions |
| Issue handling | Uniform across all check types: clean → single Continue button; issue found → Re-check or Continue Anyway | Same pattern whether it's an automated check, an AI check, or a manual one |

---

## 3. Full checklist mapping

Every row below is from the original PDFs. **Type** = how it's currently
classified in `lib/checklistSchema.ts`. **Status** reflects what's actually
true in the code right now, not what's aspirational.

### Content & copy

| Original checklist item | Type | Status |
|---|---|---|
| Proofread end to end, no spelling/grammar mistakes | AI | Working. Now receives labeled headings/nav/body text instead of one flat blob, this fixed false grammar-flags on short headings |
| No duplicate or repeated cards | **Auto** (moved from AI) | Working, verified on a real page. Groups DOM siblings by parent+class, compares text only within the same structural group, so a nav label and a heading are never compared as "duplicates" |
| No lorem ipsum / PLACEHOLDER / temp copy | Auto | Working |
| Numbers/claims/names/prices consistent across the page | **Auto** (moved from AI) | Working as a best-effort heuristic: finds a stated count near the top of the page, compares against the closest-sized repeated list. Discloses what it matched against, isn't guaranteed semantically correct |
| Numbers/claims/names/prices factually correct (ground truth) | Manual | Working (split out from the "consistent" item per your review comment, since AI/code can check consistency but not real-world accuracy) |
| Required disclaimers present | **Auto** (moved from AI) | **Known issue**: no applicability logic. Currently flags every page missing the configured disclaimer string, even pages that don't make job/outcome claims. **Agreed fix, not built**: keyword scan (jobs/courses/hiring/training/get hired/placement/salary) to decide whether a page needs the disclaimer before checking for it |
| Brand voice consistent, trademarks correct | Split into two items (see below) | — |
| → Trademark symbols (™/®) consistent | **New auto item** | Working, rule-based, configured in `lib/siteConfig.ts` |
| → Brand voice / tone consistent | AI | Working, narrowed to tone only since symbols are now handled separately |

### Structure / HTML

| Original checklist item | Type | Status |
|---|---|---|
| Exactly one H1 | Auto | Working |
| Headings hierarchical (H1→H2→H3) | Auto | Working, but only catches "H3 before any H2," not all skip patterns |
| Eyebrow labels / stat numbers not headings | Auto | **Not implemented.** Shows honest ⏳ "Not Checked" |
| Table cells / comparison values not headings | Auto | **Not implemented.** Shows honest ⏳ "Not Checked" |
| One clear primary CTA, real links, no dead links | Auto | Working, but `href="#"` is flagged even though Webflow uses bare `#` for lightboxes/modals legitimately, known false-positive risk |

### SEO basics

| Original checklist item | Type | Status |
|---|---|---|
| SEO title set, ~50–60 chars | Auto | Working (length only, not quality) |
| Meta description set, ~150–160 chars | Auto | Working (length only) |
| Canonical points to this page's own URL | Auto | Working, **staging-aware**: skips the self-reference check on `.webflow.io`/staging/preview domains since canonical correctly points to the future live URL during QA |
| Slug clean, lowercase, hyphenated | Auto | Working |
| Page indexed (no accidental noindex) | Auto | Working, but DOM-only, doesn't check `robots.txt` or HTTP headers |
| OG/Twitter image set (1200×630) | Auto | Working, but only checks the tag exists, not that the image loads or is actually 1200×630 |
| Page appears in sitemap | Auto | **Not implemented.** Shows honest ⏳ |

### AEO / GEO

| Original checklist item | Type | Status |
|---|---|---|
| Page-specific JSON-LD present | Auto | Working |
| Correct schema type | Auto | Working (type presence only, doesn't validate required fields per type) |
| FAQ schema matches visible text word-for-word | **Auto** (moved from AI) | Working, literal string comparison between JSON-LD Q&A pairs and visible text. Passes with "doesn't apply" if no FAQPage schema exists |
| Schema validated in Rich Results Test, zero errors | Manual | Working as designed (no public API exists for this, stays manual) |
| Facts/stats written as plain quotable sentences | AI | **Needs rebuild.** Currently just asks "are facts quotable," with no presence-check first. **Agreed redesign, not built**: detect whether the page states any numbers/claims at all → if none, return "not applicable" (new verdict state needed) → if numbers exist, check whether each has an adjacent source/citation/link, fail listing which ones don't |

### Broken links

| Original checklist item | Type | Status |
|---|---|---|
| No broken links / 404s | Auto | **Not implemented.** Shows honest ⏳. This is real Phase 3 work: fetch-based status checking, distinguishing confirmed-broken / confirmed-working / couldn't-verify (cross-origin) |
| No staging/webflow.io links | Auto | Working |
| No '#' placeholder links | Auto | Working, same lightbox false-positive risk as the CTA check above |
| External links open correctly | Manual | Working as designed |

### Images & performance

| Original checklist item | Type | Status |
|---|---|---|
| Every meaningful image has alt text | Auto | Working, presence only, not alt-text *quality*. Also blind to CSS background-images (no `alt` concept) |
| Images compressed/WebP/responsive | Auto | Working, excludes `.svg` (correct format for icons), but can't detect CDN content-negotiated WebP served without `.webp` in the URL |
| Hero eager, rest lazy | Auto | Working, assumes first image in DOM order is the hero, not always true |
| Lighthouse ≥90 mobile | Auto | **Not implemented.** Shows honest ⏳. Needs PageSpeed Insights API integration (separate free Google API key, can't reach staging URLs) |

### Responsive & cross-browser

| Original checklist item | Type | Status |
|---|---|---|
| Correct at desktop/tablet/mobile breakpoints | Manual | Working as designed |
| No horizontal scroll/overflow on mobile | Auto | Working, but **only tests the current browser width** at the moment you click "Run Audit," result text discloses this |
| Checked in Chrome + Safari + real phone | Manual | Working as designed |
| Forms submit, success/error states | Manual | Working as designed |

### Accessibility

| Original checklist item | Type | Status |
|---|---|---|
| Contrast passes WCAG AA | Auto | **Real check now**, was a placeholder, now does actual luminance/contrast-ratio math per text element. Same single-viewport caveat as overflow/tap-targets |
| Keyboard focus visible | Manual | Working as designed |
| Tap targets ≥44px | Auto | Working, same single-viewport caveat |

### Final publish

| Original checklist item | Type | Status |
|---|---|---|
| Re-test canonical + schema on LIVE URL | Auto | **Not implemented.** Shows honest ⏳. Needs a clean "re-run everything, stamped with which URL/domain type produced each result" flow |
| Request indexing in Google Search Console | Manual | Working as designed |

---

## 4. Active bugs / open design questions (not yet fixed)

All previously listed bugs from this section have been resolved. Current known limitations of the heuristic-based auto checks are noted inline in the table above.

### Recently fixed
- **Navigation detection missing Webflow sidebars** — fixed with ARIA role + link-density heuristic.
- **Disclaimer applicability** — moved to AI check; AI judges context instead of keyword scan.
- **Numbers/claims check picking up copyright notices and currency fragments** — `checkStatedCounts()` now filters candidates through a blocklist before picking a match: skips numbers preceded by `$` (handles comma-grouped amounts like `$58,230` by checking the char before the matched digits is not `,` and no `$` appears in the 20 chars before), numbers followed by `%`, abbreviated-unit words (`k`, `K`, `m`, `M`, `b`, `B`), and calendar years (2000–2099). Root cause: `innerText` collapses `$58,230\nAverage` into `230 Average`, and the old single-regex `.match()` grabbed that as a count claim.
- **Proofreading false positives on inline-span headings** — heading text extraction switched from `textContent` to `innerText` (layout-aware, block spans get newlines which are collapsed to spaces), zero-width joiners stripped, AI prompt updated to not flag heading spacing.
- **Broken links (links.status_codes)** — now implemented: HEAD-checks all unique URLs on the page via background service worker (bypasses CORS with `<all_urls>` host permission), falls back to range-GET if HEAD is rejected.
- **Live URL re-test (publish.live_retest)** — now implemented: on staging, fetches the live URL from the canonical tag via background and verifies canonical + schema; on live, verifies inline.

---

## 5. Explicitly not being touched right now

Per current instruction: anything in the "not implemented" rows above
(sitemap, link status codes, Lighthouse, live re-test, structure.eyebrows,
structure.table_cells) stays untouched until told otherwise. Only fixing
things that are built-but-wrong, not building new coverage.

---

## 6. File structure reference

```
webflow-qa-extension/
├── wxt.config.ts                   # manifest permissions, host_permissions for both AI providers + PageSpeed
├── entrypoints/
│   ├── background.ts               # message router, AI proxy, side panel behavior
│   ├── content.ts                  # all automated checks + structured page scrape for AI
│   ├── sidepanel/                  # the guided wizard UI
│   │   ├── App.tsx
│   │   └── style.css
│   └── options/                    # provider + API key + "your name" settings
│       └── App.tsx
└── lib/
    ├── checklistSchema.ts          # the full checklist, every item's id/section/type
    ├── siteConfig.ts               # editable per-site: trademark terms, required disclaimers
    ├── aiClient.ts                 # shared AI interface, builds the labeled-structure prompt
    ├── claudeClient.ts             # Anthropic implementation
    ├── openaiClient.ts             # OpenAI implementation
    └── pdfExport.ts                # builds the downloadable report
```

---

## 7. Working agreements for whoever picks this up

- Discuss before building. Batching multiple changes into one pass without checking in is how this got overwhelming once already.
- One fix at a time, test before moving to the next.
- Don't conflate "not built yet" with "broken." They get different treatment, broken things get fixed now, not-built things wait until explicitly requested.
- Rule-based wherever a question is answerable by counting/matching exact text. AI only where it's a genuine judgment call. When in doubt about which a given check is, that's worth a discussion, not an assumption.
