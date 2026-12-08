// Foreground, anonymous evidence collection. Importing this module does no I/O.
import { createHash } from 'node:crypto';

const repository = 'Daniel-Parke/PatterStage';
const repositoryId = 1206403867;
const api = `https://api.github.com/repos/${repository}`;
const selected = /^https:\/\/github\.com\/Daniel-Parke\/PatterStage\/pull\/([1-9][0-9]{0,9})$/;
const objectId = /^[0-9a-f]{40}$/;
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const id = value => Number.isSafeInteger(value) && value > 0;
const count = value => Number.isSafeInteger(value) && value >= 0;
const string = value => typeof value === 'string' && value.trim().length > 0;
const sha = value => typeof value === 'string' && objectId.test(value);
const time = value => typeof value === 'string' &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));
const nullable = (value, validate) => value === null || validate(value);
const optional = (value, validate) => value === undefined || nullable(value, validate);
const identity = value => record(value) && id(value.id);
const webUrl = value => typeof value === 'string' && /^https:\/\/github\.com\/\S+$/.test(value);
const apiUrl = value => typeof value === 'string' && /^https:\/\/api\.github\.com\/\S+$/.test(value);
const checkState = value => ['completed', 'in_progress', 'queued', 'requested', 'waiting', 'pending'].includes(value);
const conclusion = value => [
  'action_required', 'cancelled', 'failure', 'neutral', 'skipped', 'stale', 'startup_failure', 'success', 'timed_out',
].includes(value);

function pullRecord(row, number) {
  if (!record(row) || row.number !== number || row.base?.repo?.full_name !== repository ||
      !id(row.id) || row.base.repo.id !== repositoryId ||
      !sha(row.head?.sha) || !sha(row.base.sha) || !string(row.head.ref) || !string(row.base.ref) ||
      !nullable(row.head.repo, identity) || typeof row.draft !== 'boolean' || !time(row.updated_at) ||
      !['open', 'closed'].includes(row.state) || typeof row.merged !== 'boolean' ||
      !nullable(row.merge_commit_sha, sha) || !nullable(row.merged_at, time) ||
      (row.merged ? row.state !== 'closed' || row.merged_at === null || row.merge_commit_sha === null : row.merged_at !== null)) {
    throw new Error('incomplete or mismatched PR identity');
  }
  return {
    id: row.id, number, repositoryId: row.base.repo.id, state: row.state, draft: row.draft,
    head: { sha: row.head.sha, ref: row.head.ref, repositoryId: row.head.repo?.id ?? null },
    base: { sha: row.base.sha, ref: row.base.ref },
    testMergeSha: row.state === 'open' && !row.merged ? row.merge_commit_sha ?? null : null,
    merged: row.merged, mergedAt: row.merged_at ?? null,
    integratedSha: row.merged ? row.merge_commit_sha ?? null : null, updatedAt: row.updated_at,
  };
}

function checks(row, requestedSha) {
  if (!string(row.name) || row.head_sha !== requestedSha || !checkState(row.status) ||
      !nullable(row.conclusion, conclusion) || !nullable(row.started_at, time) ||
      !nullable(row.completed_at, time) || !nullable(row.html_url, webUrl) ||
      !nullable(row.check_suite, identity) || !nullable(row.app, app => identity(app) && optional(app.slug, string))) return null;
  return {
    id: row.id, name: row.name, appId: row.app?.id ?? null, app: row.app?.slug ?? null,
    suiteId: row.check_suite?.id ?? null, reportedSha: row.head_sha,
    status: row.status, conclusion: row.conclusion, startedAt: row.started_at,
    completedAt: row.completed_at, url: row.html_url,
  };
}

function runs(row, requestedSha) {
  if (!id(row.workflow_id) || !optional(row.name, string) || !string(row.event) ||
      !optional(row.run_attempt, id) || !optional(row.check_suite_id, id) || row.head_sha !== requestedSha ||
      !nullable(row.pull_requests, prs => Array.isArray(prs) && prs.every(pr => record(pr) && id(pr.number))) ||
      !nullable(row.status, checkState) || !nullable(row.conclusion, conclusion) ||
      !time(row.updated_at) || !webUrl(row.html_url)) return null;
  return {
    id: row.id, workflowId: row.workflow_id, name: row.name ?? null, event: row.event,
    attempt: row.run_attempt ?? null, suiteId: row.check_suite_id ?? null, reportedSha: row.head_sha,
    // A checkout step can select a different ref. Run metadata identifies the
    // run's head; only evidence from inside the job can establish its checkout.
    testedCheckoutSha: null,
    pullNumbers: row.pull_requests === null ? null : row.pull_requests.map(pr => pr.number),
    status: row.status, conclusion: row.conclusion, updatedAt: row.updated_at, url: row.html_url,
  };
}

function statuses(row) {
  if (!string(row.context) || !['error', 'failure', 'pending', 'success'].includes(row.state) ||
      !nullable(row.creator, identity) || !time(row.updated_at) || !apiUrl(row.url)) return null;
  return {
    id: row.id, context: row.context, state: row.state, publisherId: row.creator?.id ?? null,
    updatedAt: row.updated_at, url: row.url,
  };
}

