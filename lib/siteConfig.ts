// Edit these lists per site/brand before running an audit on a different property.
// These power two fully rule-based checks: trademark symbol consistency and
// required-disclaimer presence. Both are exact-text checks, on purpose, no AI
// guessing about what's "required" or which symbol belongs to which term.

export const TRADEMARK_TERMS: { term: string; symbol: string }[] = [
  { term: "Skills to Jobs", symbol: "®" },
  { term: "Get Skills. Get Creds. Get Jobs.", symbol: "™" },
];

export const REQUIRED_DISCLAIMERS: string[] = [
  "Employment not guaranteed",
];
