// Creates what the two Workers need in the Cloudflare account (only what is missing) and writes their deploy configs.
// Run by the "Deploy" GitHub workflow; nothing here is meant to be run from a laptop. It only ever creates, never deletes
// or renames, so it is safe to run again. It talks to Cloudflare's REST API with CLOUDFLARE_API_TOKEN.
//
// Input (environment variables):
//   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID   token with Workers Scripts, D1 and R2 edit permission, and the account id
//   PUBLIC_NAME, PRIVATE_NAME                     the two Worker names
//   SUBDOMAIN                                     the account's workers.dev subdomain
// Output: .wrangler-public.json and .wrangler-private.json (git-ignored): the wrangler configs with names, ids and addresses.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
export const RESOURCES = { dataBucket: "family-tree-data", logsBucket: "family-tree-logs", originalsBucket: "family-tree-originals", db: "family-tree-db", requestsDb: "family-tree-requests" };

/** wrangler.*.jsonc has comments; strip them (outside of strings) so JSON.parse can read it. */
export function parseJsonc(text) {
	let out = "";
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			let j = i + 1;
			while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
			out += text.slice(i, j + 1);
			i = j;
		} else if (c === "/" && text[i + 1] === "/") {
			while (i < text.length && text[i] !== "\n") i++;
			out += "\n";
		} else if (c === "/" && text[i + 1] === "*") {
			i = text.indexOf("*/", i + 2) + 1;
			if (i === 0) throw new Error("unterminated comment");
		} else out += c;
	}
	return JSON.parse(out);
}

const NAME = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;

export function checkNames({ PUBLIC_NAME, PRIVATE_NAME, SUBDOMAIN }) {
	for (const [k, v] of Object.entries({ PUBLIC_NAME, PRIVATE_NAME, SUBDOMAIN })) {
		if (!NAME.test(v ?? "")) throw new Error(`${k} must be 1 to 40 characters: lowercase letters, digits and dashes, starting and ending with a letter or digit.`);
	}
	if (PUBLIC_NAME === PRIVATE_NAME) throw new Error("PUBLIC_NAME and PRIVATE_NAME must be different Workers.");
	return { publicUrl: `https://${PUBLIC_NAME}.${SUBDOMAIN}.workers.dev`, privateUrl: `https://${PRIVATE_NAME}.${SUBDOMAIN}.workers.dev` };
}

export function cloudflare({ token, accountId, fetchFn }) {
	return async function call(method, path, body) {
		const res = await fetchFn(`${API}/accounts/${accountId}${path}`, {
			method,
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
			body: body ? JSON.stringify(body) : undefined,
		});
		const json = await res.json().catch(() => null);
		if (!res.ok || !json?.success) {
			const why = json?.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") || `HTTP ${res.status}`;
			throw new Error(`Cloudflare API ${method} ${path} failed (${why}). Check the token's permissions in the design doc.`);
		}
		return json;
	};
}

/** { created } for the R2 bucket with this name, creating it if missing. */
export async function ensureBucket(call, name) {
	const list = (await call("GET", "/r2/buckets")).result?.buckets ?? [];
	if (list.some((b) => b.name === name)) return { created: false };
	await call("POST", "/r2/buckets", { name });
	return { created: true };
}

/** { id, created } for the D1 database with this name, creating it if missing. */
export async function ensureD1(call, name) {
	const found = (await call("GET", `/d1/database?name=${encodeURIComponent(name)}`)).result.filter((d) => d.name === name);
	if (found.length > 1) throw new Error(`More than one D1 database is named ${name}; remove the extras.`);
	if (found.length === 1) return { id: found[0].uuid, created: false };
	return { id: (await call("POST", "/d1/database", { name })).result.uuid, created: true };
}

