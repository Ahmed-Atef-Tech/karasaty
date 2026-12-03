// Scene (de)serialization + conflict-free merge for .excalidraw files.
//
// Excalidraw's own serializeAsJSON() drops deleted elements. We keep them as
// "tombstones" so that a deletion on one device wins over an older copy of the
// same element on another device when the two versions get merged.

export interface SceneElement {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  updated?: number;
  index?: string | null;
  type?: string;
  fileId?: string | null;
  [key: string]: unknown;
}

export interface SceneFile {
  type: "excalidraw";
  version: number;
  source: string;
  elements: SceneElement[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
}

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// appState keys worth persisting in the file (same idea as Excalidraw's "local" export)
const KEPT_APPSTATE_KEYS = [
  "viewBackgroundColor",
  "gridSize",
  "gridStep",
  "gridModeEnabled",
] as const;

export function emptyScene(): SceneFile {
  return {
    type: "excalidraw",
    version: 2,
    source: "excalidraw-sync",
    elements: [],
    appState: { viewBackgroundColor: "#ffffff" },
    files: {},
  };
}

export function parseScene(text: string | null | undefined): SceneFile {
  if (!text) return emptyScene();
  const raw = JSON.parse(text);
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.elements)) {
    throw new Error("الملف ده مش ملف Excalidraw صالح");
  }
  return {
    type: "excalidraw",
    version: 2,
    source: raw.source ?? "excalidraw-sync",
    elements: raw.elements,
    appState: raw.appState ?? {},
    files: raw.files ?? {},
  };
}

export function buildScene(
  elements: readonly SceneElement[],
  appState: Record<string, unknown>,
  files: Record<string, unknown>,
  now = Date.now(),
): SceneFile {
  const keptState: Record<string, unknown> = {};
  for (const k of KEPT_APPSTATE_KEYS) {
    if (appState[k] !== undefined) keptState[k] = appState[k];
  }

  const cleaned = elements
    // drop very old tombstones so files don't grow forever
    .filter((el) => !el.isDeleted || now - (el.updated ?? now) < TOMBSTONE_TTL_MS)
    .map((el) =>
      "lastCommittedPoint" in el ? { ...el, lastCommittedPoint: null } : { ...el },
    );

  // only keep binary files that a visible element still uses
  const usedFileIds = new Set(
    cleaned.filter((el) => !el.isDeleted && el.fileId).map((el) => el.fileId as string),
  );
  const keptFiles: Record<string, unknown> = {};
  for (const [id, f] of Object.entries(files)) {
    if (usedFileIds.has(id)) keptFiles[id] = f;
  }

  return {
    type: "excalidraw",
    version: 2,
    source: "excalidraw-sync",
    elements: cleaned,
    appState: keptState,
    files: keptFiles,
  };
}

export function serializeScene(scene: SceneFile): string {
  return JSON.stringify(scene);
}

/** Cheap fingerprint used to tell whether the drawing actually changed. */
export function fingerprint(
  elements: readonly SceneElement[],
  files: Record<string, unknown> = {},
): string {
  let sum = 0;
  for (const el of elements) sum += el.version + (el.versionNonce % 997);
  return `${elements.length}:${sum}:${Object.keys(files).length}`;
}

/** Pick the winner between two copies of the same element. */
function newer(a: SceneElement, b: SceneElement): SceneElement {
  if (a.version !== b.version) return a.version > b.version ? a : b;
  // same version edited on two devices: deterministic tie-break so every
  // device converges to the same result
  return a.versionNonce <= b.versionNonce ? a : b;
}

/**
 * Element-level 3-way-free merge: union by id, higher version wins.
 * Deletions travel as tombstones (isDeleted + bumped version).
 */
export function mergeElements(
  local: readonly SceneElement[],
  remote: readonly SceneElement[],
): SceneElement[] {
  const byId = new Map<string, SceneElement>();
  const order: string[] = [];
  for (const el of remote) {
    if (!byId.has(el.id)) order.push(el.id);
    byId.set(el.id, el);
  }
  for (const el of local) {
    const other = byId.get(el.id);
    if (!other) {
      order.push(el.id);
      byId.set(el.id, el);
    } else {
      byId.set(el.id, newer(el, other));
    }
  }
  const merged = order.map((id) => byId.get(id)!);

  // Excalidraw >= 0.18 orders elements by fractional `index`. Sort by it when
  // present (stable sort keeps arrival order for ties / missing indices).
  if (merged.every((el) => typeof el.index === "string")) {
    merged.sort((a, b) =>
      (a.index as string) < (b.index as string)
        ? -1
        : (a.index as string) > (b.index as string)
          ? 1
          : 0,
    );
  }
  return merged;
}

export function mergeScenes(
  local: SceneFile,
  remote: SceneFile,
  now = Date.now(),
): SceneFile {
  return {
    ...local,
    // prune expired tombstones here too, so devices don't keep re-adding
    // tombstones the other side already dropped
    elements: mergeElements(local.elements, remote.elements).filter(
      (el) => !el.isDeleted || now - (el.updated ?? now) < TOMBSTONE_TTL_MS,
    ),
    appState: { ...remote.appState, ...local.appState },
    files: { ...remote.files, ...local.files },
  };
}
