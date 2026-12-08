import { spawnSync } from "node:child_process";
import { join } from "node:path";

const repository = "Daniel-Parke/PatterStage";
const selectedUrl = `https://github.com/${repository}/pull/9001`;
const command = join(process.cwd(), "scripts", "forge", "read-pr-snapshot.mjs");
const head = "a".repeat(40);
const mergeCandidate = "c".repeat(40);
const timestamp = "2026-12-08T12:00:00Z";
type Fixture = Record<string, { data: unknown; link?: string }>;

function invoke(responseStatus: number, ...args: string[]) {
  return invokeFixture(responseStatus, {}, ...args);
}

function invokeFixture(responseStatus: number, fixture: Fixture, ...args: string[]) {
  // Every request goes through an in-process fixture. No real provider route
  // or caller credentials are available to this child.
  const provider = String.raw`
    import assert from "node:assert/strict";
    const repo = ${JSON.stringify(repository)};
    const fixture = ${JSON.stringify(fixture)};
    const fixed = (key, fallback) => {
      const item = fixture[key];
      return item ? Response.json(item.data, { headers: item.link ? { link: item.link } : {} }) : Response.json(fallback);
    };
    let pullReads = 0;
    const pull = {
      number: 9001, id: 19, state: "open", draft: true, merged: false,
      head: { sha: ${JSON.stringify(head)}, ref: "synthetic-review", repo: { id: 7 } },
      base: { sha: "b".repeat(40), ref: "dev", repo: { id: 1206403867, full_name: repo } },
      merge_commit_sha: ${JSON.stringify(mergeCandidate)}, merged_at: null, updated_at: ${JSON.stringify(timestamp)}
    };

    globalThis.fetch = async (address, request) => {
      const url = new URL(address);
      assert.equal(url.origin, "https://api.github.com");
      assert.ok(url.pathname.startsWith("/repos/" + repo + "/"));
      assert.equal(request.method, "GET");
      assert.equal(request.credentials, "omit");
      assert.equal(request.redirect, "manual");
      assert.equal(new Headers(request.headers).has("authorization"), false);
      if (${responseStatus} === 598) {
        process.stderr.write("Unexpected request for rejected input");
        throw new Error("Unexpected request");
      }
      if (url.pathname.endsWith("/pulls/9001")) {
        if (${responseStatus} === 302) {
          return new Response(null, { status: 302, headers: { location: "https://example.invalid/" } });
        }
        return fixed("pull/" + (++pullReads), pull);
      }
      const page = url.searchParams.get("page");
      assert.ok(["1", "2", "3"].includes(page));
      if (url.pathname.endsWith("/actions/runs")) {
        const sha = url.searchParams.get("head_sha");
        assert.ok([pull.head.sha, pull.merge_commit_sha].includes(sha));
        return fixed("runs/" + (sha === pull.head.sha ? "head" : "merge") + "/" + page, { workflow_runs: [], total_count: 0 });
      }
      if (url.pathname.endsWith("/reviews")) return fixed("reviews/" + page, []);
      const commit = url.pathname.match(/\/commits\/([0-9a-f]{40})\/(check-runs|statuses)$/);
      if (commit) {
        assert.ok([pull.head.sha, pull.merge_commit_sha].includes(commit[1]));
        const key = commit[2] + "/" + (commit[1] === pull.head.sha ? "head" : "merge") + "/" + page;
        return fixed(key, commit[2] === "check-runs" ? { check_runs: [], total_count: 0 } : []);
      }
      throw new Error("Unexpected provider path");
    };
  `;
  const result = spawnSync(process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(provider)}`, command, ...args],
    { encoding: "utf8", timeout: 5000, env: { NODE_ENV: "test", SystemRoot: process.env.SystemRoot } });
  expect(result.error).toBeUndefined();
  return result;
}

const check = {
  id: 21, name: "synthetic check", app: null, check_suite: { id: 9 }, head_sha: head,
  status: "queued", conclusion: null, started_at: null, completed_at: null, html_url: null,
};
const run = {
  id: 31, workflow_id: 12, name: "synthetic workflow", event: "pull_request", run_attempt: 1,
  head_sha: mergeCandidate, pull_requests: null, status: "completed", conclusion: "success",
  updated_at: timestamp, html_url: `https://github.com/${repository}/actions/runs/31`,
};
const status = {
  id: 41, context: "synthetic provider", state: "pending", creator: null, updated_at: timestamp,
  url: `https://api.github.com/repos/${repository}/statuses/${head}`,
};
const review = {
  id: 51, state: "PENDING", user: null, commit_id: head,
  html_url: `${selectedUrl}#pullrequestreview-51`,
};

