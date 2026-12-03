// Offline-first sync engine. IndexedDB is the source of truth on each device,
// Google Drive is the shared copy (folders → Drive folders, notebooks → Drive
// folders with properties, pages → .excalidraw files). Edits are saved
// locally right away and pushed in the background; remote changes are pulled
// and merged element by element.

import * as drive from "./drive";
import { emptyScene, fingerprint, mergeScenes, parseScene, serializeScene } from "./scene";
import {
  allNodes,
  blankNode,
  getContent,
  getNode,
  isCoverDirty,
  isDirty,
  isMetaDirty,
  locked,
  migrateV1,
  mutate,
  needsPush,
  raw,
  stripExt,
  type Kind,
  type Node,
} from "./store";

export type SyncStatus = "idle" | "syncing" | "offline" | "auth" | "error" | "local";

export type SyncEvent =
  | { type: "files" }
  | { type: "remote-update"; id: string }
  | { type: "status"; status: SyncStatus; message?: string };

const listeners = new Set<(e: SyncEvent) => void>();
export function subscribe(fn: (e: SyncEvent) => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function emit(e: SyncEvent) {
  listeners.forEach((l) => l(e));
}

let status: SyncStatus = "local";
let statusMessage = "";
export const getStatus = () => ({ status, message: statusMessage });
function setStatus(s: SyncStatus, message = "") {
  status = s;
  statusMessage = message;
  emit({ type: "status", status: s, message });
}

const EXT = ".excalidraw";
const AUTO_DOWNLOAD_MAX = 5 * 1024 * 1024;
export const LEGACY_NOTEBOOK = "رسومات قديمة";
const emptyText = () => serializeScene(emptyScene());

/* ================================================================ local ops */

function changed() {
  emit({ type: "files" });
  schedulePush(400);
}

export async function createFolder(name: string, parentId: string | null) {
  const n = blankNode("folder", name.trim() || "فولدر جديد", parentId);
  await mutate(n.id, () => n);
  changed();
  return n;
}

export interface NotebookFields {
  name: string;
  category: string;
  cover: string;
  coverImage: string | null;
  parentId: string | null;
}

export async function createNotebook(f: NotebookFields, firstPage?: { name: string; data: string }[]) {
  const nb: Node = {
    ...blankNode("notebook", f.name.trim() || "كراسة جديدة", f.parentId),
    category: f.category.trim(),
    cover: f.cover,
    coverImage: f.coverImage,
    coverRev: f.coverImage ? 1 : 0,
  };
  await mutate(nb.id, () => nb);
  const pages = firstPage?.length ? firstPage : [{ name: "صفحة ١", data: emptyText() }];
  for (const p of pages) await createPage(nb.id, p.name, p.data, false);
  changed();
  return nb;
}

export async function updateNotebook(id: string, f: Partial<NotebookFields>) {
  await mutate(id, (n) => {
    if (!n) return undefined;
    const next = { ...n };
    let meta = false;
    if (f.name !== undefined && f.name.trim() && f.name.trim() !== n.name) {
      next.name = f.name.trim();
      meta = true;
    }
    if (f.category !== undefined && f.category.trim() !== (n.category ?? "")) {
      next.category = f.category.trim();
      meta = true;
    }
    if (f.cover !== undefined && f.cover !== n.cover) {
      next.cover = f.cover;
      meta = true;
    }
    if (f.parentId !== undefined && f.parentId !== n.parentId) {
      next.parentId = f.parentId;
      meta = true;
    }
    if (f.coverImage !== undefined && f.coverImage !== (n.coverImage ?? null)) {
      next.coverImage = f.coverImage;
      next.coverRev = (n.coverRev ?? 0) + 1;
    }
    if (meta) next.metaRev = n.metaRev + 1;
    return next;
  });
  changed();
}

export async function renameNode(id: string, name: string) {
  const clean = stripExt(name.trim());
  if (!clean) return;
  await mutate(id, (n) =>
    n && n.name !== clean ? { ...n, name: clean, metaRev: n.metaRev + 1 } : undefined,
  );
  changed();
}

export async function moveNode(id: string, parentId: string | null) {
  await mutate(id, (n) =>
    n && n.parentId !== parentId ? { ...n, parentId, metaRev: n.metaRev + 1 } : undefined,
  );
  changed();
}

export async function createPage(
  notebookId: string,
  name?: string,
  data?: string,
  notify = true,
): Promise<Node> {
  const siblings = (await allNodes()).filter(
    (n) => n.kind === "page" && n.parentId === notebookId && !n.deleted,
  );
  const order = siblings.reduce((m, n) => Math.max(m, n.order ?? 0), 0) + 1;
  const page: Node = {
    ...blankNode("page", name?.trim() || `صفحة ${(siblings.length + 1).toLocaleString("ar-EG")}`, notebookId),
    order,
  };
  await locked(async () => {
    await raw.putNode(page);
    await raw.putContent(page.id, data ?? emptyText());
  });
  if (notify) changed();
  return page;
}

export async function duplicatePage(id: string) {
  const src = await getNode(id);
  if (!src?.parentId) return null;
  const data = await getContent(id);
  return createPage(src.parentId, `${src.name} (نسخة)`, data ?? emptyText());
}

/** Save drawing content (called by the editor on every change). */
export async function savePage(id: string, data: string) {
  await locked(async () => {
    const n = await getNode(id);
    if (!n) return;
    if ((await getContent(id)) === data) return;
    await raw.putContent(id, data);
    await raw.putNode({ ...n, rev: n.rev + 1, modifiedTime: Date.now(), remoteOnly: false });
  });
  schedulePush();
}

/** Move a page one step earlier (-1) or later (+1) inside its notebook. */
export async function reorderPage(id: string, dir: -1 | 1) {
  const page = await getNode(id);
  if (!page) return;
  const sibs = (await allNodes())
    .filter((n) => n.kind === "page" && n.parentId === page.parentId && !n.deleted)
    .sort(byOrder);
  const i = sibs.findIndex((n) => n.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sibs.length) return;
  [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  // renumber 1..n so orders stay unique even after older collisions
  for (let k = 0; k < sibs.length; k++) {
    const order = k + 1;
    if (sibs[k].order !== order) {
      await mutate(sibs[k].id, (n) => (n ? { ...n, order, metaRev: n.metaRev + 1 } : undefined));
    }
  }
  changed();
}

/** Delete a node and everything inside it. */
export async function deleteNode(id: string) {
  const nodes = await allNodes();
  const kids = descendants(nodes, id);
  await locked(async () => {
    for (const k of kids) {
      await raw.delNode(k.id);
      await raw.delContent(k.id);
    }
    const n = await getNode(id);
    if (!n) return;
    if (n.driveId) await raw.putNode({ ...n, deleted: true });
    else {
      await raw.delNode(id);
      await raw.delContent(id);
    }
  });
  changed();
}

/** Make sure a page's drawing is available locally (downloads if needed). */
export async function ensureDownloaded(id: string): Promise<string | undefined> {
  const local = await getContent(id);
  if (local !== undefined) return local;
  const n = await getNode(id);
  if (!n?.driveId) return emptyText();
  const meta = await drive.getMeta(n.driveId);
  if (!meta) throw new Error("الصفحة دي اتمسحت من Drive");
  const text = await drive.download(n.driveId);
  await locked(async () => {
    const cur = await getNode(id);
    if (!cur || (await getContent(id)) !== undefined) return;
    await raw.putContent(id, text);
    await raw.putNode({ ...cur, baseMd5: meta.md5Checksum ?? null, remoteOnly: false });
  });
  return (await getContent(id)) ?? text;
}

/* ================================================================ tree helpers */

export const byOrder = (a: Node, b: Node) =>
  (a.order ?? 0) - (b.order ?? 0) || a.createdTime - b.createdTime;

export function descendants(nodes: Node[], id: string): Node[] {
  const out: Node[] = [];
  const walk = (pid: string) => {
    for (const n of nodes) {
      if (n.parentId === pid) {
        out.push(n);
        walk(n.id);
      }
    }
  };
  walk(id);
  return out;
}

function depth(nodes: Map<string, Node>, n: Node): number {
  let d = 0;
  let p = n.parentId;
  while (p && d < 50) {
    d++;
    p = nodes.get(p)?.parentId ?? null;
  }
  return d;
}

/* ================================================================ scheduling */

let pushTimer: ReturnType<typeof setTimeout> | undefined;
export function schedulePush(delay = 2000) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void requestSync(), delay);
}

