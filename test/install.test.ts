import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { test } from "node:test";
import type { DownloadProgress } from "../shared/protocol.ts";
import { consoleArgs, downloadProgressTransform, downloadRelease } from "../server/install.ts";

const OMP = "C:\\Users\\me\\AppData\\Local\\Programs\\PCB\\omp.exe";

test("a console login keeps every quoted piece a separate argument", () => {
	const argv = consoleArgs(OMP, ["login"]);
	assert.deepEqual(argv, ["/d", "/c", "start", "", OMP, "login"]);
	// The failure this guards: one long string with \" inside, which cmd turns
	// into a program named `\` instead of the login window.
	for (const arg of argv) assert.equal(arg.includes('"'), false, arg);
});

test("extra arguments travel after the program", () => {
	assert.deepEqual(consoleArgs(OMP, ["login", "--help"]), ["/d", "/c", "start", "", OMP, "login", "--help"]);
});

test("a bare command name stays bare so cmd can resolve it on PATH", () => {
	assert.deepEqual(consoleArgs("omp", ["login"]), ["/d", "/c", "start", "", "omp", "login"]);
});

test("progress counts every byte and finishes on the content length", async () => {
	const seen: DownloadProgress[] = [];
	await pipeline(
		Readable.from([Buffer.from("ab"), Buffer.from("cde")]),
		downloadProgressTransform(5, progress => seen.push({ ...progress }), 0),
	);
	assert.deepEqual(
		seen.map(item => item.received),
		[2, 5],
	);
	assert.equal(seen.at(-1)?.total, 5);
});

test("a download reports progress up to the file that was saved", async () => {
	const payload = Buffer.alloc(64 * 1024, 7);
	const server = createServer((req, res) => {
		res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(payload.length) });
		res.end(payload);
	});
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
	const port = (server.address() as AddressInfo).port;
	const folder = mkdtempSync(join(tmpdir(), "pcb-dl-"));
	const file = join(folder, "installer.bin");
	const seen: DownloadProgress[] = [];
	try {
		await downloadRelease(`http://127.0.0.1:${port}/PCB.exe`, file, progress => seen.push({ ...progress }));
		assert.equal(readFileSync(file).length, payload.length);
		assert.equal(seen.at(-1)?.received, payload.length);
		assert.equal(seen.at(-1)?.total, payload.length);
		for (let i = 1; i < seen.length; i++) {
			const prev = seen[i - 1];
			const next = seen[i];
			assert.ok(prev && next && next.received >= prev.received);
		}
	} finally {
		server.close();
		rmSync(folder, { recursive: true, force: true });
	}
});

test("a download without a length still counts bytes and leaves total unknown", async () => {
	const payload = Buffer.from("pcb-update");
	const server = createServer((_req, res) => {
		res.writeHead(200, { "content-type": "application/octet-stream" });
		res.write(payload.subarray(0, 4));
		res.end(payload.subarray(4));
	});
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
	const port = (server.address() as AddressInfo).port;
	const folder = mkdtempSync(join(tmpdir(), "pcb-dl-"));
	const file = join(folder, "installer.bin");
	const seen: DownloadProgress[] = [];
	try {
		await downloadRelease(`http://127.0.0.1:${port}/PCB.exe`, file, progress => seen.push({ ...progress }));
		assert.equal(readFileSync(file).toString(), "pcb-update");
		assert.equal(seen.at(-1)?.received, payload.length);
		assert.equal(seen.at(-1)?.total, null);
		const hinted: DownloadProgress[] = [];
		await downloadRelease(
			`http://127.0.0.1:${port}/PCB.exe`,
			file,
			progress => hinted.push({ ...progress }),
			undefined,
			payload.length,
		);
		assert.equal(hinted.at(-1)?.total, payload.length);
		assert.equal(hinted.at(-1)?.received, payload.length);
	} finally {
		server.close();
		rmSync(folder, { recursive: true, force: true });
	}
});
