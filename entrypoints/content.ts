// Injected into the page being audited. Runs every "auto" check from the
// checklist and reports results back to the side panel via messaging.

import { TRADEMARK_TERMS, REQUIRED_DISCLAIMERS } from "@/lib/siteConfig";

export default defineContentScript({
  matches: ["<all_urls>"],
  main() {
    browser.runtime.onMessage.addListener((message) => {
      if (message?.type === "RUN_AUTO_CHECKS") {
        return Promise.resolve(runAutoChecks());
      }
      if (message?.type === "GET_PAGE_STRUCTURE") {
        return Promise.resolve(getPageStructure());
      }
    });
  },
});

interface AutoCheckResult {
  id: string;
  status: "pass" | "fail";
  result: string;
}

// --- Shared helper: groups elements by parent tag + className. ---
// This approximates "siblings rendered from the same repeated component"
// (Webflow Collection List items, repeated card divs, etc). It's the basis
// for both duplicate-card detection and stated-count verification, since
// both questions are really "how many of this repeated thing exist, and
// do any two of them say the same thing."
function groupSiblingsByParentAndClass(): Map<string, Element[]> {
  const groups = new Map<string, Element[]>();
  const allEls = [...document.querySelectorAll("body *")];
  for (const el of allEls) {
    const cls = (el.getAttribute("class") || "").trim();
    if (!cls) continue;
    const parent = el.parentElement;
    if (!parent) continue;
    const key = parent.tagName + ">" + cls;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(el);
  }
  return groups;
}

function checkDuplicateComponents(groups: Map<string, Element[]>): AutoCheckResult {
  const duplicates = new Set<string>();
  let checkedGroups = 0;

  for (const els of groups.values()) {
    if (els.length < 2) continue;
    // Only compare groups that look like content cards, not icon-only or
    // link-only repeated elements (e.g. nav items, map pin markers).
    const texts = els
      .map((el) => (el.textContent || "").trim().replace(/\s+/g, " "))
      .filter((t) => t.length > 15);
    if (texts.length < 2) continue;
    checkedGroups++;

    const seen = new Set<string>();
    for (const t of texts) {
      if (seen.has(t)) {
        duplicates.add(`"${t.slice(0, 60)}${t.length > 60 ? "…" : ""}" appears more than once in the same repeated component group.`);
      }
      seen.add(t);
    }
  }

  const list = [...duplicates];
  return {
    id: "content.duplicates",
    status: list.length === 0 ? "pass" : "fail",
    result:
      list.length === 0
        ? `Checked ${checkedGroups} repeated component group(s) on the page, no duplicate text found.`
        : list.slice(0, 5).join(" "),
  };
}

function checkStatedCounts(groups: Map<string, Element[]>): AutoCheckResult {
  const id = "content.numbers_consistent";
  const introText = document.body.innerText.slice(0, 1500);
  const countMatch = introText.match(/\b(\d+)\s+([a-zA-Z]+)\b/);

  if (!countMatch) {
    return { id, status: "pass", result: "No stated count (e.g. '12 industries') found near the top of the page." };
  }

  const statedCount = parseInt(countMatch[1], 10);

  // Find whichever repeated-sibling group's size is closest to the stated
  // number. This is a heuristic, not a guarantee, it picks the best
  // structural match it can find, it doesn't know semantically that "12
  // industries" specifically refers to the sidebar list. Good enough to
  // catch the common case (stated number vs. an actual list), and it says
  // exactly what it matched against so you can sanity-check it yourself.
  let bestGroup: Element[] | null = null;
  let bestDiff = Infinity;
  for (const els of groups.values()) {
    if (els.length < 2) continue;
    const diff = Math.abs(els.length - statedCount);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestGroup = els;
    }
  }

  if (!bestGroup) {
    return {
      id,
      status: "pass",
      result: `Found stated count "${countMatch[0]}" but no matching repeated list on the page to verify it against, check manually.`,
    };
  }

  if (bestGroup.length === statedCount) {
    return { id, status: "pass", result: `Stated "${countMatch[0]}" matches a list of ${bestGroup.length} items on the page.` };
  }

  return {
    id,
    status: "fail",
    result: `Page states "${countMatch[0]}" but the closest matching list on the page actually has ${bestGroup.length} items. Verify the count or the list.`,
  };
}

