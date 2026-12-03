import { afterEach, describe, expect, it, vi } from "vitest";

import { isPdfWithinLimit, MAX_PDF_BYTES, uploadFile } from "./file-upload";

afterEach(() => vi.unstubAllGlobals());

describe("isPdfWithinLimit", () => {
  it("accepts a PDF up to 5 MB", () => {
    expect(isPdfWithinLimit(1)).toBe(true);
    expect(isPdfWithinLimit(MAX_PDF_BYTES)).toBe(true);
  });

  it("rejects an empty or oversized PDF", () => {
    expect(isPdfWithinLimit(0)).toBe(false);
    expect(isPdfWithinLimit(MAX_PDF_BYTES + 1)).toBe(false);
    expect(isPdfWithinLimit(Number.NaN)).toBe(false);
  });
});

describe("uploadFile", () => {
  it("PUTs the blob to the signed URL with its content type", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const blob = new Blob(["audio"], { type: "audio/webm" });

    await uploadFile("https://storage.example/signed", blob);

    expect(fetchMock).toHaveBeenCalledWith("https://storage.example/signed", {
      method: "PUT",
      headers: { "content-type": "audio/webm", "x-upsert": "true" },
      body: blob,
    });
  });

  it("throws when Storage rejects the upload", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 403 })),
    );

    await expect(uploadFile("https://storage.example/signed", new Blob(["audio"]))).rejects.toThrow(
      "403",
    );
  });
});
