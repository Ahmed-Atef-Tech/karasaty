import { useEffect, useState, type CSSProperties } from "react";
import { exportToSvg } from "@excalidraw/excalidraw";
import { parseScene } from "./scene";
import { getContent, type Node } from "./store";

/* ------------------------------------------------------------ cover presets */

type Pattern = "plain" | "ruled" | "grid" | "dots" | "stripes";

export interface CoverPreset {
  id: string;
  label: string;
  bg: string;
  ink: string; // title colour
  pattern: Pattern;
}

export const PRESETS: CoverPreset[] = [
  // colours of real school-notebook covers, not a UI palette
  { id: "kraft", label: "ورق كرافت", bg: "#b8935f", ink: "#fff", pattern: "plain" },
  { id: "ink", label: "كحلي مسطّر", bg: "#1f3563", ink: "#fff", pattern: "ruled" },
  { id: "ocean", label: "أزرق سماوي مربعات", bg: "#4f7fae", ink: "#fff", pattern: "grid" },
  { id: "teal", label: "زيتي منقّط", bg: "#2f6a68", ink: "#fff", pattern: "dots" },
  { id: "forest", label: "أخضر زجاجي", bg: "#2e5a43", ink: "#fff", pattern: "plain" },
  { id: "sun", label: "مسطردة مقلّم", bg: "#c79a2e", ink: "#2a2112", pattern: "stripes" },
  { id: "coral", label: "طوبي", bg: "#a4492f", ink: "#fff", pattern: "plain" },
  { id: "rose", label: "نبيتي منقّط", bg: "#6e2a35", ink: "#fff", pattern: "dots" },
  { id: "sand", label: "بيج مسطّر", bg: "#e4d8c0", ink: "#3b2f1e", pattern: "ruled" },
  { id: "slate", label: "رصاصي مربعات", bg: "#474d55", ink: "#fff", pattern: "grid" },
  { id: "mint", label: "أخضر فاتح منقّط", bg: "#bcd9c4", ink: "#1f3a2a", pattern: "dots" },
  { id: "grape", label: "برقوقي", bg: "#4d3550", ink: "#fff", pattern: "plain" },
];

const presetById = (id: string) => PRESETS.find((p) => p.id === id) ?? PRESETS[0];

export function presetStyle(p: CoverPreset): CSSProperties {
  const line = "rgb(255 255 255 / 0.16)";
  const dark = "rgb(0 0 0 / 0.08)";
  const c = p.ink === "#fff" ? line : dark;
  const patterns: Record<Pattern, string> = {
    plain: "none",
    ruled: `repeating-linear-gradient(0deg, transparent 0 15px, ${c} 15px 16px)`,
    grid: `linear-gradient(${c} 1px, transparent 1px), linear-gradient(90deg, ${c} 1px, transparent 1px)`,
    dots: `radial-gradient(${c} 1.5px, transparent 1.6px)`,
    stripes: `repeating-linear-gradient(135deg, transparent 0 12px, ${c} 12px 22px)`,
  };
  const size: Record<Pattern, string> = {
    plain: "auto",
    ruled: "auto",
    grid: "16px 16px",
    dots: "14px 14px",
    stripes: "auto",
  };
  return {
    backgroundColor: p.bg,
    backgroundImage: patterns[p.pattern],
    backgroundSize: size[p.pattern],
    color: p.ink,
  };
}

/* ------------------------------------------------------------ thumbnails */

const thumbCache = new Map<string, string>();

/** Renders a page's drawing as an image (cached). */
export function useThumb(page: Node | undefined, theme: "light" | "dark") {
  const key = page ? `${page.id}:${page.rev}:${page.baseMd5 ?? ""}:${theme}` : "";
  const [url, setUrl] = useState(() => thumbCache.get(key) ?? "");
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (!page) return;
    const cached = thumbCache.get(key);
    if (cached) {
      setUrl(cached);
      return;
    }
    let alive = true;
    (async () => {
      const text = await getContent(page.id);
      if (text === undefined) return; // not downloaded yet
      try {
        const s = parseScene(text);
        const visible = s.elements.filter((e) => !e.isDeleted);
        if (!visible.length) {
          if (alive) setEmpty(true);
          return;
        }
        const svg = await exportToSvg({
          elements: visible as never,
          appState: { exportBackground: false, exportWithDarkMode: theme === "dark" } as never,
          files: s.files as never,
          exportPadding: 12,
        });
        const u = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.outerHTML);
        thumbCache.set(key, u);
        if (alive) {
          setUrl(u);
          setEmpty(false);
        }
      } catch (e) {
        console.warn("thumbnail failed", e);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { url, empty, remoteOnly: !!page?.remoteOnly };
}

export function PageThumb({ page, theme }: { page: Node; theme: "light" | "dark" }) {
  const { url, empty, remoteOnly } = useThumb(page, theme);
  if (url) return <img className="thumb" src={url} alt="" loading="lazy" />;
  return (
    <div className="thumb thumb-empty">{remoteOnly ? "لسه على Drive" : empty ? "فاضية" : ""}</div>
  );
}

/* ------------------------------------------------------------ the cover */

/** The white label every Egyptian school notebook has: name + subject. */
function Sticker({ title, category }: { title: string; category?: string }) {
  return (
    <span className="sticker">
      <span className="sticker-name">{title}</span>
      <span className="sticker-line">{category}</span>
    </span>
  );
}

export function Cover({
  notebook,
  firstPage,
  theme,
  cover = notebook.cover ?? "auto",
  coverImage = notebook.coverImage ?? null,
  title = notebook.name,
  category = notebook.category,
  small = false,
}: {
  notebook: Node;
  firstPage?: Node;
  theme: "light" | "dark";
  cover?: string;
  coverImage?: string | null;
  title?: string;
  category?: string;
  small?: boolean;
}) {
  const { url } = useThumb(cover === "auto" ? firstPage : undefined, theme);
  const cls = `cover${small ? " cover-small" : ""}`;

  if (cover === "img" && coverImage) {
    return (
      <span className={cls} style={{ backgroundImage: `url(${coverImage})` }} data-kind="img">
        {!small && <Sticker title={title} category={category} />}
      </span>
    );
  }
  if (cover.startsWith("p:")) {
    return (
      <span className={cls} style={presetStyle(presetById(cover.slice(2)))} data-kind="preset">
        {!small && <Sticker title={title} category={category} />}
      </span>
    );
  }
  // "auto": the first page shows through, name written underneath
  return (
    <span className={`${cls} cover-paper`} data-kind="auto">
      {url && <img src={url} alt="" />}
      {!small && <span className="paper-name">{title}</span>}
    </span>
  );
}

/** Shrink a picked image to a cover-sized JPEG data URL. */
export async function imageToCover(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const max = 720;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}
