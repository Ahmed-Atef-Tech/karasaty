import { useMemo, useState } from "react";
import { Cover, PageThumb } from "./covers";
import { NotebookSheet } from "./sheets";
import { getContent, isDirty, type Node } from "./store";
import {
  byOrder,
  createPage,
  deleteNode,
  duplicatePage,
  ensureDownloaded,
  renameNode,
  reorderPage,
  updateNotebook,
} from "./sync";
import { ImportButton, MoreMenu, TopBar, ar, downloadText, pagesLabel, timeAgo, type Theme } from "./ui";

export function NotebookView({
  nodes,
  notebook,
  theme,
  clientId,
  onBack,
  onFolder,
  onPage,
  onImport,
  onToggleTheme,
}: {
  nodes: Node[];
  notebook: Node;
  theme: Theme;
  clientId: string;
  onBack: () => void;
  onFolder: (id: string | null) => void;
  onPage: (id: string) => void;
  onImport: (files: File[], notebookId: string) => void;
  onToggleTheme: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);

  const live = useMemo(() => nodes.filter((n) => !n.deleted), [nodes]);
  const pages = live.filter((n) => n.kind === "page" && n.parentId === notebook.id).sort(byOrder);
  const folder = notebook.parentId ? live.find((n) => n.id === notebook.parentId) : undefined;

  async function download(p: Node) {
    const text = (await getContent(p.id)) ?? (await ensureDownloaded(p.id));
    if (text) downloadText(`${p.name}.excalidraw`, text);
  }

  return (
    <div className="page-wrap">
      <TopBar
        title={notebook.name}
        theme={theme}
        clientId={clientId}
        onToggleTheme={onToggleTheme}
        start={
          <button className="icon-btn" aria-label="رجوع" title="رجوع" onClick={onBack}>
            →
          </button>
        }
      />

      <div className="nb-header">
        <button className="nb-header-cover" onClick={() => setEditing(true)} title="تغيير الكوفر">
          <Cover notebook={notebook} firstPage={pages[0]} theme={theme} small />
        </button>
        <div className="nb-header-info">
          {notebook.category && <span className="book-cat">{notebook.category}</span>}
          <span className="book-sub">
            {pagesLabel(pages.length)}، في{" "}
            <button className="link" onClick={() => onFolder(folder?.id ?? null)}>
              {folder ? folder.name : "المكتبة الرئيسية"}
            </button>
          </span>
        </div>
        <div className="nb-header-actions">
          <button className="btn" onClick={() => setEditing(true)}>
            تعديل الكراسة
          </button>
        </div>
      </div>

      <div className="toolbar">
        <button
          className="btn btn-primary"
          onClick={async () => onPage((await createPage(notebook.id)).id)}
        >
          صفحة جديدة
        </button>
        <ImportButton label="استيراد صفحات" onFiles={(f) => onImport(f, notebook.id)} />
      </div>

      {pages.length === 0 ? (
        <div className="empty">
          <p className="empty-title">الكراسة دي مفيهاش صفحات</p>
          <button
            className="btn btn-primary"
            onClick={async () => onPage((await createPage(notebook.id)).id)}
          >
            صفحة جديدة
          </button>
        </div>
      ) : (
        <ol className="grid pages">
          {pages.map((p, i) => (
            <li key={p.id} className="card">
              <button className="card-open" onClick={() => onPage(p.id)} aria-label={`افتح ${p.name}`}>
                <PageThumb page={p} theme={theme} />
                <span className="page-no">{ar(i + 1)}</span>
              </button>
              <div className="card-meta">
                {renaming === p.id ? (
                  <input
                    className="rename"
                    autoFocus
                    defaultValue={p.name}
                    aria-label="الاسم الجديد"
                    onBlur={(e) => {
                      void renameNode(p.id, e.target.value);
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <button className="card-name" onClick={() => onPage(p.id)}>
                    {p.name}
                  </button>
                )}
                <span className="card-time">
                  {(isDirty(p) || !p.driveId) && (
                    <span className="unsynced" title="لسه ما اترفعتش على Drive">
                      <span className="sr-only">لسه ما اترفعتش، </span>
                    </span>
                  )}
                  {timeAgo(p.modifiedTime)}
                </span>
                <div className="card-more">
                  <MoreMenu label={`خيارات ${p.name}`}>
                    <button onClick={() => setRenaming(p.id)}>تغيير الاسم</button>
                    <button disabled={i === 0} onClick={() => reorderPage(p.id, -1)}>
                      تحريك لقدّام
                    </button>
                    <button disabled={i === pages.length - 1} onClick={() => reorderPage(p.id, 1)}>
                      تحريك لورا
                    </button>
                    <button onClick={() => duplicatePage(p.id)}>نسخ الصفحة</button>
                    <button onClick={() => download(p)}>تنزيل ملف .excalidraw</button>
                    <button
                      className="danger"
                      onClick={() => {
                        if (confirm(`مسح صفحة "${p.name}"؟ هتتنقل لسلة مهملات Drive.`))
                          void deleteNode(p.id);
                      }}
                    >
                      مسح "{p.name}"
                    </button>
                  </MoreMenu>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {editing && (
        <NotebookSheet
          nodes={live}
          notebook={notebook}
          firstPage={pages[0]}
          defaultParent={notebook.parentId}
          theme={theme}
          onClose={() => setEditing(false)}
          onSave={(f) => {
            setEditing(false);
            void updateNotebook(notebook.id, f);
          }}
        />
      )}
    </div>
  );
}
