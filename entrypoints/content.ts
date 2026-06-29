// Injected into the page being audited. Runs every "auto" check from the
// checklist and reports results back to the side panel via messaging.

import { TRADEMARK_TERMS } from "@/lib/siteConfig";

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
        : `${list.length} duplicate(s) found:\n${bulletList(list)}`,
  };
}

function checkStatedCounts(groups: Map<string, Element[]>): AutoCheckResult {
  const id = "content.numbers_consistent";
  const introText = document.body.innerText.slice(0, 1500);

  // Match number + word pairs, then filter out non-count numbers before picking one.
  // Require the word to be at least 3 letters so single-letter units (e.g. "m", "k") don't slip through.
  const candidates = [...introText.matchAll(/\b(\d{1,5})\s+([a-zA-Z]{3,})\b/g)];

  const countMatch = candidates.find((m) => {
    const num = parseInt(m[1], 10);
    const pos = m.index!;

    if (num < 2) return false; // "1 thing" is never a count claim

    // Trailing digits of a comma-grouped number (e.g. the "230" in "58,230")
    if (pos > 0 && introText[pos - 1] === ",") return false;

    // Currency: $ appears anywhere in the token immediately before these digits
    // Handles "$230", "~$58,230", "$1,230" etc.
    const before = introText.slice(Math.max(0, pos - 20), pos);
    if (/\$[\d,]*$/.test(before)) return false;

    // Percentage: digit immediately followed by %
    if (introText[pos + m[1].length] === "%") return false;

    // Abbreviated thousands/millions used as a unit: "50k", "2M", "1B"
    if (/^[kKmMbBxX]/.test(m[2])) return false;

    // Calendar years are not count claims
    if (num >= 2000 && num <= 2099) return false;

    return true;
  });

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
    result: issues.length === 0 ? "Configured trademark terms have consistent symbols (or aren't present on this page)." : `${issues.length} term(s) with inconsistent symbols:\n${bulletList(issues)}`,
  };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

function bulletList(items: string[], max = 8): string {
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  return shown.map((i) => `• ${i}`).join("\n") + (rest > 0 ? `\n• …and ${rest} more` : "");
}