function checkTrademarkSymbols(): AutoCheckResult {
  const id = "content.trademark_symbols";
  const text = document.body.innerText;
  const issues: string[] = [];

  for (const { term, symbol } of TRADEMARK_TERMS) {
    const withSymbol = `${term}${symbol}`;
    const totalMentions = countOccurrences(text, term); // includes ones followed by the symbol, substring match
    const withSymbolMentions = countOccurrences(text, withSymbol);
    if (totalMentions > 0 && withSymbolMentions < totalMentions) {
      issues.push(`"${term}" appears ${totalMentions}x but only ${withSymbolMentions}x with its ${symbol} symbol.`);
    }
  }

  return {
    id,
    status: issues.length === 0 ? "pass" : "fail",
    result: issues.length === 0 ? "Configured trademark terms have consistent symbols (or aren't present on this page)." : issues.join(" "),
  };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

function checkDisclaimers(): AutoCheckResult {
  const id = "content.disclaimers";
  const text = document.body.innerText.toLowerCase();
  const missing = REQUIRED_DISCLAIMERS.filter((d) => !text.includes(d.toLowerCase()));
  return {
    id,
    status: missing.length === 0 ? "pass" : "fail",
    result:
      missing.length === 0
        ? "All configured required disclaimers found on the page."
        : `Missing: ${missing.join(", ")}. (Edit lib/siteConfig.ts if this page genuinely doesn't need these.)`,
  };
}

function checkFaqMatch(): AutoCheckResult {
  const id = "geo.faq_match";
  const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
  const faqPairs: { q: string; a: string }[] = [];

  for (const script of scripts) {
    try {
      const parsed = JSON.parse(script.textContent || "{}");
      const nodes = parsed["@graph"] || [parsed];
      for (const node of nodes) {
        if (node["@type"] === "FAQPage" && Array.isArray(node.mainEntity)) {
          for (const qa of node.mainEntity) {
            const q = qa.name || "";
            const a = qa.acceptedAnswer?.text || "";
            if (q && a) faqPairs.push({ q, a });
          }
        }
      }
    } catch {
      // ignore unparseable JSON-LD blocks, other checks already flag this
    }
  }

  if (faqPairs.length === 0) {
    return { id, status: "pass", result: "No FAQPage schema found on this page, check doesn't apply here." };
  }

  const pageText = document.body.innerText.replace(/\s+/g, " ").toLowerCase();
  const mismatches = faqPairs.filter(({ q, a }) => {
    const normQ = q.replace(/\s+/g, " ").toLowerCase();
    const normA = a.replace(/\s+/g, " ").toLowerCase();
    return !pageText.includes(normQ) || !pageText.includes(normA);
  });

  return {
    id,
    status: mismatches.length === 0 ? "pass" : "fail",
    result:
      mismatches.length === 0
        ? `All ${faqPairs.length} FAQ schema entries match visible page text exactly.`
        : `${mismatches.length} of ${faqPairs.length} FAQ schema entries don't appear verbatim in the visible text: ${mismatches.map((m) => `"${m.q.slice(0, 50)}"`).join(", ")}`,
  };
}

function runAutoChecks(): AutoCheckResult[] {
  const results: AutoCheckResult[] = [];
  const siblingGroups = groupSiblingsByParentAndClass();

  // --- Content & copy: placeholder text ---
  const bodyText = document.body.innerText.toLowerCase();
  const placeholderHits = ["lorem ipsum", "placeholder", "todo", "xxx"].filter((term) =>
    bodyText.includes(term)
  );
  results.push({
    id: "content.placeholder",
    status: placeholderHits.length === 0 ? "pass" : "fail",
    result: placeholderHits.length === 0 ? "No placeholder text found." : `Found: ${placeholderHits.join(", ")}`,
  });

  // --- Content & copy: structural duplicate / count / trademark / disclaimer checks ---
  results.push(checkDuplicateComponents(siblingGroups));
  results.push(checkStatedCounts(siblingGroups));
  results.push(checkTrademarkSymbols());
  results.push(checkDisclaimers());

  // --- Structure: H1 count ---
  const h1s = [...document.querySelectorAll("h1")];
  results.push({
    id: "structure.one_h1",
    status: h1s.length === 1 ? "pass" : "fail",
    result: `Found ${h1s.length} H1${h1s.length === 1 ? "" : "s"}: ${h1s.map((h) => h.textContent?.trim()).join(" | ") || "none"}`,
  });

  // --- Structure: heading hierarchy (rough check, flags H3 before any H2) ---
  const headings = [...document.querySelectorAll("h1,h2,h3")].map((h) => h.tagName);
  let hierarchyOk = true;
  let sawH2 = false;
  for (const tag of headings) {
    if (tag === "H2") sawH2 = true;
    if (tag === "H3" && !sawH2) hierarchyOk = false;
  }
  results.push({
    id: "structure.hierarchy",
    status: hierarchyOk ? "pass" : "fail",
    result: hierarchyOk ? "Heading order looks sequential." : "Found an H3 before any H2, check hierarchy.",
  });

  // --- Structure: dead/placeholder CTA links ---
  const allLinks = [...document.querySelectorAll("a")];
  const suspiciousLinks = allLinks.filter((a) => {
    const href = a.getAttribute("href");
    return !href || href === "#" || a.href.includes("webflow.io");
  });
  results.push({
    id: "structure.cta",
    status: suspiciousLinks.length === 0 ? "pass" : "fail",
    result:
      suspiciousLinks.length === 0
        ? "No dead/placeholder links found."
        : `${suspiciousLinks.length} suspicious link(s): ${suspiciousLinks.map((a) => a.textContent?.trim() || "(no text)").join(", ")}`,
  });
  results.push({
    id: "links.placeholder",
    status: suspiciousLinks.filter((a) => a.getAttribute("href") === "#" || !a.getAttribute("href")).length === 0 ? "pass" : "fail",
    result: "See structure.cta for detail.",
  });
  results.push({
    id: "links.staging",
    status: suspiciousLinks.filter((a) => a.href.includes("webflow.io")).length === 0 ? "pass" : "fail",
    result: "See structure.cta for detail.",
  });

  // --- SEO: title length ---
  const title = document.title || "";
  results.push({
    id: "seo.title",
    status: title.length >= 30 && title.length <= 60 ? "pass" : "fail",
    result: `"${title}" (${title.length} chars)`,
  });

  // --- SEO: meta description length ---
  const metaDesc = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
  const descLen = metaDesc?.content.length ?? 0;
  results.push({
    id: "seo.description",
    status: descLen >= 120 && descLen <= 160 ? "pass" : "fail",
    result: metaDesc ? `${descLen} chars` : "MISSING",
  });

  // --- SEO: canonical self-reference ---
  const canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  const here = location.href.split("#")[0].split("?")[0].replace(/\/+$/, "");
  const canonicalHref = canonicalEl?.href.split("#")[0].split("?")[0].replace(/\/+$/, "");
  const isStaging = /\.webflow\.io$|^staging\.|^preview\./.test(location.hostname);
  results.push({
    id: "seo.canonical",
    status: isStaging ? "pass" : canonicalEl && canonicalHref === here ? "pass" : "fail",
    result: isStaging
      ? `On a staging/preview domain (${location.hostname}), canonical can't be self-referencing yet. Re-verify on the live URL: ${canonicalEl?.href ?? "MISSING"}`
      : canonicalEl
        ? `Canonical: ${canonicalEl.href}`
        : "MISSING",
  });

  // --- SEO: slug cleanliness ---
  const slug = location.pathname;
  const slugClean = /^[a-z0-9\-\/]*$/.test(slug);
  results.push({
    id: "seo.slug",
    status: slugClean ? "pass" : "fail",
    result: slug,
  });

  // --- SEO: indexed (no noindex) ---
  const robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
  const noindex = robotsMeta?.content.toLowerCase().includes("noindex") ?? false;
  results.push({
    id: "seo.indexed",
    status: !noindex ? "pass" : "fail",
    result: noindex ? "noindex found!" : "No noindex tag (robots.txt and HTTP headers aren't checked yet, that's Phase 3).",
  });

  // --- SEO: OG image ---
  const ogImage = document.querySelector('meta[property="og:image"]') as HTMLMetaElement | null;
  results.push({
    id: "seo.og_image",
    status: ogImage ? "pass" : "fail",
    result: ogImage ? `${ogImage.content} (existence only, not yet verified to load or be 1200x630)` : "MISSING",
  });

  // --- AEO/GEO: JSON-LD presence + type ---
  const jsonLdScripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
  const types: string[] = [];
  let parseError = false;
  for (const script of jsonLdScripts) {
    try {
      const parsed = JSON.parse(script.textContent || "{}");
      const nodes = parsed["@graph"] || [parsed];
      for (const node of nodes) if (node["@type"]) types.push(node["@type"]);
    } catch {
      parseError = true;
    }
  }
  results.push({
    id: "geo.jsonld_present",
    status: jsonLdScripts.length > 0 && !parseError ? "pass" : "fail",
    result: jsonLdScripts.length === 0 ? "No JSON-LD found." : parseError ? "JSON-LD present but failed to parse." : `${jsonLdScripts.length} script(s) found.`,
  });
  results.push({
    id: "geo.schema_type",
    status: types.length > 0 ? "pass" : "fail",
    result: types.length > 0 ? types.join(", ") : "No @type found in JSON-LD.",
  });

  // --- AEO/GEO: FAQ schema vs visible text ---
  results.push(checkFaqMatch());

  // --- Images: alt text ---
  const imgs = [...document.querySelectorAll("img")];
  const missingAlt = imgs.filter((img) => !img.alt || !img.alt.trim());
  results.push({
    id: "images.alt_text",
    status: missingAlt.length === 0 ? "pass" : "fail",
    result: `${missingAlt.length} of ${imgs.length} images missing alt text. (Presence only, not yet checking alt text quality.)`,
  });

  // --- Images: format (rough check for webp usage, SVGs excluded) ---
  const nonWebp = imgs.filter(
    (img) => img.currentSrc && !img.currentSrc.includes(".webp") && !img.currentSrc.endsWith(".svg") && !img.currentSrc.startsWith("data:")
  );
  results.push({
    id: "images.format",
    status: nonWebp.length === 0 ? "pass" : "fail",
    result: nonWebp.length === 0 ? "All non-SVG images appear to be WebP." : `${nonWebp.length} non-WebP image(s) found.`,
  });

  // --- Images: loading attribute ---
  const lazyMissing = imgs.slice(1).filter((img) => img.loading !== "lazy");
  results.push({
    id: "images.loading",
    status: lazyMissing.length === 0 ? "pass" : "fail",
    result: lazyMissing.length === 0 ? "Non-hero images are lazy-loaded." : `${lazyMissing.length} non-hero image(s) not set to lazy.`,
  });

  // --- Responsive: horizontal overflow (checked at current viewport width only) ---
  const hasOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
  results.push({
    id: "responsive.overflow",
    status: !hasOverflow ? "pass" : "fail",
    result: hasOverflow
      ? `scrollWidth (${document.documentElement.scrollWidth}) exceeds clientWidth (${document.documentElement.clientWidth}) at ${window.innerWidth}px wide. Re-check at other breakpoints too.`
      : `No horizontal overflow detected at ${window.innerWidth}px wide. Re-check at other breakpoints too, this only tested the current width.`,
  });

  // --- Accessibility: tap target size (checked at current viewport width only) ---
  const tappables = [...document.querySelectorAll("a,button")];
  const tooSmall = tappables.filter((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
  });
  results.push({
    id: "a11y.tap_targets",
    status: tooSmall.length === 0 ? "pass" : "fail",
    result: `${tooSmall.length === 0 ? "All" : tooSmall.length + " of " + tappables.length} tap target(s) under 44px at ${window.innerWidth}px wide.`,
  });

  // --- Accessibility: contrast (real check, not a placeholder) ---
  results.push(checkContrast());

  return results;
}

function checkContrast(): AutoCheckResult {
  const id = "a11y.contrast";
  const candidates = [...document.querySelectorAll("p,span,a,li,h1,h2,h3,h4,button,label")];
  const failures: string[] = [];
  let checked = 0;

  for (const el of candidates) {
    const text = (el.textContent || "").trim();
    if (text.length < 3) continue;
    const style = window.getComputedStyle(el);
    const color = parseRgb(style.color);
    const bg = findEffectiveBackground(el);
    if (!color || !bg) continue;

    checked++;
    const ratio = contrastRatio(color, bg);
    const fontSize = parseFloat(style.fontSize);
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && parseInt(style.fontWeight, 10) >= 700);
    const threshold = isLarge ? 3 : 4.5; // WCAG AA

    if (ratio < threshold && failures.length < 8) {
      failures.push(`"${text.slice(0, 30)}${text.length > 30 ? "…" : ""}" (${ratio.toFixed(2)}:1, needs ${threshold}:1)`);
    }
  }

  return {
    id,
    status: failures.length === 0 ? "pass" : "fail",
    result:
      failures.length === 0
        ? `Checked ${checked} text element(s) against WCAG AA, all passed.`
        : `${failures.length} element(s) below WCAG AA contrast: ${failures.join(", ")}`,
  };
}

