/**
 * Session wall — see several DSH sessions side by side and talk to each in place.
 *
 * Browser half only. The host half (`lib/index.js`) is an empty row: this
 * plugin owns no Host service, no Config, and no effects.
 *
 * Surface:
 * - `main` key `session-wall`: a global panel holding the grid. The sidebar
 *   row switches to it; the Conversation panel unmounts while it is active.
 * - `session-wall.cell`: one Session-scoped occupant, rendered under a
 *   SessionProvider per cell, so every cell is a real Conversation occurrence
 *   with its own composer.
 *
 * Bundle format: the client module loader executes the file and expects a
 * factory registration (`window.__ModuleLoader__.load`), whose exports become
 * the plugin's client half. Only platform modules are required.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-wall',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'session-wall'
    const CELL_SLOT = 'session-wall.cell'
    /** The View a cell always shows; the shipped default and the one every
     *  Session can render (`resolveActiveView` falls back to it, conversation
     *  `lib/client.js:17983`). */
    const DEFAULT_VIEW = 'chat'
    const STORAGE_KEY = 'dsh-session-wall.v1'
    /**
     * Shown in the toolbar so "is this the build I just changed?" is answerable
     * by looking. Bump it whenever behaviour changes.
     */
    const BUILD = 'b82'
    /*
     * Drop-zone geometry, mirroring herdr's layout rules.
     *
     * `EDGE_SHARE` is the fraction of a pane's span that counts as "against an
     * edge": a quarter. Beyond it the pointer is over the middle, which means a
     * swap rather than a split, so the two gestures never overlap.
     *
     * `LEAST_*` is the smallest pane that may be cut that way. A pane narrower
     * than two usable halves cannot be split left/right, so its left and right
     * edges answer the same as its middle — refusing the cut is better than
     * making a sliver.
     *
     * Source: herdr `src/layout.rs` (`drop_zone_at`, `drop_zone_rect`).
     */
    const EDGE_SHARE = 4
    const LEAST_SPLIT_WIDTH = 24
    const LEAST_SPLIT_HEIGHT = 10
    const STYLE_ID = 'dsh-session-wall'
    const RETAIN_SOURCE = 'sessionWall'
    const MAX_CELLS = 9
    /** Columns the wall allows; the layout is manual, so this is the only guard. */
    const MAX_COLUMNS = 6
    /** Rows the picker will mount at once: a long history must not stall a frame. */
    const PICKER_LIMIT = 40
    /** How long a Session creation may stay silent before the wall says so. */
    const START_TIMEOUT_MS = 15000
    /** How long a notice stays up before it leaves on its own. */
    const NOTICE_TTL_MS = 4000
    /**
     * How long a pane stays marked after the toolbar points at it.
     *
     * Long enough to notice across the room, short enough that it is gone before
     * anyone tries to interact with the pane it marks.
     */
    const POINT_DURATION_MS = 2000
    /** The Host handed back a Session that is already in a pane. */
    class DuplicateSessionError extends Error {
      constructor(sessionId) {
        super('session already on the wall: ' + sessionId)
        this.name = 'DuplicateSessionError'
        this.sessionId = sessionId
      }
    }
    /** Every address the product's Sidebar can open starts here. */
    const RESOURCE_PREFIX = 'dsh-resource://'
    /** The shipped browser tab's kind (`dsh-client-ui-sidebar-browser`). */
    const BROWSER_TAB_KIND = 'browser'
    /** Services this half needs: the slot registry, the Session object layer, Session navigation. */
    /*
     * `layout` is a hard dependency, not an optional lookup.
     *
     * The wall keeps itself in front by watching the panel selection, and that
     * watcher is installed from `apply`. Asking for it through `ctx.get` during
     * startup silently found nothing — the service is provided later — so the
     * watcher was never installed and every Workspace switch still left the wall.
     * Declaring it parks the plugin until the service exists.
     */
    /**
     * Declared services.
     *
     * `uiSession` is deliberately absent: its status store is not reachable from a
     * plugin (`ctx.uiSession.sessionStatus` throws — the guard matches bare property
     * names and a dotted inject key never matches).
     */
    const inject = ['slots', 'sessions', 'uiWorkspace', 'sidebarRight', 'layout']

    const STYLE = `
.sw-root { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--dsw-alias-bg-base, #0f1115); }
.sw-toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.08)); flex: none; }
.sw-title { font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary, #e5e7eb); margin-right: 4px; }
.sw-btn { font-size: 12px; line-height: 1; padding: 5px 10px; border-radius: 6px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.12)); background: transparent;
  color: var(--dsw-alias-label-primary, #e5e7eb); }
.sw-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08));
  border-color: var(--dsw-alias-border-l2, rgba(255,255,255,.12)); }
.sw-btn[data-active="true"] { background: var(--dsw-alias-state-business-primary, #2b6cb0); border-color: transparent; color: #fff; }
.sw-btn[data-active="true"]:hover { filter: brightness(1.08); }
.sw-add { position: relative; }
.sw-menu { position: absolute; top: calc(100% + 4px); left: 0; z-index: 100; min-width: 236px; padding: 4px;
  display: flex; flex-direction: column; gap: 2px; border: 0;
  border-radius: var(--dsw-radius-md, 12px); isolation: isolate;
  box-shadow: var(--dsw-elevation-prominent, 0 3px 8px rgba(0,0,0,.3), 0 0 20px rgba(0,0,0,.15)); }
/* The product's own menu surface: a translucent fill plus a backdrop blur, so a
   popover reads as lifted glass over whatever it covers rather than as a flat
   rectangle the same shade as the page. The data-menu-material attribute then
   swaps the elevation stroke to border-l3, which is the visible rim. */
.sw-menu::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: inherit;
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-3, #353638));
  backdrop-filter: var(--dsw-menu-backdrop-filter, blur(40px) saturate(150%));
  pointer-events: none; }
.sw-menu-row { display: flex; flex-direction: column; gap: 1px; text-align: left; cursor: pointer;
  border: none; background: transparent; padding: 6px 8px; border-radius: var(--dsw-radius-sm, 8px);
  color: var(--dsw-alias-label-primary, #f9fafb); }
.sw-menu-row:hover, .sw-menu-row:focus-visible { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-menu-title { font-size: 13px; line-height: 20px; }
.sw-menu-hint { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, #adb2b8); }
/* Ghost, like the product's own header actions: no rim of its own, so it does
   not compete with the buttons that actually belong to the Session header. */
.sw-return { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; line-height: 18px; padding: 4px 8px;
  border-radius: var(--dsw-radius-sm, 8px); cursor: pointer; border: none;
  background: transparent; color: var(--dsw-alias-label-secondary, #cfd3d6); }
.sw-return:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08));
  color: var(--dsw-alias-label-primary, #f9fafb); }
.sw-spacer { flex: 1; }
.sw-count { font-size: 12px; color: var(--dsw-alias-label-secondary, #9ca3af); }
.sw-build { font-size: 10px; line-height: 16px; padding: 0 5px; border-radius: 4px;
  color: var(--dsw-alias-label-tertiary, #adb2b8);
  background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.06)); }
/* A message about the wall belongs at the top, where the toolbar and the action
   that caused it are — not floating over the middle of a transcript. It uses the
   product's neutral bubble surface: most of these are guidance ("the Host reused
   the blank you already have"), not errors, so red would overstate them.
   The data-tone error attribute is kept for the ones that really are failures. */
.sw-notice { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 2000;
  display: flex; align-items: center; gap: 8px; max-width: min(620px, 82vw); padding: 7px 10px;
  border-radius: 999px; isolation: isolate;
  background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.08));
  border: 1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  box-shadow: var(--dsw-elevation-panel, 0 2px 8px rgba(0,0,0,.25)); }
.sw-notice[data-tone="error"] { border-color: var(--dsw-alias-state-error-secondary, rgba(242,90,90,.5)); }
.sw-notice-text { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-primary, #f9fafb);
  overflow-wrap: anywhere; }
.sw-notice[data-tone="error"] .sw-notice-text { color: var(--dsw-alias-state-error-primary, #f25a5a); }
.sw-grid { flex: 1; min-height: 0; display: flex; flex-direction: row; align-items: stretch;
  gap: 8px; padding: 8px; }
/* A column stacks its cells; every cell takes an equal share of the height, so
   one column can hold three and its neighbour one, like a terminal multiplexer. */
.sw-col { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.sw-col > .sw-cell { flex: 1 1 0; min-height: 0; }
.sw-cell { display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.1)); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, #15181d); contain: layout paint;
  /* The pane is the containing block and the clip of the Session panel it opens,
     so the popover can never spill into a neighbouring pane. The paint containment
     above already makes it one; this states the intent so a later rule cannot
     change it by accident. */
  position: relative; }
/*
 * A pane the toolbar just pointed at.
 *
 * "New session" can resolve to a blank Session that is already on the wall: the
 * Host reuses a blank before creating one. Without a visible answer the click
 * looks ignored, so the pane it landed on shows where it went.
 *
 * The mark is the pane's own border colour. An outline is clipped (the pane
 * contains paint) and an inset shadow is hidden (its children fill the box), so
 * the one surface that is both inside the clip and above nothing is the border.
 */
.sw-cell.sw-point { animation: sw-point 2s ease-out; }
@keyframes sw-point {
  0%, 100% { border-color: var(--dsw-alias-border-l1, rgba(255,255,255,.1)); }
  10%, 70% { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }
}
.sw-cell-head { display: flex; flex-direction: column; gap: 4px; padding: 5px 8px 6px; flex: none;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.07)); }
.sw-cell-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.sw-cell-title { font-size: 12px; color: var(--dsw-alias-label-primary, #e5e7eb); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; min-width: 0; }
/*
 * The drag handle sits right after the title and only appears when the header is
 * hovered: it is a rearrangement control, not something to read while working.
 */
.sw-grip { cursor: grab; border: none; background: transparent; color: var(--dsw-alias-label-tertiary, #6b7280);
  display: inline-flex; align-items: center; justify-content: flex-start; gap: 4px;
  /* The whole run of empty header space drags, not just the glyph: an 18px target
     is a miss waiting to happen, and the space between the title and the actions
     has nothing else to do. */
  flex: 1 1 auto; min-width: 18px; height: 18px; padding: 0; border-radius: 4px;
  opacity: 0; transition: opacity .12s ease; }
.sw-cell-head:hover .sw-grip, .sw-grip:focus-visible { opacity: 1; }
/*
 * Hovering anywhere in the run reveals a faint track, so the extent of the drag
 * target is visible before the press rather than discovered by missing it.
 */
.sw-grip:hover { color: var(--dsw-alias-label-primary, #e5e7eb);
  background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.06)); }
.sw-grip::after { content: ''; flex: 1 1 auto; min-width: 0; height: 1px;
  background: var(--dsw-alias-border-l1, rgba(255,255,255,.1)); opacity: 0; transition: opacity .12s ease; }
.sw-grip:hover::after { opacity: 1; }
.sw-grip:active { cursor: grabbing; }
/*
 * The Session panel a pane opens on demand.
 *
 * The product ships this panel (dsh-client-ui-session-panel), but it belongs to
 * the conversation title bar and to the Chat view's single aside occupant, so a
 * pane cannot host it: a plugin may not render another plugin's slot, and the
 * state that opens the panel is private to that plugin. Drawing the same two
 * sections from the same stores keeps the numbers equal to the product's own
 * panel — the directory from the Session list, the subagents from the parent's
 * catalog projection.
 *
 * The pane is the containing block (it contains paint) and clips what leaves it,
 * so this popover is positioned against the pane and can never leak into a
 * neighbouring one.
 */
.sw-panel-slot { display: contents; }
.sw-panel-toggle { display: inline-flex; align-items: center; justify-content: center;
  flex: none; width: 22px; height: 22px; padding: 0; border-radius: 4px; cursor: pointer;
  border: none; background: transparent; color: var(--dsw-alias-label-tertiary, #6b7280); }
.sw-panel-toggle:hover, .sw-panel-toggle[aria-expanded="true"] {
  background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08));
  color: var(--dsw-alias-label-primary, #e5e7eb); }
.sw-panel { position: absolute; top: 36px; right: 8px; z-index: 60; box-sizing: border-box;
  width: min(300px, calc(100% - 16px)); max-height: calc(100% - 44px); overflow-y: auto;
  overscroll-behavior: contain; padding: 6px 8px 8px; isolation: isolate;
  border-radius: var(--dsw-radius-md, 12px); color: var(--dsw-alias-label-primary, #f9fafb);
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-3, #2b2c2f));
  backdrop-filter: var(--dsw-menu-backdrop-filter, blur(40px) saturate(150%));
  border: 1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.12));
  box-shadow: var(--dsw-elevation-prominent, 0 3px 8px rgba(0,0,0,.3), 0 0 20px rgba(0,0,0,.15)); }
.sw-panel-section { padding: 4px 0 6px; }
.sw-panel-section + .sw-panel-section { border-top: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.07)); }
.sw-panel-head { display: flex; align-items: center; gap: 8px; padding: 2px 2px 4px; }
.sw-panel-name { flex: 1 1 auto; min-width: 0; font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary, #adb2b8); }
.sw-panel-count { flex: none; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, #adb2b8); }
.sw-panel-row { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px;
  border-radius: var(--dsw-radius-sm, 8px); }
/* No hover highlight: these rows report state, they are not controls, and a
   highlight on something that does not respond reads as a broken button. */
.sw-panel-glyph { flex: none; display: inline-flex; color: var(--dsw-alias-label-tertiary, #adb2b8); }
.sw-panel-body { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
.sw-panel-text { flex: 1 1 auto; min-width: 0; font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-primary, #e5e7eb);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-panel-detail { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, #adb2b8);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The folder row puts the name and its parent folder on one line, the parent in
   the tertiary colour, the way the product's own project row reads. */
.sw-panel-parent { color: var(--dsw-alias-label-tertiary, #adb2b8); }
.sw-panel-span { flex: none; font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary, #adb2b8); }
.sw-panel-dot { flex: none; width: 6px; height: 6px; border-radius: 50%;
  background: var(--dsw-alias-state-idle-primary, #6b7280); }
.sw-panel-dot[data-state="ongoing"] { background: var(--dsw-alias-state-business-primary, #4d6bfe); }
.sw-panel-dot[data-state="done"] { background: var(--dsw-alias-state-success-primary, #22c55e); }
.sw-panel-dot[data-state="warning"] { background: var(--dsw-alias-state-warn-primary, #f59e0b); }
.sw-panel-dot[data-state="error"] { background: var(--dsw-alias-state-error-primary, #ef4444); }
/* Rows the section holds back, named rather than silently dropped. */
.sw-panel-more { padding: 2px; font-size: 11px; line-height: 16px;
  color: var(--dsw-alias-label-tertiary, #adb2b8); }
/*
 * The pane menu. Positioned from the header's right edge and flipped open
 * leftwards, because the dots it hangs from are the last control in the row.
 */
.sw-cell-more { position: relative; flex: none; display: flex; }
.sw-cell-more > .sw-menu { left: auto; right: 0; min-width: 200px; top: calc(100% + 6px); }
.sw-cell-menu-row { flex-direction: row; align-items: center; gap: 8px; padding: 6px 8px; }
.sw-cell-menu-row > svg { flex: none; color: var(--dsw-alias-label-secondary, #9ca3af); display: block; }
.sw-cell-menu-row:hover > svg { color: var(--dsw-alias-label-primary, #e5e7eb); }
.sw-cell-menu-row .sw-menu-title { flex: 1 1 auto; min-width: 0; }
.sw-cell-menu-row[disabled] { cursor: default; opacity: .45; }
.sw-cell-menu-row[disabled]:hover { background: transparent; }
/* The pane being dragged fades out, so the preview框 underneath reads as the target. */
.sw-cell[data-dragging="true"] { opacity: .4; }
/*
 * Drop preview: a translucent accent fill with a solid rim, drawn over the slot
 * the pane would take. Positioned absolutely inside the grid, so the layout does
 * not move while dragging — only the preview does.
 */
.sw-drop { position: absolute; z-index: 5; pointer-events: none; border-radius: 8px;
  border: 2px solid var(--dsw-alias-state-business-primary, #38bdf8);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #38bdf8) 18%, transparent);
  box-shadow: 0 0 0 1px var(--dsw-alias-bg-base, #0b0d10) inset;
  transition: left .08s ease, top .08s ease, width .08s ease, height .08s ease; }
.sw-grid { position: relative; }
.sw-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-label-secondary, #6b7280); flex: none; }
.sw-dot[data-running="true"] { background: var(--dsw-alias-state-business-primary, #38bdf8); }
.sw-x { cursor: pointer; border: none; background: transparent; color: var(--dsw-alias-label-secondary, #9ca3af);
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; border-radius: 4px; }
.sw-x > svg { display: block; }
/* The notice is a compact bubble; its close is not a pane-header control. */
.sw-notice-x { cursor: pointer; border: none; background: transparent; color: inherit;
  display: inline-flex; align-items: center; justify-content: center;
  width: 18px; height: 18px; padding: 0; border-radius: 4px; font-size: 13px; line-height: 1; opacity: .7; }
.sw-notice-x:hover { opacity: 1; background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-x:hover { color: var(--dsw-alias-label-primary, #e5e7eb); background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-open, .sw-more { cursor: pointer; border: none; background: transparent; color: var(--dsw-alias-label-secondary, #9ca3af);
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; border-radius: 4px; }
.sw-open > svg, .sw-more > svg { display: block; }
.sw-open:hover, .sw-more:hover { color: var(--dsw-alias-label-primary, #e5e7eb); background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-more[aria-expanded="true"] { color: var(--dsw-alias-state-business-primary, #38bdf8); background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-split { cursor: pointer; border: none; background: transparent; color: var(--dsw-alias-label-secondary, #9ca3af);
  display: inline-flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; padding: 0; border-radius: 4px; }
.sw-split > svg { display: block; }
.sw-split:hover { color: var(--dsw-alias-label-primary, #e5e7eb); background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-cell-body { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.sw-cell-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sw-cell-main > * { flex: 1; min-width: 0; min-height: 0; }
.sw-cell-error { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; padding: 12px;
  color: var(--dsw-alias-label-secondary, #9ca3af); font-size: 12px; }
.sw-cell-error-detail { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #6b7280); overflow-wrap: anywhere; }
/*
 * The empty wall is an entry point, not a sign.
 *
 * It used to be one line of grey text telling the person to go press the button
 * in the toolbar. Now it offers the action itself, on the mode they last chose.
 */
.sw-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 14px; padding: 24px; color: var(--dsw-alias-label-secondary, #9ca3af); font-size: 13px; }
.sw-empty-title { font-size: 14px; color: var(--dsw-alias-label-primary, #e5e7eb); }
.sw-empty-actions { display: flex; align-items: center; gap: 8px; }
.sw-empty-primary { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px;
  border: none; border-radius: var(--dsw-radius-md, 12px); cursor: pointer; font-size: 13px;
  color: var(--dsw-alias-label-on-accent, #fff);
  background: var(--dsw-alias-bg-accent, #3f6ad8); }
.sw-empty-primary:hover { filter: brightness(1.08); }
.sw-empty-primary:disabled { opacity: .55; cursor: default; filter: none; }
.sw-empty-switch { height: 32px; padding: 0 12px; border-radius: var(--dsw-radius-md, 12px); cursor: pointer;
  font-size: 13px; color: var(--dsw-alias-label-secondary, #cfd3d6);
  background: transparent; border: 1px solid var(--dsw-alias-border-l2, rgba(255,255,255,.14)); }
.sw-empty-switch:hover { color: var(--dsw-alias-label-primary, #e5e7eb);
  background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.08)); }
.sw-backdrop { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.45);
  display: flex; align-items: flex-start; justify-content: center; padding-top: 8vh; }
.sw-modal { width: min(560px, 92vw); max-height: 72vh; display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-layer-1, #15181d); border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.12));
  border-radius: 10px; box-shadow: 0 16px 48px rgba(0,0,0,.5); overflow: hidden; }
.sw-modal-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; flex: none;
  border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.08)); }
.sw-search { flex: 1; min-width: 0; font-size: 13px; padding: 6px 8px; border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.14));
  background: var(--dsw-alias-bg-base, #0f1115); color: var(--dsw-alias-label-primary, #e5e7eb); outline: none; }
.sw-search:focus { border-color: var(--dsw-alias-state-business-primary, #2b6cb0); }
.sw-list { flex: 1; min-height: 0; overflow: auto; padding: 4px; }
.sw-pick-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 12px;
  color: var(--dsw-alias-label-primary, #e5e7eb); }
.sw-pick-row[data-active="true"] { background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.08)); }
.sw-pick-row:hover { background: var(--dsw-alias-bg-layer-2, rgba(255,255,255,.06)); }
.sw-pick-row[data-added="true"] { opacity: .45; cursor: default; }
.sw-pick-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sw-pick-id { color: var(--dsw-alias-label-secondary, #6b7280); font-size: 11px; flex: none; }
.sw-hint { font-size: 11px; color: var(--dsw-alias-label-secondary, #9ca3af); padding: 8px 10px; }
.sw-modal-foot { flex: none; padding: 6px 10px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(255,255,255,.08));
  display: flex; align-items: center; gap: 8px; }
.sw-rename { width: min(420px, 92vw); }
.sw-rename-body { padding: 12px; }
.sw-rename-input { width: 100%; box-sizing: border-box; font-size: 14px; padding: 8px 10px; }
.sw-btn[data-primary="true"] { background: var(--dsw-alias-state-business-primary, #2b6cb0); color: #fff;
  border-color: transparent; }
.sw-btn[data-primary="true"]:hover { filter: brightness(1.1); }
.sw-btn[disabled] { opacity: .45; cursor: default; }
`

    /**
     * Rename one Session, in a dialog rather than a prompt.
     *
     * `window.prompt` is disabled in Electron: pressing 重命名 did nothing at all.
     * The product's own sidebar uses a dialog for the same job, so this mirrors it
     * — prefilled value, Enter to commit, Escape to cancel, and the button held
     * back while the name is empty or unchanged.
     *
     * @param initial - the Session's current title.
     * @param onCommit - receives the trimmed, changed title.
     * @param onClose - dismissed without renaming.
     */
    function RenameDialog(props) {
      const { initial, onCommit, onClose } = props
      const [value, setValue] = React.useState(initial ?? '')
      const inputRef = React.useRef(null)
      React.useEffect(() => {
        const input = inputRef.current
        if (input === null) return
        input.focus()
        // Select the whole name so typing replaces it, like the product's dialog.
        if (typeof input.select === 'function') input.select()
      }, [])
      const trimmed = value.trim()
      const blocked = trimmed === '' || trimmed === (initial ?? '')
      const commit = () => {
        if (blocked) return
        onCommit(trimmed)
      }
      return h('div', {
        className: 'sw-backdrop',
        onPointerDown: event => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: 'sw-modal sw-rename', role: 'dialog', 'aria-modal': 'true', 'aria-label': '重命名会话' },
          h('div', { className: 'sw-modal-head' },
            h('span', { className: 'sw-menu-title' }, '重命名会话'),
            h('span', { className: 'sw-spacer' }),
            h('button', { type: 'button', className: 'sw-notice-x', onClick: onClose, 'aria-label': '取消' }, closeIcon())),
          h('div', { className: 'sw-rename-body' },
            h('input', {
              ref: inputRef,
              className: 'sw-search sw-rename-input',
              value,
              'aria-label': '会话名称',
              onInput: event => setValue(event.currentTarget.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') { event.preventDefault(); commit() }
                else if (event.key === 'Escape') { event.preventDefault(); onClose() }
              },
            })),
          h('div', { className: 'sw-modal-foot' },
            h('span', { className: 'sw-spacer' }),
            h('button', { type: 'button', className: 'sw-btn', onClick: onClose }, '取消'),
            h('button', {
              type: 'button',
              className: 'sw-btn',
              'data-primary': 'true',
              disabled: blocked,
              onClick: commit,
            }, '重命名'))))
    }

    /**
    * Every Session on the wall, in reading order.
     *
     * The layout is columns of stacked cells (a column may hold several), so the
     * flat list is derived: top to bottom, left to right.
     */
    function flattenColumns(columns) {
      return columns.flat()
    }

    /**
     * Which side of a pane the pointer is against, or `over` for its middle.
     *
     * Distances are measured as shares of the span they cross, so a wide short
     * pane answers the way it looks rather than the way its pixels read. An edge
     * only counts while the pointer is within a quarter of that span; past that
     * it is the middle, which swaps instead of splitting. A pane too small to be
     * cut one way does not offer that way at all.
     *
     * @param rect - `{ left, top, width, height }` in client coordinates.
     * @param point - `{ x, y }` in the same space.
     * @returns `'left' | 'right' | 'top' | 'bottom' | 'over'`.
     */
    function dropZoneAt(rect, point) {
      const width = Math.max(1, rect.width)
      const height = Math.max(1, rect.height)
      const x = Math.min(Math.max(0, point.x - rect.left), width - 1)
      const y = Math.min(Math.max(0, point.y - rect.top), height - 1)
      const candidates = [
        { side: 'left', share: x / width, allowed: width >= 2 * LEAST_SPLIT_WIDTH },
        { side: 'right', share: (width - 1 - x) / width, allowed: width >= 2 * LEAST_SPLIT_WIDTH },
        { side: 'top', share: y / height, allowed: height >= 2 * LEAST_SPLIT_HEIGHT },
        { side: 'bottom', share: (height - 1 - y) / height, allowed: height >= 2 * LEAST_SPLIT_HEIGHT },
      ].filter(candidate => candidate.allowed)
      if (candidates.length === 0) return 'over'
      const nearest = candidates.reduce((best, candidate) => (
        candidate.share < best.share ? candidate : best
      ))
      return nearest.share < 1 / EDGE_SHARE ? nearest.side : 'over'
    }

    /**
     * The room a drop would take, in the same coordinates as the pane.
     *
     * The preview and the drop both come from here, so what is shown is exactly
     * what happens — a preview computed a second way would eventually disagree.
     *
     * @param rect - the hovered pane.
     * @param zone - from `dropZoneAt`.
     * @returns `{ left, top, width, height }`.
     */
    function dropZoneRect(rect, zone) {
      if (zone === 'over') return rect
      if (zone === 'left') return { left: rect.left, top: rect.top, width: rect.width / 2, height: rect.height }
      if (zone === 'right') {
        return { left: rect.left + rect.width / 2, top: rect.top, width: rect.width / 2, height: rect.height }
      }
      if (zone === 'top') return { left: rect.left, top: rect.top, width: rect.width, height: rect.height / 2 }
      return { left: rect.left, top: rect.top + rect.height / 2, width: rect.width, height: rect.height / 2 }
    }

    /**
     * Redistribute Sessions over a column count.
     *
     * Heights stay even — `n` cells over `k` columns fill column by column, so
     * the first columns take the extra row instead of one column running long.
     * Existing stack shapes are only kept while the count does not change, which
     * is what makes an explicit split survive a re-render but not a re-flow.
     */
    function reflow(ids, count) {
      const total = ids.length
      const columns = Math.max(1, Math.min(count, Math.max(1, total)))
      if (total === 0) return []
      /*
       * Deal the cells out evenly: `base` each, and the first `extra` columns one
       * more. Slicing by a fixed row height instead would yield fewer columns
       * than asked whenever the count does not divide the total (5 over 4 gives
       * [2,1,1,1], not three columns).
       */
      const base = Math.floor(total / columns)
      const extra = total % columns
      const result = []
      let index = 0
      for (let column = 0; column < columns; column += 1) {
        const size = base + (column < extra ? 1 : 0)
        result.push(ids.slice(index, index + size))
        index += size
      }
      return result
    }

    /** Read the persisted layout, dropping anything malformed. */
    function readState() {
      const fallback = { columns: [] }
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        if (raw === null) return fallback
        const parsed = JSON.parse(raw)
        /*
         * The layout is manual, so only the arrangement is stored.
         *
         * An older build kept a flat list plus either 'auto' or a count; that
         * count is still the best guess at how those cells were laid out, so it
         * seeds the arrangement once and is then forgotten.
         */
        const legacyCount = Number.isInteger(parsed?.layout) ? parsed.layout : 2
        const seen = new Set()
        const take = (value) => (typeof value === 'string' && !seen.has(value) && seen.add(value) ? true : false)
        let columns = []
        // Current shape: an array of columns, each an array of Session ids.
        if (Array.isArray(parsed?.columns) && parsed.columns.some(Array.isArray)) {
          for (const column of parsed.columns) {
            if (!Array.isArray(column)) continue
            const kept = column.filter(take)
            if (kept.length > 0) columns.push(kept)
          }
        } else if (Array.isArray(parsed?.ids)) {
          const ids = parsed.ids.filter(take)
          columns = reflow(ids, Math.min(Math.max(1, ids.length), legacyCount))
        }
        const flat = flattenColumns(columns)
        if (flat.length > MAX_CELLS) {
          columns = reflow(flat.slice(0, MAX_CELLS), columns.length)
        }
        return { columns }
      } catch (error) {
        return fallback
      }
    }

    function writeState(state) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      } catch (error) {
        // Storage unavailability keeps the in-memory layout working.
      }
    }

    /** Stable slot props for every cell: a fresh `{}` would defeat the memo on `Cell`. */
    const EMPTY_SLOT_PROPS = {}
    /** Renderer stubs for a host that exposes no Sidebar tab inventory. */
    const NO_TABS = Object.freeze([])

    /**
     * Contains a cell's failure to that cell.
     *
     * A transcript can fail for reasons the wall does not own (an unrenderable
     * attachment, a plugin View throwing). React unmounts the nearest boundary's
     * subtree on error, so without one a single bad cell would blank the wall.
     */
    class CellBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: undefined }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        console.warn('[session-wall] cell failed', error, info?.componentStack)
      }

      render() {
        if (this.state.error === undefined) return this.props.children
        return h('div', { className: 'sw-cell-error' },
          '这个会话无法在墙内显示',
          h('div', { className: 'sw-cell-error-detail' }, String(this.state.error?.message ?? this.state.error)))
      }
    }

    /**
     * How many wall panels are on screen.
     *
     * Only then may the Sidebar guard redirect: with the wall hidden the shipped
     * right column is the surface the person is looking at, and its own rules
     * must stay untouched.
     */
    const wallVisible = { count: 0 }
    /**
     * The Session whose cell the person last pointed at or focused.
     *
     * Only needed for opens that carry no Session of their own: an external
     * link becomes `openTab('browser', { params: { url } })` with no id, and the
     * cell that was clicked is the only honest answer to "whose Session?".
     */
    const lastTouchedSession = { current: undefined }
    /**
     * Where the last press landed: inside the wall, or somewhere the wall does
     * not own.
     *
     * A timestamp cannot answer this. Picking a pane and then clicking a Session
     * in the sidebar is one continuous motion that takes well under three seconds,
     * so the window counted that second click as "inside" and swapped a pane for a
     * Session the person only asked to open. The press location is the fact the
     * clock was standing in for.
     */
    const pressedInsideWall = { current: false }
    /**
     * A request to swap one pane's Session for another.
     *
     * Changing a pane's Workspace makes the product create a Session in that
     * Workspace and hand it to the main panel. The wall keeps itself in front, so
     * that new Session has to be taken into the pane it came from — otherwise the
     * person picked a folder and nothing moved. The layout lives in the panel's
     * React state, so the restore asks through here and the panel applies it.
     */
    const wallReplace = (() => {
      const listeners = new Set()
      let request
      return {
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        /** Ask the panel to put `to` where `from` was. */
        ask: (from, to) => {
          request = { from, to }
          for (const listener of listeners) listener()
        },
        /** Claim the pending request, if any. */
        take: () => {
          const claimed = request
          request = undefined
          return claimed
        },
      }
    })()
    /**
     * A message channel that does not belong to the panel's lifetime.
     *
     * A refused creation may coincide with the product replacing the main
     * surface, which unmounts the wall mid-flight; a React state update at that
     * moment is dropped silently, so the one line explaining the failure would
     * never appear. Writing straight into a body-level element keeps the message
     * independent of who is mounted.
     */
    const wallNotice = (() => {
      let host
      let timer
      /**
       * Remove the node from the document.
       *
       * `display: none` was not enough. This element lives on `body`, outside the
       * panel, so nothing else owned it: the plugin could be torn down and the
       * node would stay behind, invisible but present, and a reload would leave
       * the previous build's copy on screen with no one to dismiss it. Removing
       * it puts ownership back where it belongs.
       */
        const discard = () => {
          if (timer !== undefined) {
            clearTimeout(timer)
            timer = undefined
          }
          /*
           * Remove by id, not by the remembered handle: a previous build's
           * leftover has no owner in this closure, and the person can only see
           * one notice either way. Removing the node is the point — hiding it
           * left an element on `body` that nothing could ever clear.
           */
          document.getElementById(STYLE_ID + '-notice')?.remove()
          host = undefined
        }
      const ensure = () => {
        if (typeof document === 'undefined') return undefined
        if (host !== undefined && host.isConnected) return host
        // Never adopt a stray node: it may be another build's, with listeners
        // this file cannot see.
        document.getElementById(STYLE_ID + '-notice')?.remove()
        host = document.createElement('div')
        host.id = STYLE_ID + '-notice'
        host.className = 'sw-notice'
        host.setAttribute('role', 'status')
        host.style.display = 'none'
        document.body.append(host)
        return host
      }
      return {
        /**
         * @param text - one line, already phrased for the person.
         * @param tone - `info` (default) or `error`; only real failures are red.
         * @param ttl - milliseconds to stay up; 0 means until dismissed.
         */
        show(text, tone = 'info', ttl = NOTICE_TTL_MS) {
          const element = ensure()
          if (element === undefined) return
          if (timer !== undefined) clearTimeout(timer)
          element.textContent = ''
          element.setAttribute('data-tone', tone)
          const label = document.createElement('span')
          label.className = 'sw-notice-text'
          label.textContent = text
          const close = document.createElement('button')
          close.type = 'button'
          close.className = 'sw-notice-x'
          close.title = '关闭提示'
          close.textContent = '×'
          close.addEventListener('click', discard)
          element.append(label, close)
          element.style.display = 'flex'
          /*
           * A note about something that already happened should not sit there
           * for the rest of the session. It reports, then leaves.
           */
          timer = ttl > 0
            ? setTimeout(discard, ttl)
            : undefined
        },
        hide: discard,
        /** Drop the element entirely; safe to call when nothing is shown. */
        discard,
      }
    })()
    /**
     * The Session currently reached through a handover.
     *
     * A handover leaves the wall for the real Conversation, and the way back is
     * otherwise the sidebar row. The Session's own header shows a return button
     * while this names it, so the trip has an obvious reverse.
     */
    const wallReturn = (() => {
      const listeners = new Set()
      /**
       * The Session a handover opened, kept for as long as the person is there.
       *
       * Two different questions hang off one handover and they must not share a
       * value: "may this navigation leave the wall" is true only for the moment
       * the jump happens, while "is this Session one we jumped to" stays true
       * until the person goes elsewhere. Clearing the mark to close the first
       * question is what made the way-back button disappear.
       */
      let sessionId
      /** Until when a handover's own navigations are allowed out. */
      let handoverUntil = 0
      /**
       * How long a handover owns the panel selection.
       *
       * Showing one Session runs the reveal and then a second navigation that
       * settles the panel. Both belong to the handover, so the window covers that
       * pair; it is short so the person's next Workspace switch is restored
       * normally rather than silently leaving the wall.
       */
      const HANDOVER_WINDOW_MS = 1000
      return {
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        get: () => sessionId,
        set: (id) => {
          /*
           * Every handover starts a new window, even for the same Session.
           *
           * Returning early on an unchanged id was wrong: coming back to the wall
           * and opening the same file again is a new trip, but the window would
           * not reopen, so that second click was dragged back and looked dead.
           */
          sessionId = id
          handoverUntil = 0
          for (const listener of listeners) listener()
        },
        /**
         * Whether a navigation belongs to a handover.
         *
         * Opening the Session starts the window; the navigation that settles the
         * panel arrives inside it. `sessionId` is left alone — the way-back button
         * reads it, and that button has to outlive the window.
         */
        claimHandover: () => {
          const now = Date.now()
          if (sessionId === undefined) return false
          /*
           * Opened once per handover, never refreshed: refreshing on every
           * navigation would let a Workspace switch a minute later still leave the
           * wall. After it closes the mark stays readable — the way-back button
           * reads it — but restores are no longer waived.
           */
          if (handoverUntil === 0) handoverUntil = now + HANDOVER_WINDOW_MS
          return now < handoverUntil
        },
      }
    })()
    /**
     * Which Session's header is on screen right now.
     *
     * `conversation.header.leading` is a root-scoped slot: it sits to the left
     * of the title, which is where the way back belongs, but it receives no
     * `sessionId`. The per-Session header reports itself here instead, so the
     * leading button can decide whether this is the Session a handover opened.
     * Reports are counted, because a header can mount before the previous one
     * unmounts during a switch.
     */
    const headerSession = (() => {
      const listeners = new Set()
      let sessionId
      /** The latest report wins; an older one cleaning up must not clear it. */
      let owner
      const emit = () => { for (const listener of listeners) listener() }
      return {
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        get: () => sessionId,
        report: (id) => {
          const token = {}
          owner = token
          if (sessionId !== id) {
            sessionId = id
            emit()
          }
          return () => {
            if (owner !== token) return
            owner = undefined
            if (sessionId === undefined) return
            sessionId = undefined
            emit()
          }
        },
      }
    })()
    /**
     * One cell body: the shared Conversation content in its embedded shape.
     * Mirrors the Sidebar chat occurrence so a cell behaves like the panel the
     * product already ships, only narrower.
     *
     * Every subscription here selects a primitive: token-by-token transcript
     * growth must not re-render this wrapper, only the shipped Chat subtree
     * that actually displays it.
     */
    function CellBody(props) {
      const { sessionId, useSession, useConversation, useSessions, renderFactorySlot, openWorkspace } = props
      const shape = useSession(snapshot => [
        snapshot.blank ? '1' : '0',
        snapshot.awaitingFirstTurn ? '1' : '0',
        snapshot.running ? '1' : '0',
        snapshot.promptAttempted ? '1' : '0',
        snapshot.openState,
      ].join('|'))
      const activeTargets = useConversation(snapshot => snapshot.activeTargets.size)
      const summaryBlank = useSessions(state => (state.byId[sessionId] === undefined ? undefined : state.byId[sessionId].blank))
      const [blank, awaitingFirstTurn, running, promptAttempted, openState] = shape.split('|')
      const active = activeTargets > 0 || (blank === '0' && awaitingFirstTurn === '0') || running === '1'
      const shellPhase = active ? 'active' : promptAttempted === '1' ? 'engaging' : 'blank'
      const settling = shellPhase === 'blank' && openState === 'loading' && summaryBlank !== true
      const hero = shellPhase === 'blank' && (openState === 'open' || summaryBlank === true)
      const phase = settling ? 'settling' : hero ? 'hero' : 'active'
      /*
       * A cell always shows the conversation View, and never a View picker.
       *
       * The product's View switching runs through the Session's own actions and
       * only works where the Session is instated (the main panel). A seat drawn
       * here could switch this local store while nothing that matters listened,
       * so the cell fixes its View to the default and leaves switching to the
       * `↗` button. That removes a control that appeared to work and did not.
       */
      const seats = React.useMemo(() => {
        function CellViews(local) {
          return local.renderSlot('conversation.session', { view: DEFAULT_VIEW })
        }
        return { views: CellViews }
      }, [])
      return h('div', { className: 'sw-cell-body' }, renderFactorySlot('conversation.content', {
        variant: 'embedded',
        phase,
        hero,
        onWorkspaceSelected: openWorkspace,
      }, seats))
    }

    /**
     * The Session a product address belongs to.
     *
     * Every resource address the product builds carries its Session as a path
     * segment — `dsh-resource://file/session/<id>/<path>` for a file,
     * `dsh-resource://changes-review/session/<id>/<seq>/<turn>` for a turn's
     * review. Keying on one type's spelling left the review card doing nothing,
     * so this reads the segment they share.
     *
     * @param address - a `dsh-resource://` address, or anything else.
     * @returns its Session id, or undefined when the address names none.
     */
    function sessionOfAddress(address) {
      if (typeof address !== 'string') return undefined
      const match = /^dsh-resource:\/\/[^/]+\/session\/([^/?#]+)/.exec(address)
      if (match === null) return undefined
      try {
        const id = decodeURIComponent(match[1])
        return id === '' ? undefined : id
      } catch (error) {
        return undefined
      }
    }

    /**
     * A split glyph: a pane outline with the new edge drawn through it.
     *
     * Drawn rather than typed so the two buttons read as a pair — the arrows
     * they replaced (an arrow-right and an arrow-down) said "move" and "go
     * down", which is not what splitting does. The stroke follows the button's
     * colour, so hover needs no second icon.
     */
    function splitIcon(direction) {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('rect', { x: 2, y: 3.5, width: 12, height: 9, rx: 2 }),
        h('path', { d: direction === 'right' ? 'M8 3.5v9' : 'M2 8h12' }))
    }

    /**
     * A pane outline with an arrow leaving it: "open this on its own".
     *
     * The arrow it replaces pointed into nothing, so it read as "move up-right"
     * rather than "take this out of the grid".
     */
    function openIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', { d: 'M9.5 2.5H13.5V6.5' }),
        h('path', { d: 'M13.5 2.5L7.5 8.5' }),
        h('path', { d: 'M12 9.8v2.7a1.5 1.5 0 0 1-1.5 1.5H3.5A1.5 1.5 0 0 1 2 12.5V5.5A1.5 1.5 0 0 1 3.5 4H6.2' }))
    }

    /** A cross, drawn to the same weight as the other header icons. */
    /**
     * The glyphs on the pane menu.
     *
     * Drawn here rather than borrowed from the product: the shipped icon set is
     * not on the public surface, and a row that mixes a product glyph with a
     * drawn one reads as two different families. One 16px grid, 1.4 stroke, round
     * caps — the same recipe as the header's split and open buttons.
     */
    const MENU_GLYPH_PATHS = {
      rename: 'M10.5 2.5l3 3M4 12l1-3 6.5-6.5a1.8 1.8 0 012.5 0l.5.5a1.8 1.8 0 010 2.5L8 12l-3 1z',
      pin: 'M6 2.5h4l-.6 3.4 2.1 2.1v1H4.5v-1l2.1-2.1zM8 9v4.5',
      fork: 'M5 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM5 9.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM11.5 6a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM5 6.5v3M6.5 7.5l3.4-.3',
      copy: 'M2.5 3.5h7v7h-7zM5.5 3.5v-1h7v7h-1',
      archive: 'M2.5 3.5h11v2.5h-11zM3.5 6v6.5h9V6M6.5 8.5h3',
    }

    /**
     * One menu glyph: outline for the actions, filled pin for the pinned state.
     *
     * @param name - a key of `MENU_GLYPH_PATHS`.
     */
    function menuGlyph(name) {
      const path = MENU_GLYPH_PATHS[name] ?? ''
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }, h('path', { d: path }))
    }

    /**
     * Three dots: the pane's own menu.
     *
     * Drawn rather than typed so it matches the weight of the neighbouring
     * glyphs — a text "…" sits at a different optical size.
     */
    function moreIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'currentColor',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('circle', { cx: 8, cy: 3.5, r: 1.3 }),
        h('circle', { cx: 8, cy: 8, r: 1.3 }),
        h('circle', { cx: 8, cy: 12.5, r: 1.3 }))
    }

    function closeIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', { d: 'M4.5 4.5l7 7' }),
        h('path', { d: 'M11.5 4.5l-7 7' }))
    }

    /** Six dots: the conventional "drag me" grip, drawn to the same weight. */
    function gripIcon() {
      const dots = []
      for (const y of [4.5, 8, 11.5]) {
        for (const x of [6, 10]) {
          dots.push(h('circle', { key: x + ':' + y, cx: x, cy: y, r: 0.9, fill: 'currentColor', stroke: 'none' }))
        }
      }
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        'aria-hidden': 'true',
        focusable: 'false',
      }, dots)
    }

    /**
     * A pane outline with three stacked lines inside: the Session panel.
     *
     * It has to be told apart from the neighbouring `↗` at a glance, so it is
     * the shape of the thing it opens — a card of rows — not another arrow.
     */
    function panelIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 2 }),
        h('path', { d: 'M4.6 6.4h6.8' }),
        h('path', { d: 'M4.6 8.8h6.8' }),
        h('path', { d: 'M4.6 11.2h4.2' }))
    }

    /** A folder, matching the weight of the row glyphs around it. */
    function folderIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', { d: 'M2.2 5.2V4.1a1.3 1.3 0 0 1 1.3-1.3h2.4l1.3 1.6h5.9a1.3 1.3 0 0 1 1.3 1.3v6.6a1.3 1.3 0 0 1-1.3 1.3H3.5A1.3 1.3 0 0 1 2.2 11z' }))
    }

    /** Sessions whose catalog has not been read: shared so the selector keeps its identity. */
    const EMPTY_ROWS = []

    /**
     * The Session panel of one pane, opened on demand from its header.
     *
     * The product ships this panel, but it lives in the conversation title bar
     * and owns the Chat view's single aside occupant, so a pane cannot host it:
     * a plugin may not render another plugin's slot, and the state that opens
     * the shipped panel is private to that plugin. What a pane can do is read
     * the same stores the shipped panel reads and draw the same two sections,
     * so the folder and the subagent rows agree with the product exactly.
     *
     * The reads are selector hooks over `useSessions` and `useWorkspaces`, the
     * same ones the shipped panel uses. Two of them do return records rather
     * than primitives, so this component does repaint when the Session list
     * changes — a small tree of rows, only in the pane that owns it, and only
     * while its header is on screen. The transcript, where the cost actually
     * lives, is untouched: it renders under its own provider.
     */
    function PanePanel(props) {
      const { sessionId, useSessions, useWorkspaces, useJobs, watchJobs } = props
      const [open, setOpen] = React.useState(false)
      const toggleRef = React.useRef(null)
      /*
       * "Inside" is the whole pane, not just the card. A press on the transcript
       * while the panel is open is someone working, not someone dismissing it;
       * the panel closes on Escape or on a press in another pane.
       */
      const paneRef = React.useRef(null)
      React.useEffect(() => {
        const button = toggleRef.current
        if (button === null) return
        paneRef.current = typeof button.closest === 'function' ? button.closest('.sw-cell') : null
      }, [])
      useDismissOnOutside(open, paneRef, setOpen)

      /*
       * Two carriers for every value read here, and they are not equally
       * available: an opened Session holds its whole projection set in
       * `projectionsBySession`, while a Session the wall only lists may never
       * have been opened, and its values arrive on the list row's summary
       * instead. `workingDirectory`, `subagentCatalog` and `subagentTiming` are
       * all in the summary, so reading the full set first and the summary second
       * covers both — and keeps the order that prefers the richer carrier.
       */
      const directory = useSessions(state => {
        const projection = state.projectionsBySession[sessionId]
        const fromProjection = projection === undefined ? undefined : projection.values.workingDirectory
        if (typeof fromProjection === 'string' && fromProjection !== '') return fromProjection
        const row = state.byId[sessionId]
        const fromSummary = row === undefined || row.projectionValues === undefined
          ? undefined
          : row.projectionValues.workingDirectory
        if (typeof fromSummary === 'string' && fromSummary !== '') return fromSummary
        return row === undefined ? undefined : row.cwd
      })
      const workspacePath = useWorkspaces(state => {
        const item = state.items.find(entry => Array.isArray(entry.sessionIds) && entry.sessionIds.includes(sessionId))
        return item === undefined ? undefined : item.path
      })
      /*
       * The subagents come from the parent's own catalog — the same fact the
       * shipped section derives from, never a second source.
       *
       * There are two carriers of it and they are not equally available. An
       * opened Session holds the whole projection set in `projectionsBySession`,
       * but a Session the wall only lists may never have been opened, and its
       * catalog then arrives on the list row's summary instead — `subagentCatalog`
       * is not among the summary-excluded keys. Reading the full projection first
       * and the summary second covers both, and the order matters: the full set
       * also carries values a summary drops.
       *
       * The state string separates "not read yet" from "no subagents". An empty
       * list for both would look broken when it is merely unread.
       */
      const entries = useSessions(state => {
        const projection = state.projectionsBySession[sessionId]
        if (projection !== undefined && projection.values.subagentCatalog !== undefined) {
          return projection.values.subagentCatalog
        }
        const row = state.byId[sessionId]
        const values = row === undefined ? undefined : row.projectionValues
        return values === undefined ? undefined : values.subagentCatalog
      })
      /*
       * `ready` means the catalog was read, not that it holds rows: a Session
       * with no subagents reports zero rows, while an unread one says so. Both
       * render an empty body otherwise, and "no subagents" read from a failed or
       * unread catalog would be a lie.
       */
      const catalogState = useSessions(state => {
        const projection = state.projectionsBySession[sessionId]
        if (projection !== undefined && projection.values.subagentCatalog !== undefined) {
          return projection.state === 'error' ? 'error' : 'ready'
        }
        const row = state.byId[sessionId]
        if (row !== undefined && row.projectionValues !== undefined
          && row.projectionValues.subagentCatalog !== undefined) return 'ready'
        if (projection !== undefined) return projection.state === 'error' ? 'error' : 'loading'
        return 'loading'
      })
      const summaries = useSessions(state => state.byId)
      const rows = React.useMemo(
        () => orderSubagents(entries === undefined ? EMPTY_ROWS : entries, summaries),
        [entries, summaries],
      )
      const anyRunning = rows.some(row => row.running)

      /*
       * Background jobs are not a Session projection — they live behind
       * `ctx.jobs`, whose roster arrives only while somebody watches the
       * Session. Watching costs an open stream, so it starts when the panel
       * opens and stops when it closes: a wall of nine panes that nobody has
       * opened must not hold nine job streams.
       */
      const jobs = useJobs === undefined ? undefined : useJobs(state => state.rows[sessionId])
      React.useEffect(() => {
        if (!open || typeof watchJobs !== 'function') return undefined
        return watchJobs(sessionId)
      }, [open, sessionId, watchJobs])

      return h('div', { className: 'sw-panel-slot' },
        h('button', {
          ref: toggleRef,
          type: 'button',
          className: 'sw-panel-toggle',
          title: '会话面板：工作目录与子智能体',
          'aria-label': '会话面板',
          'aria-haspopup': 'dialog',
          'aria-expanded': String(open),
          onClick: () => setOpen(value => !value),
        }, panelIcon()),
        open && h(SessionPanelCard, {
          path: directory ?? workspacePath,
          rows,
          catalogState,
          anyRunning,
          jobs,
        }))
    }

    /**
     * Order subagent rows the way the shipped section does: running first, then
     * the most recently active. The time a row sorts by is the update time for
     * an idle child and the open turn's start for a running one.
     */
    function orderSubagents(entries, summaries) {
      return entries
        .filter(entry => entry.mode !== 'external')
        .map(entry => {
          const summary = summaries[entry.id]
          const running = summary !== undefined && summary.running === true
          const at = running
            ? summary.projectionValues?.subagentTiming?.active?.since ?? entry.createdAt
            : Math.max(summary === undefined ? 0 : summary.updatedAt, entry.createdAt)
          const timing = summary === undefined ? undefined : summary.projectionValues?.subagentTiming
          const done = !running && timing !== undefined && timing.lastTurnCompleted === true
          return {
            id: entry.id,
            name: entry.name ?? entry.label ?? summary?.title ?? entry.id,
            running,
            done,
            settledMs: timing === undefined ? undefined : timing.settledMs,
            activeSince: timing === undefined ? undefined : timing.active?.since,
            at,
          }
        })
        .sort((left, right) => Number(right.running) - Number(left.running) || right.at - left.at)
    }

    /**
     * A duration at the panel's reading size: whole seconds, then minutes and
     * hours, and nothing past two units — a row is a glance, not a log.
     * @param ms - elapsed milliseconds.
     * @returns the compact duration, such as `8分05秒` or `1小时04分`.
     */
    function compactDuration(ms) {
      const total = Math.floor(Math.max(0, ms) / 1000)
      if (total < 60) return total + '秒'
      const minutes = Math.floor(total / 60)
      if (minutes < 60) return minutes + '分' + String(total % 60).padStart(2, '0') + '秒'
      const hours = Math.floor(minutes / 60)
      if (hours < 24) return hours + '小时' + String(minutes % 60).padStart(2, '0') + '分'
      return Math.floor(hours / 24) + '天' + String(hours % 24).padStart(2, '0') + '小时'
    }

    /**
     * The folder row: its name, then its parent folder, the way the product's
     * own project row reads. Paths under the Host account home keep their full
     * spelling here rather than being shortened to `~`: a pane is narrow and a
     * wrong guess about where the home ends would read worse than the full path.
     * @param path - an absolute directory.
     * @returns the row body parts.
     */
    function folderParts(path) {
      const trimmed = path.replace(/[/\\]+$/, '')
      const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
      if (cut < 0) return { name: trimmed, parent: '' }
      // Keep the drive or the root with the parent so `C:\` does not read as `C:`.
      const directory = trimmed.slice(0, cut)
      const parent = /^(?:[A-Za-z]:)?$/.test(directory) ? directory + trimmed[cut] : directory
      return { name: trimmed.slice(cut + 1), parent }
    }

    /**
     * The card itself. Subscribes to nothing: the caller decided every value, so
     * one pane's streaming never repaints this.
     *
     * The clock is the one live input, and it only runs while a subagent is
     * running, because that is the only row whose duration grows.
     */
    function SessionPanelCard(props) {
      const { path, rows, catalogState, anyRunning, jobs } = props
      const [now, setNow] = React.useState(() => Date.now())
      const background = backgroundJobs(jobs)
      const anyJobLive = background.live.length > 0 || (Array.isArray(jobs) && jobs.some(job => job.status === 'stopping'))
      React.useEffect(() => {
        if (!anyRunning && !anyJobLive) return undefined
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [anyRunning, anyJobLive])
      const folder = typeof path === 'string' && path !== '' ? folderParts(path) : undefined
      const done = rows.filter(row => row.done).length
      const idle = rows.length - done - rows.filter(row => row.running).length
      const progress = [
        ...done > 0 ? [done + ' 已完成'] : [],
        ...rows.some(row => row.running) ? [rows.filter(row => row.running).length + ' 进行中'] : [],
        ...idle > 0 ? [idle + ' 未运行'] : [],
      ].join(' · ')
      return h('div', {
        className: 'sw-panel',
        role: 'dialog',
        'aria-label': '会话面板',
        'data-panel-card': '',
      },
        h('div', { className: 'sw-panel-section', 'data-panel-section': 'environment' },
          h('div', { className: 'sw-panel-head' },
            h('span', { className: 'sw-panel-name' }, '环境')),
          folder === undefined
            ? h('div', { className: 'sw-panel-detail' }, '工作目录未知')
            : h('div', { className: 'sw-panel-row' },
              h('span', { className: 'sw-panel-glyph' }, folderIcon()),
              h('span', { className: 'sw-panel-text' },
                h('span', {}, folder.name),
                folder.parent === '' ? null : h('span', { className: 'sw-panel-parent' }, ' · ' + folder.parent))),
        ),
        h('div', { className: 'sw-panel-section', 'data-panel-section': 'subagents' },
          h('div', { className: 'sw-panel-head' },
            h('span', { className: 'sw-panel-name' }, '子智能体'),
            progress === '' ? null : h('span', { className: 'sw-panel-count' }, progress)),
          catalogState === 'loading'
            ? h('div', { className: 'sw-panel-detail' }, '正在读取…')
            : catalogState === 'error'
              ? h('div', { className: 'sw-panel-detail' }, '读取失败')
              : catalogState === 'idle'
                ? h('div', { className: 'sw-panel-detail' }, '未读取；打开主面板后再看这里')
                : rows.length === 0
                  ? h('div', { className: 'sw-panel-detail' }, '没有子智能体')
                  : rows.map(row => h('div', { key: row.id, className: 'sw-panel-row', 'data-subagent': row.id },
                    h('span', {
                      className: 'sw-panel-dot',
                      'data-state': row.running ? 'ongoing' : row.done ? 'done' : 'idle',
                      'aria-hidden': 'true',
                    }),
                    h('span', { className: 'sw-panel-text', title: row.name }, row.name),
                    row.settledMs === undefined && row.activeSince === undefined
                      ? null
                      : h('span', { className: 'sw-panel-span' },
                        compactDuration((row.settledMs ?? 0)
                          + (row.activeSince === undefined ? 0 : Math.max(0, now - row.activeSince))))))),
        /*
         * Background jobs. The section renders nothing until the Session has
         * one, exactly as the shipped section does, so a conversation that
         * never used a job does not show a heading for the capability.
         */
        Array.isArray(jobs) && jobs.length > 0
          ? h('div', { className: 'sw-panel-section', 'data-panel-section': 'jobs' },
            h('div', { className: 'sw-panel-head' },
              h('span', { className: 'sw-panel-name' }, '后台任务'),
              background.live.length === 0
                ? null
                : h('span', { className: 'sw-panel-count' }, background.live.length + ' 进行中')),
            background.live.map(job => jobRow(job, now, 'live')),
            background.liveHidden > 0
              ? h('div', { className: 'sw-panel-more', 'data-jobs-hidden': 'live' }, '还有 ' + background.liveHidden + ' 个进行中')
              : null,
            background.settled.length === 0
              ? null
              : h('div', { className: 'sw-panel-more', 'data-jobs-settled': '' }, '已结束'),
            background.settled.map(job => jobRow(job, now, 'settled')),
            background.settledHidden > 0
              ? h('div', { className: 'sw-panel-more', 'data-jobs-hidden': 'settled' }, '还有 ' + background.settledHidden + ' 个已结束')
              : null)
          : null)
    }

    /**
     * One background-job row: state dot, label, duration, and the producer's
     * progress or terminal reason underneath.
     *
     * A live row's duration grows with the shared clock; a settled row's is
     * fixed at its close, so it costs nothing to redraw.
     */
    function jobRow(job, now, group) {
      const elapsed = (job.status === 'running' || job.status === 'stopping'
        ? now
        : job.finishedAt ?? job.startedAt) - job.startedAt
      const detail = jobDetailOf(job)
      return h('div', {
        key: job.id,
        className: 'sw-panel-row',
        'data-job': job.id,
        'data-job-group': group,
        title: [job.label, job.kind, detail].filter(value => typeof value === 'string' && value !== '').join('\n'),
      },
        h('span', { className: 'sw-panel-dot', 'data-state': jobDotState(job), 'aria-hidden': 'true' }),
        h('span', { className: 'sw-panel-body' },
          h('span', { className: 'sw-panel-text' }, job.label),
          detail === undefined ? null : h('span', { className: 'sw-panel-detail' }, detail)),
        h('span', { className: 'sw-panel-span' }, compactDuration(elapsed)))
    }

    /**
     * Close a menu on an outside press or Escape, never on its own rows.
     *
     * A press inside the menu reaches this listener first. Closing there removes
     * the row before its own `click` fires, so the row swallows its press and the
     * action never runs — the shape that made menu rows look inert. The guard
     * therefore accepts the menu root itself, and rows are left alone here.
     *
     * @param open - whether the menu is showing.
     * @param rootRef - the element that counts as "inside".
     * @param close - called to dismiss the menu.
     */
    function useDismissOnOutside(open, rootRef, close) {
      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const root = rootRef.current
          const inside = root !== null && event.target instanceof Node && root.contains(event.target)
          if (inside) return
          close(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') close(false)
        }
        document.addEventListener('pointerdown', onPointerDown)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open, rootRef, close])
    }

    /**
     * One cell head: dot, title, remove button.
     *
     * The grip sits between the title and the actions: it is what a pane is
     * dragged by, and it only shows while the header is hovered.
     *
     * Subscribes to its own summary row only, with primitive selectors, so a
     * cell that is streaming never repaints its neighbours.
     */
    function CellHead(props) {
      const { sessionId, useSessions, useWorkspaces, useJobs, watchJobs, onRemove, onOpen, onSplit, onDragStart, onSessionAction } = props
      const [menuOpen, setMenuOpen] = React.useState(false)
      const moreRef = React.useRef(null)
      useDismissOnOutside(menuOpen, moreRef, setMenuOpen)
      const title = useSessions(state => {
        const row = state.byId[sessionId]
        return row === undefined ? sessionId : row.displayTitle
      })
      const running = useSessions(state => {
        const row = state.byId[sessionId]
        return row !== undefined && row.running === true
      })
      const pinned = useWorkspaces(state => Array.isArray(state.pinnedSessionIds) && state.pinnedSessionIds.includes(sessionId))
      return h('div', { className: 'sw-cell-head' },
        h('div', { className: 'sw-cell-line' },
          h('span', { className: 'sw-dot', 'data-running': String(running) }),
          h('span', { className: 'sw-cell-title', title }, title),
          /*
           * The grip: a pane is rearranged by dragging this, not the whole header,
           * so a click on the title still does nothing surprising.
           */
          h('button', {
            type: 'button',
            className: 'sw-grip',
            title: '拖动，移到别的格子旁边或与它互换',
            'aria-label': '拖动这个格子',
            onPointerDown: onDragStart,
          }, gripIcon()),
          /*
           * Two splits, like a terminal multiplexer: one pane can become a
           * column of its own or one more pane in this column, and each keeps
           * the source Session's Workspace.
           */
          h('button', {
            type: 'button',
            className: 'sw-split',
            title: '向右分裂：在右侧新开一列，工作区与本格相同',
            onClick: () => onSplit(sessionId, 'right'),
          }, splitIcon('right')),
          h('button', {
            type: 'button',
            className: 'sw-split',
            title: '向下分裂：在本列下方再开一格，工作区与本格相同',
            onClick: () => onSplit(sessionId, 'down'),
          }, splitIcon('down')),
          h('button', {
            type: 'button',
            className: 'sw-open',
            title: '在主面板打开',
            onClick: () => onOpen(sessionId),
          }, openIcon()),
          /*
           * The Session panel, on demand: what the Session is working in and
           * which subagents it is running. It sits immediately before ⋯ because
           * both open a popover — the two reading controls together, and the
           * leaving controls (`↗`, ✕) kept apart from them.
           */
          h(PanePanel, { sessionId, useSessions, useWorkspaces, useJobs, watchJobs }),
          /*
           * The pane's own menu: the shipped Session actions, without leaving the
           * wall. Only what the product actually exposes is offered — 「标为未读」
           * comes from a third-party plugin and 「应用内打开」 is this pane already,
           * so neither is listed here.
           */
          h('div', { className: 'sw-cell-more', ref: moreRef },
            h('button', {
              type: 'button',
              className: 'sw-more',
              title: '更多操作',
              'aria-label': '更多操作',
              'aria-haspopup': 'menu',
              'aria-expanded': String(menuOpen),
              onClick: () => setMenuOpen(open => !open),
            }, moreIcon()),
            menuOpen && h('div', { className: 'sw-menu', role: 'menu', 'data-menu-material': '' },
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row sw-cell-menu-row',
                'data-action': 'rename',
                onClick: () => { setMenuOpen(false); onSessionAction('rename', sessionId) },
              }, menuGlyph('rename'), h('span', { className: 'sw-menu-title' }, '重命名')),
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row sw-cell-menu-row',
                'data-action': 'pin',
                onClick: () => { setMenuOpen(false); onSessionAction(pinned ? 'unpin' : 'pin', sessionId) },
              }, menuGlyph('pin'), h('span', { className: 'sw-menu-title' }, pinned ? '取消置顶' : '置顶会话')),
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row sw-cell-menu-row',
                'data-action': 'fork',
                onClick: () => { setMenuOpen(false); onSessionAction('fork', sessionId) },
              }, menuGlyph('fork'), h('span', { className: 'sw-menu-title' }, '分叉会话')),
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row sw-cell-menu-row',
                'data-action': 'copy-id',
                onClick: () => { setMenuOpen(false); onSessionAction('copy-id', sessionId) },
              }, menuGlyph('copy'), h('span', { className: 'sw-menu-title' }, '复制 Session ID')),
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row sw-cell-menu-row',
                'data-action': 'archive',
                onClick: () => { setMenuOpen(false); onSessionAction('archive', sessionId) },
              }, menuGlyph('archive'), h('span', { className: 'sw-menu-title' }, '归档会话')))),
          h('button', {
            type: 'button',
            className: 'sw-x',
            title: '移除',
            onClick: () => onRemove(sessionId),
          }, closeIcon())))
      /*
       * A cell shows only the conversation and two buttons.
       *
       * No View tab row: the shipped row drives the Session's own `selectView`,
       * which needs the Session instated in the main panel, so a row drawn here
       * could only switch a local store nothing reads — it read as "clicking
       * 轨迹 / 上下文 does nothing".
       *
       * No rail toggle either: a link opens the Session for real, so the cell
       * owns no surface of its own to expand.
       */
    }

    /**
     * One live cell: a retained Session rendered under its own provider.
     *
     * Memoised on stable props so toolbar state (picker open, column count)
     * never re-renders a running conversation subtree.
     */
    const Cell = React.memo(function Cell(props) {
      const { id, reference, SessionProvider, renderSlot, useSessions, useWorkspaces, useJobs, watchJobs, onRemove, onOpen, onSplit, onDragStart, onSessionAction, dragging, dimmed, pointed } = props
      // Which cell a Session-less open belongs to: recorded on entry, read by
      // the Sidebar guard when an external link asks for the browser.
      const touch = () => {
        lastTouchedSession.current = id
        pressedInsideWall.current = true
      }
      /*
       * A real press anywhere in the pane marks it read.
       *
       * This listens with a native capture handler on the pane's own element rather
       * than through React's synthetic events. Two reasons, both learned by getting
       * it wrong:
       *
       * - React's `onPointerDownCapture` only saw a press on the header. A press on
       *   the conversation body — where anyone actually clicks — never reached it,
       *   so the dot looked stuck.
       * - Focus must NOT count. Attaching the same handler to `onFocusCapture` made
       *   every mounted pane claim its Session as being looked at, and Sessions that
       *   finished on screen stopped producing an unread dot at all.
       *
       * Capture phase on the pane root sees every press inside it — header, body,
       * composer, links — and nothing outside it.
       */
      return h('div', {
        className: pointed === true ? 'sw-cell sw-point' : 'sw-cell',
        'data-session': id,
        'data-dragging': String(dimmed === true),
        onPointerDownCapture: touch,
        onFocusCapture: touch,
      },
        h(CellHead, {
          sessionId: id,
          useSessions,
          useWorkspaces,
          useJobs,
          watchJobs,
          onRemove,
          onOpen,
          onSplit,
          onSessionAction,
          // `onDragStart` is a factory: it returns the handler for this pane.
          onDragStart: onDragStart === undefined ? undefined : onDragStart(id),
        }),
        h('div', { className: 'sw-cell-main' },
          h(CellBoundary, { key: 'transcript' },
            h(SessionProvider, { session: reference }, renderSlot(CELL_SLOT, EMPTY_SLOT_PROPS)))))
    })

    /** Case-insensitive substring match over the title and the directory. */
    function matches(row, query) {
      if (query === '') return true
      const needle = query.toLowerCase()
      return row.displayTitle.toLowerCase().includes(needle)
        || (row.cwd !== undefined && row.cwd.toLowerCase().includes(needle))
    }

    /**
     * The add-Session dialog: search, pick, or start a new Session.
     *
     * Subscribes to the list only while it is open, and hides rows the product
     * itself hides — archived Sessions and subagent transcripts are not
     * wall material. Rows are capped so a long history cannot blow up a frame.
     */
    function SessionPicker(props) {
      const { useSessions, useWorkspaces, chosen, onPick, onClose } = props
      const [query, setQuery] = React.useState('')
      const [active, setActive] = React.useState(0)
      const archived = useWorkspaces(state => state.archivedSessionIds)
      // Two snapshot-only selectors (stable identities) plus a memo: the row
      // projection then runs when membership changes, not on every render.
      const ids = useSessions(state => state.ids)
      const byId = useSessions(state => state.byId)
      const archivedSet = React.useMemo(() => new Set(archived), [archived])
      const visible = React.useMemo(() => {
        const needle = query.trim()
        const picked = []
        for (const id of ids) {
          const row = byId[id]
          if (row === undefined || row.origin === 'subagent') continue
          if (archivedSet.has(id)) continue
          if (!matches(row, needle)) continue
          picked.push(row)
          if (picked.length >= PICKER_LIMIT) break
        }
        return picked
      }, [ids, byId, archivedSet, query])

      const pick = (id) => {
        if (chosen.includes(id)) return
        onPick(id)
      }
      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
          return
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          const delta = event.key === 'ArrowDown' ? 1 : -1
          setActive(index => {
            if (visible.length === 0) return 0
            const next = index + delta
            if (next < 0) return visible.length - 1
            if (next >= visible.length) return 0
            return next
          })
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          const row = visible[Math.min(active, visible.length - 1)]
          if (row !== undefined) pick(row.id)
        }
      }

      return h('div', {
        className: 'sw-backdrop',
        onClick: event => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: 'sw-modal', role: 'dialog', 'aria-label': '添加会话' },
          h('div', { className: 'sw-modal-head' },
            h('input', {
              className: 'sw-search',
              type: 'search',
              placeholder: '搜索会话名称或目录',
              autoFocus: true,
              value: query,
              onInput: event => { setQuery(event.currentTarget.value); setActive(0) },
              onKeyDown,
            }),
            h('span', { className: 'sw-pick-id' }, `${chosen.length} / ${MAX_CELLS}`)),
          h('div', { className: 'sw-list' },
            visible.length === 0
              ? h('div', { className: 'sw-hint' }, query.trim() === '' ? '没有可添加的会话。' : '没有匹配的会话。')
              : visible.map((row, index) => {
                const added = chosen.includes(row.id)
                return h('div', {
                  key: row.id,
                  className: 'sw-pick-row',
                  'data-added': String(added),
                  'data-active': String(index === active),
                  onMouseEnter: () => setActive(index),
                  onClick: () => pick(row.id),
                  title: row.cwd === undefined ? row.id : `${row.displayTitle}\n${row.cwd}`,
                },
                  h('span', { className: 'sw-dot', 'data-running': String(row.running === true) }),
                  h('span', { className: 'sw-pick-title' }, row.displayTitle),
                  row.blank && h('span', { className: 'sw-pick-id' }, '空会话'),
                  h('span', { className: 'sw-pick-id' }, added ? '已添加' : ''))
              })),
          h('div', { className: 'sw-modal-foot' },
            h('span', { className: 'sw-hint' }, '点一行即可加入；可继续点选多个'),
            h('span', { className: 'sw-spacer' }),
            h('button', { type: 'button', className: 'sw-btn', onClick: onClose }, '关闭'))))
    }

    /** The wall panel: toolbar, Session picker, and one live cell per selected Session. */
    function WallPanel(props) {
      const { sessions, renderSlot, SessionProvider, useSessions, useWorkspaces, useJobs, watchJobs, openWorkspace, connectWorkspace, openSession, runSessionAction } = props
      const [state, setState] = React.useState(readState)
      const [pickerOpen, setPickerOpen] = React.useState(false)
      const [menuOpen, setMenuOpen] = React.useState(false)
      /** A creation is in flight: the toolbar says so and the button stops accepting. */
      const [busy, setBusy] = React.useState(false)
      /** The pane being renamed: `{ id, title }`, or null when the dialog is shut. */
      const [renameTarget, setRenameTarget] = React.useState(null)
      /** Read by the click handler, which must not wait a render to de-duplicate. */
      const busyRef = React.useRef(false)
      const entriesRef = React.useRef(new Map())
      const [, forceRender] = React.useReducer(count => count + 1, 0)
      const ids = flattenColumns(state.columns)
      const idsKey = ids.join('|')
      // Workspace membership decides where a new blank goes.
      const workspaces = useWorkspaces(snapshot => snapshot.items)
      // The grid element is only a scroll/anchor container now; the layout is
      // manual, so nothing measures the width any more.
      const gridRef = React.useRef(null)
      /**
       * Bring one pane into view and mark it briefly.
       *
       * Used when an action resolves to a Session that is already on the wall:
       * the wall answers by pointing at it, because an action with no visible
       * outcome is indistinguishable from a broken button. Scrolling matters —
       * a pane can be off-screen once there are several columns.
       *
       * The mark travels through state rather than a class added to the node:
       * the notice renders on the same tick, React re-renders the panes, and a
       * hand-added class is not in its className string, so it is wiped before
       * anyone sees it.
       */
      const [pointedPane, setPointedPane] = React.useState(undefined)
      const pointAtPane = React.useCallback((sessionId) => {
        const grid = gridRef.current
        const cell = grid === null ? null : grid.querySelector(`.sw-cell[data-session="${sessionId}"]`)
        if (cell !== null && typeof cell.scrollIntoView === 'function') {
          cell.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }
        setPointedPane(sessionId)
      }, [])
      React.useEffect(() => {
        if (pointedPane === undefined) return undefined
        const timer = setTimeout(() => setPointedPane(undefined), POINT_DURATION_MS)
        return () => clearTimeout(timer)
      }, [pointedPane])
      const addRef = React.useRef(null)
      /**
       * `startSession` is created below the menu wiring, but the menu's
       * pointerdown listener needs it. Declaring the ref here and filling it
       * later keeps the listener's identity stable without a declaration-order
       * trap.
       */
      const startSessionRef = React.useRef(null)
      /**
       * The blank Session that stands in for an empty wall.
       *
       * `ids` empty does not mean "show a sign": it means the person just
       * opened the wall, so it should look like a new conversation. This is the
       * Session created for that, and it is remembered here rather than written
       * into the layout — the moment anything real is added it stops standing in
       * and the layout takes over.
       */
      const [boot, setBoot] = React.useState({ id: undefined, busy: false })
      /**
       * An in-flight rearrangement: which pane is being dragged, which pane it is
       * over, and which edge of that pane.
       *
       * `rect` is the drop preview in client coordinates, computed from the same
       * `dropZoneRect` the drop uses, so the blue box is exactly where the pane
       * will land.
       */
      const [drag, setDrag] = React.useState(null)
      /**
       * The latest drag, for the release handler.
       *
       * The pointer listeners are installed once per gesture, so their closure
       * sees the `drag` value from that render; the id and zone keep changing
       * afterwards. Reading the ref at release is what makes the drop use the
       * zone the preview was showing.
       */
      const dragLatest = React.useRef(null)
      /**
       * The last zone a Session dragged in from outside was over.
       *
       * `dragover` fires many times per second and the drop can arrive before
       * React has committed the matching state, so the drop reads this instead of
       * `drag` — the same reason `dragLatest` exists for the internal gesture.
       */
      const externalLatest = React.useRef(null)
      const bootRef = React.useRef(boot)
      bootRef.current = boot
      /*
       * An empty wall opens a blank Session and puts it in the layout as the one
       * pane, so what the person sees is the product's own new-conversation
       * surface. From then on there is no special empty case: picking an existing
       * Session from 添加会话 replaces this blank the same way it would replace
       * any other pane, and the layout is ordinary.
       */
      React.useEffect(() => {
        if (ids.length > 0 || boot.id !== undefined || boot.busy) return
        const owner = (workspaces[0])?.workspaceId
        if (owner === undefined) return
        setBoot({ id: undefined, busy: true })
        void Promise.resolve()
          .then(() => connectWorkspace(owner))
          .then((sessionId) => {
            if (typeof sessionId !== 'string' || sessionId === '') {
              throw new Error('宿主没有返回会话 id')
            }
            setBoot({ id: sessionId, busy: false })
            setState(previous => (
              flattenColumns(previous.columns).length > 0
                ? previous
                : { columns: [[sessionId]] }
            ))
          })
          .catch((error) => {
            console.warn('[session-wall] cannot open a blank Session', error)
            setBoot({ id: undefined, busy: false })
          })
      }, [ids.length, boot.id, boot.busy, workspaces, connectWorkspace])

      /*
       * Record on every press whether it landed inside the wall or outside it.
       *
       * Captured on the document so a press anywhere is answered: a pane's own
       * handler only runs for presses inside it, which is exactly the case that
       * was already indistinguishable from a sidebar click. `.sw-root` covers the
       * toolbar as well as the panes, because a column or pane opened from the
       * toolbar is still the person working inside the wall.
       */
      React.useEffect(() => {
        const onDown = (event) => {
          const target = event.target
          pressedInsideWall.current = typeof target?.closest === 'function' &&
            target.closest('.sw-root') !== null
        }
        document.addEventListener('pointerdown', onDown, true)
        return () => document.removeEventListener('pointerdown', onDown, true)
      }, [])

      // Tell the Sidebar guard that the wall, not the shipped right column, is
      // the surface on screen. Counted, so a remount cannot clear it early.
      React.useEffect(() => {
        wallVisible.count += 1
        return () => { wallVisible.count -= 1 }
      }, [])

      React.useEffect(() => {
        const entries = entriesRef.current
        let changed = false
        for (const id of ids) {
          if (entries.has(id)) continue
          try {
            entries.set(id, sessions.retain(id, { source: RETAIN_SOURCE, facets: { conversation: true } }))
            changed = true
          } catch (error) {
            console.warn('[session-wall] cannot open session', id, error)
          }
        }
        for (const [id, reference] of [...entries]) {
          if (ids.includes(id)) continue
          try { reference.release() } catch (error) { /* already released */ }
          entries.delete(id)
          changed = true
        }
        if (changed) forceRender()
        // Only the id list decides which references exist.
      }, [idsKey, sessions])

      React.useEffect(() => () => {
        for (const reference of entriesRef.current.values()) {
          try { reference.release() } catch (error) { /* already released */ }
        }
        entriesRef.current.clear()
      }, [])

      React.useEffect(() => { writeState(state) }, [state])

      /*
       * While a pane is being dragged: follow the pointer, decide the drop zone,
       * and finish on release.
       *
       * The panes are measured from the DOM on each move rather than cached: the
       * grid does not change during a drag, but reading it live keeps this free
       * of a measurement lifecycle (and of the stale rects that come with one).
       *
       * Listened on `window` so the gesture survives the pointer leaving the grid
       * — otherwise dragging past the edge would strand the drag state.
       */
      React.useEffect(() => {
        // An outside drag draws the same preview but is driven by `dragover`, not
        // by pointer motion; it has no source pane and no place here.
        if (drag === null || drag.external === true) return undefined
        const source = drag.sessionId
        const rectOf = (element) => {
          const box = element.getBoundingClientRect()
          return { left: box.left, top: box.top, width: box.width, height: box.height }
        }
        const onMove = (event) => {
          const grid = gridRef.current
          if (grid === null) return
          // `elementFromPoint` answers "which pane is under the pointer", which is
          // exactly the question — no per-pane enter/leave bookkeeping.
          const under = document.elementFromPoint(event.clientX, event.clientY)
          const pane = under?.closest?.('.sw-cell') ?? null
          const targetId = pane?.getAttribute('data-session') ?? undefined
          if (pane === null || targetId === undefined || targetId === source) {
            dragLatest.current = { sessionId: source, targetId: undefined, zone: 'over' }
            setDrag(current => (current === null ? current : { ...current, targetId: undefined, rect: undefined }))
            return
          }
          const zone = dropZoneAt(rectOf(pane), { x: event.clientX, y: event.clientY })
          const area = dropZoneRect(rectOf(pane), zone)
          const gridBox = grid.getBoundingClientRect()
          /*
           * The ref is the truth the release reads; the state is only what the
           * preview draws. Keeping them as one value in two places is what lets
           * the effect stay mounted for the whole gesture while the target keeps
           * changing underneath it.
           */
          dragLatest.current = { sessionId: source, targetId, zone }
          setDrag(current => (current === null ? current : {
            ...current,
            targetId,
            zone,
            // The preview is drawn inside the grid, so the pane's client rect is
            // converted to the grid's own coordinate space.
            rect: {
              left: area.left - gridBox.left + grid.scrollLeft,
              top: area.top - gridBox.top + grid.scrollTop,
              width: area.width,
              height: area.height,
            },
          }))
        }
        const finish = (commit) => {
          const latest = dragLatest.current
          dragRef.current = null
          dragLatest.current = null
          setDrag(null)
          if (!commit || latest === null || latest.targetId === undefined) return
          movePane(source, latest.targetId, latest.zone)
        }
        const onUp = () => finish(true)
        const onCancel = () => finish(false)
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          onCancel()
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onCancel)
        window.addEventListener('keydown', onKeyDown)
        return () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onCancel)
          window.removeEventListener('keydown', onKeyDown)
        }
        // Keyed on "is a drag running", not on the drag's contents: the listeners
        // must not be torn down and rebuilt on every pointer move.
      }, [drag === null])


      useDismissOnOutside(menuOpen, addRef, setMenuOpen)

      const remove = React.useCallback((id) => {
        setState((previous) => {
          const columns = previous.columns
            .map(column => column.filter(candidate => candidate !== id))
            .filter(column => column.length > 0)
          return { columns }
        })
      }, [])
      /*
       * Archived Sessions leave the wall.
       *
       * Archiving is how the product puts a conversation away, and doing it from
       * the right rail left its pane standing on the wall — a Session the rest of
       * the product treats as gone, still on screen being talked to. The picker
       * already hid archived Sessions from its candidates; the panes need to
       * follow, or the wall and the sidebar disagree about what exists.
       */
      const archivedIds = useWorkspaces(state => state.archivedSessionIds)
      React.useEffect(() => {
        if (!Array.isArray(archivedIds) || archivedIds.length === 0) return
        const archivedSet = new Set(archivedIds)
        setState((previous) => {
          const kept = previous.columns
            .map(column => column.filter(id => !archivedSet.has(id)))
            .filter(column => column.length > 0)
          const before = flattenColumns(previous.columns).length
          const after = flattenColumns(kept).length
          return before === after ? previous : { columns: kept }
        })
      }, [archivedIds])
      /**
       * Add a picked Session as a column of its own, at the right edge.
       *
       * It used to land as one more cell at the bottom of the last column, which
       * on a wall that already had a stack looked like the wall refusing to make
       * room. A picked Session is a peer of the ones beside it, so it gets equal
       * width by default; stacking is what the split controls are for.
       */
      const add = React.useCallback((id) => {
        setState((previous) => {
          const flat = flattenColumns(previous.columns)
          if (flat.includes(id) || flat.length >= MAX_CELLS) return previous
          /*
           * The one-pane blank is a stand-in, not a choice: picking a Session
           * from the empty wall means "show me this one", so it takes that pane
           * rather than appearing beside it.
           */
          if (flat.length === 1 && flat[0] === bootRef.current.id) {
            return { columns: [[id]] }
          }
          if (previous.columns.length >= MAX_COLUMNS) {
            // Out of columns: grow the rightmost stack rather than drop it.
            const columns = previous.columns.map(column => [...column])
            columns[columns.length - 1].push(id)
            return { columns }
          }
          return { columns: [...previous.columns, [id]] }
        })
      }, [])
      /**
       * Insert a Session beside the one that was split.
       *
       * `direction` is `right` (a column of its own, immediately after) or
       * `down` (one more cell in the same column, immediately below).
       */
      const insertBeside = React.useCallback((targetId, sessionId, direction) => {
        setState((previous) => {
          const flat = flattenColumns(previous.columns)
          if (flat.includes(sessionId) || flat.length >= MAX_CELLS) return previous
          const columns = previous.columns.map(column => [...column])
          const columnIndex = columns.findIndex(column => column.includes(targetId))
          if (columnIndex === -1) {
            if (columns.length === 0) columns.push([sessionId])
            else columns[columns.length - 1].push(sessionId)
            return { ...previous, columns }
          }
          if (direction === 'right') {
            columns.splice(columnIndex + 1, 0, [sessionId])
            return { columns }
          } else {
            const row = columns[columnIndex].indexOf(targetId)
            columns[columnIndex].splice(row + 1, 0, sessionId)
          }
          return { ...previous, columns }
        })
      }, [])
      /**
       * Move a pane that is already on the wall to another place.
       *
       * This is a rearrangement, not a creation: the Session keeps its identity
       * and its transcript, only its slot changes. `zone` names an edge of
       * `targetId` (the pane takes that half) or `'over'` (the two trade places),
       * matching what the preview showed.
       *
       * Dropping a pane on itself, or on its own edge, does nothing — the layout
       * is rebuilt from a flat order, so a same-place move would still count as a
       * change and mark the document dirty.
       */
      /**
       * Put `to` where `from` is, keeping every other pane in place.
       *
       * This is how a Workspace change lands: the product created a Session in the
       * picked Workspace, and the pane the person was working in adopts it, so the
       * grid does not grow a column for what was a switch, not an addition.
       */
      const replacePane = React.useCallback((from, to) => {
        if (from === to) return
        setState((previous) => {
          const flat = flattenColumns(previous.columns)
          if (!flat.includes(from)) return previous
          // Already on the wall: adopt nothing, or the same Session would appear twice.
          if (flat.includes(to)) return previous
          const columns = previous.columns.map(column => column.map(id => (id === from ? to : id)))
          return { columns }
        })
      }, [])
      const movePane = React.useCallback((sessionId, targetId, zone) => {
        if (sessionId === targetId) return
        setState((previous) => {
          const flat = flattenColumns(previous.columns)
          if (!flat.includes(sessionId) || !flat.includes(targetId)) return previous

          if (zone === 'over') {
            // Trade places: walk the grid and swap the two ids in situ.
            const columns = previous.columns.map(column => column.map(id => {
              if (id === sessionId) return targetId
              if (id === targetId) return sessionId
              return id
            }))
            return { columns }
          }

          // Remove the pane first, so inserting cannot count it twice.
          const stripped = previous.columns
            .map(column => column.filter(id => id !== sessionId))
            .filter(column => column.length > 0)
          const targetColumn = stripped.findIndex(column => column.includes(targetId))
          if (targetColumn === -1) return previous
          const columns = stripped.map(column => [...column])
          if (zone === 'left' || zone === 'right') {
            /*
             * A side drop asks for its own column. If the pane was the only
             * member of its column, that column is now empty and gone, so the
             * request is just "put me before/after this column".
             */
            const insertAt = zone === 'left' ? targetColumn : targetColumn + 1
            columns.splice(insertAt, 0, [sessionId])
            return { columns }
          }
          // Above/below: join the target's column, immediately before or after it.
          const row = columns[targetColumn].indexOf(targetId)
          columns[targetColumn].splice(zone === 'top' ? row : row + 1, 0, sessionId)
          return { columns }
        })
      }, [])
      /**
       * Place a Session dragged in from outside the wall.
       *
       * One function covers both cases, because the layout edit is the same: a
       * Session already on the wall is lifted out and re-inserted, and one from
       * outside is inserted where nothing has to be removed. `zone` keeps the
       * meaning it has for an internal drag — a side asks for its own column or
       * row — except `over`: an internal `over` trades places, while an outside
       * Session takes that pane's slot (the displaced one is not lost, it just
       * goes back to the sidebar).
       */
      const dropSession = React.useCallback((sessionId, targetId, zone) => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        setState((previous) => {
          const flat = flattenColumns(previous.columns)
          const onWall = flat.includes(sessionId)
          if (!onWall && flat.length >= MAX_CELLS) return previous
          if (onWall && sessionId === targetId) return previous

          /*
           * The one-pane blank is a stand-in, not a choice: dropping onto it means
           * "show me this one", exactly as picking from 添加会话 does.
           */
          if (!onWall && flat.length === 1 && flat[0] === bootRef.current.id) {
            return { columns: [[sessionId]] }
          }

          // Nothing under the pointer: grow the rightmost column.
          if (targetId === undefined) {
            if (onWall) return previous
            const grown = previous.columns.map(column => [...column])
            if (grown.length === 0) return { columns: [[sessionId]] }
            grown[grown.length - 1].push(sessionId)
            return { columns: grown }
          }

          // Lift the Session out first, so inserting cannot count it twice.
          const columns = onWall
            ? previous.columns
              .map(column => column.filter(id => id !== sessionId))
              .filter(column => column.length > 0)
            : previous.columns.map(column => [...column])
          const columnIndex = columns.findIndex(column => column.includes(targetId))
          if (columnIndex === -1) return previous

          if (zone === 'over') {
            if (!onWall) {
              columns[columnIndex] = columns[columnIndex]
                .map(id => (id === targetId ? sessionId : id))
              return { columns }
            }
            // Both are on the wall: trade places, as an internal drag does.
            const swapped = columns.map(column => column.map(id => {
              if (id === sessionId) return targetId
              if (id === targetId) return sessionId
              return id
            }))
            return { columns: swapped }
          }

          if (zone === 'left' || zone === 'right') {
            if (columns.length >= MAX_COLUMNS) {
              // Out of columns: keep the Session rather than refuse the drop.
              columns[columnIndex].push(sessionId)
              return { columns }
            }
            columns.splice(zone === 'left' ? columnIndex : columnIndex + 1, 0, [sessionId])
            return { columns }
          }

          const rowIndex = columns[columnIndex].indexOf(targetId)
          columns[columnIndex].splice(zone === 'top' ? rowIndex : rowIndex + 1, 0, sessionId)
          return { columns }
        })
      }, [])

      /**
       * Accept Sessions dragged in from the product's own sidebar.
       *
       * The shipped session rows already publish the Session id when a drag
       * starts (`ui-workspace/lib/client.js`: `setData("text/plain", node.id)`),
       * so the wall only has to be a drop target — the sidebar stays untouched.
       * The zone geometry and the blue preview are the internal drag's own, which
       * is what makes a sidebar drop land exactly where the box was drawn.
       */
      React.useEffect(() => {
        const paneAt = (x, y) => {
          const under = document.elementFromPoint(x, y)
          return under?.closest?.('.sw-cell') ?? null
        }
        /*
         * Only a drag that carries a Session is ours. The wall's own rearrangement
         * runs on pointer events and never reaches here, so there is no need to
         * tell the two apart beyond this.
         */
        const carriesSession = (event) => {
          const types = event.dataTransfer?.types
          return types !== undefined && Array.from(types).includes('text/plain')
        }
        const onDragOver = (event) => {
          if (!carriesSession(event)) return
          const grid = gridRef.current
          const box = grid?.getBoundingClientRect()
          const inside = grid !== null && box !== undefined &&
            event.clientX >= box.left && event.clientX <= box.right &&
            event.clientY >= box.top && event.clientY <= box.bottom
          /*
           * Leaving the wall drops the pending zone. Without this the last zone
           * seen inside survives, and releasing anywhere else — the sidebar, the
           * composer — would still insert into the wall using that stale target.
           * Nothing is claimed here either: the pointer is over someone else's
           * drop target now, and calling preventDefault would take it from them.
           */
          if (!inside) {
            if (externalLatest.current !== null) {
              externalLatest.current = null
              setDrag(current => (current?.external === true ? null : current))
            }
            return
          }
          // Without this the browser refuses the drop entirely.
          event.preventDefault()
          if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy'

          const pane = paneAt(event.clientX, event.clientY)
          const targetId = pane?.getAttribute('data-session') ?? undefined
          if (pane === null || targetId === undefined) {
            externalLatest.current = { targetId: undefined, zone: 'over' }
            setDrag(current => (current === null ? current : { ...current, targetId: undefined, rect: undefined }))
            return
          }
          const paneBox = pane.getBoundingClientRect()
          const rect = { left: paneBox.left, top: paneBox.top, width: paneBox.width, height: paneBox.height }
          const zone = dropZoneAt(rect, { x: event.clientX, y: event.clientY })
          const area = dropZoneRect(rect, zone)
          externalLatest.current = { targetId, zone }
          setDrag({
            external: true,
            targetId,
            zone,
            rect: {
              left: area.left - box.left + grid.scrollLeft,
              top: area.top - box.top + grid.scrollTop,
              width: area.width,
              height: area.height,
            },
          })
        }
        const finish = (event, commit) => {
          const latest = externalLatest.current
          externalLatest.current = null
          setDrag(current => (current?.external === true ? null : current))
          if (!commit || latest === null) return
          /*
           * A second look at the pointer, because `dragover` is throttled: the drop
           * can arrive on the same tick as a move that left the wall, before the
           * clearing above has run. Releasing outside must not rearrange anything.
           */
          const grid = gridRef.current
          const box = grid?.getBoundingClientRect()
          const inside = grid !== null && box !== undefined &&
            event.clientX >= box.left && event.clientX <= box.right &&
            event.clientY >= box.top && event.clientY <= box.bottom
          if (!inside) return
          const sessionId = event.dataTransfer?.getData('text/plain')
          if (typeof sessionId !== 'string' || sessionId === '') return
          dropSession(sessionId, latest.targetId, latest.zone)
        }
        /*
         * The drag can end anywhere, so the listeners live on the document: a drop
         * outside the wall must clear the preview just as one inside commits it.
         */
        const onDrop = (event) => finish(event, true)
        const onDragEnd = (event) => finish(event, false)
        document.addEventListener('dragover', onDragOver)
        document.addEventListener('drop', onDrop)
        document.addEventListener('dragend', onDragEnd)
        return () => {
          document.removeEventListener('dragover', onDragOver)
          document.removeEventListener('drop', onDrop)
          document.removeEventListener('dragend', onDragEnd)
        }
      }, [dropSession])
      /*
       * Adopt the Session a Workspace switch created.
       *
       * The restore in `apply` keeps the wall in front; this is the other half —
       * the pane that asked for the Workspace takes the new Session, so the switch
       * is visible instead of looking ignored.
       */
      React.useEffect(() => {
        const adopt = () => {
          const request = wallReplace.take()
          if (request === undefined) return
          replacePane(request.from, request.to)
        }
        adopt()
        return wallReplace.subscribe(adopt)
      }, [replacePane])
      /**
       * Open a column of its own at the right edge, holding a new Session.
       *
       * This is the wall's primary "make room" action: it never depends on a
       * cell existing first, so an empty wall can grow from zero.
       */
      const appendColumn = React.useCallback((sessionId) => {
        setState((previous) => {
          const flat = flattenColumns(previous.columns)
          if (flat.includes(sessionId) || flat.length >= MAX_CELLS) return previous
          if (previous.columns.length >= MAX_COLUMNS) {
            // Out of columns: grow the rightmost stack instead of dropping the
            // request, so the button always does something.
            const columns = previous.columns.map(column => [...column])
            columns[columns.length - 1].push(sessionId)
            return { columns }
          }
          return { columns: [...previous.columns, [sessionId]] }
        })
      }, [])

      /**
       * Start a Session that does not exist yet: the Workspace flow names a
       * reusable blank member (or creates one) without moving the main
       * selection, so the wall stays the surface the user is looking at.
       *
       * `beside` places the new cell next to an existing one, which is how a
       * split works: the same Workspace as the pane it was split from, so the
       * two panes talk about the same project.
       */
      const startSession = React.useCallback((beside) => {
        if (busyRef.current) return
        /*
         * Every outcome has to be visible, because "nothing happened" is the
         * report that comes back when a click neither fails nor finishes:
         *   - no Workspace  -> the reason, at once
         *   - a refusal     -> the Host's own message
         *   - no answer     -> a timeout, so a hung call cannot look like a
         *                      dead button forever
         */
        const flat = flattenColumns(state.columns)
        const anchor = beside?.targetId ?? flat[0]
        const owner = workspaces.find(item => item.sessionIds.includes(anchor))
        const target = (owner ?? workspaces[0])?.workspaceId
        if (target === undefined) {
          console.warn('[session-wall] no workspace to start a session in')
          wallNotice.show('没有可用的工作区', 'error')
          return
        }
        wallNotice.hide()
        busyRef.current = true
        setBusy(true)
        let settled = false
        const finish = () => {
          settled = true
          busyRef.current = false
          setBusy(false)
        }
        const timer = setTimeout(() => {
          if (settled) return
          finish()
          console.warn('[session-wall] new session timed out')
          wallNotice.show('新建会话超时，请重试', 'error')
        }, START_TIMEOUT_MS)
        // `connectWorkspace` may throw synchronously when the Host refuses a
        // creation, so funnel both outcomes through one promise.
        void Promise.resolve()
          .then(() => connectWorkspace(target))
          .then((sessionId) => {
            if (typeof sessionId !== 'string' || sessionId === '') {
              throw new Error('宿主没有返回会话 id')
            }
            /*
             * The Host hands back an existing blank when one is available —
             * `createInWorkspace` looks for a reusable blank in the Workspace
             * before creating anything (`ui-workspace/lib/client.js:1421`). That
             * is right for "open a new conversation", but on the wall the same
             * Session is already in a pane, so the insert would be dropped as a
             * duplicate and the click would read as "cannot create a second
             * one". A wall pane needs its own Session, so say so.
             */
            if (flattenColumns(state.columns).includes(sessionId)) {
              throw new DuplicateSessionError(sessionId)
            }
            // No anchor means "new column": the toolbar action always adds room.
            if (beside === undefined) appendColumn(sessionId)
            else insertBeside(beside.targetId, sessionId, beside.direction)
            setPickerOpen(false)
          })
          .catch((error) => {
            console.warn('[session-wall] new session failed', error)
            if (error instanceof DuplicateSessionError) {
              /*
               * The Host reused a blank Session — and that Session is the pane
               * already on the wall. Nothing was created, so saying "already have
               * one" and stopping reads as a dead button: the click has to end
               * somewhere the person can see.
               */
              pointAtPane(error.sessionId)
              wallNotice.show('空白会话已经在墙上，已替你指出来')
              return
            }
            const reason = typeof error?.message === 'string' ? error.message : String(error)
            // Keep it short: the full text is in the console for whoever debugs.
            wallNotice.show('新建会话失败：' + reason.split('\n')[0].slice(0, 60), 'error', 0)
          })
          .finally(() => {
            clearTimeout(timer)
            if (settled) return
            finish()
          })
        // The flat list is read for the owner Workspace only.
      }, [connectWorkspace, appendColumn, insertBeside, state.columns, workspaces])

      /*
       * `splitCell` must keep one identity for every render: a fresh closure per
       * render would defeat the memo on `Cell`, so switching the column count
       * would repaint every running conversation instead of moving them.
       */
      startSessionRef.current = startSession
      const splitCell = React.useCallback((id, direction) => {
        startSessionRef.current({ targetId: id, direction })
      }, [])

      /**
       * Start dragging a pane.
       *
       * Pointer events rather than HTML5 drag-and-drop: the native API reports no
       * position during `dragover` for a custom preview, needs a `dataTransfer`
       * payload, and shows its own ghost. A pointer move gives exact coordinates,
       * which is what the edge/middle decision needs.
       *
       * The drag is tracked on `window` so it keeps working when the pointer
       * leaves the grid or the pane it started on.
       */
      const dragRef = React.useRef(null)
      const beginDrag = React.useCallback((sessionId) => (event) => {
        if (event.button !== undefined && event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        dragRef.current = { sessionId }
        setDrag({ sessionId, targetId: undefined, zone: 'over', rect: undefined })
      }, [])

      /**
       * Open a pane's Session on its own, the way a handover does.
       *
       * The `↗` button is a deliberate departure from the wall, so it has to
       * announce itself exactly like a link click: without the mark the guard
       * treated it as an accidental navigation and put the wall straight back,
       * which made the button look dead. The mark also lights the way-back button
       * in the Session's header, which is what the person expects after ↗.
       */
      const openCell = React.useCallback((sessionId) => {
        wallReturn.set(sessionId)
        openSession(sessionId)
      }, [openSession])

      /**
       * Run one of the shipped Session actions from a pane's menu.
       *
       * The current title is read at click time rather than captured, so a rename
       * starts from what the Session is called now.
       */
      const sessionAction = React.useCallback((action, sessionId) => {
        if (typeof runSessionAction !== 'function') return
        /*
         * Read the title from the Session list at click time: `entriesRef` holds
         * retained references, not the summary rows the title lives on.
         */
        const list = typeof sessions?.list?.getSnapshot === 'function' ? sessions.list.getSnapshot() : undefined
        const title = list?.byId?.[sessionId]?.displayTitle
        /*
         * Renaming needs somewhere to type, so the dialog is raised here and the
         * commit goes through the same runner once the person confirms.
         */
        if (action === 'rename') {
          setRenameTarget({ id: sessionId, title })
          return
        }
        runSessionAction(action, sessionId, title)
      }, [runSessionAction, sessions])

      const cellFor = (id) => {
        const reference = entriesRef.current.get(id)
        if (reference === undefined) return null
        return h(Cell, {
          key: id,
          id,
          reference,
          SessionProvider,
          renderSlot,
          useSessions,
          useWorkspaces,
          useJobs,
          watchJobs,
          onRemove: remove,
          onOpen: openCell,
          onSessionAction: sessionAction,
          onSplit: splitCell,
          onDragStart: beginDrag,
          dimmed: drag !== null && drag.sessionId === id,
          pointed: pointedPane === id,
        })
      }
      const columns = state.columns.map((column, index) => h('div', {
        /*
         * Position, not content: keying a column by its first cell would make
         * every re-flow tear the whole subtree down, remounting the Sessions
         * inside it. With a positional key the column element survives and only
         * the cells that actually moved are re-mounted.
         */
        key: 'col-' + index,
        className: 'sw-col',
      }, column.map(cellFor)))

      return h('div', { className: 'sw-root' },
        h('div', { className: 'sw-toolbar' },
          h('span', { className: 'sw-title' }, '会话墙'),
          /*
           * One entry, both intents.
           *
           * Making room is the common case, so "新建列" is the first row and
           * needs no second thought; picking an existing Session stays the
           * deliberate path. They share one button because they are one intent
           * — "put another Session on the wall" — split only by where it comes
           * from.
           */
          h('div', { className: 'sw-add', ref: addRef },
            h('button', {
              type: 'button',
              className: 'sw-btn',
              'data-active': String(menuOpen),
              disabled: busy,
              'aria-haspopup': 'menu',
              'aria-expanded': String(menuOpen),
              onClick: () => setMenuOpen(open => !open),
            }, busy ? '新建中…' : '＋ 添加会话'),
            menuOpen && h('div', { className: 'sw-menu', role: 'menu', 'data-menu-material': '' },
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row',
                'data-action': 'new',
                onClick: () => { setMenuOpen(false); startSession() },
              },
                h('span', { className: 'sw-menu-title' }, '新建会话'),
                h('span', { className: 'sw-menu-hint' }, '在当前工作区建空白会话，单独占一列')),
              h('button', {
                type: 'button',
                role: 'menuitem',
                className: 'sw-menu-row',
                'data-action': 'pick',
                onClick: () => { setMenuOpen(false); setPickerOpen(true) },
              },
                h('span', { className: 'sw-menu-title' }, '选择已有会话'),
                h('span', { className: 'sw-menu-hint' }, '按名称或目录搜索，加到最后一列')))),
          h('span', { className: 'sw-spacer' }),
          h('span', { className: 'sw-count' },
            `${state.columns.length} 列 · ${ids.length} / ${MAX_CELLS}`),
          h('span', { className: 'sw-build', title: '插件构建号；刷新后请确认它变了' }, BUILD)),
        pickerOpen && h(SessionPicker, {
          useSessions,
          useWorkspaces,
          chosen: ids,
          onPick: add,
          onClose: () => setPickerOpen(false),
        }),
        renameTarget !== null && h(RenameDialog, {
          initial: renameTarget.title,
          onClose: () => setRenameTarget(null),
          onCommit: (title) => {
            const target = renameTarget
            setRenameTarget(null)
            runSessionAction('rename', target.id, title)
          },
        }),
        h('div', {
          className: 'sw-grid',
          ref: gridRef,
        },
        ids.length === 0
          /*
           * Momentary: the effect above opens a blank Session and fills the
           * layout. Only a Host that refuses shows anything for long, and that
           * message is the honest one.
           */
          ? h('div', { className: 'sw-empty' },
            h('span', { className: 'sw-empty-title' },
              boot.busy ? '正在打开…' : '暂时没有可用的会话'))
          : columns,
        /*
         * The drop preview: the exact room the pane would take. Drawn last so it
         * sits over the panes, and `pointer-events: none` so it never becomes the
         * element under the pointer (which would make the zone flicker).
         */
        drag !== null && drag.rect !== undefined
          ? h('div', {
            className: 'sw-drop',
            'data-zone': drag.zone,
            'aria-hidden': 'true',
            style: {
              left: drag.rect.left + 'px',
              top: drag.rect.top + 'px',
              width: drag.rect.width + 'px',
              height: drag.rect.height + 'px',
            },
          })
          : null))
    }

    /** Sidebar glyph: four panes, drawn in the inherited text colour. */
    function WallIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, 'aria-hidden': 'true',
      },
        h('rect', { x: 2, y: 2, width: 5, height: 5, rx: 1 }),
        h('rect', { x: 9, y: 2, width: 5, height: 5, rx: 1 }),
        h('rect', { x: 2, y: 9, width: 5, height: 5, rx: 1 }),
        h('rect', { x: 9, y: 9, width: 5, height: 5, rx: 1 }))
    }

    /**
     * Report which Session's header is mounted; renders nothing.
     *
     * This lives in the per-Session action list because that list receives the
     * `sessionId` the root-scoped leading slot cannot see.
     *
     * @param sessionId - the Session this header belongs to.
     */
    function HeaderSessionReporter(props) {
      const { sessionId } = props
      React.useEffect(() => headerSession.report(sessionId), [sessionId])
      return null
    }

    /**
     * The way back to the wall, at the left edge of the Session title.
     *
     * It used to sit in the header's action cluster on the right, where it read
     * as one more utility and was easy to miss after a jump. `header.leading`
     * puts it before the title, which is where a way out belongs.
     *
     * @param selectPanel - `ctx.layout.selectPanel`, injected by the caller.
     */
    function WallReturnAction(props) {
      const { selectPanel } = props
      const target = React.useSyncExternalStore(wallReturn.subscribe, wallReturn.get, wallReturn.get)
      const current = React.useSyncExternalStore(headerSession.subscribe, headerSession.get, headerSession.get)
      // Only where the handover landed: another Session keeps a clean header.
      if (target === undefined || current !== target || typeof selectPanel !== 'function') return null
      return h('button', {
        type: 'button',
        className: 'sw-return',
        title: '回到会话墙（并排视图还在，布局没变）',
        onClick: () => {
          try {
            selectPanel(PANEL_ID)
          } catch (error) {
            console.warn('[session-wall] cannot return to the wall', error)
          }
        },
      }, h(WallIcon, { size: 14 }), '会话墙')
    }

    /** Install the stylesheet once for the plugin's lifetime. */
    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      const created = document.getElementById(STYLE_ID) === null
      if (created) {
        const element = document.createElement('style')
        element.id = STYLE_ID
        element.textContent = STYLE
        document.head.append(element)
      }
      return () => {
        /*
         * The notice outlives the panel by design, so it must not outlive the
         * plugin. Without this the element sits on `body` forever: the panel is
         * gone, nothing can dismiss it, and a reload leaves the previous build's
         * copy on screen.
         */
        wallNotice.discard()
        if (!created) return
        document.getElementById(STYLE_ID)?.remove()
      }
    }

    /**
     * Register the panel, its sidebar row, and the cell occupant.
     * @param ctx - browser plugin context carrying slots, layout, and sessions.
     */
    function apply(ctx) {
      ctx.effect(installStyles, 'session-wall: styles')

      /*
       * Background jobs, reached the way `layout` is: through `ctx.get`, so a
       * host that never mounts the job controller still activates the wall and
       * the Session panel simply has no 后台任务 section.
       *
       * `useJobs` is the controller's own snapshot source bound into a selector
       * hook; `watchRows` opens the Session's roster stream and returns its
       * release. Both are handed to the pane as props because a component never
       * receives `ctx`.
       */
      const jobHooks = (() => {
        const jobs = typeof ctx.get === 'function' ? ctx.get('jobs') : ctx.jobs
        const source = jobs === undefined ? undefined : jobs.state
        if (source === undefined || typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') {
          return {}
        }
        /*
         * Both are class methods on the job model and read `this`, so they are
         * bound before use: an unbound `subscribe` would throw on the first
         * listener rather than subscribe.
         */
        const getSnapshot = source.getSnapshot.bind(source)
        const subscribe = source.subscribe.bind(source)
        const useJobs = (selector) => React.useSyncExternalStore(
          subscribe,
          () => selector(getSnapshot()),
        )
        const watchJobs = typeof jobs.watchRows === 'function' ? (sessionId) => jobs.watchRows(sessionId) : undefined
        return { useJobs, watchJobs }
      })()

      const openWorkspace = (workspaceId, adopt) => ctx.uiWorkspace.openWorkspace(workspaceId, adopt)
      /**
       * Ask the Host for a Session in this Workspace.
       *
       * `agentPreset` is passed through on purpose. Without it the Host reuses
       * any blank Session it finds in the Workspace
       * (`ui-workspace/lib/client.js:1421-1425`), which on the wall means the
       * second "新建会话" returns the pane that is already there. The preset the
       * product itself is running is the honest answer, and asking for it makes
       * the Host skip a blank that lists a different one.
       */
      const connectWorkspace = (workspaceId, agentPreset) =>
        ctx.uiWorkspace.connectWorkspace(workspaceId, agentPreset === undefined ? undefined : { agentPreset })
      const openSession = sessionId => ctx.uiWorkspace.openSession(sessionId)
      /**
       * The shipped Session actions, reachable from a pane's own menu.
       *
       * Only what `uiWorkspace` actually exposes is offered. Each one is async and
       * can refuse (a running Session cannot be archived without confirmation), so
       * a failure is reported on the wall's own notice rather than swallowed —
       * a menu item that silently does nothing is worse than no menu item.
       */
      const runSessionAction = (action, sessionId, currentTitle) => {
        const workspace = ctx.uiWorkspace
        if (action === 'copy-id') {
          /*
           * The id is what a person paste into a bug report or a Session filter.
           * Clipboard access can be denied, so the fallback selects nothing and
           * says the copy failed rather than claiming it worked.
           */
          const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
          if (clipboard !== undefined && typeof clipboard.writeText === 'function') {
            clipboard.writeText(sessionId).then(
              () => wallNotice.show('已复制 Session ID', 'info'),
              () => wallNotice.show('复制失败，请手动选择', 'error'),
            )
          } else {
            wallNotice.show('这个环境不支持剪贴板', 'error')
          }
          return undefined
        }
        if (action === 'rename') {
          /*
           * The dialog collects the name; this only commits it. `rename` answers
           * with `{ ok, error }` rather than throwing, so a refusal has to be read
           * off the result — treating the call as fire-and-forget would report a
           * rejected rename as success.
           */
          const next = typeof currentTitle === 'string' ? currentTitle.trim() : ''
          if (next === '') return undefined
          return Promise.resolve(ctx.sessions.using(sessionId, { source: 'sessionWall' }, reference => reference.binding.session.rename(next)))
            .then((result) => {
              if (result !== undefined && result !== null && result.ok === false) {
                const reason = result.error?.message ?? '未知原因'
                wallNotice.show('重命名失败：' + String(reason).split('\n')[0].slice(0, 60), 'error', 0)
              }
            })
            .catch((error) => {
              const reason = error instanceof Error ? error.message : String(error)
              wallNotice.show('重命名失败：' + reason.split('\n')[0].slice(0, 60), 'error', 0)
            })
        }
        const attempt = (() => {
          switch (action) {
            case 'pin': return workspace.pinSession(sessionId)
            case 'unpin': return workspace.unpinSession(sessionId)
            case 'fork': return workspace.forkSession(sessionId)
            case 'archive': return workspace.archiveSession(sessionId)
            default: return undefined
          }
        })()
        if (attempt === undefined) return undefined
        return Promise.resolve(attempt).catch((error) => {
          const reason = error instanceof Error ? error.message : String(error)
          wallNotice.show('操作失败：' + reason.split('\n')[0].slice(0, 60), 'error', 0)
        })
      }

      /*
       * Leave the wall and show one Session in the product's own main panel.
       *
       * A handover target must be the on-screen Session before the shipped
       * Sidebar can accept a write, and only the product's own Conversation
       * panel creates that state — so the wall has to yield the column.
       */
      const openSessionForReal = sessionId => {
        try {
          openSession(sessionId)
        } catch (error) {
          console.warn('[session-wall] could not show the session', error)
        }
      }

      /*
       * The shipped right Sidebar writes only for the Session it has on screen,
       * and a global panel (this wall) leaves it with none: `openResource` then
       * throws `sidebarRight: no session surface is mounted`. Transcript file
       * cards call it without a guard, so on the wall a click either raised the
       * product's dialog or wrote into a Sidebar nobody could see.
       *
       * A cell cannot host the shipped Sidebar: its store is adopted only for
       * the Session the page-wide column shows, so every write would be a no-op
       * there. Rather than redrawing the shipped surfaces (which is how the
       * earlier rail ended up looking right and behaving wrong), the click is
       * handed over: the wall opens that Session for real, and the same request
       * is replayed once the real Sidebar has a surface. The person lands on the
       * genuine panel, with the genuine interactions.
       */
      const sidebar = ctx.sidebarRight
      if (sidebar !== undefined) {
        /** A request waiting for the shipped Sidebar to have a surface. */
        const pending = { sessionId: undefined, name: undefined, args: undefined }
        /** The shipped writes, captured before this plugin wraps them. */
        const originals = new Map()

        /**
         * Replay a parked request once its Session is the on-screen one.
         *
         * `mounted` is the product's own signal, so this waits for the state the
         * real Sidebar requires instead of guessing at a timer. A request that
         * never finds its surface is dropped rather than retried forever.
         */
        const flush = () => {
          const mounted = sidebar.mounted?.getSnapshot?.()
          if (pending.name === undefined) return
          if (mounted !== pending.sessionId) return
          const name = pending.name
          const args = pending.args
          pending.name = undefined
          pending.args = undefined
          pending.sessionId = undefined
          /*
           * Call the original, never `sidebar[name]`: that property is the guard
           * installed below, so replaying through it would hand the request
           * straight back and loop. The original is the shipped write, which is
           * exactly what should run now that its Session is on screen.
           */
          const write = originals.get(name)
          if (typeof write !== 'function') return
          try {
            write.apply(sidebar, args)
          } catch (error) {
            console.warn('[session-wall] handover failed', error)
          }
        }

        /**
         * Park one request and show its Session in the main panel.
         *
         * The wall steps aside when a cell is opened, so the product's own
         * Conversation (and its Sidebar) takes the main column — that is where
         * the request can actually land.
         */
        const handOver = (sessionId, request) => {
          pending.sessionId = sessionId
          pending.name = request.name
          pending.args = request.args
          // Remember the trip so the Session's own header can offer the way back.
          wallReturn.set(sessionId)
          openSessionForReal(sessionId)
          flush()
          // `mounted` flips only after the panel commits; try again on the next
          // frame so a fast handover does not depend on a subscription.
          queueMicrotask(flush)
        }

        /**
         * Decide where one Sidebar write belongs.
         *
         * A file address carries its own Session; a browser tab does not, so the
         * cell the person last touched decides. Anything else belongs to another
         * viewer and is left to the product.
         */
        const handOverAddress = (name, args) => {
          const address = args[0]
          if (name === 'openTab') {
            const kind = address
            const url = args[1]?.params?.url
            if (kind !== BROWSER_TAB_KIND || typeof url !== 'string') return false
            const owner = lastTouchedSession.current
            if (owner === undefined) return false
            handOver(owner, { name, args })
            return true
          }
          if (typeof address !== 'string') return false
          /*
           * Any product address may be handed over, not just a file's.
           *
           * The change card ("已编辑 N 个文件") opens a turn review at
           * `dsh-resource://changes-review/session/<id>/<seq>/<turn>`
           * (`ui-deliverables/lib/client.js:2295`). Recognising only the `file`
           * type released that click untouched, so on the wall it did nothing —
           * while a body link, which is a file address, worked. The Session
           * segment is what both spellings share.
           */
          if (!address.startsWith(RESOURCE_PREFIX)) return false
          const owner = sessionOfAddress(address) ?? lastTouchedSession.current
          if (owner === undefined) return false
          handOver(owner, { name, args })
          return true
        }
        const patched = []
        for (const name of ['openResource', 'openTab', 'openContent']) {
          const original = sidebar[name]
          if (typeof original !== 'function') continue
          sidebar[name] = function guarded(...args) {
            /*
             * Route first, call the shipped write only if the wall is not the
             * surface on screen.
             *
             * The old shape waited for the write to throw, and that was wrong:
             * a Session inside a cell can leave the Sidebar with a mounted
             * target, so the write *succeeded* by opening a tab in the hidden
             * page-wide column — the person clicked a file card and saw nothing
             * happen. The wall is the surface being looked at, so it decides.
             */
            if (wallVisible.count > 0 && handOverAddress(name, args)) return undefined
            try {
              return original.apply(this, args)
            } catch (error) {
              if (wallVisible.count === 0) throw error
              /*
               * Reaching here means the wall is on screen and this call was not
               * one it could hand over (an unknown address, or no cell to
               * attribute it to). Keep the product's dialog out of the way, but
               * say so: swallowing it silently is what made an unsupported click
               * look like a dead button.
               */
              console.warn('[session-wall] ' + name + ' could not be handed over on the wall:', error.message)
              return undefined
            }
          }
          patched.push([name, original])
          originals.set(name, original)
        }
        ctx.effect(() => () => {
          for (const [name, original] of patched) sidebar[name] = original
        }, 'session-wall: sidebar guard lifetime')
        // The Surface becomes available only when the product mounts the
        // Conversation for the parked Session; `mounted` is that exact signal.
        ctx.effect(() => {
          const store = sidebar.mounted
          if (typeof store?.subscribe !== 'function') return undefined
          return store.subscribe(flush)
        }, 'session-wall: handover replay')
      }

      ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        children: { [CELL_SLOT]: { kind: 'single', scope: 'session' } },
      }, props => h(WallPanel, {
        ...props,
        sessions: ctx.sessions,
        /*
         * Background jobs, when the host mounts the job controller.
         *
         * `ctx.get` rather than a declared inject, exactly as `layout` is
         * reached: a host without that service must still activate the wall,
         * and the panel then simply has no 后台任务 section. Passing the pair
         * down as props keeps the pane head self-contained — it is a component,
         * and components never receive `ctx`.
         */
        useJobs: jobHooks.useJobs,
        watchJobs: jobHooks.watchJobs,
        openWorkspace,
        connectWorkspace,
        openSession,
        runSessionAction,
      }))), 'session-wall: main panel')
      ctx.effect(() => ctx.slots.inject(CELL_SLOT, () => ctx.slots.register({
        name: CELL_SLOT,
      }, props => h(CellBody, { ...props, openWorkspace }))), 'session-wall: cell occupant')
      ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        /*
         * Second, right after 插件.
         *
         * The sidebar sorts by `order` ascending (`ui-sidebar/lib/client.js:575`).
         * 插件 declares 0 and cannot be unpinned or reordered at all — the sidebar
         * hardcodes that id in three places (`:26`, `:471`, `:482`) — so anything
         * below it must declare a positive order. 自动化任务 uses 10, which leaves
         * 1–9 free; 5 is the middle of that gap, so a future entry with a small
         * positive order is unlikely to collide with this one by accident.
         */
        order: 5,
        label: () => '会话墙',
      }, WallIcon)), 'session-wall: sidebar row')
      /*
       * The return button rides in the product's own Session header.
       *
       * `ctx.layout` is reached through `ctx.get` rather than a declared inject
       * so a host without that service still activates the wall; the button
       * then simply does not render.
       */
      const selectPanel = (panelId) => {
        const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
        if (layout === undefined || typeof layout.selectPanel !== 'function') {
          throw new Error('layout service is unavailable')
        }
        layout.selectPanel(panelId)
      }
      /*
       * Keep the wall in front when the product reveals a Session elsewhere.
       *
       * Changing a blank Session's Workspace goes through `openWorkspace`, which
       * creates a Session and then calls `layout.selectPanel(null)`
       * (`ui-workspace/lib/client.js:1678`) so that Session is shown. With the wall
       * on screen that does not reveal a conversation, it throws the grid away —
       * the person was picking a folder, not leaving.
       *
       * This cannot patch `layout.selectPanel`: `ctx.get('layout')` hands back a
       * read-only Proxy over the service (`cordis-client-runner`, `guardedService`
       * defines only `get`, so an assignment is silently dropped), and the product
       * calls the real controller anyway. What it can do is watch the selection and
       * put it back.
       *
       * It has to put it back SYNCHRONOUSLY, from inside the subscription. The store
       * notifies every listener from `set`, before React renders, so writing the wall
       * back here leaves `activePanelId` unchanged by the time anything renders — and
       * an unchanged panel id means the `main` slot never swaps entries, so the wall
       * and every pane inside it keep their state. Deferring the restore by a task
       * made the wall leave and come back, which reloaded all the panes; that is the
       * flash this replaces.
       *
       * A change away from the wall while the wall is mounted is exactly that
       * reveal. The `↗` button also leaves through this path, and is meant to — it
       * asks for the conversation on purpose — so the restore only fires for the
       * wall's own handover state, never for a deliberate open, and only for a
       * navigation that began with a click inside a pane.
       */
      ctx.effect(() => {
        const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
        const store = layout === undefined ? undefined : layout.panelInfo
        const workspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
        if (store === undefined || typeof store.subscribe !== 'function') {
          /*
           * Nothing to watch. Said out loud, because a silent skip is what made
           * earlier attempts look applied while doing nothing at all.
           */
          console.warn('[session-wall] cannot watch the panel selection',
            { layout: layout !== undefined, panelInfo: store !== undefined })
          return undefined
        }
        const activeOf = () => {
          const snapshot = typeof store.getSnapshot === 'function' ? store.getSnapshot() : undefined
          return snapshot === undefined ? undefined : snapshot.activePanelId
        }
        let disposed = false
        const restoreIfLeft = () => {
          if (disposed || wallVisible.count === 0) return
          const active = activeOf()
          if (active === PANEL_ID) return
          /*
           * A deliberate open leaves, and everything it causes leaves too.
           *
           * Consuming the mark once was not enough: showing a handed-over
           * Session runs two navigations — the reveal, then the one that settles
           * which panel is showing. The first was allowed and the second was
           * dragged back, which is why the sidebar opened on the right file while
           * the person stayed on the wall. So the mark opens a short window
           * instead of a single pass: long enough for the pair, short enough that
           * a Workspace switch a moment later is restored again.
           */
          if (wallReturn.claimHandover()) return
          /*
           * Only a navigation that grew out of a press inside the wall is kept
           * inside. A press in the sidebar asks for that conversation on purpose,
           * and pulling the person back would make the sidebar feel broken.
           *
           * This used to be a three-second window over the last pane press, which
           * is the wrong fact: picking a pane and then clicking a Session in the
           * sidebar takes well under three seconds, so the second press counted as
           * "inside" and a pane was swapped for a Session that was only meant to
           * open. The press location answers the question directly — and a
           * Workspace switch is unaffected, because its picker lives inside the
           * pane and the press is on the wall either way.
           */
          if (!pressedInsideWall.current) return
          /*
           * Take the Session the reveal handed to the main panel into the pane the
           * person was working in. That Session is the new one created in the
           * Workspace they picked; without this the wall stays but the pane keeps
           * pointing at the old Workspace, so the switch looks ignored.
           */
          const touched = lastTouchedSession.current
          const selection = workspace === undefined ? undefined : workspace.selection
          const revealed = selection === undefined || typeof selection.getSnapshot !== 'function'
            ? undefined
            : selection.getSnapshot()?.sessionId
          if (typeof touched === 'string' && typeof revealed === 'string' && touched !== revealed) {
            wallReplace.ask(touched, revealed)
          }
          /*
           * Written here, synchronously, so the panel is never observed away from
           * the wall: React has not rendered yet and the next snapshot still says
           * "session-wall", so the slot does not swap and the panes do not reload.
           */
          try {
            layout.selectPanel(PANEL_ID)
          } catch (error) {
            console.warn('[session-wall] cannot keep the wall in front', error)
          }
        }
        const unsubscribe = store.subscribe(restoreIfLeft)
        return () => {
          disposed = true
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, 'session-wall: keep the wall while it is open')
      // Reports the mounted Session's id; draws nothing itself.
      ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
        name: 'conversation.session.header.actions',
        id: PANEL_ID + '-session',
        order: 30,
      }, HeaderSessionReporter)), 'session-wall: header session reporter')
      // The visible way back, before the title.
      ctx.effect(() => ctx.slots.inject('conversation.header.leading', () => ctx.slots.register({
        name: 'conversation.header.leading',
        id: PANEL_ID + '-return',
        order: 10,
      }, props => h(WallReturnAction, { ...props, selectPanel }))), 'session-wall: return action')
    }

    exports.apply = apply
    exports.inject = inject
    /*
     * The handover mark, for the behavioural checks.
     *
     * A deliberate open has to be distinguishable from a Workspace reveal, and the
     * difference lives in this store. Exposing it lets a check drive both without
     * a live sidebar, which is the only part of the path a headless check cannot
     * produce.
     */
    exports.__wallReturnForTests = wallReturn
    return module.exports
  },
})
    /** Jobs whose live row shows no progress line and no terminal reason. */
    const NO_JOBS = []
    /** How many rows one background-job group shows before it names the rest. */
    const JOB_ROWS = 5

    /**
     * Order and count a Session's background jobs the way the shipped
     * background-jobs section does: live work first, newest start first; then
     * settled work, most recently finished first.
     *
     * A wall pane is a glance, so this shows the same rows in the same order
     * and holds back the rest behind a named count rather than growing a fold
     * control — the panel is already the thing that folds.
     *
     * @param jobs - the roster the job controller handed over.
     * @returns the live rows, the settled rows, and whether any were held back.
     */
    function backgroundJobs(jobs) {
      const list = Array.isArray(jobs) ? jobs : NO_JOBS
      const live = []
      const settled = []
      for (const job of list) {
        if (job.status === 'running' || job.status === 'stopping') live.push(job)
        else settled.push(job)
      }
      live.sort((left, right) => right.startedAt - left.startedAt)
      settled.sort((left, right) => {
        const byFinish = (right.finishedAt ?? right.startedAt) - (left.finishedAt ?? left.startedAt)
        return byFinish !== 0 ? byFinish : left.startedAt - right.startedAt
      })
      const shownLive = live.slice(0, JOB_ROWS)
      const shownSettled = settled.slice(0, JOB_ROWS)
      return {
        live: shownLive,
        settled: shownSettled,
        liveHidden: live.length - shownLive.length,
        settledHidden: settled.length - shownSettled.length,
      }
    }

    /**
     * The dot a job row carries, with the shipped section's meaning: `killed`
     * and `stopping` are work that ended on request, a nonzero exit code is a
     * command that reported failure, and `failed` is the job itself breaking.
     * @param job - one job view.
     * @returns the dot state name.
     */
    function jobDotState(job) {
      switch (job.status) {
        case 'running': return 'ongoing'
        case 'stopping': return 'warning'
        case 'completed': return job.exitCode === undefined || job.exitCode === 0 ? 'done' : 'warning'
        case 'killed': return 'warning'
        default: return 'error'
      }
    }

    /**
     * What a job row says after its label: the producer's live progress line,
     * else its terminal reason, else nothing.
     * @param job - one job view.
     * @returns the detail, or undefined.
     */
    function jobDetailOf(job) {
      const detail = job.progress ?? job.detail
      return typeof detail === 'string' && detail !== '' ? detail : undefined
    }
