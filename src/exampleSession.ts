/**
 * Non-destructive example templates (Poster / Spec / Block).
 *
 * Examples are a preview, never a replacement: the user's own text and
 * layout are stashed before an example is shown and restored exactly
 * when the same example is clicked again. Editing while an example is
 * shown turns the edited text into the user's text, so no keystroke is
 * ever lost by switching templates. The session is persisted by the UI
 * layer, so a reload restores the same state.
 */
import type { Example, Layout } from "./types";

export interface ExampleSession {
  /** Key of the example currently shown, or null when showing user text. */
  activeExample: string | null;
  /** The user's own text, stashed while an example is shown. */
  customText: string | null;
  /** Layout that belongs to the user's text. */
  customLayout: Layout | null;
}

export const EMPTY_SESSION: ExampleSession = {
  activeExample: null,
  customText: null,
  customLayout: null,
};

export interface ExampleToggleResult {
  session: ExampleSession;
  text: string;
  layout: Layout;
  /** True when the user's stashed text came back. */
  restored: boolean;
}

/**
 * Clicking an example button. Clicking the active example restores the
 * stashed user text; clicking another example swaps the preview while
 * keeping the stash (including edits made to the previous example).
 */
export function toggleExample(
  session: ExampleSession,
  key: string,
  currentText: string,
  currentLayout: Layout,
  examples: Record<string, Example>,
): ExampleToggleResult | null {
  const example = examples[key];
  if (!example) return null;

  if (session.activeExample === key) {
    return {
      session: { ...session, activeExample: null },
      text: session.customText ?? currentText,
      layout: session.customLayout ?? currentLayout,
      restored: session.customText !== null,
    };
  }

  const active = session.activeExample ? examples[session.activeExample] : null;
  const showingUneditedExample = active !== null && currentText === active.text;
  const next: ExampleSession = showingUneditedExample
    ? { ...session, activeExample: key }
    : {
        activeExample: key,
        customText: currentText,
        customLayout: currentLayout,
      };

  return { session: next, text: example.text, layout: example.layout, restored: false };
}

/**
 * The user typed. Any text that is not the untouched active example is
 * the user's own: it becomes the stash and the example deactivates.
 */
export function noteUserEdit(
  session: ExampleSession,
  text: string,
  layout: Layout,
  examples: Record<string, Example>,
): ExampleSession {
  const active = session.activeExample ? examples[session.activeExample] : null;
  if (active && text === active.text) return session;
  return { activeExample: null, customText: text, customLayout: layout };
}

/** Layout changed by hand while showing user text: keep it with the stash. */
export function noteLayoutChange(
  session: ExampleSession,
  text: string,
  layout: Layout,
): ExampleSession {
  if (session.activeExample) return session;
  return { activeExample: null, customText: text, customLayout: layout };
}

/** Validate a persisted session; anything malformed falls back to empty. */
export function parseSession(raw: string | null): ExampleSession {
  if (!raw) return { ...EMPTY_SESSION };
  try {
    const data = JSON.parse(raw) as Partial<ExampleSession>;
    return {
      activeExample: typeof data.activeExample === "string" ? data.activeExample : null,
      customText: typeof data.customText === "string" ? data.customText : null,
      customLayout:
        data.customLayout === "centered" || data.customLayout === "label"
          ? data.customLayout
          : null,
    };
  } catch {
    return { ...EMPTY_SESSION };
  }
}
