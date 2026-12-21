import assert from "node:assert/strict";
import { test } from "node:test";
import { editorTextFromRestoredQueue, idleAfterUserAbort } from "../server/session.ts";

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

test("withdrawn queue lines come back as one composer draft", () => {
	assert.equal(
		editorTextFromRestoredQueue({
			steering: [{ text: "「阶段：执行」\n先停一下" }],
			followUp: [{ text: "「阶段：执行」\n画完PCB，并输出step后就暂停" }, "then check the plot"],
		}),
		"先停一下\n\n画完PCB，并输出step后就暂停\n\nthen check the plot",
	);
	assert.equal(editorTextFromRestoredQueue({ steering: [], followUp: [] }), "");
	assert.equal(editorTextFromRestoredQueue(null), "");
});
