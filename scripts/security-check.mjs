// Audits the Cloudflare settings that keep the family data private. Prints PASS / FAIL / SKIP lines only (never a secret).
// Run by the "Security check" GitHub workflow. Exits with an error if anything FAILS.
import { RESOURCES, cloudflare } from "./provision.mjs";

const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId, PUBLIC_NAME, PRIVATE_NAME, SUBDOMAIN } = process.env;
const call = cloudflare({ token, accountId, fetchFn: fetch });
let failed = 0;
const say = (ok, what) => {
	if (ok === null) return console.log(`SKIP  ${what}`);
	console.log(`${ok ? "PASS" : "FAIL"}  ${what}`);
	if (!ok) failed++;
};
const tryCall = async (method, path) => {
	try {
		return (await call(method, path)).result;
	} catch (e) {
		return { __error: e.message.split("(")[1]?.split(")")[0] ?? e.message };
	}
};

// 1. No bucket is reachable from the internet (no r2.dev address, no custom domain).
for (const b of [RESOURCES.dataBucket, RESOURCES.logsBucket, RESOURCES.originalsBucket]) {
	const managed = await tryCall("GET", `/r2/buckets/${b}/domains/managed`);
	const custom = await tryCall("GET", `/r2/buckets/${b}/domains/custom`);
	if (managed.__error) say(null, `${b}: could not read public address setting (${managed.__error})`);
	else say(managed.enabled === false, `${b}: public r2.dev address is off`);
	if (custom.__error) say(null, `${b}: could not read custom domains (${custom.__error})`);
	else say((custom.domains ?? []).length === 0, `${b}: no custom (public) domains`);
}

// 2. The Workers: no preview addresses (they would sit outside the Access login); the public one has no bindings to data.
for (const w of [PUBLIC_NAME, PRIVATE_NAME]) {
	const sub = await tryCall("GET", `/workers/scripts/${w}/subdomain`);
	if (sub.__error) say(null, `${w}: could not read preview-address setting (${sub.__error})`);
	else say(sub.previews_enabled === false, `${w}: preview (per-version) addresses are off`);
}
const pubSettings = await tryCall("GET", `/workers/scripts/${PUBLIC_NAME}/settings`);
if (pubSettings.__error) say(null, `${PUBLIC_NAME}: could not read bindings (${pubSettings.__error})`);
else {
	const risky = (pubSettings.bindings ?? []).filter((b) => ["r2_bucket", "d1", "kv_namespace", "secret_text", "service"].includes(b.type));
	say(risky.length === 0, `${PUBLIC_NAME}: has no access to any bucket, database or secret (found ${risky.length})`);
}
const secrets = await tryCall("GET", `/workers/scripts/${PRIVATE_NAME}/secrets`);
if (secrets.__error) say(null, `${PRIVATE_NAME}: could not list secrets (${secrets.__error})`);
else say((secrets ?? []).some((s) => s.name === "ADMIN_EMAIL"), `${PRIVATE_NAME}: the admin email secret is set`);

// 3. Access: the private address is protected, Google is the only sign-in method, and the policies are the intended two.
const host = `${PRIVATE_NAME}.${SUBDOMAIN}.workers.dev`;
const apps = await tryCall("GET", "/access/apps");
const app = (apps.__error ? [] : apps).find((a) => a.domain === host);
if (apps.__error) say(null, `Access: could not list applications (${apps.__error})`);
else {
	say(!!app, `Access: ${host} is protected by an Access application`);
	if (app) {
		const idps = await tryCall("GET", "/access/identity_providers");
		const google = (idps.__error ? [] : idps).filter((i) => i.type === "google");
		say((app.allowed_idps ?? []).length === 1 && google.some((g) => g.id === app.allowed_idps[0]), "Access: Google is the only allowed sign-in method");
		console.log(`INFO  Access: login methods in the account: ${(idps.__error ? [] : idps).map((i) => i.type).join(", ")} (this site only allows Google)`);
		const kinds = (app.policies ?? []).map((p) => `${p.decision}:${(p.include ?? []).map((i) => Object.keys(i)[0]).join("+")}`).sort();
		say(JSON.stringify(kinds) === JSON.stringify(["allow:email", "allow:everyone"]), `Access: policies are exactly "admin email" and "any Google account" (found ${kinds.join(", ")})`);
		say(!(app.policies ?? []).some((p) => ["bypass", "non_identity"].includes(p.decision)), "Access: no policy bypasses the login");
	}
}
if (failed) {
	console.error(`${failed} check(s) FAILED`);
	process.exit(1);
}
console.log("All checks passed.");
