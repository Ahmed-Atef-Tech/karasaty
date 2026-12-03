// Local, offline-first copy of the library (IndexedDB).
//
// Metadata (folders, notebooks, pages) lives in one small store so the
// library can be listed instantly; drawing content lives in another store and
// is only read when a page is opened or previewed.

import { clear, createStore, del, entries, get, set } from "idb-keyval";

export type Kind = "folder" | "notebook" | "page";

export interface Node {
  id: string;
  kind: Kind;
  /** local id of the parent folder/notebook; null = top of the library */
  parentId: string | null;
  name: string;
  driveId: string | null;
  createdTime: number;
  modifiedTime: number;

  // change counters: something is "dirty" while rev !== syncedRev
  metaRev: number;
  syncedMetaRev: number;
  rev: number; // page content
  syncedRev: number;
  coverRev?: number; // notebook custom cover image
  syncedCoverRev?: number;

  deleted?: boolean;

  // notebook
  category?: string;
  /** "auto" (first page) | "p:<presetId>" | "img" (custom image) */
  cover?: string;
  coverImage?: string | null; // data URL
  coverDriveId?: string | null;
  coverMd5?: string | null;

  // page
  order?: number;
  /** md5 of the Drive content the local copy was last synced with */
  baseMd5?: string | null;
  /** content not downloaded yet */
  remoteOnly?: boolean;
}

export const isDirty = (n: Node) => n.rev !== n.syncedRev;
export const isMetaDirty = (n: Node) => n.metaRev !== n.syncedMetaRev;
export const isCoverDirty = (n: Node) => (n.coverRev ?? 0) !== (n.syncedCoverRev ?? 0);
export const needsPush = (n: Node) =>
  !!n.deleted || !n.driveId || isDirty(n) || isMetaDirty(n) || isCoverDirty(n);

const metaDb = createStore("exsync-nodes", "nodes");
const contentDb = createStore("exsync-content", "content");

export const getNode = (id: string) => get<Node>(id, metaDb);
export const getContent = (id: string) => get<string>(id, contentDb);

export async function allNodes(): Promise<Node[]> {
  return (await entries<string, Node>(metaDb)).map(([, n]) => n);
}

// Every read-modify-write goes through one queue so the editor and the sync
// engine never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
export function locked<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

/** raw writes — only call inside locked() */
export const raw = {
  getNode,
  getContent,
  putNode: (n: Node) => set(n.id, n, metaDb),
  delNode: (id: string) => del(id, metaDb),
  putContent: (id: string, data: string) => set(id, data, contentDb),
  delContent: (id: string) => del(id, contentDb),
};

/** Atomically update one node. Return undefined to leave it, null to delete it. */
export function mutate(
  id: string,
  fn: (n: Node | undefined) => Node | null | undefined,
): Promise<Node | null | undefined> {
  return locked(async () => {
    const next = fn(await getNode(id));
    if (next === null) {
      await raw.delNode(id);
      await raw.delContent(id);
    } else if (next !== undefined) await raw.putNode(next);
    return next;
  });
}

export function newId(prefix = "n") {
  return (
    prefix + "_" + (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now())
  );
}

export function blankNode(kind: Kind, name: string, parentId: string | null): Node {
  const now = Date.now();
  return {
    id: newId(kind[0]),
    kind,
    parentId,
    name,
    driveId: null,
    createdTime: now,
    modifiedTime: now,
    metaRev: 1,
    syncedMetaRev: 0,
    rev: kind === "page" ? 1 : 0,
    syncedRev: 0,
    ...(kind === "notebook" ? { cover: "auto", coverRev: 0, syncedCoverRev: 0 } : {}),
  };
}

export function stripExt(name: string) {
  return name.replace(/\.excalidraw$/i, "");
}

/* ---------------------------------------------- migration from v1 (flat files) */

interface V1File {
  id: string;
  driveId: string | null;
  name: string;
  data: string | null;
  dirty: boolean;
  deleted?: boolean;
  modifiedTime: number;
}

/** Turn drawings saved by the first version into loose pages (adopted later). */
export async function migrateV1(): Promise<number> {
  const old = createStore("excalidraw-sync", "files");
  let list: [IDBValidKey, V1File][] = [];
  try {
    list = await entries<IDBValidKey, V1File>(old);
  } catch {
    return 0;
  }
  if (!list.length) return 0;
  await locked(async () => {
    for (const [, f] of list) {
      if (f.deleted) continue;
      const n: Node = {
        ...blankNode("page", f.name, null),
        driveId: f.driveId,
        modifiedTime: f.modifiedTime,
        syncedRev: f.dirty || !f.driveId ? 0 : 1,
        baseMd5: null,
        remoteOnly: f.data === null,
      };
      await raw.putNode(n);
      if (f.data !== null) await raw.putContent(n.id, f.data);
    }
  });
  await clear(old);
  return list.length;
}