/** The Access application and policies from config/access.json, created or updated so they match the file. */
export function accessBody(cfg, { hostname, adminEmail, idpId }) {
	const include = (names) =>
		names.map((n) => {
			if (n === "admin-email") return { email: { email: adminEmail } };
			if (n === "everyone") return { everyone: {} };
			throw new Error(`Unknown policy include "${n}" in config/access.json`);
		});
	return {
		name: cfg.application.name,
		domain: hostname,
		type: "self_hosted",
		session_duration: cfg.application.session_duration,
		app_launcher_visible: cfg.application.app_launcher_visible ?? false,
		// With a Google sign-in set up it is the only way in, and people go straight to it.
		...(idpId ? { allowed_idps: [idpId], auto_redirect_to_identity: true } : {}),
		policies: cfg.policies.map((p, i) => ({ name: p.name, decision: p.decision, precedence: i + 1, include: include(p.includes) })),
	};
}

/** The Google sign-in method in Access, created or updated from the OAuth client id and secret. Returns its id. */
export async function ensureGoogleIdp(call, { clientId, clientSecret }) {
	const list = (await call("GET", "/access/identity_providers")).result ?? [];
	const found = list.find((i) => i.type === "google");
	const body = { name: "Google", type: "google", config: { client_id: clientId, client_secret: clientSecret } };
	if (found) {
		await call("PUT", `/access/identity_providers/${found.id}`, body);
		return found.id;
	}
	return (await call("POST", "/access/identity_providers", body)).result.id;
}

export async function ensureAccess(call, cfg, { hostname, adminEmail, idpId }) {
	if (!adminEmail) throw new Error("ADMIN_EMAIL is required to set up Access.");
	const apps = (await call("GET", "/access/apps")).result ?? [];
	const existing = apps.find((a) => a.domain === hostname);
	const body = accessBody(cfg, { hostname, adminEmail, idpId });
	if (existing) {
		const updated = (await call("PUT", `/access/apps/${existing.id}`, body)).result;
		return { appId: existing.id, aud: updated?.aud ?? existing.aud, created: false };
	}
	const created = (await call("POST", "/access/apps", body)).result;
	return { appId: created.id, aud: created.aud, created: true };
}

