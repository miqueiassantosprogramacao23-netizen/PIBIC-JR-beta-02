export const LAYOUT_LIMITS = {
  sidebar: { min: 200, max: 560, default: 260 },
  chat: { min: 280, max: 640, default: 340 },
  minEditor: 320,
  activityDefault: 48
};

export const PANEL_LIMITS = {
  min: 120,
  max: 520,
  default: 190,
  minEditorHeight: 180
};

function validPreference(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function clampPanelWidthWithOther(
  kind,
  value,
  {
    otherWidth = 0,
    workbenchWidth = 0,
    activityWidth = 0,
    minEditor = LAYOUT_LIMITS.minEditor
  } = {}
) {
  const limits = LAYOUT_LIMITS[kind];
  if (!limits) return 0;
  const fallback = validPreference(value, limits.default);
  const workbench = Number(workbenchWidth) || 0;
  const content =
    workbench > 0
      ? workbench - (Number(activityWidth) || 0) - minEditor
      : Number.POSITIVE_INFINITY;
  const available = content - (Number(otherWidth) || 0);
  const max = Number.isFinite(available)
    ? Math.max(limits.min, Math.min(limits.max, available))
    : limits.max;
  return Math.round(clamp(fallback, limits.min, max));
}

export function fitSidePanels({
  sidebarWidth,
  chatWidth,
  sidebarVisible = true,
  chatVisible = true,
  workbenchWidth = 0,
  activityWidth = 0,
  minEditor = LAYOUT_LIMITS.minEditor
} = {}) {
  let sidebar = clamp(
    validPreference(sidebarWidth, LAYOUT_LIMITS.sidebar.default),
    LAYOUT_LIMITS.sidebar.min,
    LAYOUT_LIMITS.sidebar.max
  );
  let chat = clamp(
    validPreference(chatWidth, LAYOUT_LIMITS.chat.default),
    LAYOUT_LIMITS.chat.min,
    LAYOUT_LIMITS.chat.max
  );
  const workbench = Number(workbenchWidth) || 0;
  const content =
    workbench > 0
      ? workbench - (Number(activityWidth) || 0) - minEditor
      : Number.POSITIVE_INFINITY;

  if (sidebarVisible && chatVisible) {
    const overflow = sidebar + chat - content;
    if (overflow > 0) {
      const sidebarRoom = sidebar - LAYOUT_LIMITS.sidebar.min;
      const chatRoom = chat - LAYOUT_LIMITS.chat.min;
      const totalRoom = sidebarRoom + chatRoom;
      if (totalRoom > 0) {
        if (overflow >= totalRoom) {
          sidebar = LAYOUT_LIMITS.sidebar.min;
          chat = LAYOUT_LIMITS.chat.min;
        } else {
          sidebar -= overflow * (sidebarRoom / totalRoom);
          chat -= overflow * (chatRoom / totalRoom);
        }
      }
    }
  } else if (sidebarVisible) {
    sidebar = clamp(sidebar, LAYOUT_LIMITS.sidebar.min, Math.max(LAYOUT_LIMITS.sidebar.min, content));
  } else if (chatVisible) {
    chat = clamp(chat, LAYOUT_LIMITS.chat.min, Math.max(LAYOUT_LIMITS.chat.min, content));
  }

  return {
    sidebar: Math.round(
      clamp(sidebar, LAYOUT_LIMITS.sidebar.min, LAYOUT_LIMITS.sidebar.max)
    ),
    chat: Math.round(clamp(chat, LAYOUT_LIMITS.chat.min, LAYOUT_LIMITS.chat.max))
  };
}

export function clampPanelHeightValue(
  value,
  { editorAreaHeight = 0, minEditorHeight = PANEL_LIMITS.minEditorHeight } = {}
) {
  const fallback = validPreference(value, PANEL_LIMITS.default);
  const editorHeight = Number(editorAreaHeight) || 0;
  const maximum =
    editorHeight > 0
      ? Math.max(PANEL_LIMITS.min, Math.min(PANEL_LIMITS.max, editorHeight - minEditorHeight))
      : PANEL_LIMITS.max;
  return Math.round(clamp(fallback, PANEL_LIMITS.min, maximum));
}