function reviews(row) {
  if (!['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED', 'PENDING'].includes(row.state) ||
      !nullable(row.user, identity) || !nullable(row.commit_id, sha) || !webUrl(row.html_url) ||
      !(row.state === 'PENDING' ? optional(row.submitted_at, time) : time(row.submitted_at))) return null;
  return {
    id: row.id, state: row.state, reviewerId: row.user?.id ?? null,
    commitSha: row.commit_id, submittedAt: row.submitted_at ?? null, url: row.html_url,
  };
}

export function selectedPullNumber(url) {
  const match = typeof url === 'string' && url.match(selected);
  return match && match[0] === url ? Number(match[1]) : null;
}

export function digestEvidence({ startedAt: _startedAt, observedAt: _observedAt, evidenceDigest: _digest, ...evidence }) {
  return createHash('sha256').update(JSON.stringify(evidence)).digest('hex');
}

export async function readPrSnapshot(url, { fetchImpl = fetch } = {}) {
  const number = selectedPullNumber(url);
  if (number === null) throw new Error('Select a PatterStage GitHub PR URL');
  const source = {
    version: 1, provider: 'github.com', repository, url,
    collectedBy: 'anonymous-rest-get', startedAt: new Date().toISOString(),
  };
  const problems = [];
  let throttled = false;

  async function get(path) {
    if (throttled) throw new Error('collection stopped after provider limit');
    const response = await fetchImpl(api + path, {
      method: 'GET', credentials: 'omit', redirect: 'manual', cache: 'no-store',
      signal: AbortSignal.timeout(10000), headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) {
      throttled = response.status === 429 || (response.status === 403 &&
        (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));
      throw new Error(`HTTP ${response.status}${throttled ? ' (rate limited)' : ''}`);
    }
    return { data: await response.json(), headers: response.headers };
  }

  const pullPath = `/pulls/${number}`;
  async function readPull(phase) {
    try {
      return pullRecord((await get(pullPath)).data, number);
    } catch (error) {
      problems.push({ path: pullPath, phase, reason: error.message });
      return null;
    }
  }

  // Never follow a response URL. Build bounded page requests locally and keep
  // successfully collected rows even if a later page fails.
  async function list(path, field, project, requestedSha) {
    const rows = new Map();
    let expectedCount;
    for (let page = 1; page <= 3; page++) {
      const pagePath = path + (path.includes('?') ? '&' : '?') + `per_page=100&page=${page}`;
      try {
        const { data, headers } = await get(pagePath);
        const items = field ? data?.[field] : data;
        if (!Array.isArray(items)) throw new Error('expected a collection');
        if (field) {
          if (!count(data.total_count)) problems.push({ path: pagePath, reason: 'invalid collection total_count' });
          else if (expectedCount === undefined) expectedCount = data.total_count;
          else if (data.total_count !== expectedCount) problems.push({ path: pagePath, reason: 'collection count changed between pages' });
        }
        let malformed = 0;
        for (const item of items) {
          const evidence = record(item) && id(item.id) ? project(item, requestedSha) : null;
          if (!evidence) malformed++;
          else if (!rows.has(item.id)) rows.set(item.id, evidence);
          else if (JSON.stringify(rows.get(item.id)) !== JSON.stringify(evidence)) {
            problems.push({ path: pagePath, reason: 'conflicting duplicate evidence identity' });
          }
        }
        if (malformed) problems.push({ path: pagePath, reason: `malformed evidence rows: ${malformed}` });
        if (!/rel="next"/.test(headers.get('link') ?? '')) {
          if (field && expectedCount !== undefined && expectedCount !== rows.size) throw new Error('collection count does not match retained rows');
          break;
        }
        if (page === 3) throw new Error('page limit reached');
      } catch (error) {
        problems.push({ path: pagePath, reason: error.message });
        break;
      }
    }
    return Array.from(rows.values()).sort((a, b) => a.id - b.id);
  }

  const pull = await readPull('before');
  const commits = [];
  let reviewRecords = [];
  let observedAfter = null;
  let completeness = 'unavailable';
  if (pull) {
    reviewRecords = await list(`${pullPath}/reviews`, null, reviews);
    const shas = new Set([pull.head.sha]);
    if (pull.testMergeSha) shas.add(pull.testMergeSha);
    for (const sha of shas) {
      commits.push({
        sha,
        checks: await list(`/commits/${sha}/check-runs?filter=all`, 'check_runs', checks, sha),
        statuses: await list(`/commits/${sha}/statuses`, null, statuses),
        runs: await list(`/actions/runs?head_sha=${sha}`, 'workflow_runs', runs, sha),
      });
    }
    observedAfter = await readPull('after');
    completeness = problems.length ? 'partial' : 'complete';
    if (observedAfter && JSON.stringify(pull) !== JSON.stringify(observedAfter)) completeness = 'unstable';
  }
  // Stable across repeated reads of the same evidence. The receiver keeps
  // observation history and records freshness separately from identity.
  const snapshot = {
    ...source, observedAt: new Date().toISOString(), pull, commits,
    reviews: reviewRecords, observedAfter, completeness, problems,
    obligations: { requiredChecks: 'not-requested', reviewPolicy: 'not-requested', stageAcceptance: 'unknown' },
  };
  return { ...snapshot, evidenceDigest: digestEvidence(snapshot) };
}