let running: Promise<void> | null = null;
let again = false;

export function requestSync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let rounds = 0;
    do {
      again = false;
      await runSync();
    } while (again && ++rounds < 5);
  })().finally(() => {
    running = null;
  });
  return running;
}

/* ================================================================ the sync */

async function runSync() {
  await adoptOrphans();
  if (!drive.hasValidToken()) {
    setStatus(drive.wasSignedIn() ? "auth" : "local");
    emit({ type: "files" });
    return;
  }
  if (!navigator.onLine) {
    setStatus("offline");
    return;
  }
  setStatus("syncing");
  try {
    const root = await drive.getRootId();
    await pushAll(root);
    await pullAll(root);
    await adoptOrphans();
    setStatus("idle");
  } catch (e) {
    if (e instanceof drive.AuthError) setStatus("auth");
    else if (e instanceof drive.OfflineError) setStatus("offline");
    else setStatus("error", e instanceof Error ? e.message : String(e));
    console.error("[sync]", e);
  }
  emit({ type: "files" });
}

function propsFor(n: Node): Record<string, string | null> {
  if (n.kind === "folder") return { exsync: "folder" };
  if (n.kind === "notebook")
    return {
      exsync: "notebook",
      category: n.category ? n.category.slice(0, 40) : null,
      cover: n.cover ?? "auto",
    };
  return { exsync: "page", order: String(n.order ?? 0) };
}

