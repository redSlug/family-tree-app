// Uploads out/ (made by `npm run layers`) to the data bucket, a few files at a time.
// Run by the Deploy workflow with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID set. Uses the private deploy config for the bucket name.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const OUT = "out";
const CONFIG = ".wrangler-private.json";
const TYPES = { ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };

function files(dir) {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

const bucket = JSON.parse(fs.readFileSync(CONFIG, "utf8")).r2_buckets.find((b) => b.binding === "DATA").bucket_name;
const list = files(OUT).map((f) => ({ file: f, key: path.relative(OUT, f).split(path.sep).join("/") }));
console.log(`Uploading ${list.length} files to ${bucket}`);

let next = 0;
let failed = 0;
async function worker() {
	while (next < list.length) {
		const { file, key } = list[next++];
		try {
			await run("npx", ["wrangler", "r2", "object", "put", `${bucket}/${key}`, "--file", file, "--content-type", TYPES[path.extname(file)] ?? "application/octet-stream", "--remote", "-c", CONFIG]);
		} catch (e) {
			failed++;
			console.error(`FAILED ${key}: ${e.stderr?.toString().trim().split("\n").pop() ?? e.message}`);
		}
	}
}
await Promise.all(Array.from({ length: 6 }, worker));
if (failed) {
	console.error(`${failed} of ${list.length} uploads failed`);
	process.exit(1);
}
console.log("Upload complete");