function checkEyebrowsAndStats(): AutoCheckResult {
  const id = "structure.eyebrows";
  const issues: string[] = [];

  // Stat pattern: heading whose text is primarily a number/stat value.
  // e.g. "94%", "$58k", "$50k–$110k", "500+", "#1", "~$58,230"
  const statPattern = /^[~#\$£€]?[\d,]+[kKmMbBxX%\+]?(\s*[-–—]\s*[\$£€]?[\d,]+[kKmMbBxX%\+]?)?(\s+\w{1,12}){0,2}\s*$/;

  for (const h of document.querySelectorAll("h2,h3,h4,h5,h6")) {
    const text = (h.textContent || "").trim();
    if (!text) continue;

    if (statPattern.test(text)) {
      issues.push(`<${h.tagName.toLowerCase()}> wraps a stat number: "${text.slice(0, 50)}"`);
      continue;
    }

    // Eyebrow pattern: all-caps short text immediately before another heading.
    const letters = text.replace(/[^a-zA-Z]/g, "");
    const isAllCaps = letters.length > 0 && letters === letters.toUpperCase();
    if (isAllCaps && text.length <= 40) {
      const next = h.nextElementSibling;
      const isBeforeHeading =
        next && (/^H[1-6]$/.test(next.tagName) || next.querySelector("h1,h2,h3,h4,h5,h6") !== null);
      if (isBeforeHeading) {
        issues.push(`<${h.tagName.toLowerCase()}> used as an eyebrow label: "${text}"`);
      }
    }
  }

  return {
    id,
    status: issues.length === 0 ? "pass" : "fail",
    result:
      issues.length === 0
        ? "No stat numbers or eyebrow labels found misused as headings."
        : `${issues.length} heading(s) misused as stat numbers or eyebrow labels:\n${bulletList(issues)}`,
  };
}

function checkTableCellHeadings(): AutoCheckResult {
  const id = "structure.table_cells";

  // Headings inside actual <td> or <th> cells are unambiguously wrong markup.
  const inCells = [...document.querySelectorAll("td h1,td h2,td h3,td h4,th h1,th h2,th h3,th h4")];
  if (inCells.length === 0) {
    return { id, status: "pass", result: "No headings found inside table cells." };
  }

  const examples = inCells.slice(0, 5).map(
    (h) => `<${h.tagName.toLowerCase()}> "${(h.textContent || "").trim().slice(0, 40)}"`
  );
  return {
    id,
    status: "fail",
    result: `${inCells.length} heading(s) found inside table cells — use <td>/<th> text directly:\n${bulletList(examples)}`,
  };
}


async function checkSitemap(): Promise<AutoCheckResult> {
  const id = "seo.sitemap";
  const isStaging = /\.webflow\.io$|^staging\.|^preview\./.test(location.hostname);
  if (isStaging) {
    return { id, status: "pass", result: `Staging domain — sitemap check skipped. Re-verify on the live URL.` };
  }
  try {
    const sitemapUrl = new URL("/sitemap.xml", location.href).href;
    const res = await fetch(sitemapUrl);
    if (!res.ok) {
      return { id, status: "fail", result: `Sitemap not found at /sitemap.xml (HTTP ${res.status}).` };
    }
    const xml = await res.text();
    const url = location.href.split("?")[0].split("#")[0].replace(/\/+$/, "");
    const found = xml.includes(url) || xml.includes(url + "/");
    return {
      id,
      status: found ? "pass" : "fail",
      result: found
        ? "Page URL found in sitemap.xml."
        : "Page URL not found in sitemap.xml — check it's published and the sitemap is up to date.",
    };
  } catch (err) {
    return {
      id,
      status: "fail",
      result: `Could not fetch sitemap: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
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
        : `${mismatches.length} of ${faqPairs.length} FAQ schema entries don't match visible text:\n${bulletList(mismatches.map((m) => `"${m.q.slice(0, 60)}"`))}`,
  };
}

async function checkLiveRetest(): Promise<AutoCheckResult> {
  const id = "publish.live_retest";
  const isStaging = /\.webflow\.io(:\d+)?$|^staging\.|^preview\./.test(location.hostname);

  if (!isStaging) {
    // Already on live — verify inline, no fetch needed
    const canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    const here = location.href.split("#")[0].split("?")[0].replace(/\/+$/, "");
    const canonHref = (canonical?.getAttribute("href") ?? "");
    const resolvedCanon = canonHref ? new URL(canonHref, location.href).href.split("#")[0].split("?")[0].replace(/\/+$/, "") : "";
    const canonOk = !!canonHref && resolvedCanon === here;
    const hasSchema = document.querySelectorAll('script[type="application/ld+json"]').length > 0;

    const issues: string[] = [];
    if (!canonHref) issues.push("canonical tag missing");
    else if (!canonOk) issues.push(`canonical points to ${canonHref} (not self)`);
    if (!hasSchema) issues.push("no JSON-LD schema found");

    if (issues.length === 0) {
      return { id, status: "pass", result: `Live URL verified: canonical is self-referencing and schema is present.` };
    }
    return { id, status: "fail", result: issues.join("; ") };
  }

  // On staging — look up the live URL from the canonical tag and fetch it via background
  const canonicalEl = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  const liveUrl = canonicalEl?.href ?? "";
  if (!liveUrl) {
    return { id, status: "fail", result: "No canonical tag found — can't determine the live URL to re-test." };
  }
  const liveHost = (() => { try { return new URL(liveUrl).hostname; } catch { return ""; } })();
  if (/\.webflow\.io(:\d+)?$|^staging\.|^preview\./.test(liveHost)) {
    return { id, status: "fail", result: `Canonical points to another staging domain (${liveUrl}), not a live URL.` };
  }

  try {
    const { status, result } = await browser.runtime.sendMessage({ type: "FETCH_LIVE_PAGE", url: liveUrl });
    return { id, status, result };
  } catch (err) {
    return { id, status: "fail", result: `Live re-test failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function checkBrokenLinks(): Promise<AutoCheckResult> {
  const id = "links.status_codes";

  const seen = new Set<string>();
  for (const a of document.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href") || "";
    if (!href || href === "#" || /^(javascript|mailto|tel|data):/i.test(href)) continue;
    try {
      const resolved = new URL(href, location.href).href.split("#")[0];
      if (resolved) seen.add(resolved);
    } catch {
      // skip malformed URLs
    }
  }

  const urls = [...seen].slice(0, 60);
  if (urls.length === 0) {
    return { id, status: "pass", result: "No links found on the page to check." };
  }

  let results: { url: string; status: number | null; error?: string }[];
  try {
    results = await browser.runtime.sendMessage({ type: "CHECK_LINKS", urls });
  } catch (err) {
    return { id, status: "fail", result: `Link checker could not run: ${err instanceof Error ? err.message : String(err)}` };
  }

  const broken = results.filter((r) => r.status !== null && r.status >= 400);
  const unverified = results.filter((r) => r.status === null);
  const ok = results.length - broken.length - unverified.length;

  if (broken.length === 0) {
    const note = unverified.length > 0 ? `, ${unverified.length} couldn't be verified (timeout or network block)` : "";
    return { id, status: "pass", result: `Checked ${urls.length} link(s): ${ok} OK${note}.` };
  }

  const brokenItems = broken.map((r) => {
    const short = r.url.replace(/^https?:\/\/[^/]+/, "").slice(0, 60) || r.url.slice(0, 60);
    return `${short} (${r.status})`;
  });
  return {
    id,
    status: "fail",
    result: `${broken.length} broken link(s) found:\n${bulletList(brokenItems)}`,
  };
}

async function runAutoChecks(): Promise<AutoCheckResult[]> {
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

  // --- Structure: H1 count ---
  const h1s = [...document.querySelectorAll("h1")];
  results.push({
    id: "structure.one_h1",
    status: h1s.length === 1 ? "pass" : "fail",
    result: `Found ${h1s.length} H1${h1s.length === 1 ? "" : "s"}: ${h1s.map((h) => h.textContent?.trim()).join(" | ") || "none"}`,
  });

  // --- Structure: eyebrow labels and stat numbers misused as headings ---
  results.push(checkEyebrowsAndStats());

  // --- Structure: headings inside table cells ---
  results.push(checkTableCellHeadings());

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

  // innerText gives layout-aware text (block children separated by newlines, not concatenated).
  // Collapse to single line and cap length so Link Block cards don't produce a wall of text.
  function linkLabel(a: HTMLAnchorElement): string {
    const raw = ((a as HTMLElement).innerText || a.textContent || "").replace(/\s+/g, " ").trim();
    const label = raw.length > 60 ? raw.slice(0, 57) + "…" : raw;
    return label || "(no text)";
  }

  const suspiciousLinks = allLinks.filter((a) => {
    const href = a.getAttribute("href") ?? "";
    return !href || href === "#" || href.includes("webflow.io");
  });

  const placeholderLinks = suspiciousLinks.filter((a) => {
    const href = a.getAttribute("href") ?? "";
    return !href || href === "#";
  });
  const stagingLinks = suspiciousLinks.filter((a) =>
    (a.getAttribute("href") ?? "").includes("webflow.io")
  );

  const formatLinks = (links: Element[]) =>
    links.slice(0, 8).map((a) => `• ${linkLabel(a as HTMLAnchorElement)}`).join("\n")
    + (links.length > 8 ? `\n• …and ${links.length - 8} more` : "");

  results.push({
    id: "structure.cta",
    status: suspiciousLinks.length === 0 ? "pass" : "fail",
    result:
      suspiciousLinks.length === 0
        ? "No dead/placeholder links found."
        : `${suspiciousLinks.length} link(s) with missing or '#' href:\n${formatLinks(suspiciousLinks)}`,
  });
  results.push({
    id: "links.placeholder",
    status: placeholderLinks.length === 0 ? "pass" : "fail",
    result:
      placeholderLinks.length === 0
        ? "No '#' placeholder links found."
        : `${placeholderLinks.length} link(s) using '#' or empty href:\n${formatLinks(placeholderLinks)}`,
  });
  results.push({
    id: "links.staging",
    status: stagingLinks.length === 0 ? "pass" : "fail",
    result:
      stagingLinks.length === 0
        ? "No staging/webflow.io links found."
        : `${stagingLinks.length} link(s) pointing to webflow.io:\n${formatLinks(stagingLinks)}`,
  });

  // --- Broken links: HEAD-check every unique URL via background (bypasses CORS) ---
  results.push(await checkBrokenLinks());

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

  // --- SEO: sitemap ---
  results.push(await checkSitemap());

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

  // --- Final publish: re-test canonical + schema on the live URL ---
  results.push(await checkLiveRetest());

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

    if (ratio < threshold && failures.length < 10) {
      const label = text.length > 40 ? text.slice(0, 37) + "…" : text;
      failures.push(`"${label}" — ${ratio.toFixed(2)}:1 (needs ${threshold}:1)`);
    }
  }

  return {
    id,
    status: failures.length === 0 ? "pass" : "fail",
    result:
      failures.length === 0
        ? `Checked ${checked} text element(s) against WCAG AA, all passed.`
        : `${failures.length} element(s) below WCAG AA contrast:\n${bulletList(failures)}`,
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


// Walks a DOM subtree and emits text with [→href] annotations directly after each
// link, so the AI sees the source URL immediately next to the content it belongs to
// rather than in a separate flat list with no positional relationship.
// checkVisibility=true skips display:none/hidden elements (for visible body text).
// checkVisibility=false captures everything (for already-hidden subtrees).
function extractTextWithLinks(root: Element, checkVisibility: boolean): string {
  const BLOCK_TAGS = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BR", "DD", "DIV",
    "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM",
    "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN",
    "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TD", "TH", "TR", "UL"]);
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "HEAD"]);
  const parts: string[] = [];

  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent || "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (SKIP_TAGS.has(el.tagName)) return;

    if (checkVisibility) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return;
    }

    const isBlock = BLOCK_TAGS.has(el.tagName);
    if (isBlock) parts.push("\n");

    for (const child of el.childNodes) walk(child);

    if (el.tagName === "A") {
      const href = (el as HTMLAnchorElement).getAttribute("href") || "";
      if (href && href !== "#" && !/^(javascript|mailto|tel):/i.test(href)) {
        parts.push(` [→${href}]`);
      }
    }

    if (isBlock) parts.push("\n");
  }

  walk(root);
  return parts.join("").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function getPageStructure() {
  const headings = [...document.querySelectorAll("h1,h2,h3,h4")]
    .map((h) => ({
      level: h.tagName.toLowerCase(),
      text: (h.innerText || "").replace(/[​-‍﻿­]/g, "").replace(/\n+/g, " ").trim(),
    }))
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

  // All non-nav, non-placeholder links on the page — used by AI to verify citations.
  // Each link includes the surrounding container text so the AI can connect a link
  // to the specific stat or claim it sits next to, rather than seeing them as unrelated.
  const navLinkSet = new Set(navLinks);
  const pageLinks = [...document.querySelectorAll("body a[href]")]
    .map((a) => {
      const text = (a.textContent || "").trim();
      const href = a.getAttribute("href") || "";

      // Walk up the DOM to find the nearest container that holds meaningful context
      // beyond just the link text itself (i.e. the stat card or section it lives in).
      let contextEl: Element | null = a.parentElement;
      while (contextEl && contextEl !== document.body) {
        const containerText = (contextEl.textContent || "").replace(/\s+/g, " ").trim();
        if (containerText.length > text.length + 15) break;
        contextEl = contextEl.parentElement;
      }
      const context = contextEl
        ? (contextEl.textContent || "").replace(/\s+/g, " ").trim().slice(0, 150)
        : undefined;

      return { text, href, context };
    })
    .filter((l) => l.text && l.href && l.href !== "#" && !l.href.startsWith("javascript:") && !navLinkSet.has(l.text));

  return {
    headings,
    navLinks,
    bodyText: extractTextWithLinks(document.body, true),
    hiddenText: getHiddenText(),
    pageLinks,
  };
}

// Extracts text from hidden subtrees (tabs, modals, accordions, off-screen slides).
// Walks the DOM depth-first; when it finds the outermost display:none container it
// grabs the full textContent and stops recursing (no duplication).
// Capped by total characters, not chunk count, so one large mobile-nav overlay
// can't fill the budget and silently prevent tab/modal content from being captured.
function getHiddenText(): string {
  const chunks: string[] = [];
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "HEAD", "META", "LINK"]);
  const MAX_CHARS = 10_000;
  let totalChars = 0;

  function walk(el: Element) {
    if (totalChars >= MAX_CHARS) return;
    if (SKIP_TAGS.has(el.tagName)) return;

    const style = window.getComputedStyle(el);
    const isHidden = style.display === "none" || style.visibility === "hidden";

    if (isHidden) {
      // Use the annotated extractor so source links inside hidden tabs/modals
      // appear inline next to their stats, not in a separate disconnected list.
      const text = extractTextWithLinks(el, false);
      if (text.length >= 20) {
        chunks.push(text);
        totalChars += text.length;
      }
      return; // don't recurse — extractor already covered the whole subtree
    }

    for (const child of el.children) walk(child);
  }

  walk(document.body);
  return chunks.join("\n\n---\n\n");
}