const driveName = (n: Node) => (n.kind === "page" ? n.name + EXT : n.name);

async function parentDriveId(n: Node, root: string): Promise<string | null> {
  if (!n.parentId) return root;
  return (await getNode(n.parentId))?.driveId ?? null;
}

async function pushAll(root: string) {
  const nodes = await allNodes();
  const map = new Map(nodes.map((n) => [n.id, n]));
  const todo = nodes.filter(needsPush).sort((a, b) => depth(map, a) - depth(map, b));
  for (const n of todo) await pushOne(n.id, root);
}

async function pushOne(id: string, root: string) {
  const n = await getNode(id);
  if (!n) return;

  // deleted locally → Drive trash (a folder takes its contents with it)
  if (n.deleted) {
    if (n.driveId) await drive.trash(n.driveId);
    await mutate(id, () => null);
    return;
  }

  const parent = await parentDriveId(n, root);
  if (!parent) {
    again = true; // parent not on Drive yet, next round
    return;
  }

  // never uploaded → create
  if (!n.driveId) {
    const metaRev = n.metaRev;
    const rev = n.rev;
    let item: drive.DriveItem;
    let content: string | undefined;
    if (n.kind === "page") {
      content = (await getContent(id)) ?? emptyText();
      item = await drive.createFile(driveName(n), parent, drive.EXCALIDRAW_MIME, content, propsFor(n));
    } else {
      item = await drive.createFolder(driveName(n), parent, propsFor(n));
    }
    await locked(async () => {
      const cur = await getNode(id);
      if (!cur) return;
      const sameContent = content === undefined || (await getContent(id)) === content;
      await raw.putNode({
        ...cur,
        driveId: item.id,
        syncedMetaRev: metaRev,
        syncedRev: sameContent ? rev : cur.syncedRev,
        baseMd5: item.md5Checksum ?? null,
      });
    });
    if (n.kind === "notebook" && isCoverDirty(n)) await pushCover(id);
    return;
  }

  // metadata: name, properties, location
  if (isMetaDirty(n)) {
    const remote = await drive.getMeta(n.driveId);
    if (!remote) {
      await forgetDrive(id);
      again = true;
      return;
    }
    const metaRev = n.metaRev;
    const oldParent = remote.parents?.[0];
    await drive.patchMeta(
      n.driveId,
      { name: driveName(n), appProperties: propsFor(n) },
      oldParent !== parent ? { add: parent, remove: oldParent } : undefined,
    );
    await mutate(id, (cur) => (cur ? { ...cur, syncedMetaRev: metaRev } : undefined));
  }

  if (n.kind === "notebook" && isCoverDirty(n)) await pushCover(id);
  if (n.kind === "page" && isDirty(n)) await pushContent(id);
}

