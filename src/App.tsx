import { SyncNotice } from "./SyncBadge";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getClientId, setClientId } from "./config";
import { Editor } from "./Editor";
import { Library } from "./Library";
import { NotebookView } from "./NotebookView";
import { parseScene } from "./scene";
import { allNodes, stripExt, type Node } from "./store";
import {
  byOrder,
  createNotebook,
  createPage,
  ensureDownloaded,
  startBackgroundSync,
  subscribe,
} from "./sync";
import type { Theme } from "./ui";

type Route =
  | { view: "library"; folderId: string | null }
  | { view: "notebook"; id: string }
  | { view: "page"; id: string }
  | { view: "new" };

function parseHash(h = location.hash): Route {
  const m = h.match(/^#\/([fnp])\/(.+)$/);
  if (m) {
    const id = decodeURIComponent(m[2]);
    if (m[1] === "f") return { view: "library", folderId: id };
    if (m[1] === "n") return { view: "notebook", id };
    return { view: "page", id };
  }
  if (h === "#/new") return { view: "new" };
  return { view: "library", folderId: null };
}

const hashOf = (r: Route) =>
  r.view === "library"
    ? r.folderId
      ? `#/f/${encodeURIComponent(r.folderId)}`
      : "#/"
    : r.view === "notebook"
      ? `#/n/${encodeURIComponent(r.id)}`
      : r.view === "page"
        ? `#/p/${encodeURIComponent(r.id)}`
        : "#/new";

function initialTheme(): Theme {
  const saved = localStorage.getItem("exsync.theme");
  if (saved === "light" || saved === "dark") return saved;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

// File Handling API (Windows: double-click a .excalidraw file)
interface LaunchParams {
  files: { getFile(): Promise<File> }[];
}
declare global {
  interface Window {
    launchQueue?: { setConsumer(cb: (p: LaunchParams) => void): void };
  }
}

let handledNewShortcut = false;

export default function App() {
  const [clientId, setCid] = useState(getClientId());
  // "try it on this device only": skip Google setup, sync stays off
  const [localOnly, setLocalOnly] = useState(() => localStorage.getItem("exsync.localOnly") === "1");
  const [nodes, setNodes] = useState<Node[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [route, setRoute] = useState<Route>(parseHash());
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [toast, setToast] = useState("");

  const setTheme = (t: Theme) => {
    setThemeState(t);
    localStorage.setItem("exsync.theme", t);
  };
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const refresh = useCallback(async () => {
    setNodes(await allNodes());
    setLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
    const off = subscribe((e) => {
      if (e.type === "files" || e.type === "remote-update") void refresh();
    });
    startBackgroundSync();
    return off;
  }, [refresh]);

  /* ------------------------------------------------ navigation */

  const navigate = useCallback((r: Route, replace = false) => {
    const h = hashOf(r);
    const state = { from: location.hash || "#/" };
    if (replace) history.replaceState(history.state, "", h);
    else history.pushState(state, "", h);
    setRoute(r);
  }, []);

  /** Go "up" — use the browser history when we came from there (keeps Android back sane). */
  const goUp = useCallback(
    (r: Route) => {
      if ((history.state as { from?: string } | null)?.from === hashOf(r)) history.back();
      else navigate(r, true);
    },
    [navigate],
  );

  useEffect(() => {
    const onPop = () => setRoute(parseHash());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // back on a list → pick up edits made in the editor
  useEffect(() => {
    if (route.view !== "page") void refresh();
  }, [route, refresh]);

  // app shortcut "كراسة جديدة"
  useEffect(() => {
    if (route.view !== "new" || handledNewShortcut) return;
    handledNewShortcut = true;
    void (async () => {
      const nb = await createNotebook({
        name: "كراسة جديدة",
        category: "",
        cover: "p:kraft",
        coverImage: null,
        parentId: null,
      });
      const first = (await allNodes()).find((n) => n.parentId === nb.id);
      navigate(first ? { view: "page", id: first.id } : { view: "notebook", id: nb.id }, true);
    })();
  }, [route, navigate]);

  /* ------------------------------------------------ import */

  const readFiles = async (files: File[]) => {
    const ok: { name: string; data: string }[] = [];
    for (const f of files) {
      try {
        const text = await f.text();
        parseScene(text);
        ok.push({ name: stripExt(f.name), data: text });
      } catch {
        /* skipped below */
      }
    }
    if (ok.length < files.length) setToast(`${files.length - ok.length} ملف مش بصيغة Excalidraw واتجاهلوا`);
    return ok;
  };

  const importToFolder = useCallback(
    async (files: File[], folderId: string | null) => {
      const ok = await readFiles(files);
      if (!ok.length) return;
      const nb = await createNotebook(
        {
          name: ok.length === 1 ? ok[0].name : "ملفات مستوردة",
          category: "",
          cover: "auto",
          coverImage: null,
          parentId: folderId,
        },
        ok,
      );
      navigate({ view: "notebook", id: nb.id });
    },
    [navigate],
  );

  const importToNotebook = useCallback(async (files: File[], notebookId: string) => {
    const ok = await readFiles(files);
    for (const p of ok) await createPage(notebookId, p.name, p.data);
    if (ok.length) setToast(`اتضاف ${ok.length} صفحة`);
  }, []);

  useEffect(() => {
    window.launchQueue?.setConsumer(async (params) => {
      if (!params.files?.length) return;
      const fs = await Promise.all(params.files.map((h) => h.getFile()));
      void importToFolder(fs, null);
    });
  }, [importToFolder]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  /* ------------------------------------------------ render */

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const toggleTheme = () => setTheme(theme === "dark" ? "light" : "dark");

  if (!clientId && !localOnly)
    return (
      <Setup
        onSave={(id) => (setClientId(id), setCid(id))}
        onSkip={() => {
          localStorage.setItem("exsync.localOnly", "1");
          setLocalOnly(true);
        }}
      />
    );
  if (!loaded) return <div className="center muted">بنحمّل…</div>;

  let screen: React.ReactNode;
  if (route.view === "notebook") {
    const nb = byId.get(route.id);
    screen =
      nb && !nb.deleted ? (
        <NotebookView
          nodes={nodes}
          notebook={nb}
          theme={theme}
          clientId={clientId ?? ""}
          onBack={() => goUp({ view: "library", folderId: nb.parentId })}
          onFolder={(id) => navigate({ view: "library", folderId: id })}
          onPage={(id) => navigate({ view: "page", id })}
          onImport={importToNotebook}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <Missing onBack={() => navigate({ view: "library", folderId: null }, true)} />
      );
  } else if (route.view === "page") {
    const page = byId.get(route.id);
    if (!page || page.deleted) {
      screen = <Missing onBack={() => navigate({ view: "library", folderId: null }, true)} />;
    } else {
      const nb = page.parentId ? byId.get(page.parentId) : undefined;
      const pages = nodes
        .filter((n) => n.kind === "page" && n.parentId === page.parentId && !n.deleted)
        .sort(byOrder);
      screen = (
        <PageLoader
          key={page.id}
          page={page}
          notebook={nb}
          pages={pages}
          theme={theme}
          onTheme={setTheme}
          onBack={() => (nb ? goUp({ view: "notebook", id: nb.id }) : navigate({ view: "library", folderId: null }))}
          onLibrary={() => navigate({ view: "library", folderId: nb?.parentId ?? null })}
          onPage={(id) => navigate({ view: "page", id }, true)}
          onNewPage={async () => {
            if (!nb) return;
            const p = await createPage(nb.id);
            await refresh();
            navigate({ view: "page", id: p.id }, true);
          }}
        />
      );
    }
  } else if (route.view === "library") {
    const folderId = route.folderId && byId.get(route.folderId) ? route.folderId : null;
    screen = (
      <Library
        nodes={nodes}
        folderId={folderId}
        theme={theme}
        clientId={clientId ?? ""}
        onFolder={(id) => (id === null && folderId ? goUp({ view: "library", folderId: null }) : navigate({ view: "library", folderId: id }))}
        onNotebook={(id) => navigate({ view: "notebook", id })}
        onImport={importToFolder}
        onToggleTheme={toggleTheme}
      />
    );
  } else {
    screen = <div className="center muted">بنجهّز الكراسة…</div>;
  }

  return (
    <>
      {screen}
      <SyncNotice />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}

function PageLoader(props: Omit<React.ComponentProps<typeof Editor>, "initialText">) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    ensureDownloaded(props.page.id)
      .then((t) => alive && setText(t ?? ""))
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [props.page.id]);
  if (error)
    return (
      <div className="center">
        <p>معرفناش نفتح الصفحة: {error}</p>
        <button className="btn btn-primary" onClick={props.onBack}>
          رجوع للكراسة
        </button>
      </div>
    );
  if (text === null) return <div className="center muted">بنفتح الصفحة…</div>;
  return <Editor {...props} initialText={text} />;
}

function Missing({ onBack }: { onBack: () => void }) {
  return (
    <div className="center">
      <p>الحاجة دي مش موجودة، يمكن اتمسحت من جهاز تاني.</p>
      <button className="btn btn-primary" onClick={onBack}>
        رجوع للمكتبة
      </button>
    </div>
  );
}

function Setup({ onSave, onSkip }: { onSave: (id: string) => void; onSkip: () => void }) {
  const [v, setV] = useState("");
  const valid = /\.apps\.googleusercontent\.com$/.test(v.trim());
  return (
    <div className="center setup">
      <h1>إعداد أول مرة</h1>
      <p>
        التطبيق محتاج <b>OAuth Client ID</b> من Google Cloud عشان يوصل لـ Drive بتاعك. الخطوات في
        ملف README. لو بتستخدم نسخة الـ exe، ضيف العنوان <span dir="ltr">http://localhost:47173</span>{" "}
        في Authorized JavaScript origins.
      </p>
      <label htmlFor="cid">Client ID</label>
      <input
        id="cid"
        dir="ltr"
        value={v}
        placeholder="1234-abc.apps.googleusercontent.com"
        onChange={(e) => setV(e.target.value)}
      />
      {v && !valid && <p className="hint">لازم ينتهي بـ apps.googleusercontent.com</p>}
      <button className="btn btn-primary" disabled={!valid} onClick={() => onSave(v)}>
        حفظ ومتابعة
      </button>
      <p className="muted">
        لسه ماعملتش Client ID؟ تقدر تجرّب التطبيق على الجهاز ده من غير مزامنة، وتربط حسابك بعدين.
      </p>
      <button className="btn" onClick={onSkip}>
        جرّب على الجهاز ده بس
      </button>
    </div>
  );
}
