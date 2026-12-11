import assert from "node:assert/strict";
import { test } from "node:test";
import { idleAfterUserAbort } from "../server/session.ts";

test("a settled, quiet session lets the stop button go", () => {
	assert.equal(
		idleAfterUserAbort({ streaming: false, compacting: false, settled: true, pendingAsync: false, queued: 0 }),
		true,
	);
});

test("streaming or compacting keeps the stop button", () => {
	assert.equal(
		idleAfterUserAbort({ streaming: true, compacting: false, settled: true, pendingAsync: false, queued: 0 }),
		false,
	);
	assert.equal(
		idleAfterUserAbort({ streaming: false, compacting: true, settled: true, pendingAsync: false, queued: 0 }),
		false,
	);
});

test("a queued follow-up or a background job keeps the stop button", () => {
	assert.equal(
		idleAfterUserAbort({ streaming: false, compacting: false, settled: false, pendingAsync: false, queued: 1 }),
		false,
	);
	assert.equal(
		idleAfterUserAbort({ streaming: false, compacting: false, settled: false, pendingAsync: true, queued: 0 }),
		false,
	);
});

test("an idle snapshot with no settle flag still clears the button", () => {
	// The settle frame was missed, and nothing is left that would start another turn.
	assert.equal(
		idleAfterUserAbort({ streaming: false, compacting: false, settled: null, pendingAsync: false, queued: 0 }),
		true,
	);
	assert.equal(
		idleAfterUserAbort({ streaming: false, compacting: false, settled: false, pendingAsync: false, queued: 0 }),
		true,
	);
});
