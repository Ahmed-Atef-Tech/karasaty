import { describe, expect, it } from "vitest";
import { buildScene, mergeElements, mergeScenes, parseScene, serializeScene } from "./scene";

const el = (id: string, version: number, extra: Record<string, unknown> = {}) => ({
  id,
  version,
  versionNonce: version * 10,
  updated: Date.now(),
  ...extra,
});

describe("mergeElements", () => {
  it("keeps elements added on both devices", () => {
    const merged = mergeElements([el("a", 1)], [el("b", 1)]);
    expect(merged.map((e) => e.id).sort()).toEqual(["a", "b"]);
  });

  it("higher version wins", () => {
    const merged = mergeElements([el("a", 3, { x: 30 })], [el("a", 5, { x: 50 })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].x).toBe(50);
  });

  it("deletion on one device beats an older copy on the other", () => {
    const merged = mergeElements([el("a", 2)], [el("a", 3, { isDeleted: true })]);
    expect(merged[0].isDeleted).toBe(true);
  });

  it("is symmetric (both devices converge)", () => {
    const A = [el("a", 2, { versionNonce: 7, x: 1 }), el("b", 1)];
    const B = [el("a", 2, { versionNonce: 3, x: 2 }), el("c", 4)];
    const ab = mergeElements(A, B);
    const ba = mergeElements(B, A);
    const norm = (l: typeof ab) => JSON.stringify([...l].sort((p, q) => (p.id < q.id ? -1 : 1)));
    expect(norm(ab)).toBe(norm(ba));
  });

  it("orders by fractional index", () => {
    const merged = mergeElements([el("b", 1, { index: "a2" })], [el("a", 1, { index: "a1" })]);
    expect(merged.map((e) => e.id)).toEqual(["a", "b"]);
  });
});

describe("buildScene", () => {
  it("keeps recent tombstones, drops old ones, prunes unused files", () => {
    const now = Date.now();
    const s = buildScene(
      [
        el("a", 1, { isDeleted: true, updated: now - 1000 }),
        el("b", 1, { isDeleted: true, updated: now - 40 * 864e5 }),
        el("img", 1, { type: "image", fileId: "f1" }),
      ],
      { viewBackgroundColor: "#fff", selectedElementIds: { a: true } },
      { f1: { id: "f1" }, f2: { id: "f2" } },
      now,
    );
    expect(s.elements.map((e) => e.id)).toEqual(["a", "img"]);
    expect(Object.keys(s.files)).toEqual(["f1"]);
    expect(s.appState).toEqual({ viewBackgroundColor: "#fff" });
  });

  it("round-trips through JSON", () => {
    const s = buildScene([el("a", 1)], {}, {});
    expect(parseScene(serializeScene(s)).elements[0].id).toBe("a");
  });
});

describe("mergeScenes", () => {
  it("unions binary files", () => {
    const a = { ...parseScene(null), files: { f1: 1 } };
    const b = { ...parseScene(null), files: { f2: 2 } };
    expect(Object.keys(mergeScenes(a, b).files).sort()).toEqual(["f1", "f2"]);
  });

  it("rejects non-excalidraw files", () => {
    expect(() => parseScene('{"hello":1}')).toThrow();
  });
});

describe("tombstone pruning in merge", () => {
  it("drops expired tombstones so devices converge", () => {
    const now = Date.now();
    const old = el("x", 3, { isDeleted: true, updated: now - 40 * 864e5 });
    const local = { ...parseScene(null), elements: [old, el("a", 1)] };
    const remote = { ...parseScene(null), elements: [el("a", 1)] };
    expect(mergeScenes(local, remote, now).elements.map((e) => e.id)).toEqual(["a"]);
  });
});
