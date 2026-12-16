// Works out each picture's main colour and shape from the thumbnails already in the data bucket and saves them as media-info.json there,
// so the private Worker can give them to the page (a solid box holds the picture's place while it loads). Only pictures not yet listed are looked at.
// Run by the Deploy workflow with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID set. Uses the private deploy config for the bucket name.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const run = promisify(execFile);
const bucket = JSON.parse(fs.readFileSync(".wrangler-private.json", "utf8")).r2_buckets.find((b) => b.binding === "DATA").bucket_name;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "media-info-"));
const get = async (key, file) => run("npx", ["wrangler", "r2", "object", "get", `${bucket}/${key}`, "--file", file, "--remote"]);

const listFile = path.join(tmp, "media-files.json");
try {
	await get("media-files.json", listFile);
} catch {
	console.log("media-files.json is not in the bucket yet; nothing to do");
	process.exit(0);
}
const thumbs = JSON.parse(fs.readFileSync(listFile, "utf8")).filter((f) => f.endsWith(".thumb.webp"));

const infoFile = path.join(tmp, "media-info.json");
let info = {};
try {
	await get("media-info.json", infoFile);
	info = JSON.parse(fs.readFileSync(infoFile, "utf8"));
} catch {
	console.log("no media-info.json yet; starting one");
}

const todo = thumbs.filter((f) => !info[path.basename(f, ".thumb.webp")]);
console.log(`${thumbs.length} thumbnails, ${todo.length} new`);
let failed = 0;
for (let i = 0; i < todo.length; i += 6) {
	await Promise.all(
		todo.slice(i, i + 6).map(async (f) => {
			const id = path.basename(f, ".thumb.webp");
			const file = path.join(tmp, `${id}.webp`);
			try {
				await get(f, file);
				const { width, height } = await sharp(file).metadata();
				const { dominant } = await sharp(file).stats();
				const color = `#${[dominant.r, dominant.g, dominant.b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
				info[id] = { color, ratio: Math.round((width / height) * 1000) / 1000 };
			} catch (e) {
				failed++;
				console.error(`${id}: ${e.message.split("\n")[0]}`);
			}
		}),
	);
}
if (todo.length === 0 || todo.length === failed) {
	console.log("media-info.json is up to date");
} else {
	fs.writeFileSync(infoFile, JSON.stringify(info));
	await run("npx", ["wrangler", "r2", "object", "put", `${bucket}/media-info.json`, "--file", infoFile, "--content-type", "application/json", "--remote"]);
	console.log(`uploaded media-info.json with ${Object.keys(info).length} pictures`);
}
// A few pictures that could not be read are tried again on the next deploy; they just have no colour box until then.
