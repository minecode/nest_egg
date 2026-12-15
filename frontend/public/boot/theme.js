// Runs before the first paint: a classic, blocking <script src> in index.html (no inline script, so a
// strict CSP needs only script-src 'self'). Resolves the per-device preferences stored in this browser:
//   data-theme  = light | dark    (src/themePref.ts keeps it in sync; Definições › Aparência › Tema)
//   data-motion = full | reduced  (src/motion.ts keeps it in sync; Definições › Aparência › Animações)
// Keep the rules identical to themePref.ts and motion.ts (src/bootScript.test.ts checks both).
(function () {
  var root = document.documentElement
  function stored(key) {
    try { return localStorage.getItem(key) } catch { return null }
  }
  function prefers(query) {
    return !!(window.matchMedia && window.matchMedia(query).matches)
  }
  var theme = stored('financial-tool:theme') || 'system'
  root.setAttribute('data-theme', theme === 'dark' || (theme === 'system' && prefers('(prefers-color-scheme: dark)')) ? 'dark' : 'light')
  var motion = stored('financial-tool:motion')
  root.setAttribute('data-motion', motion === 'reduced' || (motion !== 'full' && prefers('(prefers-reduced-motion: reduce)')) ? 'reduced' : 'full')
})()
