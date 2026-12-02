import { describe, expect, it } from "vitest";

import { FREE_STORAGE_LIMIT_BYTES, formatBytes, storageStatus } from "./ops";

describe("storageStatus", () => {
  it("flags usage above 70% of the free allowance", () => {
    const status = storageStatus(FREE_STORAGE_LIMIT_BYTES * 0.71);
    expect(status.isAboveThreshold).toBe(true);
    expect(status.percent).toBeCloseTo(71);
  });

  it("does not flag usage at or below 70%", () => {
    expect(storageStatus(FREE_STORAGE_LIMIT_BYTES * 0.7).isAboveThreshold).toBe(false);
    expect(storageStatus(0).isAboveThreshold).toBe(false);
  });

  it("treats a zero limit as full, so a misconfiguration still alerts", () => {
    const status = storageStatus(1, 0);
    expect(status.percent).toBe(100);
    expect(status.isAboveThreshold).toBe(true);
  });
});

describe("formatBytes", () => {
  it("formats sizes without object names", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 ** 3)).toBe("1.0 GB");
  });
});
