// Daily: counts the people waiting for approval and keeps ONE GitHub issue up to date, so GitHub emails the owner.
// The issue only ever holds a count, never an email address. Run by .github/workflows/approval-notice.yml.
import { RESOURCES, cloudflare } from "./provision.mjs";

export const ISSUE_PREFIX = "Approvals waiting";

/** How many people are waiting, read straight from the database. */
export async function pendingCount(call) {
	const dbs = (await call("GET", `/d1/database?name=${encodeURIComponent(RESOURCES.db)}`)).result ?? [];
	const db = dbs.find((d) => d.name === RESOURCES.db);
	if (!db) throw new Error(`Database ${RESOURCES.db} not found`);
	const out = await call("POST", `/d1/database/${db.uuid}/query`, { sql: "SELECT COUNT(*) AS n FROM access_requests" });
	return Number(out.result?.[0]?.results?.[0]?.n ?? 0);
}

/** What to do with the issue. A repeated, unchanged count stays quiet so a daily run never nags. */
export function plan({ count, open }) {
	if (count === 0) return open ? { action: "close" } : { action: "none" };
	if (!open) return { action: "create" };
	return open.count === count ? { action: "none" } : { action: "update" };
}

const titleFor = (n) => `${ISSUE_PREFIX}: ${n}`;
const countFromTitle = (t) => Number(t.slice(ISSUE_PREFIX.length + 2));

export async function run({ call, gh, owner }) {
	const count = await pendingCount(call);
	const issues = await gh("GET", "/issues?state=open&per_page=100");
	const found = issues.find((i) => !i.pull_request && i.title.startsWith(`${ISSUE_PREFIX}:`));
	const open = found ? { number: found.number, count: countFromTitle(found.title) } : undefined;
	const { action } = plan({ count, open });
	const people = `${count} ${count === 1 ? "person is" : "people are"} waiting for approval.`;
	// The repo may be public, so the issue never names the site's address: the owner knows where the admin page is.
	const body = `${people}\n\nOpen the admin page (/admin on the members site) to approve or dismiss.\n\n@${owner}`;
	if (action === "create") await gh("POST", "/issues", { title: titleFor(count), body });
	if (action === "update") {
		await gh("PATCH", `/issues/${open.number}`, { title: titleFor(count) });
		await gh("POST", `/issues/${open.number}/comments`, { body });
	}
	if (action === "close") {
		await gh("POST", `/issues/${open.number}/comments`, { body: "No one is waiting now." });
		await gh("PATCH", `/issues/${open.number}`, { state: "closed" });
	}
	return { count, action };
}

// Command line: only when run directly (not when imported by tests).
if (import.meta.url === `file://${process.argv[1]}`) {
	const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId, GITHUB_TOKEN, GITHUB_REPOSITORY: repo } = process.env;
	const call = cloudflare({ token, accountId, fetchFn: fetch });
	const gh = async (method, path, body) => {
		const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
			method,
			headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
			body: body ? JSON.stringify(body) : undefined,
		});
		if (!res.ok) throw new Error(`GitHub ${method} ${path} failed: HTTP ${res.status}`);
		return res.status === 204 ? null : res.json();
	};
	const r = await run({ call, gh, owner: repo.split("/")[0] });
	console.log(`${r.count} waiting; issue action: ${r.action}`);
}
