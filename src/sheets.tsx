import { useEffect, useRef, useState, type ReactNode } from "react";
import { Cover, PRESETS, imageToCover, presetStyle } from "./covers";
import type { Node } from "./store";
import { descendants, type NotebookFields } from "./sync";

/* ------------------------------------------------------------ sheet shell */

export function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        // keep focus inside the sheet
        const items = ref.current.querySelectorAll<HTMLElement>(
          "input, select, button, [tabindex]:not([tabindex='-1'])",
        );
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق" title="إغلاق (Esc)">
            ✕
          </button>
        </header>
        <div className="sheet-body">{children}</div>
        <footer className="sheet-foot">{footer}</footer>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ folder picker */

export function folderOptions(nodes: Node[], exclude?: string) {
  const folders = nodes.filter((n) => n.kind === "folder" && !n.deleted);
  const banned = new Set<string>();
  if (exclude) {
    banned.add(exclude);
    descendants(nodes, exclude).forEach((d) => banned.add(d.id));
  }
  const out: { id: string | null; label: string }[] = [{ id: null, label: "المكتبة الرئيسية" }];
  const walk = (pid: string | null, depth: number) => {
    folders
      .filter((f) => f.parentId === pid && !banned.has(f.id))
      .sort((a, b) => a.name.localeCompare(b.name, "ar"))
      .forEach((f) => {
        out.push({ id: f.id, label: `${"   ".repeat(depth)}${f.name}` });
        walk(f.id, depth + 1);
      });
  };
  walk(null, 1);
  return out;
}

function FolderSelect({
  nodes,
  value,
  onChange,
  exclude,
}: {
  nodes: Node[];
  value: string | null;
  onChange: (v: string | null) => void;
  exclude?: string;
}) {
  return (
    <select
      id="sheet-folder"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {folderOptions(nodes, exclude).map((o) => (
        <option key={o.id ?? "root"} value={o.id ?? ""}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/* ------------------------------------------------------------ notebook sheet */

export function NotebookSheet({
  nodes,
  notebook,
  firstPage,
  defaultParent,
  theme,
  onSave,
  onClose,
}: {
  nodes: Node[];
  notebook?: Node; // undefined = create
  firstPage?: Node;
  defaultParent: string | null;
  theme: "light" | "dark";
  onSave: (f: NotebookFields) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(notebook?.name ?? "");
  const [category, setCategory] = useState(notebook?.category ?? "");
  const [parentId, setParentId] = useState<string | null>(notebook ? notebook.parentId : defaultParent);
  const [cover, setCover] = useState(notebook?.cover ?? "p:kraft");
  const [coverImage, setCoverImage] = useState<string | null>(notebook?.coverImage ?? null);
  const [imgError, setImgError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const categories = [
    ...new Set(
      nodes.filter((n) => n.kind === "notebook" && n.category).map((n) => n.category as string),
    ),
  ];
  const preview: Node = notebook ?? ({ id: "preview", kind: "notebook", name } as Node);

  const save = () => {
    if (!name.trim()) return;
    onSave({
      name,
      category,
      parentId,
      cover,
      coverImage: cover === "img" ? coverImage : null,
    });
  };

  return (
    <Sheet
      title={notebook ? "تعديل الكراسة" : "كراسة جديدة"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            إلغاء
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!name.trim()}>
            {notebook ? "حفظ التعديلات" : "إنشاء الكراسة"}
          </button>
        </>
      }
    >
      <div className="nb-form">
        <div className="nb-preview">
          <Cover
            notebook={preview}
            firstPage={firstPage}
            theme={theme}
            cover={cover}
            coverImage={coverImage}
            title={name || "اسم الكراسة"}
            category={category}
          />
        </div>
        <div className="nb-fields">
          <label htmlFor="sheet-name">الاسم</label>
          <input
            id="sheet-name"
            value={name}
            maxLength={80}
            placeholder="مثلاً: مذاكرة فيزياء"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />

          <label htmlFor="sheet-cat">الفئة</label>
          <input
            id="sheet-cat"
            list="sheet-cats"
            value={category}
            maxLength={40}
            placeholder="مثلاً: شغل، دراسة، أفكار"
            onChange={(e) => setCategory(e.target.value)}
          />
          <datalist id="sheet-cats">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          <label htmlFor="sheet-folder">الفولدر</label>
          <FolderSelect nodes={nodes} value={parentId} onChange={setParentId} />
        </div>
      </div>

      <fieldset className="cover-picker">
        <legend>الكوفر</legend>
        <div className="swatches">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`swatch${cover === `p:${p.id}` ? " selected" : ""}`}
              style={presetStyle(p)}
              title={p.label}
              aria-label={p.label}
              aria-pressed={cover === `p:${p.id}`}
              onClick={() => setCover(`p:${p.id}`)}
            />
          ))}
          <button
            type="button"
            className={`swatch swatch-text${cover === "auto" ? " selected" : ""}`}
            aria-pressed={cover === "auto"}
            title="معاينة أول صفحة"
            onClick={() => setCover("auto")}
          >
            أول صفحة
          </button>
          <button
            type="button"
            className={`swatch swatch-text${cover === "img" ? " selected" : ""}`}
            aria-pressed={cover === "img"}
            title="صورة من جهازك"
            style={coverImage ? { backgroundImage: `url(${coverImage})`, color: "#fff" } : undefined}
            onClick={() => fileRef.current?.click()}
          >
            {coverImage ? "" : "صورة من جهازك"}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                setImgError("");
                setCoverImage(await imageToCover(f));
                setCover("img");
              } catch {
                setImgError("الصورة دي مش مدعومة، جرّب JPG أو PNG");
              }
            }}
          />
        </div>
        {imgError && <p className="hint">{imgError}</p>}
      </fieldset>
    </Sheet>
  );
}

