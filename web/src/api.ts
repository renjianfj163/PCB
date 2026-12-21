import { t } from "./i18n.ts";
import type {
	AgentMessage,
	Automation,
	AutomationInput,
	BootInfo,
	CompactResult,
	CreateSessionBody,
	DialogAnswer,
	DirListing,
	ExecResult,
	FilePreview,
	FrameCheck,
	DownloadProgress,
	InstallInfo,
	ModelsInfo,
	PageShot,
	Phase,
	PolicyDecision,
	PromptImage,
	RewindResult,
	ShellKind,
	SessionState,
	SessionSummary,
	ShellSettings,
	ThinkingInfo,
	UpdateCheck,
} from "../../shared/protocol.ts";

/**
 * `x-pcb-request` is the CSRF marker the server requires on mutations: a web
 * page on another origin cannot set it without a preflight we never answer.
 */
async function json<T>(path: string, init?: RequestInit): Promise<T> {
	const method = init?.method ?? "GET";
	const response = await fetch(path, {
		...init,
		headers: {
			"content-type": "application/json",
			...(method === "GET" ? {} : { "x-pcb-request": "1" }),
			...(init?.headers ?? {}),
		},
	});
	const text = await response.text();
	const body = text ? (JSON.parse(text) as unknown) : {};
	if (!response.ok) {
		const message = (body as { error?: string }).error ?? `HTTP ${response.status}`;
		throw new Error(t(message));
	}
	return body as T;
}

/** The install route writes one JSON object per line, then closes. */
async function readDownload(
	path: string,
	onProgress: (progress: DownloadProgress) => void,
): Promise<{ ok: true; manual: boolean }> {
	const response = await fetch(path, {
		method: "POST",
		headers: { "content-type": "application/json", "x-pcb-request": "1" },
	});
	if (!response.ok) {
		const text = await response.text();
		let message = `HTTP ${response.status}`;
		try {
			const body = text ? (JSON.parse(text) as { error?: string }) : {};
			if (body.error) message = body.error;
		} catch {
			// A non-JSON error page still becomes the status line above.
		}
		throw new Error(t(message));
	}
	if (!response.body) throw new Error(t("下载失败：没有响应"));

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buf = "";
	let manual: boolean | null = null;
	const take = (line: string) => {
		if (!line) return;
		const event = JSON.parse(line) as
			| { t: "progress"; received: number; total: number | null }
			| { t: "done"; manual: boolean }
			| { t: "error"; error: string };
		if (event.t === "progress") {
			onProgress({
				received: Number(event.received) || 0,
				total: typeof event.total === "number" && event.total > 0 ? event.total : null,
			});
		} else if (event.t === "done") {
			manual = Boolean(event.manual);
		} else if (event.t === "error") {
			throw new Error(t(event.error || "下载中断了"));
		}
	};
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		buf += decoder.decode(value, { stream: true });
		let nl = buf.indexOf("\n");
		while (nl >= 0) {
			take(buf.slice(0, nl).trim());
			buf = buf.slice(nl + 1);
			nl = buf.indexOf("\n");
		}
	}
	buf += decoder.decode();
	if (buf.trim()) take(buf.trim());
	if (manual === null) throw new Error(t("下载中断了"));
	return { ok: true, manual };
}