/** The Drive copy disappeared: upload everything again as new. */
async function forgetDrive(id: string) {
  await mutate(id, (cur) =>
    cur ? { ...cur, driveId: null, baseMd5: null, syncedRev: -1, syncedMetaRev: -1 } : undefined,
  );
}

async function pushContent(id: string) {
  const n = (await getNode(id))!;
  const remote = await drive.getMeta(n.driveId!);
  if (!remote) {
    await forgetDrive(id);
    again = true;
    return;
  }
  const rev = n.rev;
  const sent = (await getContent(id)) ?? emptyText();
  let content = sent;
  let merged = false;
  if (remote.md5Checksum !== n.baseMd5) {
    // changed on another device since our last sync → merge both sides
    const remoteText = await drive.download(n.driveId!);
    content = serializeScene(mergeScenes(parseScene(sent), parseScene(remoteText)));
    merged = true;
  }
  const res = await drive.updateContent(n.driveId!, content);
  await locked(async () => {
    const cur = await getNode(id);
    if (!cur) return;
    if (cur.rev === rev) {
      await raw.putContent(id, content);
      await raw.putNode({ ...cur, syncedRev: rev, baseMd5: res.md5Checksum ?? null });
    } else {
      // edited again while uploading: keep those edits, stay dirty
      const latest = (await getContent(id)) ?? emptyText();
      await raw.putContent(
        id,
        serializeScene(mergeScenes(parseScene(latest), parseScene(content))),
      );
      await raw.putNode({ ...cur, baseMd5: res.md5Checksum ?? null });
      again = true;
    }
  });
  if (merged) emit({ type: "remote-update", id });
}

