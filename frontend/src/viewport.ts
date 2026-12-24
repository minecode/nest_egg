/** `--viewport-block`: the height of the part of the window the person sees, for full-screen dialogs and
 *  panels on phones (telemovel.md §4.3). Android shrinks the layout viewport when the keyboard opens
 *  (`interactive-widget=resizes-content`, so `100dvh` follows it); Safari on the iPhone does not, and only
 *  `visualViewport` knows the keyboard took half the screen. Its default, `100dvh`, is in phone-dialogs.css.
 *  Not while pinch-zoomed: the visual viewport is then smaller for another reason.
 *  Hypothesis until checked on a real iPhone (#296): this keeps a dialog's footer above the keyboard. */
export function trackViewportBlock(root: HTMLElement = document.documentElement, vv: VisualViewport | null = window.visualViewport ?? null): () => void {
  if (!vv) return () => {}
  const update = () => {
    if (Math.abs(vv.scale - 1) > 0.01) return
    root.style.setProperty('--viewport-block', `${Math.round(vv.height)}px`)
  }
  update()
  vv.addEventListener('resize', update)
  return () => vv.removeEventListener('resize', update)
}