export const api = {
	boot: () => json<BootInfo>("/api/boot"),

	createSession: (body: CreateSessionBody) =>
		json<{ session: SessionSummary }>("/api/sessions", { method: "POST", body: JSON.stringify(body) }),

	resumeSession: (id: string) => json<{ session: SessionSummary }>(`/api/sessions/${id}/resume`, { method: "POST" }),

	deleteSession: (id: string) => json<{ ok: true }>(`/api/sessions/${id}`, { method: "DELETE" }),

	prompt: (id: string, text: string, images?: PromptImage[]) =>
		json<{ agentInvoked: boolean; queued?: boolean }>(`/api/sessions/${id}/prompt`, {
			method: "POST",
			body: JSON.stringify({ text, ...(images && images.length > 0 ? { images } : {}) }),
		}),

	abort: (id: string) =>
		json<{ ok: true; editorText?: string }>(`/api/sessions/${id}/abort`, { method: "POST" }),

	/** Ask omp to summarize the conversation and free context. */
	compact: (id: string, customInstructions?: string) =>
		json<CompactResult>(`/api/sessions/${id}/compact`, {
			method: "POST",
			body: JSON.stringify(customInstructions ? { customInstructions } : {}),
		}),

	/** Move the conversation leaf back to just before one user message; files stay as they are. */
	rewind: (id: string, entryId: string) =>
		json<RewindResult>(`/api/sessions/${id}/rewind`, { method: "POST", body: JSON.stringify({ entryId }) }),

	setPhase: (id: string, phase: Phase) =>
		json<{ phase: Phase }>(`/api/sessions/${id}/phase`, { method: "POST", body: JSON.stringify({ phase }) }),

	answerDialog: (id: string, dialogId: string, answer: DialogAnswer) =>
		json<{ accepted: boolean }>(`/api/sessions/${id}/dialog`, {
			method: "POST",
			body: JSON.stringify({ id: dialogId, answer }),
		}),

	setModel: (id: string, provider: string, modelId: string) =>
		json<{ ok: true }>(`/api/sessions/${id}/model`, {
			method: "POST",
			body: JSON.stringify({ provider, modelId }),
		}),

	models: (id: string) => json<ModelsInfo>(`/api/sessions/${id}/models`),

	thinking: (id: string) => json<ThinkingInfo>(`/api/sessions/${id}/thinking`),

	/** Model and thinking for the gear card when no conversation is open. */
	shell: () => json<ShellSettings>("/api/shell"),

	setShell: (patch: { model?: { provider: string; id: string }; thinking?: string }) =>
		json<ShellSettings>("/api/shell", { method: "POST", body: JSON.stringify(patch) }),

	setThinking: (id: string, level: string) =>
		json<{ level: string }>(`/api/sessions/${id}/thinking`, {
			method: "POST",
			body: JSON.stringify({ level }),
		}),

	messages: (id: string) => json<{ messages: AgentMessage[] }>(`/api/sessions/${id}/messages`),

	policies: (id: string) =>
		json<{ policies: Array<{ tool: string; decision: PolicyDecision }> }>(`/api/sessions/${id}/policies`),

	state: (id: string) => json<{ state: SessionState }>(`/api/sessions/${id}/state`),

	exportHtml: (id: string) => json<{ path: string }>(`/api/sessions/${id}/export`, { method: "POST" }),

	/** Open this folder in the machine's desktop VS Code. */
	openIde: (cwd: string) =>
		json<{ ok: boolean; reason?: string }>("/api/vscode/open", {
			method: "POST",
			body: JSON.stringify({ cwd }),
		}),

	/** Opens the Windows folder dialog on the server. */
	pickProject: () =>
		json<{ cwd?: string; cancelled?: boolean; projects: string[]; sessions: SessionSummary[] }>(
			"/api/projects/pick",
			{ method: "POST" },
		),

	addProject: (cwd: string) =>
		json<{ projects: string[]; sessions: SessionSummary[] }>("/api/projects", {
			method: "POST",
			body: JSON.stringify({ cwd }),
		}),

	removeProject: (cwd: string) =>
		json<{ projects: string[]; sessions: SessionSummary[] }>("/api/projects", {
			method: "DELETE",
			body: JSON.stringify({ cwd }),
		}),

	/** One folder of the project tree; `path` is relative to `cwd`. */
	listing: (cwd: string, path: string) =>
		json<DirListing>(
			`/api/projects/listing?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`,
		),

	file: (cwd: string, path: string) =>
		json<FilePreview>(`/api/projects/file?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`),

	/** Can this page live in the rail's frame, or does the site forbid it? */
	frameCheck: (target: string) => json<FrameCheck>(`/api/frame/check?url=${encodeURIComponent(target)}`),

	/** A picture of a page, for the sites that refuse to be framed. Slow on purpose: a browser has to start. */
	pageShot: (target: string) => json<PageShot>(`/api/frame/shot?url=${encodeURIComponent(target)}`),

	/** A site this rail may not frame: let the machine's own browser load it as a top-level page. */
	openExternal: (target: string) =>
		json<{ ok: boolean; reason?: string }>("/api/frame/open", {
			method: "POST",
			body: JSON.stringify({ url: target }),
		}),

	/** Drop one session's raw-output buffer; the other sessions keep theirs. */
	clearRaw: (sessionId: string) =>
		json<{ ok: true }>("/api/raw/clear", { method: "POST", body: JSON.stringify({ sessionId }) }),

	/** The user's own command, run in their project folder. */
	exec: (cwd: string, command: string, shell: ShellKind) =>
		json<ExecResult>("/api/exec", { method: "POST", body: JSON.stringify({ cwd, command, shell }) }),

	automations: () => json<{ automations: Automation[] }>("/api/automations"),

	createAutomation: (input: AutomationInput) =>
		json<{ automation: Automation }>("/api/automations", { method: "POST", body: JSON.stringify(input) }),

	updateAutomation: (id: string, input: AutomationInput) =>
		json<{ automation: Automation }>(`/api/automations/${id}`, { method: "PATCH", body: JSON.stringify(input) }),

	deleteAutomation: (id: string) =>
		json<{ ok: true }>(`/api/automations/${id}`, { method: "DELETE" }),

	runAutomation: (id: string) =>
		json<{ session: SessionSummary; automation: Automation }>(`/api/automations/${id}/run`, { method: "POST" }),

	/** Installed package or checkout, with the version each one reports. */
	install: () => json<InstallInfo>("/api/install"),

	/** Reads GitHub's latest release on the server; never throws for "unreadable". */
	checkUpdate: () => json<UpdateCheck>("/api/update/check", { method: "POST" }),

	/** Re-reads the login state from omp, without needing a conversation. */
	refreshAuth: () => json<{ auth: BootInfo["auth"] }>("/api/auth/refresh", { method: "POST" }),

	/**
	 * Downloads the release and starts the installer. `onProgress` fires as bytes
	 * arrive; `manual` means the installer shows its own first screen.
	 */
	installUpdate: (onProgress: (progress: DownloadProgress) => void) => readDownload("/api/update/install", onProgress),

	/** Opens a console running `omp login`. */
	login: () => json<{ ok: true }>("/api/login", { method: "POST" }),

	/** Reveals %LOCALAPPDATA%\PCB\window.log in Explorer. */
	openLog: () => json<{ ok: boolean; path: string }>("/api/log", { method: "POST" }),
};
