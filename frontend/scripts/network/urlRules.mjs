// The URL rules of the no-network guard, shared by src/noNetwork.test.ts (the app's source) and
// scripts/bundle/check.mjs (what the build ships). A match is a place that could point a request at
// another origin; only the allow-lists below are exempt.

/** @type {{ name: string; re: RegExp; code?: boolean }[]} */
export const URL_RULES = [
  // import('https://…'), import(/* @vite-ignore */ '//cdn…'), import(`wss://…`)
  { name: 'import() of an absolute URL', code: true, re: /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?['"`](?:[a-z][a-z0-9+.-]*:)?\/\//gi },
  { name: 'external URL', re: /\b(?:https?|wss?|ftp):\/\/[^\s'"`)<>\]]+/gi },
  // protocol-relative references in markup and CSS: src="//cdn…", url(//cdn…)
  { name: 'protocol-relative URL', re: /(?:\b(?:src|href|action|srcset)\s*=\s*["']|\burl\(\s*["']?)\/\//gi },
]

/** URLs that are identifiers, not requests: XML/SVG namespaces. */
export const URL_ALLOW = [/^http:\/\/www\.w3\.org\//]