/** Runs each migration ({ name, sql }, one statement each) once, remembering which have run. Returns how many ran now. */
export async function applyMigrations(call, dbId, migrations) {
	const q = (sql, params) => call("POST", `/d1/database/${dbId}/query`, params ? { sql, params } : { sql });
	await q("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
	const done = new Set(((await q("SELECT name FROM _migrations")).result?.[0]?.results ?? []).map((r) => r.name));
	let ran = 0;
	for (const m of migrations) {
		if (done.has(m.name)) continue;
		await q(m.sql);
		await q("INSERT INTO _migrations (name) VALUES (?)", [m.name]);
		ran++;
	}
	return ran;
}

/** The Access team domain, e.g. "name.cloudflareaccess.com". */
export async function accessTeamDomain(call) {
	const org = (await call("GET", "/access/organizations")).result;
	if (!org?.auth_domain) throw new Error("Could not read the Access team domain. Is Zero Trust set up?");
	return org.auth_domain;
}

/** The two deploy configs from the default configs plus the names and resource ids. */
export function buildConfigs(basePublic, basePrivate, { env, dbId, requestsDbId, urls, access }) {
	const pub = structuredClone(basePublic);
	pub.name = env.PUBLIC_NAME;
	pub.vars = { ...pub.vars, SITE_URL: urls.publicUrl, MEMBERS_URL: urls.privateUrl };
	// The public Worker is given no bindings at all (no bucket, no database) until the join page needs one.

	const priv = structuredClone(basePrivate);
	priv.name = env.PRIVATE_NAME;
	priv.vars = { ...priv.vars, SITE_URL: urls.publicUrl, MEMBERS_URL: urls.privateUrl, CONTRIBUTIONS: ["off", "comments", "on"].includes(env.CONTRIBUTIONS) ? env.CONTRIBUTIONS : "off", ...(access ? { ACCESS_TEAM_DOMAIN: access.teamDomain, ACCESS_AUD: access.aud } : {}) };
	priv.r2_buckets = [
		{ binding: "DATA", bucket_name: RESOURCES.dataBucket },
		{ binding: "LOGS", bucket_name: RESOURCES.logsBucket },
	];
	priv.d1_databases = [
		{ binding: "DB", database_name: RESOURCES.db, database_id: dbId },
		{ binding: "REQ_DB", database_name: RESOURCES.requestsDb, database_id: requestsDbId },
	];
	// The local-only fake sign-in must never be part of a deployed config.
	for (const [label, c] of [["public", pub], ["private", priv]]) {
		if (c.vars && "DEV_LOGIN" in c.vars) throw new Error(`The ${label} deploy config must not contain DEV_LOGIN.`);
	}
	return { pub, priv };
}

export async function provision({ env, fetchFn = fetch, read = (p) => fs.readFileSync(p, "utf8"), write = (p, t) => fs.writeFileSync(p, t), log = console.log }) {
	const urls = checkNames(env);
	if (!env.CLOUDFLARE_API_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required.");
	const call = cloudflare({ token: env.CLOUDFLARE_API_TOKEN, accountId: env.CLOUDFLARE_ACCOUNT_ID, fetchFn });

	for (const name of [RESOURCES.dataBucket, RESOURCES.logsBucket, RESOURCES.originalsBucket]) {
		log(`R2 bucket ${name}: ${(await ensureBucket(call, name)).created ? "created" : "already exists"}`);
	}
	const db = await ensureD1(call, RESOURCES.db);
	log(`D1 database ${RESOURCES.db}: ${db.created ? "created" : "already exists"}`);
	const req = await ensureD1(call, RESOURCES.requestsDb);
	log(`D1 database ${RESOURCES.requestsDb}: ${req.created ? "created" : "already exists"}`);

	const sqlFiles = fs.existsSync("migrations") ? fs.readdirSync("migrations").filter((f) => f.endsWith(".sql")).sort().map((f) => ({ name: f, sql: read(`migrations/${f}`) })) : [];
	log(`Database migrations run now: ${await applyMigrations(call, db.id, sqlFiles)} of ${sqlFiles.length}`);

	// Access is applied once Zero Trust has been turned on in the account (ACCESS_ENABLED=true); until then the private Worker
	// still refuses everyone, so nothing is exposed.
	let access;
	if (env.ACCESS_ENABLED === "true") {
		const cfg = JSON.parse(read("config/access.json"));
		const host = new URL(urls.privateUrl).hostname;
		let idpId;
		if (env.OAUTH_GOOGLE_CLIENT_ID && env.OAUTH_GOOGLE_CLIENT_SECRET) {
			idpId = await ensureGoogleIdp(call, { clientId: env.OAUTH_GOOGLE_CLIENT_ID, clientSecret: env.OAUTH_GOOGLE_CLIENT_SECRET });
			log("Google sign-in: set up, and it is now the only way in");
		} else {
			log("Google sign-in: skipped (no OAUTH_GOOGLE_CLIENT_ID / OAUTH_GOOGLE_CLIENT_SECRET yet)");
		}
		const a = await ensureAccess(call, cfg, { hostname: host, adminEmail: env.ADMIN_EMAIL, idpId });
		log(`Access application for ${host}: ${a.created ? "created" : "updated"}`);
		access = { aud: a.aud, teamDomain: await accessTeamDomain(call) };
		// Keep the Access audience tag and team domain out of public logs.
		if (process.env.GITHUB_ACTIONS) for (const v of [access.aud, access.teamDomain]) if (v) console.log(`::add-mask::${v}`);
	} else {
		log("Access: skipped (ACCESS_ENABLED is not true). The private Worker refuses everyone until it is on.");
	}
	const { pub, priv } = buildConfigs(parseJsonc(read("wrangler.public.jsonc")), parseJsonc(read("wrangler.private.jsonc")), {
		env,
		dbId: db.id,
		requestsDbId: req.id,
		urls,
		access,
	});
	write(".wrangler-public.json", JSON.stringify(pub, null, 2) + "\n");
	write(".wrangler-private.json", JSON.stringify(priv, null, 2) + "\n");
	log("Wrote .wrangler-public.json and .wrangler-private.json");
	return { pub, priv, urls };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	provision({ env: process.env }).catch((e) => {
		console.error(`provision failed: ${e.message}`);
		process.exit(1);
	});
}
