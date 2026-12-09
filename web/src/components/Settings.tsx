import { useEffect, useState } from "react";
import type { BootInfo, DownloadProgress, InstallInfo, UpdateCheck } from "../../../shared/protocol.ts";
import { loggedInProviders } from "../../../shared/providers.ts";
import { api } from "../api.ts";
import { setLocale, t, useLocale } from "../i18n.ts";
import { setOmpRaw, useOmpRaw } from "../raw.ts";

/**
 * Settings holds only what the package needs: which version runs, whether GitHub
 * has a newer one, whether a model is logged in, where this copy lives, and the
 * one log file the window writes. Nothing here changes project files.
 */
export function Settings({ boot }: { boot: BootInfo | null }) {
	const locale = useLocale();
	const ompRaw = useOmpRaw();
	const [install, setInstall] = useState<InstallInfo | null>(null);
	const [check, setCheck] = useState<UpdateCheck | null>(null);
	const [note, setNote] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState<"check" | "install" | "login" | "log" | null>(null);
	const [progress, setProgress] = useState<DownloadProgress | null>(null);

	useEffect(() => {
		let alive = true;
		void api
			.install()
			.then(info => {
				if (alive) setInstall(info);
			})
			.catch((cause: Error) => {
				if (alive) setError(cause.message);
			});
		return () => {
			alive = false;
		};
	}, []);

	const run = async (kind: "check" | "install" | "login" | "log", work: () => Promise<string | null>) => {
		setBusy(kind);
		setError(null);
		try {
			setNote(await work());
		} catch (cause) {
			setError((cause as Error).message);
		} finally {
			setBusy(null);
		}
	};

	const loggedIn = loggedInProviders(boot?.auth);

	return (
		<div className="settings">
			<div className="page-head">
				<div>
					<h1>{t("设置")}</h1>
					<p>{t("版本、更新、模型登录，以及这份 PCB 装在哪里。")}</p>
				</div>
			</div>

			<section>
				<h2>{t("版本")}</h2>
				<dl>
					<dt>PCB</dt>
					<dd className="mono">{install ? install.version : "—"}</dd>
					<dt>omp</dt>
					<dd className="mono">{boot?.ompVersion || "—"}</dd>
				</dl>
			</section>

			<section>
				<h2>{t("更新")}</h2>
				{check ? (
					<>
						<p className="note">
							{check.error
								? t("读不到 GitHub 上的版本：{s}", { s: check.error })
								: check.hasUpdate
									? t("有新版本 {s}（当前 {c}）。", { s: check.latest ?? "", c: check.current })
									: t("已经是最新版本（{s}）。", { s: check.current })}
						</p>
						{check.hasUpdate && check.notes ? <pre className="notes">{check.notes}</pre> : null}
					</>
				) : (
					<p className="note">{t("检查 GitHub 上的最新正式版；不会在后台自动下载或替换。")}</p>
				)}
				<div className="actions">
					<button
						type="button"
						disabled={busy !== null}
						onClick={() =>
							void run("check", async () => {
								const result = await api.checkUpdate();
								setCheck(result);
								return null;
							})
						}
					>
						{busy === "check" ? t("正在检查…") : t("检查更新")}
					</button>
					{check?.hasUpdate ? (
						<button
							type="button"
							className="primary"
							disabled={busy !== null}
							onClick={() => {
								setProgress({ received: 0, total: null });
								void run("install", async () => {
									try {
										const result = await api.installUpdate(setProgress);
										return result.manual
											? t("已打开安装包：选一个目录完成安装。")
											: t("安装包已在后台启动，它会结束这个窗口并装回同一目录。");
									} finally {
										setProgress(null);
									}
								});
							}}
						>
							{busy === "install" ? t("正在下载…") : t("下载并安装")}
						</button>
					) : null}
				</div>
				{busy === "install" && progress ? <DownloadBar progress={progress} /> : null}
			</section>

			<section>
				<h2>{t("模型")}</h2>
				<dl>
					<dt>{t("登录状态")}</dt>
					<dd>
						{loggedIn.length > 0 ? (
							<ul className="auth-names">
								{loggedIn.map(item => (
									<li key={`${item.provider}\0${item.name}`}>{item.name || item.provider}</li>
								))}
							</ul>
						) : (
							t("还没有登录模型，现在发不出消息。")
						)}
					</dd>
				</dl>
				<div className="actions">
					<button
						type="button"
						disabled={busy !== null}
						onClick={() =>
							void run("login", async () => {
								await api.login();
								return t("已经打开一个登录窗口，在那边完成 omp login。");
							})
						}
					>
						{busy === "login" ? t("正在打开…") : loggedIn.length > 0 ? t("登录其它模型") : t("登录模型")}
					</button>
				</div>
			</section>

			<section>
				<h2>{t("语言")}</h2>
				<div className="config-langs" role="group" aria-label={t("语言")}>
					<button
						type="button"
						className={locale === "zh" ? "active" : undefined}
						aria-pressed={locale === "zh"}
						onClick={() => setLocale("zh")}
					>
						中文
					</button>
					<button
						type="button"
						className={locale === "en" ? "active" : undefined}
						aria-pressed={locale === "en"}
						onClick={() => setLocale("en")}
					>
						English
					</button>
				</div>
			</section>

			<section>
				<h2>{t("调试")}</h2>
				<button
					type="button"
					className={`config-switch${ompRaw ? " active" : ""}`}
					aria-pressed={ompRaw}
					onClick={() => setOmpRaw(!ompRaw)}
				>
					<span>{t("显示 omp 原文")}</span>
					<span className="config-switch-dot" aria-hidden />
				</button>
			</section>

			<section>
				<h2>{t("安装位置")}</h2>
				<dl>
					<dt>{t("目录")}</dt>
					<dd className="mono">{install ? install.dir ?? t("未安装（从源码运行）") : "—"}</dd>
					<dt>{t("日志")}</dt>
					<dd className="mono">{install?.logFile || "—"}</dd>
				</dl>
				<div className="actions">
					<button
						type="button"
						disabled={busy !== null}
						onClick={() =>
							void run("log", async () => {
								await api.openLog();
								return null;
							})
						}
					>
						{t("打开日志")}
					</button>
				</div>
			</section>

			{error ? <p className="note error-text">{error}</p> : null}
			{note ? <p className="note">{note}</p> : null}
		</div>
	);
}

