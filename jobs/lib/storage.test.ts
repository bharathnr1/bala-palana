import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { listBucketObjects, measureStorage } from "./storage";

type Row = {
  id: string | null;
  name: string;
  metadata: { size?: number } | null;
};

/** A fake Storage API: bucket -> prefix -> rows. */
function fakeSupabase(
  tree: Record<string, Record<string, Row[]>>,
  bucketNames: string[],
): SupabaseClient {
  const storage = {
    listBuckets: async () => ({
      data: bucketNames.map((name) => ({ name })),
      error: null,
    }),
    from: (bucket: string) => ({
      list: async (prefix: string) => ({ data: tree[bucket]?.[prefix] ?? [], error: null }),
    }),
  };
  return { storage } as unknown as SupabaseClient;
}

const tree: Record<string, Record<string, Row[]>> = {
  "child-files": {
    "": [
      { id: null, name: "children", metadata: null },
      { id: "f1", name: "readme.txt", metadata: { size: 10 } },
    ],
    "children/": [{ id: null, name: "child-a", metadata: null }],
    "children/child-a/": [{ id: "f2", name: "report.pdf", metadata: { size: 100 } }],
  },
  "feedback-audio": {
    "": [{ id: "f3", name: "note.webm", metadata: { size: 500 } }],
  },
};

describe("listBucketObjects", () => {
  it("walks folders and measures files", async () => {
    const supabase = fakeSupabase(tree, ["child-files"]);
    const objects = await listBucketObjects(supabase, "child-files");

    expect(objects).toHaveLength(2);
    expect(objects).toEqual(
      expect.arrayContaining([
        { path: "readme.txt", size: 10 },
        { path: "children/child-a/report.pdf", size: 100 },
      ]),
    );
  });

  it("treats a missing size as zero", async () => {
    const supabase = fakeSupabase(
      { b: { "": [{ id: "f1", name: "x", metadata: null }] } },
      ["b"],
    );
    expect(await listBucketObjects(supabase, "b")).toEqual([{ path: "x", size: 0 }]);
  });
});

describe("measureStorage", () => {
  it("sums every bucket", async () => {
    const supabase = fakeSupabase(tree, ["child-files", "feedback-audio"]);
    expect(await measureStorage(supabase)).toEqual({
      totalBytes: 610,
      objectCount: 3,
      bucketCount: 2,
    });
  });
});