describe("public PR observation command", () => {
  it("reports the head and possible merge candidate without approving checks or integration", () => {
    const result = invoke(200, selectedUrl);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      completeness: "complete",
      pull: { number: 9001, merged: false, integratedSha: null, head: { sha: head }, testMergeSha: mergeCandidate },
      commits: [{ sha: head }, { sha: mergeCandidate }],
      obligations: { requiredChecks: "not-requested", reviewPolicy: "not-requested", stageAcceptance: "unknown" },
      evidenceDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("keeps documented nulls and separate head and test-merge observations", () => {
    const result = invokeFixture(200, {
      "reviews/1": { data: [review] },
      "check-runs/head/1": { data: { total_count: 1, check_runs: [check] } },
      "statuses/head/1": { data: [status] },
      "runs/merge/1": { data: { total_count: 1, workflow_runs: [run] } },
    }, selectedUrl);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      completeness: "complete", problems: [],
      pull: { base: { sha: "b".repeat(40) }, integratedSha: null },
      reviews: [{ id: 51, reviewerId: null, submittedAt: null }],
      commits: [
        { sha: head, checks: [{ id: 21, appId: null, completedAt: null, reportedSha: head }], statuses: [{ id: 41, publisherId: null }], runs: [] },
        { sha: mergeCandidate, checks: [], statuses: [], runs: [{ id: 31, pullNumbers: null, reportedSha: mergeCandidate, testedCheckoutSha: null }] },
      ],
      obligations: { requiredChecks: "not-requested", reviewPolicy: "not-requested", stageAcceptance: "unknown" },
    });
  });

  it("reports partial/exit 2 for id-only rows and retains good rows after them on the same and next pages", () => {
    const result = invokeFixture(200, {
      "reviews/1": { data: [{ id: 50 }, review] },
      "check-runs/head/1": {
        data: { total_count: 3, check_runs: [{ id: 20 }, check] },
        link: '<https://example.invalid/untrusted-page>; rel="next"',
      },
      "check-runs/head/2": { data: { total_count: 3, check_runs: [{ ...check, id: 22 }] } },
      "statuses/head/1": { data: [{ id: 40 }, status] },
      "runs/merge/1": { data: { total_count: 2, workflow_runs: [{ id: 30 }, run] } },
    }, selectedUrl);
    expect(result.status).toBe(2);
    const out = JSON.parse(result.stdout);
    expect(out).toMatchObject({
      completeness: "partial", reviews: [{ id: 51 }],
      commits: [{ sha: head, checks: [{ id: 21 }, { id: 22 }], statuses: [{ id: 41 }] }, { sha: mergeCandidate, runs: [{ id: 31 }] }],
    });
    expect(out.problems.filter(({ reason }: { reason: string }) => reason === "malformed evidence rows: 1")).toHaveLength(4);
  });

  it.each([undefined, "1", -1, 0])("marks unreliable totals partial while retaining valid workflow rows (%j)", total_count => {
    const result = invokeFixture(200, { "runs/merge/1": { data: { total_count, workflow_runs: [run] } } }, selectedUrl);
    expect(result.status).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({
      completeness: "partial", commits: [{ sha: head }, { sha: mergeCandidate, runs: [{ id: 31 }] }],
      problems: [{ reason: total_count === 0 ? "collection count does not match retained rows" : "invalid collection total_count" }],
    });
  });

  it("rejects wrong-commit rows and reports a malformed selected pull as unavailable", () => {
    const wrongSha = invokeFixture(200, {
      "check-runs/head/1": { data: { total_count: 1, check_runs: [{ ...check, head_sha: mergeCandidate }] } },
      "runs/merge/1": { data: { total_count: 1, workflow_runs: [{ ...run, head_sha: head }] } },
    }, selectedUrl);
    expect(wrongSha.status).toBe(2);
    expect(JSON.parse(wrongSha.stdout)).toMatchObject({
      completeness: "partial", commits: [{ sha: head, checks: [] }, { sha: mergeCandidate, runs: [] }],
    });
    const invalidPull = invokeFixture(200, { "pull/1": { data: { id: 19, number: 9001 } } }, selectedUrl);
    expect(invalidPull.status).toBe(2);
    expect(JSON.parse(invalidPull.stdout)).toMatchObject({ completeness: "unavailable", pull: null, commits: [] });
  });

  it("keeps a provider redirect unavailable and does not report success", () => {
    const result = invoke(302, selectedUrl);
    expect(result.status).toBe(2);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      completeness: "unavailable", pull: null, commits: [], problems: [{ reason: "HTTP 302" }],
    });
  });

  it.each([[], [selectedUrl + "?extra=1"], [selectedUrl.replace("PatterStage", "OtherProject")]])(
    "rejects unavailable or out-of-scope input before any request (%j)",
    (...args) => {
      const result = invoke(598, ...args);
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr.trim()).toMatch(/^(?:Usage: node read-pr-snapshot\.mjs <PR URL>|Select a PatterStage GitHub PR URL)$/);
    },
  );
});