/** Megabytes once the file is large enough to bother; smaller pieces stay in KB. */
function sizeText(bytes: number): string {
	if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	return `${bytes} B`;
}

function DownloadBar({ progress }: { progress: DownloadProgress }) {
	const ratio = progress.total ? Math.min(1, progress.received / progress.total) : null;
	const pct = ratio === null ? null : Math.floor(ratio * 100);
	const caption =
		progress.total !== null
			? t("已下载 {got} / {all}（{pct}%）", {
					got: sizeText(progress.received),
					all: sizeText(progress.total),
					pct: pct ?? 0,
				})
			: progress.received > 0
				? t("已下载 {got}", { got: sizeText(progress.received) })
				: null;
	return (
		<div className="update-progress-block">
			<div
				className={`update-progress${ratio === null ? " indeterminate" : ""}`}
				role="progressbar"
				aria-valuemin={0}
				aria-valuemax={progress.total ?? undefined}
				aria-valuenow={ratio === null ? undefined : progress.received}
				aria-valuetext={caption ?? t("正在下载…")}
				aria-label={t("正在下载…")}
			>
				<div className="update-progress-bar" style={ratio === null ? undefined : { width: `${ratio * 100}%` }} />
			</div>
			{caption ? <p className="note update-progress-label">{caption}</p> : null}
		</div>
	);
}
