import { describe, expect, it } from "vitest";

import { findOpenIssueNumber, openOrUpdateIssue, STORAGE_ISSUE_TITLE } from "./github";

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