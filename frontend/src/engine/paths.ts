/** Where the engine's static files live (public/engine/ → `${base}engine/`), shared by the worker
 *  (worker.ts) and the build's preload links (vite.config.ts), so both always agree. Same origin only:
 *  the app's `base` must be an absolute path on this origin, and the names from engine/manifest.json
 *  must stay inside the engine folder. */

/** `base` (Vite's, import.meta.env.BASE_URL) must be a same-origin absolute path: '/', '/app/'. */
export function assertSameOriginBase(base: string): string {
  if (!base.startsWith('/') || base.startsWith('//') || base.includes('\\') || !base.endsWith('/')) {
    throw new Error(`engine paths: base must be a same-origin path like '/' or '/app/', got '${base}'`)
  }
  return base
}

/** A name from engine/manifest.json (a folder like 'pyodide-x/' or a file) must be relative and stay
 *  inside the engine folder: no scheme, no leading '/', no '..' segment, no backslash. */
export function assertEngineName(name: string): string {
  if (!name || /^[a-z][a-z0-9+.-]*:/i.test(name) || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) {
    throw new Error(`engine paths: '${name}' is not a relative name inside the engine folder`)
  }
  return name
}

/** The engine folder's URL on this origin. */
export function engineBaseURL(base: string, origin: string): URL {
  return new URL(`${assertSameOriginBase(base)}engine/`, origin)
}

/** The path (for an href) of an engine file, from the app's base. */
export function engineFilePath(base: string, name: string): string {
  return `${assertSameOriginBase(base)}engine/${assertEngineName(name)}`
}
