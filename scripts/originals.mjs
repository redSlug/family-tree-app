// The original photos live in a private R2 bucket (family-tree-originals), not in git. No Worker is connected to it.
//   up    Run once from your computer after `npx wrangler login`: uploads ./images to the bucket and writes a manifest.
//   down  Run by the Deploy workflow: downloads everything in the manifest into ./images before the build.
// Usage: node scripts/originals.mjs up|down
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const BUCKET = "family-tree-originals";
const DIR = "images";
const MANIFEST = "manifest.json";
const wrangler = (...args) => run("npx", ["wrangler", "r2", "object", ...args, "--remote"], { maxBuffer: 1 << 26 });

function files(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

async function pool(items, n, fn) {
	let next = 0;
	let failed = 0;
	await Promise.all(
		Array.from({ length: n }, async () => {
			while (next < items.length) {
				const item = items[next++];
				// Network blips happen, so each file gets a few tries.
				for (let attempt = 1; ; attempt++) {
					try {
						await fn(item);
						break;
					} catch (e) {
						if (attempt < 4) continue;
						failed++;
						console.error(`FAILED ${item}: ${e.stderr?.toString().trim().split("\n").pop() ?? e.message}`);
						break;
					}
				}
			}
		}),
	);
	if (failed) throw new Error(`${failed} of ${items.length} failed`);
}

async function up() {
	const keys = files(DIR).map((f) => path.relative(DIR, f).split(path.sep).join("/")).filter((k) => !k.endsWith(".DS_Store"));
	console.log(`Uploading ${keys.length} files to ${BUCKET}`);
	await pool(keys, 4, (k) => wrangler("put", `${BUCKET}/${k}`, "--file", path.join(DIR, k)));
	const tmp = path.join(DIR, ".manifest.tmp");
	fs.writeFileSync(tmp, JSON.stringify(keys));
	await wrangler("put", `${BUCKET}/${MANIFEST}`, "--file", tmp, "--content-type", "application/json");
	fs.rmSync(tmp);
	console.log("Done. The deploy can now download them.");
}

async function down() {
	const tmp = "manifest.download.json";
	try {
		await wrangler("get", `${BUCKET}/${MANIFEST}`, "--file", tmp);
	} catch {
		// First deploy, before the photos have been uploaded: carry on without photos instead of failing.
		console.warn("No originals uploaded yet (no manifest). Continuing without photos.");
		return;
	}
	const keys = JSON.parse(fs.readFileSync(tmp, "utf8"));
	fs.rmSync(tmp);
	console.log(`Downloading ${keys.length} originals`);
	await pool(keys, 6, async (k) => {
		fs.mkdirSync(path.dirname(path.join(DIR, k)), { recursive: true });
		await wrangler("get", `${BUCKET}/${k}`, "--file", path.join(DIR, k));
	});
	console.log("Done");
}

const cmd = process.argv[2];
if (cmd === "up") await up();
else if (cmd === "down") await down();
else {
	console.error("Usage: node scripts/originals.mjs up|down");
	process.exit(1);
}
