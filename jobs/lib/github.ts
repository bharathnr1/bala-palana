/**
 * The storage alert issue (05-ops § Nightly job). Uses the ops repo's
 * GITHUB_TOKEN, so no personal access token is needed.
 */

export const STORAGE_ISSUE_TITLE = "Storage above 70%";

type GitHubIssue = {
  number: number;
  title: string;
  pull_request?: unknown;
};

function headers(token: string): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "user-agent": "bala-palana-nightly",
    "x-github-api-version": "2022-11-28",
  };
}

/** GitHub Actions sets GITHUB_API_URL; the default keeps local runs simple. */
export function apiBase(): string {
  return process.env.GITHUB_API_URL ?? "https://api.github.com";
}

export async function findOpenIssueNumber(
  repo: string,
  token: string,
  title: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  // The issues API also returns pull requests, and a busy repo can push the
  // alert past the first page, so keep reading until a short page.
  for (let page = 1; ; page += 1) {
    const response = await fetchImpl(
      `${apiBase()}/repos/${repo}/issues?state=open&per_page=100&page=${page}`,
      { headers: headers(token) },
    );
    if (!response.ok) throw new Error(`GitHub issue list failed: ${response.status}`);

    const issues = (await response.json()) as GitHubIssue[];
    const match = issues.find((issue) => issue.title === title && !issue.pull_request);
    if (match) return match.number;
    if (issues.length < 100) return null;
  }
}

/**
 * Close the alert once storage is back under the threshold, so the open issue
 * keeps meaning "action needed" (05-ops § Monitoring).
 */
export async function closeIssueIfOpen(input: {
  repo: string;
  token: string;
  title: string;
  body: string;
  fetchImpl?: typeof fetch;
}): Promise<"closed" | "none"> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const existing = await findOpenIssueNumber(input.repo, input.token, input.title, fetchImpl);
  if (existing === null) return "none";

  const response = await fetchImpl(`${apiBase()}/repos/${input.repo}/issues/${existing}`, {
    method: "PATCH",
    headers: headers(input.token),
    body: JSON.stringify({ state: "closed", state_reason: "completed", body: input.body }),
  });
  if (!response.ok) throw new Error(`GitHub issue close failed: ${response.status}`);
  return "closed";
}

/** Open the alert, or refresh its body if it is already open. */
export async function openOrUpdateIssue(input: {
  repo: string;
  token: string;
  title: string;
  body: string;
  fetchImpl?: typeof fetch;
}): Promise<"created" | "updated"> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const existing = await findOpenIssueNumber(input.repo, input.token, input.title, fetchImpl);

  if (existing !== null) {
    const response = await fetchImpl(`${apiBase()}/repos/${input.repo}/issues/${existing}`, {
      method: "PATCH",
      headers: headers(input.token),
      body: JSON.stringify({ body: input.body }),
    });
    if (!response.ok) throw new Error(`GitHub issue update failed: ${response.status}`);
    return "updated";
  }

  const response = await fetchImpl(`${apiBase()}/repos/${input.repo}/issues`, {
    method: "POST",
    headers: headers(input.token),
    body: JSON.stringify({ title: input.title, body: input.body }),
  });
  if (!response.ok) throw new Error(`GitHub issue create failed: ${response.status}`);
  return "created";
}