/* ------------------------------------------------------------ folder sheet */

export function FolderSheet({
  nodes,
  folder,
  defaultParent,
  onSave,
  onClose,
}: {
  nodes: Node[];
  folder?: Node;
  defaultParent: string | null;
  onSave: (name: string, parentId: string | null) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(folder?.name ?? "");
  const [parentId, setParentId] = useState<string | null>(folder ? folder.parentId : defaultParent);
  const save = () => name.trim() && onSave(name.trim(), parentId);
  return (
    <Sheet
      title={folder ? "تعديل الفولدر" : "فولدر جديد"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            إلغاء
          </button>
          <button className="btn btn-primary" disabled={!name.trim()} onClick={save}>
            {folder ? "حفظ" : "إنشاء الفولدر"}
          </button>
        </>
      }
    >
      <div className="nb-fields">
        <label htmlFor="sheet-fname">الاسم</label>
        <input
          id="sheet-fname"
          value={name}
          maxLength={80}
          placeholder="مثلاً: الكلية"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
        <label htmlFor="sheet-folder">جوه</label>
        <FolderSelect nodes={nodes} value={parentId} onChange={setParentId} exclude={folder?.id} />
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------ move sheet */

export function MoveSheet({
  nodes,
  node,
  onMove,
  onClose,
}: {
  nodes: Node[];
  node: Node;
  onMove: (parentId: string | null) => void;
  onClose: () => void;
}) {
  const [parentId, setParentId] = useState<string | null>(node.parentId);
  return (
    <Sheet
      title={`نقل "${node.name}"`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            إلغاء
          </button>
          <button
            className="btn btn-primary"
            disabled={parentId === node.parentId}
            onClick={() => onMove(parentId)}
          >
            نقل هنا
          </button>
        </>
      }
    >
      <div className="nb-fields">
        <label htmlFor="sheet-folder">انقله لـ</label>
        <FolderSelect
          nodes={nodes}
          value={parentId}
          onChange={setParentId}
          exclude={node.kind === "folder" ? node.id : undefined}
        />
      </div>
    </Sheet>
  );
}