function parseRgb(value: string): [number, number, number, number] | null {
  const match = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
  if (!match) return null;
  return [parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3]), match[4] !== undefined ? parseFloat(match[4]) : 1];
}

function findEffectiveBackground(el: Element): [number, number, number, number] | null {
  let current: Element | null = el;
  while (current) {
    const bg = parseRgb(window.getComputedStyle(current).backgroundColor);
    if (bg && bg[3] > 0) return bg;
    current = current.parentElement;
  }
  return [255, 255, 255, 1]; // default to white if nothing opaque found
}

function relativeLuminance([r, g, b]: [number, number, number, number]): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(a: [number, number, number, number], b: [number, number, number, number]): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// Structured scrape for AI checks. Instead of one flattened blob of text
// (which is what caused the AI to confuse a sidebar nav label for a
// duplicated content claim), this labels what's navigation, what's a
// heading, and what's actual body copy, so the AI prompt can tell it apart.
function getPageStructure() {
  const headings = [...document.querySelectorAll("h1,h2,h3,h4")]
    .map((h) => ({ level: h.tagName.toLowerCase(), text: (h.textContent || "").trim() }))
    .filter((h) => h.text);

  // Layer 1: semantic tags + ARIA role + Webflow's w-nav classes + class-name heuristic
  const selectorLinks = [...document.querySelectorAll(
    "nav a, [role='navigation'] a, [class*='nav'] a, aside a"
  )].map((a) => (a.textContent || "").trim()).filter(Boolean);

  // Layer 2: link-density heuristic — catches Webflow sidebars built as plain
  // <div>/<ul> containers where ≥80% of direct children are short links.
  // These never have "nav" in the class name so the selector above misses them.
  const densityLinks: string[] = [];
  for (const container of document.querySelectorAll("div, ul, section")) {
    const children = [...container.children];
    if (children.length < 3) continue;
    const linkChildren = children.filter((child) => {
      if (child.tagName === "A") return true;
      if (child.tagName === "LI") {
        const anchors = child.querySelectorAll("a");
        return anchors.length === 1 && (child.textContent || "").trim().length < 80;
      }
      return false;
    });
    if (linkChildren.length / children.length >= 0.8) {
      for (const a of container.querySelectorAll("a")) {
        const text = (a.textContent || "").trim();
        if (text && text.length < 80) densityLinks.push(text);
      }
    }
  }

  const navLinks = [...new Set([...selectorLinks, ...densityLinks])];

  return {
    headings,
    navLinks,
    bodyText: document.body.innerText.slice(0, 8000),
  };
}
