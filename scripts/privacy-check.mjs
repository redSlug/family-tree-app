// Audits all git-tracked files in the public app repository to ensure no real email addresses
// or private family names ever enter the repo. Never prints matched secret values to logs.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const BINARY_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".pdf", ".woff", ".woff2", ".ttf"]);
const SKIP_FILES = new Set(["package-lock.json"]);
const GENERIC_WORDS = new Set([
	"side", "sides", "family", "tree", "only", "both", "line", "lines", "branch", "branches",
	"main", "root", "roots", "data", "view", "views", "all", "admin", "public", "private",
	"whole", "story", "stories", "people", "living", "ancestors", "descendants", "relatives",
]);
const ALLOWED_EMAIL_DOMAINS = new Set(["example.com", "example.org", "example.net", "example.test", "test.local", "localhost"]);
const TEST_DUMMY_DOMAIN_RE = /^(?:[a-z]\.[a-z]{1,2}|.+\.test)$/;
const EMAIL_RE = /\b[a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/gi;

function isAllowedEmail(file, domain) {
	if (ALLOWED_EMAIL_DOMAINS.has(domain)) return true;
	return file.startsWith("test/") && TEST_DUMMY_DOMAIN_RE.test(domain);
}

function loadBlockedTerms() {
	const terms = new Set();
	const addTerm = (raw) => {
		const t = raw.trim().toLowerCase();
		if (t.length >= 3 && !GENERIC_WORDS.has(t)) terms.add(t);
	};

	const rawList = process.env.PRIVACY_BLOCKLIST ?? "";
	for (const part of rawList.split(/[\n,;]+/)) addTerm(part);

	const adminEmail = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
	if (adminEmail) {
		addTerm(adminEmail);
		const local = adminEmail.split("@")[0] ?? "";
		if (local.length >= 4) addTerm(local);
	}

	// If the sibling private data repo (or DATA_DIR) is present, also derive side/scope names automatically.
	const candidates = [process.env.DATA_DIR, "../family-tree-data", "family-tree-data"].filter(Boolean);
	for (const dir of candidates) {
		const scopesPath = path.join(dir, "scopes.json");
		try {
			const parsed = JSON.parse(fs.readFileSync(scopesPath, "utf8"));
			for (const sc of parsed.scopes ?? []) {
				for (const field of [sc.id, sc.label, sc.title]) {
					if (typeof field !== "string") continue;
					for (const word of field.split(/[^a-zA-Z]+/)) {
						if (word.length >= 4) addTerm(word);
					}
				}
			}
			break;
		} catch {
			/* sibling data repo not present or unreadable in this environment */
		}
	}

	return [...terms];
}

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
	.split("\0")
	.filter(Boolean);

const blocked = loadBlockedTerms();
let failures = 0;

for (const file of files) {
	if (SKIP_FILES.has(file) || BINARY_EXT.has(path.extname(file).toLowerCase())) continue;
	let text;
	try {
		text = fs.readFileSync(file, "utf8");
	} catch {
		continue;
	}
	const lines = text.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const lower = line.toLowerCase();

		// 1. Block any non-placeholder email address anywhere in tracked files.
		for (const m of line.matchAll(EMAIL_RE)) {
			const domain = (m[1] ?? "").toLowerCase();
			if (!isAllowedEmail(file, domain)) {
				console.error(`FAIL  ${file}:${i + 1}: contains a real email address (use ADMIN_EMAIL secret instead)`);
				failures++;
				break;
			}
		}

		// 2. Block any private name/term from secrets or private scopes (never printing the matched word).
		// In README.md, ignore public https:// links (e.g. blog/screenshot URLs) while still checking prose and emails.
		const termText = file === "README.md" ? lower.replace(/https?:\/\/[^\s)"'>]+/g, "") : lower;
		for (const term of blocked) {
			if (termText.includes(term)) {
				console.error(`FAIL  ${file}:${i + 1}: contains a blocked private term`);
				failures++;
				break;
			}
		}
	}
}

if (failures > 0) {
	console.error(`\nPrivacy check FAILED with ${failures} issue(s).`);
	process.exit(1);
}
console.log(`Privacy check passed (${files.length} tracked files scanned, ${blocked.length} private terms checked).`);
