/**
 * tgrep Extension for pi coding agent
 * 
 * Fast trigram-indexed grep for large codebases - up to 65x faster than ripgrep.
 * 
 * Commands:
 *   /tgrep-search <pattern>   - Search with tgrep (auto-connects to server)
 *   /tgrep-index              - Build trigram index for current directory
 *   /tgrep-serve              - Start tgrep server (background indexing)
 *   /tgrep-status             - Show index/server status
 *   /tgrep-count              - Count text files
 * 
 * Tools:
 *   tgrep_search  - Fast regex search using trigram index
 *   tgrep_index   - Build/update trigram index
 *   tgrep_serve   - Start search server
 *   tgrep_status  - Check index/server status
 * 
 * Install tgrep: https://github.com/microsoft/tgrep
 *   cargo install --path tgrep-cli
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead } from "@mariozechner/pi-coding-agent";
import { Type } from "typebox";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { writeFile, mkdtemp } from "node:fs/promises";
import { join } from "node:path";

const execAsync = promisify(exec);

// Helper to check if tgrep is available
async function isTgrepAvailable(): Promise<boolean> {
	try {
		await execAsync("tgrep --version 2>/dev/null || tgrep -V 2>/dev/null || cargo run -q --manifest-path ~/.cargo/manifest.toml -- 2>/dev/null || echo 'checking'");
		return true;
	} catch {
		// Try to find it
		try {
			await execAsync("which tgrep || command -v tgrep");
			return true;
		} catch {
			return false;
		}
	}
}

// Helper to run tgrep command
async function runTgrep(args: string[], cwd?: string): Promise<{ stdout: string; stderr: string; code: number }> {
	try {
		const result = await execAsync(`tgrep ${args.join(" ")}`, {
			cwd: cwd || process.cwd(),
			encoding: "utf-8",
			maxBuffer: 50 * 1024 * 1024,
		});
		return { stdout: result.stdout, stderr: result.stderr, code: 0 };
	} catch (err: any) {
		return {
			stdout: err.stdout || "",
			stderr: err.stderr || "",
			code: err.code || 1,
		};
	}
}

// Truncate and save output helper
async function truncateAndSaveOutput(output: string, context: string): Promise<{ text: string; details: any }> {
	const truncation = truncateHead(output, {
		maxLines: DEFAULT_MAX_LINES,
		maxBytes: DEFAULT_MAX_BYTES,
	});

	const matchCount = output.split("\n").filter(l => l.trim()).length;
	const details: any = { matchCount, context };

	if (truncation.truncated) {
		const tempDir = await mkdtemp(join(tmpdir(), "pi-tgrep-"));
		const tempFile = join(tempDir, "output.txt");
		await writeFile(tempFile, output, "utf8");
		
		details.truncated = true;
		details.fullOutputPath = tempFile;
		details.truncatedLines = truncation.totalLines - truncation.outputLines;

		const text = truncation.content + `\n\n[Output truncated: ${truncation.outputLines} of ${truncation.totalLines} lines`;
		return { text, details };
	}

	return { text: truncation.content, details };
}

// ===================== TOOLS =====================

interface TgrepSearchParams {
	pattern: string;
	path?: string;
	case_insensitive?: boolean;
	smart_case?: boolean;
	fixed_strings?: boolean;
	whole_word?: boolean;
	invert_match?: boolean;
	glob?: string;
	file_type?: string;
	max_count?: number;
	count?: boolean;
	files_only?: boolean;
	context?: number;
	after_context?: number;
	before_context?: number;
}

interface TgrepSearchDetails {
	pattern: string;
	path: string;
	matchCount: number;
	context: string;
	truncated?: boolean;
	fullOutputPath?: string;
	truncatedLines?: number;
}

export default function tgrepExtension(pi: ExtensionAPI) {
	// ===================== TOOL: tgrep_search =====================
	pi.registerTool({
		name: "tgrep_search",
		label: "tgrep",
		description: "Fast trigram-indexed search. Up to 65x faster than ripgrep on large repos. Requires tgrep index built first.",
		promptSnippet: "Search code using tgrep for fast trigram-indexed grep",
		promptGuidelines: [
			"Use tgrep_search instead of grep/rg for searching large codebases when speed matters.",
			"Use tgrep_search when searching across many files and performance is critical."
		],
		parameters: Type.Object({
			pattern: Type.String({ description: "Regex pattern to search for" }),
			path: Type.Optional(Type.String({ description: "Directory to search (default: current)" })),
			case_insensitive: Type.Optional(Type.Boolean({ description: "Case-insensitive matching (-i)" })),
			smart_case: Type.Optional(Type.Boolean({ description: "Smart case: auto if lowercase (-S)" })),
			fixed_strings: Type.Optional(Type.Boolean({ description: "Literal string mode (-F)" })),
			whole_word: Type.Optional(Type.Boolean({ description: "Match whole words only (-w)" })),
			invert_match: Type.Optional(Type.Boolean({ description: "Show lines that do NOT match (-v)" })),
			glob: Type.Optional(Type.String({ description: "Filter files by glob (e.g. '*.ts')" })),
			file_type: Type.Optional(Type.String({ description: "Filter by type (rust, py, js, etc.)" })),
			max_count: Type.Optional(Type.Number({ description: "Max matches per file" })),
			count: Type.Optional(Type.Boolean({ description: "Show count per file (-c)" })),
			files_only: Type.Optional(Type.Boolean({ description: "Show only filenames (-l)" })),
			context: Type.Optional(Type.Number({ description: "Lines of context before and after (-C)" })),
			after_context: Type.Optional(Type.Number({ description: "Lines after match (-A)" })),
			before_context: Type.Optional(Type.Number({ description: "Lines before match (-B)" })),
		}),

		async execute(_toolCallId, params: TgrepSearchParams, _signal, _onUpdate, ctx) {
			const { pattern, path, ...opts } = params;

			// Build tgrep arguments
			const args: string[] = [];
			
			if (opts.case_insensitive) args.push("-i");
			if (opts.smart_case) args.push("-S");
			if (opts.fixed_strings) args.push("-F");
			if (opts.whole_word) args.push("-w");
			if (opts.invert_match) args.push("-v");
			if (opts.count) args.push("-c");
			if (opts.files_only) args.push("-l");
			if (opts.max_count) args.push("-m", String(opts.max_count));
			if (opts.context) args.push("-C", String(opts.context));
			if (opts.after_context) args.push("-A", String(opts.after_context));
			if (opts.before_context) args.push("-B", String(opts.before_context));
			if (opts.glob) args.push("-g", opts.glob);
			if (opts.file_type) args.push("-t", opts.file_type);

			args.push(pattern);
			args.push(path || ".");

			const result = await runTgrep(args, ctx.cwd);

			if (result.code === 2) {
				throw new Error(`tgrep error: ${result.stderr || "Command failed"}`);
			}

			if (!result.stdout.trim()) {
				return {
					content: [{ type: "text", text: "No matches found" }],
					details: { pattern, path: path || ".", matchCount: 0 } as TgrepSearchDetails,
				};
			}

			const { text, details } = await truncateAndSaveOutput(result.stdout, "tgrep_search");
			details.pattern = pattern;
			details.path = path || ".";

			return {
				content: [{ type: "text", text }],
				details,
			};
		},
	});

	// ===================== TOOL: tgrep_index =====================
	pi.registerTool({
		name: "tgrep_index",
		label: "tgrep-index",
		description: "Build trigram index for fast future searches. Run once per codebase.",
		parameters: Type.Object({
			path: Type.Optional(Type.String({ description: "Directory to index (default: current)" })),
			force: Type.Optional(Type.Boolean({ description: "Force full rebuild" })),
			exclude: Type.Optional(Type.Array(Type.String(), { description: "Directories to exclude" })),
		}),

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const { path = ".", force = false, exclude = [] } = params as any;

			const args: string[] = ["index", path];
			if (force) args.push("--force");
			for (const ex of exclude) {
				args.push("--exclude", ex);
			}

			const result = await runTgrep(args, ctx.cwd);

			if (result.code !== 0) {
				throw new Error(`tgrep index failed: ${result.stderr}`);
			}

			return {
				content: [{ type: "text", text: result.stdout || "Index built successfully" }],
				details: { action: "index", path, forced: force },
			};
		},
	});

	// ===================== TOOL: tgrep_serve =====================
	pi.registerTool({
		name: "tgrep_serve",
		label: "tgrep-serve",
		description: "Start tgrep server for instant searches. Server runs in background, watches for file changes.",
		parameters: Type.Object({
			path: Type.Optional(Type.String({ description: "Directory to serve (default: current)" })),
			no_watch: Type.Optional(Type.Boolean({ description: "Disable file watcher (saves memory)" })),
			exclude: Type.Optional(Type.Array(Type.String(), { description: "Directories to exclude" })),
		}),

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const { path = ".", no_watch = false, exclude = [] } = params as any;

			const args: string[] = ["serve", path];
			if (no_watch) args.push("--no-watch");
			for (const ex of exclude) {
				args.push("--exclude", ex);
			}

			// Start server in background
			const { spawn } = await import("node:child_process");
			const server = spawn("tgrep", args, {
				cwd: ctx.cwd,
				detached: true,
				stdio: "ignore",
			});
			server.unref();

			// Wait a moment for server to start
			await new Promise(resolve => setTimeout(resolve, 1000));

			// Check if it's running
			const status = await runTgrep(["status", path], ctx.cwd);

			return {
				content: [{ type: "text", text: `Server started for ${path}\n\n${status.stdout || "Use 'tgrep status' to check server info"}` }],
				details: { action: "serve", path, watching: !no_watch },
			};
		},
	});

	// ===================== TOOL: tgrep_status =====================
	pi.registerTool({
		name: "tgrep_status",
		label: "tgrep-status",
		description: "Show index and server status",
		parameters: Type.Object({
			path: Type.Optional(Type.String({ description: "Directory to check (default: current)" })),
		}),

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const { path = "." } = params as any;

			const result = await runTgrep(["status", path], ctx.cwd);

			return {
				content: [{ type: "text", text: result.stdout || result.stderr || "No server running" }],
				details: { action: "status", path },
			};
		},
	});

	// ===================== TOOL: tgrep_count =====================
	pi.registerTool({
		name: "tgrep_count",
		label: "tgrep-count",
		description: "Count text files in a directory (fast, no indexing needed)",
		parameters: Type.Object({
			path: Type.Optional(Type.String({ description: "Directory to scan (default: current)" })),
		}),

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const { path = "." } = params as any;

			const result = await runTgrep(["count-files", path], ctx.cwd);

			return {
				content: [{ type: "text", text: result.stdout.trim() || "0" }],
				details: { action: "count", path },
			};
		},
	});

	// ===================== COMMANDS =====================

	pi.registerCommand("tgrep-search", {
		description: "Search with tgrep (fast trigram-indexed grep)",
		getArgumentCompletions: () => [
			{ value: "TODO", label: "TODO" },
			{ value: "FIXME", label: "FIXME" },
			{ value: "ERROR", label: "ERROR" },
		],
		handler: async (args, ctx) => {
			if (!args) {
				ctx.ui.notify("Usage: /tgrep-search <pattern>", "info");
				return;
			}
			const result = await runTgrep([args], ctx.cwd);
			ctx.ui.notify(result.stdout || result.stderr || "No matches", "info");
		},
	});

	pi.registerCommand("tgrep-index", {
		description: "Build trigram index for fast searches",
		handler: async (args, ctx) => {
			ctx.ui.setStatus("tgrep", "Building index...");
			const result = await runTgrep(["index", args || "."], ctx.cwd);
			ctx.ui.setStatus("tgrep", undefined);
			ctx.ui.notify(result.stdout || "Index built", "info");
		},
	});

	pi.registerCommand("tgrep-serve", {
		description: "Start tgrep server",
		handler: async (args, ctx) => {
			ctx.ui.notify("Starting tgrep server...", "info");
			
			const { spawn } = await import("node:child_process");
			const server = spawn("tgrep", ["serve", args || "."], {
				cwd: ctx.cwd,
				detached: true,
				stdio: "ignore",
			});
			server.unref();

			await new Promise(resolve => setTimeout(resolve, 1500));
			
			const status = await runTgrep(["status", args || "."], ctx.cwd);
			ctx.ui.notify(status.stdout || "Server started", "info");
		},
	});

	pi.registerCommand("tgrep-status", {
		description: "Show tgrep server status",
		handler: async (args, ctx) => {
			const result = await runTgrep(["status", args || "."], ctx.cwd);
			ctx.ui.notify(result.stdout || "No server running", "info");
		},
	});

	pi.registerCommand("tgrep-count", {
		description: "Count text files",
		handler: async (args, ctx) => {
			const result = await runTgrep(["count-files", args || "."], ctx.cwd);
			ctx.ui.notify(result.stdout || "0", "info");
		},
	});

	// Session start notification (optional)
	pi.on("session_start", async (_event, ctx) => {
		try {
			const available = await isTgrepAvailable();
			if (available) {
				ctx.ui.setStatus("tgrep", "✓ ready");
			}
		} catch {
			// tgrep not installed, that's fine
		}
	});
}