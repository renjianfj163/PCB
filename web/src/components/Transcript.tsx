import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AgentMessage, SessionState } from "../../../shared/protocol.ts";
import { turnErrorDetail } from "../../../shared/turn-error.ts";
import { imageSources, mergePending, phaseOf, promptImageSrc, userEntryId, userText } from "../adapters.ts";
import { t } from "../i18n.ts";
import { toolLabel } from "../labels.ts";
import { Markdown } from "../markdown.tsx";
import type { PendingUser, ToolActivity } from "../state.ts";

/** The chip in front of a user message: which phase it was sent in. */
const PHASE_LABEL = { plan: "规划", deepplan: "深规划", build: "执行", chat: "聊天" } as const;

function argsSummary(args: unknown): string {
	if (!args || typeof args !== "object") return "";
	const record = args as Record<string, unknown>;
	if (typeof record.command === "string") return record.command;
	if (typeof record.path === "string") return record.path;
	if (typeof record.i === "string") return record.i;
	if (typeof record.query === "string") return record.query;
	if (typeof record.task === "string") return record.task.slice(0, 120);
	return "";
}

function textBlocks(message: AgentMessage): string[] {
	if (!Array.isArray(message.content)) return [];
	return message.content
		.map(block => {
			if (!block || typeof block !== "object") return "";
			const type = "type" in block ? block.type : undefined;
			const text = "text" in block ? block.text : undefined;
			return type === "text" && typeof text === "string" ? text : "";
		})
		.filter(Boolean);
}

function toolCalls(message: AgentMessage): Array<{ id: string; name: string; args: unknown }> {
	if (!Array.isArray(message.content)) return [];
	const calls: Array<{ id: string; name: string; args: unknown }> = [];
	for (const block of message.content) {
		if (!block || typeof block !== "object") continue;
		if (!("type" in block) || block.type !== "toolCall") continue;
		const id = "id" in block && typeof block.id === "string" ? block.id : "";
		const name = "name" in block && typeof block.name === "string" ? block.name : "tool";
		const args = "arguments" in block ? block.arguments : undefined;
		if (id) calls.push({ id, name, args });
	}
	return calls;
}

function IconCopy() {
	return (
		<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
			<rect x="5.5" y="5.5" width="8" height="8" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
			<path
				d="M10.5 5.5v-1a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4.5V10A1.5 1.5 0 0 0 4 11.5h1"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.3"
			/>
		</svg>
	);
}

