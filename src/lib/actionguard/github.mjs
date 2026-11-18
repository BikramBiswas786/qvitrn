// @ts-nocheck
/**
 * GitHub REST adapter. The token is a function argument, never logged.
 * Secret patches are removed before the caller sees them.
 */
import { classifyPath } from "./live.mjs";

const API = "https://api.github.com";

/** @param {string} owner @param {string} repo @param {string} ref */
export function safeName(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.-]{1,100}$/.test(value)) {
    throw Object.assign(new Error(`${label} is not a valid GitHub name.`), { status: 400 });
  }
  return value;
}

/** @param {string} ref */
export function safeRef(ref) {
  if (typeof ref !== "string" || ref.length < 1 || ref.length > 250) {
    throw Object.assign(new Error("Branch, tag, or commit is missing."), { status: 400 });
  }
  if (ref.includes("..") || ref.startsWith("-") || !/^[A-Za-z0-9._/-]+$/.test(ref)) {
    throw Object.assign(new Error("That ref is not accepted."), { status: 400 });
  }
  return ref;
}

/**
 * @param {string | null | undefined} token
 * @param {typeof fetch} [fetchImpl]
 */
export function createGitHubProvider(token, fetchImpl = fetch) {
  async function call(path, options = {}) {
    /** @type {Record<string, string>} */
    const headers = {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "qvitrn-action-guard",
    };
    if (token) headers.authorization = `Bearer ${token}`;
    let response;
    try {
      response = await fetchImpl(`${API}${path}`, {
        method: options.method ?? "GET",
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw Object.assign(new Error("GitHub could not be reached."), { status: 502 });
    }
    const text = await response.text();
    /** @type {any} */
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    if (!response.ok) {
      const message = body?.message ? String(body.message) : `HTTP ${response.status}`;
      const detail = token ? message.split(token).join("[redacted]") : message;
      throw Object.assign(new Error(`GitHub ${response.status}: ${detail}`), { status: response.status });
    }
    return body;
  }

  function mapRepo(repo) {
    return {
      owner: repo.owner?.login ?? "",
      name: repo.name,
      private: Boolean(repo.private),
      visibility: repo.private ? "private" : "public",
      defaultBranch: repo.default_branch ?? "main",
    };
  }

  return {
    call,
    async listRepositories() {
      try {
        const body = await call("/installation/repositories?per_page=100");
        return (body.repositories ?? []).map(mapRepo);
      } catch (error) {
        if (error?.status !== 403 && error?.status !== 401) throw error;
        const body = await call("/user/repos?per_page=100&affiliation=owner,organization_member&visibility=all&sort=updated");
        return (Array.isArray(body) ? body : []).map(mapRepo);
      }
    },
    async getBranches(owner, repo) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const body = await call(`/repos/${owner}/${repo}/branches?per_page=100`);
      return (Array.isArray(body) ? body : []).map((branch) => ({
        name: branch.name,
        sha: branch.commit?.sha ?? "",
      }));
    },
    async getPullRequests(owner, repo) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const body = await call(`/repos/${owner}/${repo}/pulls?state=open&per_page=30`);
      return (Array.isArray(body) ? body : []).map((pull) => ({
        number: pull.number,
        title: String(pull.title ?? ""),
        draft: Boolean(pull.draft),
        baseRef: pull.base?.ref ?? "",
        baseSha: pull.base?.sha ?? "",
        headRef: pull.head?.ref ?? "",
        headSha: pull.head?.sha ?? "",
      }));
    },
    async getRepository(owner, repo) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      return mapRepo(await call(`/repos/${owner}/${repo}`));
    },
    async getCompare(owner, repo, base, head) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const body = await call(`/repos/${owner}/${repo}/compare/${encodeURIComponent(safeRef(base))}...${encodeURIComponent(safeRef(head))}`);
      const files = Array.isArray(body.files) ? body.files : [];
      if (files.length >= 300) {
        throw Object.assign(new Error("GitHub truncated the file list at 300. Refusing to decide on a partial diff."), { status: 422 });
      }
      const baseCommitSha = body.base_commit?.sha ?? "";
      const headFromCommits = Array.isArray(body.commits) && body.commits.length ? body.commits[body.commits.length - 1]?.sha : "";
      const headCommitSha = body.head_commit?.sha || headFromCommits || (body.status === "identical" ? baseCommitSha : "");
      if (!headCommitSha || !baseCommitSha) {
        throw Object.assign(new Error("GitHub did not return the base and head commits."), { status: 502 });
      }
      return {
        baseCommitSha,
        headCommitSha,
        commits: (Array.isArray(body.commits) ? body.commits : []).slice(-20).map((commit) => ({
          sha: commit.sha ?? "",
          message: String(commit.commit?.message ?? commit.message ?? "").split("\n")[0],
          author: commit.commit?.author?.name || commit.author?.login || "",
          parents: (commit.parents ?? []).map((parent) => parent.sha ?? parent),
          paths: [],
        })),
        files: files.map((file) => {
          const secret = classifyPath(file.filename) === "secret";
          return {
            path: file.filename,
            status: file.status,
            blobSha: file.sha ?? "",
            previousPath: file.previous_filename ?? "",
            contentOmitted: secret,
            patch: secret ? "" : String(file.patch ?? ""),
          };
        }),
      };
    },
    async getCommit(owner, repo, ref) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const body = await call(`/repos/${owner}/${repo}/commits/${encodeURIComponent(safeRef(ref))}`);
      return {
        sha: body.sha ?? "",
        parentSha: body.parents?.[0]?.sha ?? "",
        message: String(body.commit?.message ?? "").split("\n")[0],
        author: body.commit?.author?.name || body.author?.login || "",
      };
    },
    async getCommits(owner, repo, ref, limit = 20) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const body = await call(`/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(safeRef(ref))}&per_page=${Math.min(limit, 30)}`);
      return (Array.isArray(body) ? body : []).map((commit) => ({
        sha: commit.sha ?? "",
        message: String(commit.commit?.message ?? "").split("\n")[0],
        author: commit.commit?.author?.name || commit.author?.login || "",
        date: commit.commit?.author?.date || "",
        parents: (commit.parents ?? []).map((parent) => parent.sha),
      }));
    },
    async createReview(owner, repo, pullNumber, payload) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const number = Number(pullNumber);
      if (!Number.isInteger(number) || number < 1) throw Object.assign(new Error("Pull request number is missing."), { status: 400 });
      const body = await call(`/repos/${owner}/${repo}/pulls/${number}/reviews`, { method: "POST", body: payload });
      return { id: body.id, url: body.html_url ?? "", state: body.state ?? payload.event };
    },
    async createCheckRun(owner, repo, payload) {
      safeName(owner, "Owner");
      safeName(repo, "Repository");
      const body = await call(`/repos/${owner}/${repo}/check-runs`, { method: "POST", body: payload });
      return { id: body.id, url: body.html_url ?? "", name: body.name ?? payload.name };
    },
  };
}
