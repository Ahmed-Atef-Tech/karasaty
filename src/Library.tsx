import { useMemo, useState } from "react";
import { Cover } from "./covers";
import { FolderSheet, MoveSheet, NotebookSheet } from "./sheets";
import { isDirty, type Node } from "./store";
import {
  byOrder,
  createFolder,
  createNotebook,
  deleteNode,
  descendants,
  moveNode,
  renameNode,
  updateNotebook,
} from "./sync";
import { ImportButton, MoreMenu, TopBar, foldersLabel, notebooksLabel, pagesLabel, timeAgo, type Theme } from "./ui";

type SheetState =
  | { kind: "new-notebook" }
  | { kind: "edit-notebook"; node: Node }
  | { kind: "new-folder" }
  | { kind: "edit-folder"; node: Node }
  | { kind: "move"; node: Node }
  | null;

export function Library({
  nodes,
  folderId,
  theme,
  clientId,
  onFolder,
  onNotebook,
  onImport,
  onToggleTheme,
}: {
  nodes: Node[];
  folderId: string | null;
  theme: Theme;
  clientId: string;
  onFolder: (id: string | null) => void;
  onNotebook: (id: string) => void;
  onImport: (files: File[], folderId: string | null) => void;
  onToggleTheme: () => void;
}) {
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sheet, setSheet] = useState<SheetState>(null);

  const live = useMemo(() => nodes.filter((n) => !n.deleted), [nodes]);
  const byId = useMemo(() => new Map(live.map((n) => [n.id, n])), [live]);
  const folder = folderId ? byId.get(folderId) : undefined;

  // pages per notebook, sorted
  const pagesOf = useMemo(() => {
    const m = new Map<string, Node[]>();
    for (const n of live) {
      if (n.kind !== "page" || !n.parentId) continue;
      if (!m.has(n.parentId)) m.set(n.parentId, []);
      m.get(n.parentId)!.push(n);
    }
    m.forEach((l) => l.sort(byOrder));
    return m;
  }, [live]);

  const lastTouched = (nb: Node) =>
    Math.max(nb.modifiedTime, ...(pagesOf.get(nb.id) ?? []).map((p) => p.modifiedTime));

  const categories = useMemo(
    () =>
      [...new Set(live.filter((n) => n.kind === "notebook" && n.category).map((n) => n.category!))].sort(
        (a, b) => a.localeCompare(b, "ar"),
      ),
    [live],
  );

  const q = query.trim().toLowerCase();
  const global = !!category || !!q;
  const folders = live
    .filter((n) => n.kind === "folder")
    .filter((n) => (global ? !!q && n.name.toLowerCase().includes(q) && !category : n.parentId === folderId))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));
  const notebooks = live
    .filter((n) => n.kind === "notebook")
    .filter((n) =>
      global
        ? (!category || n.category === category) && (!q || n.name.toLowerCase().includes(q))
        : n.parentId === folderId,
    )
    .sort((a, b) => lastTouched(b) - lastTouched(a));

  // breadcrumb
  const trail: Node[] = [];
  for (let f = folder; f; f = f.parentId ? byId.get(f.parentId) : undefined) trail.unshift(f);

  const countInside = (id: string) => {
    const d = descendants(live, id);
    return {
      folders: d.filter((x) => x.kind === "folder").length,
      notebooks: d.filter((x) => x.kind === "notebook").length,
      pages: d.filter((x) => x.kind === "page").length,
    };
  };

  const confirmDelete = (n: Node) => {
    const c = countInside(n.id);
    const msg =
      n.kind === "folder"
        ? `مسح فولدر "${n.name}" وكل اللي جواه (${c.notebooks} كراسة)؟ هيتنقل لسلة مهملات Drive.`
        : `مسح كراسة "${n.name}" (${c.pages} صفحة)؟ هتتنقل لسلة مهملات Drive.`;
    if (confirm(msg)) void deleteNode(n.id);
  };

  const empty = folders.length === 0 && notebooks.length === 0;

  return (
    <div className="page-wrap">
      <TopBar
        title={folder ? folder.name : "كراساتي"}
        theme={theme}
        clientId={clientId}
        onToggleTheme={onToggleTheme}
        start={
          folder ? (
            <button
              className="icon-btn"
              aria-label="رجوع"
              title="رجوع"
              onClick={() => onFolder(folder.parentId)}
            >
              →
            </button>
          ) : undefined
        }
      />

      {folder && !global && (
        <nav className="crumbs" aria-label="المسار">
          <button onClick={() => onFolder(null)}>المكتبة</button>
          {trail.map((f, i) => (
            <span key={f.id}>
              <span className="sep" aria-hidden>
                /
              </span>
              {i === trail.length - 1 ? (
                <span aria-current="page">{f.name}</span>
              ) : (
                <button onClick={() => onFolder(f.id)}>{f.name}</button>
              )}
            </span>
          ))}
        </nav>
      )}

      <div className="toolbar">
        <button className="btn btn-primary" onClick={() => setSheet({ kind: "new-notebook" })}>
          كراسة جديدة
        </button>
        <button className="btn" onClick={() => setSheet({ kind: "new-folder" })}>
          فولدر جديد
        </button>
        <ImportButton onFiles={(f) => onImport(f, folderId)} />
        <input
          className="search"
          type="search"
          placeholder="دوّر في كل الكراسات"
          aria-label="بحث"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {categories.length > 0 && (
        <div className="cats" role="group" aria-label="الفئات">
          <button
            className={`cat${!category ? " on" : ""}`}
            aria-pressed={!category}
            onClick={() => setCategory(null)}
          >
            الكل
          </button>
          {categories.map((c) => (
            <button
              key={c}
              className={`cat${category === c ? " on" : ""}`}
              aria-pressed={category === c}
              onClick={() => setCategory(category === c ? null : c)}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      {empty ? (
        <div className="empty">
          {global ? (
            <>
              <p className="empty-title">مفيش نتايج</p>
              <p className="empty-sub">
                {category ? `مفيش كراسات في فئة "${category}"` : `مفيش حاجة اسمها "${query}"`}
              </p>
              <button
                className="btn"
                onClick={() => {
                  setQuery("");
                  setCategory(null);
                }}
              >
                مسح الفلتر
              </button>
            </>
          ) : (
            <>
              <p className="empty-title">{folder ? "الفولدر ده لسه فاضي" : "ابدأ أول كراسة"}</p>
              <p className="empty-sub">
                كل كراسة فيها صفحات رسم، وليها اسم وفئة وكوفر، وبتوصل لكل أجهزتك عن طريق Drive.
              </p>
              <button className="btn btn-primary" onClick={() => setSheet({ kind: "new-notebook" })}>
                كراسة جديدة
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {folders.length > 0 && (
            <section>
              <h2 className="section-title">الفولدرات</h2>
              <ul className="folder-grid">
                {folders.map((f) => {
                  const c = countInside(f.id);
                  return (
                    <li key={f.id} className="folder-tile">
                      <button className="folder-open" onClick={() => onFolder(f.id)}>
                        <span className="folder-shape" aria-hidden />
                        <span className="folder-text">
                          <span className="folder-name">{f.name}</span>
                          <span className="folder-count">
                            {notebooksLabel(c.notebooks)}
                            {c.folders ? `، و${foldersLabel(c.folders)}` : ""}
                          </span>
                        </span>
                      </button>
                      <MoreMenu label={`خيارات ${f.name}`}>
                        <button onClick={() => setSheet({ kind: "edit-folder", node: f })}>
                          تغيير الاسم
                        </button>
                        <button onClick={() => setSheet({ kind: "move", node: f })}>نقل</button>
                        <button className="danger" onClick={() => confirmDelete(f)}>
                          مسح "{f.name}"
                        </button>
                      </MoreMenu>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {notebooks.length > 0 && (
            <section>
              <h2 className="section-title">
                {category ? `كراسات ${category}` : q ? "النتايج" : "الكراسات"}
              </h2>
              <ul className="book-grid">
                {notebooks.map((nb) => {
                  const pages = pagesOf.get(nb.id) ?? [];
                  const unsynced = !nb.driveId || pages.some((p) => isDirty(p) || !p.driveId);
                  return (
                    <li key={nb.id} className="book">
                      <button className="book-open" onClick={() => onNotebook(nb.id)}>
                        <Cover notebook={nb} firstPage={pages[0]} theme={theme} />
                      </button>
                      <div className="book-meta">
                        <button className="book-name" onClick={() => onNotebook(nb.id)}>
                          {nb.name}
                        </button>
                        {nb.category && !category && <span className="book-cat">{nb.category}</span>}
                        <span className="book-sub">
                          {unsynced && (
                            <span className="unsynced" title="لسه ما اترفعتش على Drive">
                              <span className="sr-only">لسه ما اترفعتش، </span>
                            </span>
                          )}
                          {pagesLabel(pages.length)}، {timeAgo(lastTouched(nb))}
                        </span>
                      </div>
                      <MoreMenu label={`خيارات ${nb.name}`}>
                        <button onClick={() => setSheet({ kind: "edit-notebook", node: nb })}>
                          تعديل الاسم والفئة والكوفر
                        </button>
                        <button onClick={() => setSheet({ kind: "move", node: nb })}>نقل لفولدر</button>
                        <button className="danger" onClick={() => confirmDelete(nb)}>
                          مسح "{nb.name}"
                        </button>
                      </MoreMenu>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}

      {sheet?.kind === "new-notebook" && (
        <NotebookSheet
          nodes={live}
          defaultParent={folderId}
          theme={theme}
          onClose={() => setSheet(null)}
          onSave={async (f) => {
            setSheet(null);
            const nb = await createNotebook(f);
            onNotebook(nb.id);
          }}
        />
      )}
      {sheet?.kind === "edit-notebook" && (
        <NotebookSheet
          nodes={live}
          notebook={sheet.node}
          firstPage={pagesOf.get(sheet.node.id)?.[0]}
          defaultParent={folderId}
          theme={theme}
          onClose={() => setSheet(null)}
          onSave={(f) => {
            setSheet(null);
            void updateNotebook(sheet.node.id, f);
          }}
        />
      )}
      {sheet?.kind === "new-folder" && (
        <FolderSheet
          nodes={live}
          defaultParent={folderId}
          onClose={() => setSheet(null)}
          onSave={(name, parent) => {
            setSheet(null);
            void createFolder(name, parent);
          }}
        />
      )}
      {sheet?.kind === "edit-folder" && (
        <FolderSheet
          nodes={live}
          folder={sheet.node}
          defaultParent={folderId}
          onClose={() => setSheet(null)}
          onSave={async (name, parent) => {
            setSheet(null);
            await renameNode(sheet.node.id, name);
            await moveNode(sheet.node.id, parent);
          }}
        />
      )}
      {sheet?.kind === "move" && (
        <MoveSheet
          nodes={live}
          node={sheet.node}
          onClose={() => setSheet(null)}
          onMove={(p) => {
            setSheet(null);
            void moveNode(sheet.node.id, p);
          }}
        />
      )}
    </div>
  );
}