function IconCopied() {
	return (
		<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
			<path d="M3.2 8.2 6.4 11.4 12.8 4.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** Quiet copy control under a finished message. Nothing to copy means no button. */
function CopyButton({ text }: { text: string }) {
	const [copied, setCopied] = useState(false);
	const timer = useRef<number | null>(null);
	useEffect(
		() => () => {
			if (timer.current !== null) window.clearTimeout(timer.current);
		},
		[],
	);
	if (!text.trim()) return null;
	const label = copied ? t("已复制") : t("复制");
	return (
		<div className="message-actions">
			<button
				type="button"
				className="icon-btn copy-btn"
				title={label}
				aria-label={label}
				onClick={() => {
					void navigator.clipboard.writeText(text).then(
						() => {
							setCopied(true);
							if (timer.current !== null) window.clearTimeout(timer.current);
							timer.current = window.setTimeout(() => setCopied(false), 1500);
						},
						() => {
							// clipboard blocked: the title still says 复制
						},
					);
				}}
			>
				{copied ? <IconCopied /> : <IconCopy />}
			</button>
		</div>
	);
}

export function ToolCard({ tool }: { tool: ToolActivity }) {
	const [open, setOpen] = useState(false);
	const summary = argsSummary(tool.args);
	const output = tool.output.trim();
	return (
		<div className={`tool-card tool-${tool.status}`}>
			<button type="button" className="tool-head" onClick={() => setOpen(value => !value)}>
				<span className="tool-state" aria-hidden>
					{tool.status === "running" ? "◌" : tool.status === "error" ? "✕" : "✓"}
				</span>
				<span className="tool-label">{toolLabel(tool.name)}</span>
				{summary ? <code className="tool-arg">{summary.length > 120 ? `${summary.slice(0, 120)}…` : summary}</code> : null}
				{output ? <span className="tool-more">{open ? t("收起") : t("输出")}</span> : null}
			</button>
			{open && output ? <pre className="tool-output">{output.length > 6000 ? `${output.slice(0, 6000)}\n…` : output}</pre> : null}
		</div>
	);
}

function AssistantMessage({
	message,
	tools,
	streaming,
}: {
	message: AgentMessage;
	tools: Record<string, ToolActivity>;
	streaming: boolean;
}) {
	const calls = toolCalls(message);
	const texts = textBlocks(message);
	const failure = turnErrorDetail(message);
	if (failure !== null) {
		// The provider refused the turn: no text, no tool call. Saying so is the
		// difference between "it is thinking" and "it is broken".
		const errorText = failure ? `${t("模型没有回应")}：${failure}` : t("模型没有回应，也没有说明原因。");
		return (
			<div className="message assistant failed">
				<div className="message-role">{t("助手")}</div>
				<p className="message-error">{errorText}</p>
				<CopyButton text={errorText} />
			</div>
		);
	}
	const thinking = Array.isArray(message.content)
		? message.content
				.map(block => {
					if (!block || typeof block !== "object") return "";
					const type = "type" in block ? block.type : undefined;
					const text = "thinking" in block ? block.text : undefined;
					return type === "thinking" && typeof text === "string" ? text : "";
				})
				.filter(Boolean)
		: [];

	return (
		<div className={`message assistant${streaming ? " streaming" : ""}`}>
			<div className="message-role">
				{t("助手")}
				{streaming ? (
					<>
						<span className="typing-label">{` · ${t("输入中")}`}</span>
						<span className="typing-dots" aria-hidden="true">
							<i />
							<i />
							<i />
						</span>
					</>
				) : null}
			</div>
			{thinking.length > 0 ? (
				<details className="thinking">
					<summary>{t("思考过程")}</summary>
					<pre>{thinking.join("\n\n")}</pre>
				</details>
			) : null}
			{texts.length > 0 ? texts.map((text, index) => <Markdown key={index} text={text} />) : null}
			{calls.map(call => {
				const activity = tools[call.id] ?? { name: call.name, args: call.args, output: "", status: "running" as const };
				return <ToolCard key={call.id} tool={activity} />;
			})}
			{streaming || texts.length === 0 ? null : <CopyButton text={texts.join("\n\n")} />}
		</div>
	);
}

export function Transcript({
	sessionId,
	messages,
	turn,
	live,
	pending,
	outputs,
	tools,
	state,
	sessionAlive,
	replaying,
	canRewind = false,
	onRewind,
}: {
	sessionId: string;
	messages: AgentMessage[];
	turn: AgentMessage[];
	live: AgentMessage | null;
	pending: PendingUser[];
	/** What a slash command printed, in the order it arrived. */
	outputs: string[];
	tools: Record<string, ToolActivity>;
	state: SessionState | undefined;
	sessionAlive: boolean;
	/** True only while a resumed transcript is still being replayed. */
	replaying?: boolean;
	/** The process is alive and no turn is running: a rewind may be attempted. */
	canRewind?: boolean;
	onRewind?: (entryId: string) => void;
}) {
	// One row asks for confirmation at a time; the id is the row's session entry.
	const [confirming, setConfirming] = useState<string | null>(null);
	const scroller = useRef<HTMLDivElement>(null);
	/** Follow the latest line until the reader scrolls up to look at an earlier one. */
	const stick = useRef(true);
	const lastTop = useRef(0);
	const pinning = useRef(false);
	const sessionSeen = useRef(sessionId);
	const pendingSeen = useRef(pending.length);
	// Tool cards grow without a new message. A length is enough to notice that,
	// and stays 0 when this conversation has no tools yet.
	let toolTail = 0;
	for (const tool of Object.values(tools)) toolTail += tool.output.length;

	const pin = (node: HTMLDivElement) => {
		// The assignment scrolls, and that event is not the reader moving.
		pinning.current = true;
		node.scrollTop = node.scrollHeight;
		lastTop.current = node.scrollTop;
		pinning.current = false;
	};

	// Opening a conversation lands on the latest line, including history that
	// arrives a moment later. A turn already in view keeps following the tail.
	useLayoutEffect(() => {
		const node = scroller.current;
		if (!node) return;
		const opened = sessionSeen.current !== sessionId;
		const sent = pending.length > pendingSeen.current;
		sessionSeen.current = sessionId;
		pendingSeen.current = pending.length;
		if (opened || sent) stick.current = true;
		if (stick.current) pin(node);
	}, [sessionId, messages, turn, live, pending, outputs, toolTail]);

	// Pictures take their height after the text, and the tail moves down with them.
	useEffect(() => {
		const node = scroller.current;
		if (!node) return;
		const onLoad = (event: Event) => {
			if (!stick.current || !(event.target instanceof HTMLImageElement)) return;
			pin(node);
		};
		node.addEventListener("load", onLoad, true);
		return () => node.removeEventListener("load", onLoad, true);
	}, []);

	const onScroll = () => {
		const node = scroller.current;
		if (!node || pinning.current) return;
		const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
		const movedUp = node.scrollTop < lastTop.current - 1;
		lastTop.current = node.scrollTop;
		// Still on the tail: keep following. Only leaving it counts as reading above.
		if (distance < 24) stick.current = true;
		else if (movedUp) stick.current = false;
	};
	const seenToolCalls = new Set<string>();
	// Tool results from history give finished cards their output; live frames win.
	const callsById = new Map<string, { id: string; name: string; args: unknown }>();
	const resolved: Record<string, ToolActivity> = {};
	const all = [...messages, ...turn];
	const rows = mergePending(all, pending);
	for (const message of all) {
		for (const call of toolCalls(message)) {
			seenToolCalls.add(call.id);
			callsById.set(call.id, call);
		}
	}
	for (const message of all) {
		if (message.role !== "toolResult") continue;
		const callId = "toolCallId" in message && typeof message.toolCallId === "string" ? message.toolCallId : "";
		if (!callId) continue;
		const name = "toolName" in message && typeof message.toolName === "string" ? message.toolName : "tool";
		resolved[callId] = {
			name,
			args: callsById.get(callId)?.args,
			output: textBlocks(message).join("\n"),
			status: message.isError === true ? "error" : "done",
		};
	}
	for (const [id, activity] of Object.entries(tools)) resolved[id] = activity;

	return (
		<div className="transcript" ref={scroller} onScroll={onScroll}>
			{rows.map((row, index) => {
				if (row.kind === "pending") {
					return (
						<div className="message user" key={`pending-${index}`}>
							<div className="message-role">{t("你")}</div>
							{row.entry.images && row.entry.images.length > 0 ? (
								<div className="user-images">
									{row.entry.images.map((image, at) => (
										<img key={at} src={promptImageSrc(image)} alt={t("图片")} />
									))}
								</div>
							) : null}
							{row.entry.text ? <div className="user-text">{row.entry.text}</div> : null}
							{row.entry.text ? <CopyButton text={row.entry.text} /> : null}
						</div>
					);
				}
				const message = row.message;
				if (message.role === "user") {
					const body = userText(message);
					const phase = phaseOf(message);
					const entryId = userEntryId(message);
					const pictures = imageSources(message);
					return (
						<div className="message user" key={index}>
							<div className="message-role">
								{t("你")}
								{phase ? <span className="phase-chip">{t(PHASE_LABEL[phase])}</span> : null}
							</div>
							{pictures.length > 0 ? (
								<div className="user-images">
									{pictures.map((src, at) => (
										<img key={at} src={src} alt={t("图片")} />
									))}
								</div>
							) : null}
							{body.trim() || entryId ? (
								// The button rides the end of the last line: the text keeps the width,
								// the control sits on its right at the same baseline.
								<div className="user-body">
									{body.trim() ? <div className="user-text">{body}</div> : null}
									{entryId ? (
										<button
											type="button"
											className="rewind-btn"
											disabled={!canRewind}
											title={t("回到这句之前")}
											onClick={() => setConfirming(current => (current === entryId ? null : entryId))}
										>
											<span className="rewind-icon" aria-hidden="true">
												↩
											</span>
											{t("回到这句之前")}
										</button>
									) : null}
								</div>
							) : null}
							{body.trim() ? <CopyButton text={body} /> : null}
							{entryId && confirming === entryId ? (
								<div className="rewind-confirm">
									<p>{t("回到这句之前？这句和后面的对话会离开当前路径，文件不会改。")}</p>
									<div className="rewind-actions">
										<button
											type="button"
											className="secondary"
											onClick={() => {
												setConfirming(null);
												onRewind?.(entryId);
											}}
										>
											{t("确认")}
										</button>
										<button type="button" className="ghost" onClick={() => setConfirming(null)}>
											{t("取消")}
										</button>
									</div>
								</div>
							) : null}
						</div>
					);
				}
				if (message.role === "compactionSummary") {
					const before = typeof message.tokensBefore === "number" ? message.tokensBefore : null;
					const after = typeof message.tokensAfter === "number" ? message.tokensAfter : null;
					const text =
						before !== null && after !== null
							? t("上下文已压缩，从 {before} 收到 {after}。上面的原话还在。", { before, after })
							: t("上下文已压缩。上面的原话还在。");
					return (
						<div className="compaction-mark" role="separator" key={index}>
							<span>{text}</span>
						</div>
					);
				}
				if (message.role === "assistant") {
					return <AssistantMessage key={index} message={message} tools={resolved} streaming={false} />;
				}
				if (message.role === "toolResult") {
					const callId = "toolCallId" in message && typeof message.toolCallId === "string" ? message.toolCallId : "";
					if (callId && seenToolCalls.has(callId)) return null;
					const text = textBlocks(message).join("\n");
					if (!text.trim()) return null;
					return (
						<div className="message tool-result" key={index}>
							<div className="message-role">{t("工具输出")}</div>
							<pre>{text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text}</pre>
						</div>
					);
				}
				return null;
			})}

			{live ? <AssistantMessage message={live} tools={resolved} streaming /> : null}

			{outputs.map((text, index) => (
				<div className="message command-output" key={`output-${index}`}>
					<div className="message-role">{t("命令输出")}</div>
					<pre>{text}</pre>
				</div>
			))}

			{all.length === 0 && !live && pending.length === 0 ? (
				<div className="empty-state">
					<h2>
						{sessionAlive
							? replaying || (state && state.messageCount > 0)
								? t("正在载入这段对话…")
								: t("说一句话开始")
							: t("这个会话已经结束")}
					</h2>
					<p>
						{sessionAlive
							? replaying || (state && state.messageCount > 0)
								? t("omp 正在回放历史，稍等一下。")
								: state?.todos.length
									? t("计划列在右侧。批准之前，助手只会读，不会改。")
									: t("先描述你想做的事，助手会先给出计划，你同意之后它才动手。")
							: t("点下面的「恢复会话」接着聊。")}
					</p>
				</div>
			) : null}
		</div>
	);
}
