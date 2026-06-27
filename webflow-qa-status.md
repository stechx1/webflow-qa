# Where things actually stand right now

One place to check instead of scrolling back through chat. Updated as we go.

---

## ✅ Solid, tested, working as intended

- Wizard flow: auto-checks bundled into one Step 1 window, AI/manual checks one at a time after that
- Recheck-only-when-there's-an-issue logic, across all check types
- "Skip" button on AI checks
- "Your name" set once in Options, not asked every run
- PDF export
- Structural duplicate-card detection (Step 1, rule-based, scoped to repeated component groups)
- Real WCAG contrast check (no longer a placeholder)
- AI prompts now get labeled headings/nav/body text instead of one flat blob, this fixed the worst false positives (grammar-shaming short headings, etc.)
- Pending/not-checked items now show honestly as "Not Checked" everywhere (step view, summary, PDF), instead of silently looking identical to a pass

## ⚠️ Built, but has a known issue, don't fully trust yet

- **Navigation detection for AI checks misses sidebars without "nav" in the class name** (which is most Webflow sidebars). This is why "Manufacturing" got flagged as duplicated again in your last screenshot, the AI never got told that text was a nav label.
- **Disclaimer/trademark checks have no "does this page even need this" logic.** Fix agreed: rule-based keyword scan (jobs/courses/hiring/training/get hired/etc.) to decide applicability before checking presence. Not built yet.
- **Count-matching is a best-guess heuristic** ("closest-sized list wins"), works on most pages, not guaranteed semantically correct, but tells you what it matched against so you can sanity-check it.
- **Contrast/overflow/tap-target checks only test the current browser width** when you click "Run Audit," not all breakpoints.

## 🚫 Not built at all yet

- Real broken-link checking (HTTP status codes), sitemap check, PageSpeed/Lighthouse score, robots.txt check — all of Phase 3
- Numbers/claims sourcing check (your idea: detect if a number exists, then check if it's sourced, with a real "not applicable" outcome when there are no numbers)
- Per-item "Not Applicable" option in the UI (needed for the disclaimer/trademark applicability problem above)
- Progress persistence if you close the side panel mid-audit
- OG image dimension verification (currently only checks the tag exists, not that the image is actually 1200x630)
