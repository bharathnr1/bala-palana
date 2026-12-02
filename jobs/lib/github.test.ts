import { describe, expect, it } from "vitest";

import {
  closeIssueIfOpen,
  findOpenIssueNumber,
  openOrUpdateIssue,
  STORAGE_ISSUE_TITLE,
} from "./github";

type Call = { url: string; method: string };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fakeFetch(
  calls: Call[],
  respond: (url: string, method: string) => Response,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method });
    return respond(url, method);
  }) as typeof fetch;
}

describe("findOpenIssueNumber", () => {
  it("ignores pull requests with the same title", async () => {
    const calls: Call[] = [];
    const fetchImpl = fakeFetch(calls, () =>
      jsonResponse([
        { number: 3, title: STORAGE_ISSUE_TITLE, pull_request: {} },
        { number: 4, title: "Something else" },
      ]),
    );

    expect(await findOpenIssueNumber("o/r", "t", STORAGE_ISSUE_TITLE, fetchImpl)).toBeNull();
  });

  it("keeps reading pages until it finds the alert", async () => {
    const calls: Call[] = [];
    const firstPage = Array.from({ length: 100 }, (_, index) => ({
      number: index + 1,
      title: "Something else",
    }));
    const fetchImpl = fakeFetch(calls, (url) =>
      url.endsWith("page=1")
        ? jsonResponse(firstPage)
        : jsonResponse([{ number: 137, title: STORAGE_ISSUE_TITLE }]),
    );

    expect(await findOpenIssueNumber("o/r", "t", STORAGE_ISSUE_TITLE, fetchImpl)).toBe(137);
    expect(calls.map((call) => call.url.match(/[?&]page=(\d+)/)?.[1])).toEqual(["1", "2"]);
  });
});

describe("closeIssueIfOpen", () => {
  it("closes the open alert and updates its body", async () => {
    const calls: Call[] = [];
    const fetchImpl = fakeFetch(calls, (url, method) =>
      method === "GET"
        ? jsonResponse([{ number: 9, title: STORAGE_ISSUE_TITLE }])
        : jsonResponse({ number: 9 }),
    );

    const outcome = await closeIssueIfOpen({
      repo: "o/r",
      token: "t",
      title: STORAGE_ISSUE_TITLE,
      body: "back below 70%",
      fetchImpl,
    });

    expect(outcome).toBe("closed");
    expect(calls[1]?.method).toBe("PATCH");
    expect(calls[1]?.url.endsWith("/issues/9")).toBe(true);
  });

  it("does nothing when no alert is open", async () => {
    const calls: Call[] = [];
    const fetchImpl = fakeFetch(calls, () => jsonResponse([]));

    const outcome = await closeIssueIfOpen({
      repo: "o/r",
      token: "t",
      title: STORAGE_ISSUE_TITLE,
      body: "back below 70%",
      fetchImpl,
    });

    expect(outcome).toBe("none");
    expect(calls.map((call) => call.method)).toEqual(["GET"]);
  });
});

describe("openOrUpdateIssue", () => {
  it("creates the issue when none is open", async () => {
    const calls: Call[] = [];
    const fetchImpl = fakeFetch(calls, (url) =>
      url.includes("?state=open") ? jsonResponse([]) : jsonResponse({ number: 1 }, 201),
    );

    const outcome = await openOrUpdateIssue({
      repo: "o/r",
      token: "t",
      title: STORAGE_ISSUE_TITLE,
      body: "used 71%",
      fetchImpl,
    });

    expect(outcome).toBe("created");
    expect(calls.map((call) => call.method)).toEqual(["GET", "POST"]);
  });

  it("refreshes the existing issue", async () => {
    const calls: Call[] = [];
    const fetchImpl = fakeFetch(calls, (url, method) =>
      method === "GET"
        ? jsonResponse([{ number: 7, title: STORAGE_ISSUE_TITLE }])
        : jsonResponse({ number: 7 }),
    );

    const outcome = await openOrUpdateIssue({
      repo: "o/r",
      token: "t",
      title: STORAGE_ISSUE_TITLE,
      body: "used 82%",
      fetchImpl,
    });

    expect(outcome).toBe("updated");
    expect(calls[1]?.method).toBe("PATCH");
    expect(calls[1]?.url.endsWith("/issues/7")).toBe(true);
  });
});
