import { useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw, Footer, MainMenu, CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, BinaryFileData } from "@excalidraw/excalidraw/types";
import "@excalidraw/excalidraw/index.css";

import { buildScene, fingerprint, mergeElements, parseScene, serializeScene, type SceneElement } from "./scene";
import { getContent, type Node } from "./store";
import { renameNode, requestSync, savePage, subscribe } from "./sync";
import { LABELS, SyncBadge, useSyncStatus } from "./SyncBadge";
import { ar, type Theme } from "./ui";

export function Editor({
  page,
  initialText,
  notebook,
  pages,
  theme,
  onTheme,
  onBack,
  onLibrary,
  onPage,
  onNewPage,
}: {
  page: Node;
  initialText: string;
  notebook: Node | undefined;
  pages: Node[];
  theme: Theme;
  onTheme: (t: Theme) => void;
  onBack: () => void;
  onLibrary: () => void;
  onPage: (id: string) => void;
  onNewPage: () => void;
}) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const lastFp = useRef("");
  const [name, setName] = useState(page.name);
  useEffect(() => setName(page.name), [page.name]);

  const idx = pages.findIndex((p) => p.id === page.id);
  const prev = idx > 0 ? pages[idx - 1] : undefined;
  const next = idx >= 0 && idx < pages.length - 1 ? pages[idx + 1] : undefined;

  const initialData = useMemo(() => {
    const s = parseScene(initialText);
    lastFp.current = fingerprint(s.elements, s.files);
    return {
      elements: s.elements as never,
      appState: { ...s.appState, theme } as never,
      files: s.files as never,
      scrollToContent: true,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.id]);

  // apply changes that arrive from other devices while the page is open
  useEffect(() => {
    return subscribe(async (e) => {
      if (e.type !== "remote-update" || e.id !== page.id) return;
      const api = apiRef.current;
      const text = await getContent(page.id);
      if (!api || !text) return;
      const remote = parseScene(text);
      const current = api.getSceneElementsIncludingDeleted() as unknown as SceneElement[];
      const merged = mergeElements(current, remote.elements);
      if (fingerprint(merged) === fingerprint(current)) return;
      const files = Object.values(remote.files) as BinaryFileData[];
      if (files.length) api.addFiles(files);
      if (fingerprint(merged) === fingerprint(remote.elements)) {
        lastFp.current = fingerprint(merged, api.getFiles());
      }
      api.updateScene({ elements: merged as never, captureUpdate: CaptureUpdateAction.NEVER });
    });
  }, [page.id]);

  // Alt+PageUp / Alt+PageDown to flip pages
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      if (e.key === "PageUp" && prev) onPage(prev.id);
      if (e.key === "PageDown" && next) onPage(next.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onPage]);

  const pager = (
    <div className="pager" role="navigation" aria-label="الصفحات">
      <button
        className="pager-btn"
        disabled={!prev}
        onClick={() => prev && onPage(prev.id)}
        title="الصفحة اللي قبلها (Alt+PageUp)"
        aria-label="الصفحة اللي قبلها"
      >
        ›
      </button>
      <span className="pager-label">
        صفحة {ar(idx + 1)} من {ar(pages.length)}
      </span>
      <button
        className="pager-btn"
        disabled={!next}
        onClick={() => next && onPage(next.id)}
        title="الصفحة اللي بعدها (Alt+PageDown)"
        aria-label="الصفحة اللي بعدها"
      >
        ‹
      </button>
      <button className="pager-btn" onClick={onNewPage} title="صفحة جديدة" aria-label="صفحة جديدة">
        +
      </button>
    </div>
  );

  return (
    <div className="editor">
      <Excalidraw
        excalidrawAPI={(api) => (apiRef.current = api)}
        initialData={initialData}
        langCode="ar-SA"
        theme={theme}
        name={name}
        onChange={(elements, appState, files) => {
          if (appState.theme !== theme) onTheme(appState.theme);
          const fp = fingerprint(elements as unknown as SceneElement[], files);
          if (fp === lastFp.current) return;
          lastFp.current = fp;
          const scene = buildScene(
            elements as unknown as SceneElement[],
            appState as unknown as Record<string, unknown>,
            files as unknown as Record<string, unknown>,
          );
          void savePage(page.id, serializeScene(scene));
        }}
        UIOptions={{ canvasActions: { loadScene: false } }}
        renderTopRightUI={(isMobile) =>
          isMobile ? null : (
            <div className="editor-top">
              <SyncBadge compact />
              <button className="editor-crumb" onClick={onBack} title="رجوع للكراسة">
                {notebook?.name ?? "الكراسة"}
              </button>
              <span className="sep" aria-hidden>
                /
              </span>
              <input
                className="editor-name"
                value={name}
                aria-label="اسم الصفحة"
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name.trim() && name !== page.name && renameNode(page.id, name)}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            </div>
          )
        }
      >
        <MainMenu>
          <MainMenu.Item onSelect={onBack}>رجوع لـ«{notebook?.name ?? "الكراسة"}»</MainMenu.Item>
          <MainMenu.Item onSelect={onLibrary}>كل الكراسات</MainMenu.Item>
          <SyncMenuItem />
          <MainMenu.Separator />
          <MainMenu.Item onSelect={() => prev && onPage(prev.id)} disabled={!prev}>
            الصفحة اللي قبلها
          </MainMenu.Item>
          <MainMenu.Item onSelect={() => next && onPage(next.id)} disabled={!next}>
            الصفحة اللي بعدها
          </MainMenu.Item>
          <MainMenu.Item onSelect={onNewPage}>صفحة جديدة</MainMenu.Item>
          <MainMenu.Separator />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ToggleTheme />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
          <MainMenu.DefaultItems.Help />
        </MainMenu>
        <Footer>{pager}</Footer>
      </Excalidraw>
    </div>
  );
}

/** Sync state inside the menu (on phones the top bar has no room for it). */
function SyncMenuItem() {
  const { status, message } = useSyncStatus();
  return (
    <MainMenu.Item onSelect={() => void requestSync()} title={message}>
      <span className={`sync-badge sync-${status} sync-inline`}>
        <span className="dot" aria-hidden />
      </span>
      {LABELS[status]}، زامن دلوقتي
    </MainMenu.Item>
  );
}
