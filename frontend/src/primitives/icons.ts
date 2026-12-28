/** Icon paths (24 px grid, stroked). Rendered by <Icon> (Icon.tsx). */
export const ICON_PATHS = {
  // navigation (TopBar)
  dashboard: 'M4 13h6V4H4zm10 7h6v-9h-6zM4 20h6v-4H4zm10-11h6V4h-6z',
  planear: 'M5 21V4m0 0h11l-2 3.5 2 3.5H5M9 21c2-3 6-2 8-5',
  receitas: 'M12 19V5m0 0-6 6m6-6 6 6',
  despesas: 'M12 5v14m0 0 6-6m-6 6-6-6',
  contas: 'M3 10h18M5 10V18m4.67-8v8m4.66-8v8M19 10v8M3 21h18M12 3l9 5H3z',
  extrato: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zm0 0v5h5M9 13h6m-6 4h4',
  definicoes: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z',
  // top bar, «Despesas e receitas» (#193): a tray for «Por completar», a document with an arrow coming in for «Importar extrato»
  tray: 'M4 13h4l1.5 3h5L16 13h4M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z',
  importDoc: 'M14 3H7a2 2 0 0 0-2 2v6m9-8 5 5h-5zm5 5v11a2 2 0 0 1-2 2H9M2 16h9m0 0-3-3m3 3-3 3',
  // actions
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  refresh: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4m-4 5a8 8 0 0 0 14.9 3M20 20v-4h-4',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 4v11m0 0-5-5m5 5 5-5M5 20h14',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  close: 'M18 6 6 18M6 6l12 12',
  edit: 'M4 20h4L19 9l-4-4L4 16zm9-13 4 4',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3',
  chevronDown: 'm6 9 6 6 6-6',
  chevronLeft: 'm15 6-6 6 6 6',
  chevronRight: 'm9 6 6 6-6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  // dashboard (#197): a side panel opens («Ver …» with the panel icon, painel.md §5.1); differences and states
  panel: 'M4 5h16v14H4zM14 5v14',
  arrowUp: 'M12 19V5m0 0-6 6m6-6 6 6',
  arrowDown: 'M12 5v14m0 0 6-6m-6 6-6-6',
  equal: 'M5 9h14M5 15h14',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2',
  // Planear › Autonomia, the emergency fund (#182): an umbrella, «for the unexpected»
  umbrella: 'M3 12a9 9 0 0 1 18 0zm9 0v6a2 2 0 0 0 4 0M12 3V2',
  table: 'M5.5 5h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3.5 10h17M3.5 14.5h17M10 5v14',
  // a movement already recorded in the review of a statement (#327): locked until «Editar»
  lock: 'M6 11h12v9H6zm2 0V8a4 4 0 0 1 8 0v3',
  // states (Notice, Badge, Toast, Field error): never colour alone
  check: 'm5 12 5 5L20 7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5v-5m0-3h.01',
  warning: 'M12 4 2.5 20h19zm0 6v4m0 3h.01',
  error: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5m0 3h.01',
} as const

export type IconName = keyof typeof ICON_PATHS
export const ICON_NAMES = Object.keys(ICON_PATHS) as IconName[]
