import { useEffect, useRef, useState, type ReactNode } from "react";
import * as drive from "./drive";
import { requestSync } from "./sync";
import { SyncBadge, useSyncStatus } from "./SyncBadge";

export type Theme = "light" | "dark";

/** Arabic-Indic digits, the way numbers are written in an Egyptian notebook. */
export const ar = (n: number) => n.toLocaleString("ar-EG");

/**
 * Arabic counted nouns: 1 → "صفحة واحدة", 2 → "صفحتين", 3–10 → "٣ صفحات",
 * 11+ → "١١ صفحة".
 */
function counted(n: number, forms: { one: string; two: string; few: string; many: string; zero: string }) {
  if (n === 0) return forms.zero;
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n <= 10) return `${ar(n)} ${forms.few}`;
  return `${ar(n)} ${forms.many}`;
}
export const pagesLabel = (n: number) =>
  counted(n, { zero: "مفيش صفحات", one: "صفحة واحدة", two: "صفحتين", few: "صفحات", many: "صفحة" });
export const notebooksLabel = (n: number) =>
  counted(n, { zero: "فاضي", one: "كراسة واحدة", two: "كراستين", few: "كراسات", many: "كراسة" });
export const foldersLabel = (n: number) =>
  counted(n, { zero: "", one: "فولدر واحد", two: "فولدرين", few: "فولدرات", many: "فولدر" });

export function timeAgo(ms: number) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "دلوقتي";
  const m = Math.round(s / 60);
  if (m < 60)
    return "من " + counted(m, { zero: "", one: "دقيقة", two: "دقيقتين", few: "دقايق", many: "دقيقة" }).replace(/^١ /, "");
  const h = Math.round(m / 60);
  if (h < 24)
    return "من " + counted(h, { zero: "", one: "ساعة", two: "ساعتين", few: "ساعات", many: "ساعة" });
  const d = Math.round(h / 24);
  if (d === 1) return "امبارح";
  if (d < 7) return "من " + counted(d, { zero: "", one: "يوم", two: "يومين", few: "أيام", many: "يوم" });
  return new Date(ms).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
}

export function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: "application/vnd.excalidraw+json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** "⋯" button with a small popover menu. */
export function MoreMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as globalThis.Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="more" ref={ref}>
      <button
        className="icon-btn"
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        ⋯
      </button>
      {open && (
        <div className="menu" role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

/** Title bar with sync state, theme toggle and Google account. */
export function TopBar({
  title,
  start,
  theme,
  clientId,
  onToggleTheme,
}: {
  title: ReactNode;
  start?: ReactNode;
  theme: Theme;
  clientId: string;
  onToggleTheme: () => void;
}) {
  const { status } = useSyncStatus();
  const [email, setEmail] = useState(drive.getEmail());
  const [authError, setAuthError] = useState("");
  const signedIn = !!email && status !== "auth";

  async function connect() {
    setAuthError("");
    if (!clientId) {
      // came in through "try on this device only": go set up Google first
      localStorage.removeItem("exsync.localOnly");
      location.reload();
      return;
    }
    try {
      await drive.signIn(clientId);
      setEmail(drive.getEmail());
      void requestSync();
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-title">
          {start}
          <h1>{title}</h1>
        </div>
        <div className="topbar-actions">
          <SyncBadge />
          <button
            className="icon-btn"
            onClick={onToggleTheme}
            title={theme === "dark" ? "الوضع الفاتح" : "الوضع الداكن"}
            aria-label="تبديل الثيم"
          >
            {theme === "dark" ? "☀" : "☾"}
          </button>
          {signedIn ? (
            <button
              className="btn btn-ghost"
              title="تسجيل خروج"
              onClick={() => {
                if (confirm(`تسجيل خروج من ${email}؟ الكراسات هتفضل على الجهاز ده.`)) {
                  drive.signOut();
                  setEmail(null);
                  void requestSync();
                }
              }}
            >
              {email}
            </button>
          ) : (
            <button className="btn" onClick={connect}>
              ربط حساب Google
            </button>
          )}
        </div>
      </header>
      {status === "auth" && (
        <div className="banner" role="status">
          <span>جلسة Google انتهت. تعديلاتك محفوظة على الجهاز لحد ما تربط تاني.</span>
          <button className="btn btn-primary" onClick={connect}>
            إعادة الربط
          </button>
        </div>
      )}
      {authError && (
        <div className="banner banner-error" role="alert">
          <span>معرفناش نربط الحساب: {authError}</span>
          <button className="btn" onClick={connect}>
            جرّب تاني
          </button>
        </div>
      )}
    </>
  );
}

/** Hidden file input + button that triggers it. */
export function ImportButton({ onFiles, label = "استيراد" }: { onFiles: (f: File[]) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="btn" onClick={() => ref.current?.click()} title="استيراد ملفات .excalidraw">
        {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept=".excalidraw,application/json,application/vnd.excalidraw+json"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
    </>
  );
}