function dataUrlToBlob(url: string): Blob {
  const [head, b64] = url.split(",");
  const mime = head.match(/data:([^;]+)/)?.[1] ?? "image/jpeg";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

async function pushCover(id: string) {
  const n = (await getNode(id))!;
  if (!n.driveId) return;
  const coverRev = n.coverRev ?? 0;
  let coverDriveId = n.coverDriveId ?? null;
  let coverMd5: string | null = null;
  if (n.coverImage) {
    const blob = dataUrlToBlob(n.coverImage);
    let item: drive.DriveItem | null = null;
    if (coverDriveId) {
      try {
        item = await drive.updateContent(coverDriveId, blob, blob.type);
      } catch (e) {
        if (!drive.is404(e)) throw e;
      }
    }
    if (!item) {
      item = await drive.createFile("cover.jpg", n.driveId, blob.type, blob, { exsync: "cover" });
    }
    coverDriveId = item.id;
    coverMd5 = item.md5Checksum ?? null;
  } else if (coverDriveId) {
    await drive.trash(coverDriveId);
    coverDriveId = null;
  }
  await mutate(id, (cur) =>
    cur ? { ...cur, coverDriveId, coverMd5, syncedCoverRev: coverRev } : undefined,
  );
}

function kindOf(item: drive.DriveItem): Kind | "cover" | null {
  const k = item.appProperties?.exsync;
  if (k === "folder" || k === "notebook" || k === "page" || k === "cover") return k;
  if (item.name.endsWith(EXT) && item.mimeType !== drive.FOLDER_MIME) return "page"; // v1 file
  return null;
}

async function pullAll(root: string) {
  const items = await drive.listAll();
  const byId = new Map(items.map((i) => [i.id, i]));

  // keep only what lives under our root folder, parents before children
  const depthMemo = new Map<string, number>();
  const depthOf = (item: drive.DriveItem, guard = 0): number => {
    if (depthMemo.has(item.id)) return depthMemo.get(item.id)!;
    let d = -1;
    const p = item.parents?.[0];
    if (p === root) d = 1;
    else if (p && byId.has(p) && guard < 50) {
      const pd = depthOf(byId.get(p)!, guard + 1);
      d = pd < 0 ? -1 : pd + 1;
    }
    depthMemo.set(item.id, d);
    return d;
  };
  const reachable = items
    .filter((i) => i.id !== root && kindOf(i) && depthOf(i) > 0)
    .sort((a, b) => depthOf(a) - depthOf(b));
  const reachableIds = new Set(reachable.map((i) => i.id));

  const locals = await allNodes();
  const byDrive = new Map(locals.filter((l) => l.driveId).map((l) => [l.driveId!, l]));
  const coversSeen = new Set<string>();

  for (const item of reachable) {
    const kind = kindOf(item)!;
    const p = item.parents![0];

    if (kind === "cover") {
      const nb = byDrive.get(p);
      if (!nb || nb.kind !== "notebook") continue;
      coversSeen.add(nb.id);
      const cur = await getNode(nb.id);
      if (!cur || isCoverDirty(cur)) continue;
      if (cur.coverDriveId === item.id && cur.coverMd5 === item.md5Checksum) continue;
      const url = await blobToDataUrl(await drive.downloadBlob(item.id));
      await mutate(nb.id, (c) =>
        c && !isCoverDirty(c)
          ? { ...c, coverImage: url, coverDriveId: item.id, coverMd5: item.md5Checksum ?? null }
          : undefined,
      );
      continue;
    }

    const parentId = p === root ? null : (byDrive.get(p)?.id ?? null);
    const props = item.appProperties ?? {};
    const name = kind === "page" ? stripExt(item.name) : item.name;
    const remoteMeta: Partial<Node> = {
      name,
      parentId,
      ...(kind === "notebook" ? { category: props.category ?? "", cover: props.cover ?? "auto" } : {}),
      ...(kind === "page" ? { order: Number(props.order ?? 0) } : {}),
    };
    const local = byDrive.get(item.id);

    // new on another device
    if (!local) {
      const n: Node = {
        ...blankNode(kind, name, parentId),
        ...remoteMeta,
        driveId: item.id,
        modifiedTime: Date.parse(item.modifiedTime),
        syncedMetaRev: 1,
        syncedRev: kind === "page" ? 1 : 0,
        baseMd5: null,
        remoteOnly: kind === "page",
      };
      // v1 files had no properties: push them once so they get some
      if (!item.appProperties?.exsync) n.syncedMetaRev = 0;
      let text: string | null = null;
      if (kind === "page" && Number(item.size ?? 0) <= AUTO_DOWNLOAD_MAX) {
        text = await drive.download(item.id);
        n.baseMd5 = item.md5Checksum ?? null;
        n.remoteOnly = false;
      }
      await locked(async () => {
        await raw.putNode(n);
        if (text !== null) await raw.putContent(n.id, text);
      });
      byDrive.set(item.id, n);
      continue;
    }
    if (local.deleted) continue;

    // metadata changed elsewhere (local edits win until they're pushed)
    if (!isMetaDirty(local)) {
      await mutate(local.id, (cur) => {
        if (!cur || isMetaDirty(cur)) return undefined;
        const next = { ...cur, ...remoteMeta };
        return JSON.stringify(next) === JSON.stringify(cur) ? undefined : next;
      });
    }

    // drawing changed elsewhere
    if (kind === "page" && item.md5Checksum !== local.baseMd5) {
      if ((await getContent(local.id)) === undefined) continue; // fetched when opened
      const text = await drive.download(item.id);
      await locked(async () => {
        const cur = await getNode(local.id);
        if (!cur) return;
        const remoteScene = parseScene(text);
        const localText = (await getContent(local.id)) ?? emptyText();
        // Always merge instead of replacing: if another device overwrote our
        // last upload, our elements survive and get re-uploaded.
        const merged = mergeScenes(parseScene(localText), remoteScene);
        const differs =
          fingerprint(merged.elements, merged.files) !==
          fingerprint(remoteScene.elements, remoteScene.files);
        const base = {
          ...cur,
          baseMd5: item.md5Checksum ?? null,
          modifiedTime: Date.parse(item.modifiedTime),
        };
        if (isDirty(cur) || differs) {
          await raw.putContent(local.id, serializeScene(merged));
          await raw.putNode({ ...base, rev: cur.rev + (differs ? 1 : 0) });
          again = true;
        } else {
          await raw.putContent(local.id, text);
          await raw.putNode(base);
        }
      });
      emit({ type: "remote-update", id: local.id });
    }
  }

  // custom covers removed on another device
  for (const l of await allNodes()) {
    if (l.kind === "notebook" && l.coverDriveId && !coversSeen.has(l.id) && !isCoverDirty(l)) {
      await mutate(l.id, (c) =>
        c ? { ...c, coverImage: null, coverDriveId: null, coverMd5: null } : undefined,
      );
    }
  }

  // things trashed (or moved out of the library) on another device
  for (const l of await allNodes()) {
    if (!l.driveId || l.deleted || reachableIds.has(l.driveId)) continue;
    if (l.kind === "page" && isDirty(l)) {
      await forgetDrive(l.id); // keep unsynced work, re-upload it
      again = true;
    } else {
      await mutate(l.id, () => null);
    }
  }
}

/**
 * Pages must live inside a notebook, and everything needs an existing parent.
 * Loose pages (from the first version, or whose notebook vanished) are
 * collected in a "رسومات قديمة" notebook.
 */
async function adoptOrphans() {
  await migrateV1();
  const nodes = (await allNodes()).filter((n) => !n.deleted);
  const map = new Map(nodes.map((n) => [n.id, n]));
  let legacy: Node | undefined;
  for (const n of nodes) {
    const parent = n.parentId ? map.get(n.parentId) : undefined;
    if (n.kind === "page") {
      if (parent?.kind === "notebook") continue;
      legacy ??=
        nodes.find((x) => x.kind === "notebook" && !x.parentId && x.name === LEGACY_NOTEBOOK) ??
        (await createNotebookShell());
      await mutate(n.id, (c) =>
        c ? { ...c, parentId: legacy!.id, metaRev: c.metaRev + 1 } : undefined,
      );
    } else if (n.parentId && parent?.kind !== "folder") {
      await mutate(n.id, (c) => (c ? { ...c, parentId: null, metaRev: c.metaRev + 1 } : undefined));
    }
  }
}

async function createNotebookShell() {
  const nb: Node = { ...blankNode("notebook", LEGACY_NOTEBOOK, null), cover: "p:slate" };
  await mutate(nb.id, () => nb);
  return nb;
}

/* ================================================================ triggers */

export function startBackgroundSync() {
  const tick = () => {
    if (document.visibilityState === "visible") void requestSync();
  };
  window.addEventListener("online", tick);
  window.addEventListener("focus", tick);
  document.addEventListener("visibilitychange", tick);
  setInterval(tick, 20_000);
  window.addEventListener("offline", () => setStatus("offline"));
  tick();
}
