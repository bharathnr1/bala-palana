import { describe, expect, it } from "vitest";

import {
  documentExtension,
  documentPath,
  formatBytes,
  isImageDocument,
  MAX_DOCUMENT_BYTES,
} from "./documents";

describe("documentExtension", () => {
  it("maps the accepted mime types and rejects anything else", () => {
    expect(documentExtension("image/jpeg")).toBe("jpg");
    expect(documentExtension("image/png")).toBe("png");
    expect(documentExtension("image/webp")).toBe("webp");
    expect(documentExtension("application/pdf")).toBe("pdf");
    expect(documentExtension("image/gif")).toBeNull();
    expect(documentExtension("text/html")).toBeNull();
  });
});

describe("documentPath", () => {
  it("follows the bucket layout from 02-schema § Files", () => {
    expect(documentPath("child-1", "doc-1", "application/pdf")).toBe("children/child-1/doc-1.pdf");
    expect(documentPath("child-1", "doc-1", "image/jpeg")).toBe("children/child-1/doc-1.jpg");
  });

  it("has no path for a type the bucket would reject", () => {
    expect(documentPath("child-1", "doc-1", "image/gif")).toBeNull();
  });
});

describe("isImageDocument", () => {
  it("only accepts image mime types", () => {
    expect(isImageDocument("image/png")).toBe(true);
    expect(isImageDocument("application/pdf")).toBe(false);
    expect(isImageDocument(null)).toBe(false);
  });
});

describe("formatBytes", () => {
  it("uses B, KB, MB and GB", () => {
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(MAX_DOCUMENT_BYTES)).toBe("5.0 MB");
    expect(formatBytes(1024 * 1024 * 1024)).toBe("1.00 GB");
    expect(formatBytes(null)).toBe("—");
  });
});
