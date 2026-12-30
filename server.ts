/**
 * TanStack Start Production Server with Bun
 *
 * A high-performance production server for TanStack Start applications that
 * implements intelligent static asset loading with configurable memory management.
 *
 * Features:
 * - Hybrid loading strategy (preload small files, serve large files on-demand)
 * - Configurable file filtering with include/exclude patterns
 * - Memory-efficient response generation
 * - Production-ready caching headers
 *
 * Environment Variables:
 *
 * PORT (number)
 *   - Server port number
 *   - Default: 3000
 *
 * ASSET_PRELOAD_MAX_SIZE (number)
 *   - Maximum file size in bytes to preload into memory
 *   - Files larger than this will be served on-demand from disk
 *   - Default: 5242880 (5MB)
 *   - Example: ASSET_PRELOAD_MAX_SIZE=5242880 (5MB)
 *
 * ASSET_PRELOAD_INCLUDE_PATTERNS (string)
 *   - Comma-separated list of glob patterns for files to include
 *   - If specified, only matching files are eligible for preloading
 *   - Patterns are matched against filenames only, not full paths
 *   - Example: ASSET_PRELOAD_INCLUDE_PATTERNS="*.js,*.css,*.woff2"
 *
 * ASSET_PRELOAD_EXCLUDE_PATTERNS (string)
 *   - Comma-separated list of glob patterns for files to exclude
 *   - Applied after include patterns
 *   - Patterns are matched against filenames only, not full paths
 *   - Example: ASSET_PRELOAD_EXCLUDE_PATTERNS="*.map,*.txt"
 *
 * ASSET_PRELOAD_VERBOSE_LOGGING (boolean)
 *   - Enable detailed logging of loaded and skipped files
 *   - Default: false
 *   - Set to "true" to enable verbose output
 *
 * ASSET_PRELOAD_ENABLE_ETAG (boolean)
 *   - Enable ETag generation for preloaded assets
 *   - Default: true
 *   - Set to "false" to disable ETag support
 *
 * ASSET_PRELOAD_ENABLE_GZIP (boolean)
 *   - Enable Gzip compression for eligible assets
 *   - Default: true
 *   - Set to "false" to disable Gzip compression
 *
 * ASSET_PRELOAD_GZIP_MIN_SIZE (number)
 *   - Minimum file size in bytes required for Gzip compression
 *   - Files smaller than this will not be compressed
 *   - Default: 1024 (1KB)
 *
 * ASSET_PRELOAD_GZIP_MIME_TYPES (string)
 *   - Comma-separated list of MIME types eligible for Gzip compression
 *   - Supports partial matching for types ending with "/"
 *   - Default: text/,application/javascript,application/json,application/xml,image/svg+xml
 *
 * Usage:
 *   bun run server.ts
 */

import { BunHttpServer, BunRuntime, BunServices } from "@effect/platform-bun";
import {
  Config,
  Console,
  Effect,
  FileSystem,
  Layer,
  Path,
  Stream,
} from "effect";
import { Hex } from "effect/encoding";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { lookup } from "mrmime";
import type { ServerEntry } from "@tanstack/react-start/server-entry";

type AppServerEntry = ServerEntry & { dispose: () => Promise<void> };

// Configuration
const setting = (key: string, fallback = "") =>
  Effect.runSync(Config.String(key).pipe(Config.withDefault(fallback)));
const SERVER_PORT = Number(setting("PORT", "3000"));
const CLIENT_DIRECTORY = "./dist/client";
const SERVER_ENTRY_POINT = "./dist/server/server.js";

const printLine = (message = "") => Effect.runSync(Console.log(message));
const log = {
  info: (message: string) => {
    printLine(`[INFO] ${message}`);
  },
  success: (message: string) => {
    printLine(`[SUCCESS] ${message}`);
  },
  warning: (message: string) => {
    printLine(`[WARNING] ${message}`);
  },
  error: (message: string) => {
    printLine(`[ERROR] ${message}`);
  },
  header: (message: string) => {
    printLine(`\n${message}\n`);
  },
};

// Preloading configuration from environment variables
const MAX_PRELOAD_BYTES = Number(
  setting("ASSET_PRELOAD_MAX_SIZE", String(5 * 1024 * 1024)),
);

// Parse comma-separated include patterns (no defaults)
const include = setting("ASSET_PRELOAD_INCLUDE_PATTERNS");
const INCLUDE_PATTERNS = include
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((pattern: string) => convertGlobToRegExp(pattern));

// Parse comma-separated exclude patterns (no defaults)
const exclude = setting("ASSET_PRELOAD_EXCLUDE_PATTERNS");
const EXCLUDE_PATTERNS = exclude
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((pattern: string) => convertGlobToRegExp(pattern));

// Verbose logging flag
const VERBOSE = setting("ASSET_PRELOAD_VERBOSE_LOGGING") === "true";

// Optional ETag feature
const ENABLE_ETAG = setting("ASSET_PRELOAD_ENABLE_ETAG", "true") === "true";

// Optional Gzip feature
const ENABLE_GZIP = setting("ASSET_PRELOAD_ENABLE_GZIP", "true") === "true";
const GZIP_MIN_BYTES = Number(setting("ASSET_PRELOAD_GZIP_MIN_SIZE", "1024"));
const GZIP_TYPES = setting(
  "ASSET_PRELOAD_GZIP_MIME_TYPES",
  "text/,application/javascript,application/json,application/xml,image/svg+xml",
)
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

/**
 * Convert a simple glob pattern to a regular expression
 * Supports * wildcard for matching any characters
 */
function convertGlobToRegExp(globPattern: string): RegExp {
  // Escape regex special chars except *, then replace * with .*
  const escapedPattern = globPattern
    .replace(/[-/\\^$+?.()|[\]{}]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${escapedPattern}$`, "i");
}

/**
 * Compute ETag for a given data buffer
 */
async function computeEtag(data: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(data));
  return `W/"${Hex.encode(new Uint8Array(hash))}-${data.byteLength}"`;
}

/**
 * Metadata for preloaded static assets
 */
interface AssetMetadata {
  route: string;
  size: number;
  type: string;
}

/**
 * In-memory asset with ETag and Gzip support
 */
interface InMemoryAsset {
  raw: Uint8Array;
  gz?: Uint8Array;
  etag?: string;
  type: string;
  immutable: boolean;
  size: number;
}

/**
 * Result of static asset preloading process
 */
interface PreloadResult {
  routes: Record<string, (req: Request) => Response | Promise<Response>>;
  loaded: AssetMetadata[];
  skipped: AssetMetadata[];
}

/**
 * Check if a file is eligible for preloading based on configured patterns
 */
function isFileEligibleForPreloading(relativePath: string): boolean {
  const fileName = relativePath.split(/[/\\]/).pop() ?? relativePath;

  // If include patterns are specified, file must match at least one
  if (INCLUDE_PATTERNS.length > 0) {
    if (!INCLUDE_PATTERNS.some((pattern) => pattern.test(fileName))) {
      return false;
    }
  }

  // If exclude patterns are specified, file must not match any
  if (EXCLUDE_PATTERNS.some((pattern) => pattern.test(fileName))) {
    return false;
  }

  return true;
}

/**
 * Check if a MIME type is compressible
 */
function isMimeTypeCompressible(mimeType: string): boolean {
  return GZIP_TYPES.some((type) =>
    type.endsWith("/") ? mimeType.startsWith(type) : mimeType === type,
  );
}

/**
 * Conditionally compress data based on size and MIME type
 */
async function compressDataIfAppropriate(
  data: Uint8Array,
  mimeType: string,
): Promise<Uint8Array | undefined> {
  if (!ENABLE_GZIP) return undefined;
  if (data.byteLength < GZIP_MIN_BYTES) return undefined;
  if (!isMimeTypeCompressible(mimeType)) return undefined;
  try {
    const stream = new Blob([new Uint8Array(data)])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return undefined;
  }
}

/**
 * Create response handler function with ETag and Gzip support
 */
function createResponseHandler(
  asset: InMemoryAsset,
): (req: Request) => Response {
  return (req: Request) => {
    const headers = new Headers({
      "Content-Type": asset.type,
      "Cache-Control": asset.immutable
        ? "public, max-age=31536000, immutable"
        : "public, max-age=3600",
    });

    if (ENABLE_ETAG && asset.etag) {
      const ifNone = req.headers.get("if-none-match");
      if (ifNone && ifNone === asset.etag) {
        return new Response(null, {
          status: 304,
          headers: { ETag: asset.etag },
        });
      }
      headers.set("ETag", asset.etag);
    }

    if (
      ENABLE_GZIP &&
      asset.gz &&
      req.headers.get("accept-encoding")?.includes("gzip")
    ) {
      headers.set("Content-Encoding", "gzip");
      headers.set("Content-Length", String(asset.gz.byteLength));
      const gzCopy = new Uint8Array(asset.gz);
      return new Response(gzCopy, { status: 200, headers });
    }

    headers.set("Content-Length", String(asset.raw.byteLength));
    const rawCopy = new Uint8Array(asset.raw);
    return new Response(rawCopy, { status: 200, headers });
  };
}

/**
 * Initialize static routes with intelligent preloading strategy
 * Small files are loaded into memory, large files are served on-demand
 */
async function initializeStaticRoutes(
  clientDirectory: string,
  fs: FileSystem.FileSystem,
  path: Path.Path,
): Promise<PreloadResult> {
  const routes: Record<string, (req: Request) => Response | Promise<Response>> =
    {};
  const loaded: AssetMetadata[] = [];
  const skipped: AssetMetadata[] = [];

  log.info(`Loading static assets from ${clientDirectory}...`);
  if (VERBOSE) {
    printLine(
      `Max preload size: ${(MAX_PRELOAD_BYTES / 1024 / 1024).toFixed(2)} MB`,
    );
    if (INCLUDE_PATTERNS.length > 0) {
      printLine(`Include patterns: ${include}`);
    }
    if (EXCLUDE_PATTERNS.length > 0) {
      printLine(`Exclude patterns: ${exclude}`);
    }
  }

  let totalPreloadedBytes = 0;

  try {
    const paths = await Effect.runPromise(
      fs.readDirectory(clientDirectory, { recursive: true }),
    );
    for (const relativePath of paths) {
      if (relativePath.split(path.sep).some((part) => part.startsWith(".")))
        continue;
      const filepath = path.join(clientDirectory, relativePath);
      const route = `/${relativePath.split(path.sep).join("/")}`;

      try {
        // Get file metadata
        const file = await Effect.runPromise(fs.stat(filepath));

        // Skip if file doesn't exist or is empty
        if (file.type !== "File" || Number(file.size) === 0) {
          continue;
        }

        const metadata: AssetMetadata = {
          route,
          size: Number(file.size),
          type: lookup(filepath) ?? "application/octet-stream",
        };

        // Determine if file should be preloaded
        const matchesPattern = isFileEligibleForPreloading(relativePath);
        const withinSizeLimit = metadata.size <= MAX_PRELOAD_BYTES;

        if (matchesPattern && withinSizeLimit) {
          // Preload small files into memory with ETag and Gzip support
          const bytes = await Effect.runPromise(fs.readFile(filepath));
          const gz = await compressDataIfAppropriate(bytes, metadata.type);
          const etag = ENABLE_ETAG ? await computeEtag(bytes) : undefined;
          const asset: InMemoryAsset = {
            raw: bytes,
            type: metadata.type,
            immutable: true,
            size: bytes.byteLength,
          };

          if (gz) asset.gz = gz;
          if (etag) asset.etag = etag;

          routes[route] = createResponseHandler(asset);

          loaded.push({ ...metadata, size: bytes.byteLength });
          totalPreloadedBytes += bytes.byteLength;
        } else {
          // Serve large or filtered files on-demand
          routes[route] = () => {
            const fileOnDemand = Stream.toReadableStream(fs.stream(filepath));
            return new Response(fileOnDemand, {
              headers: {
                "Content-Type": metadata.type,
                "Cache-Control": "public, max-age=3600",
              },
            });
          };

          skipped.push(metadata);
        }
      } catch (error: unknown) {
        if (error instanceof Error && error.name !== "EISDIR") {
          log.error(`Failed to load ${filepath}: ${error.message}`);
        }
      }
    }

    // Show detailed file overview only when verbose mode is enabled
    if (VERBOSE && (loaded.length > 0 || skipped.length > 0)) {
      const allFiles = [...loaded, ...skipped].sort((a, b) =>
        a.route.localeCompare(b.route),
      );

      // Calculate max path length for alignment
      const maxPathLength = Math.min(
        Math.max(...allFiles.map((f) => f.route.length)),
        60,
      );

      // Format file size with KB and actual gzip size
      const formatFileSize = (bytes: number, gzBytes?: number) => {
        const kb = bytes / 1024;
        const sizeStr = kb < 100 ? kb.toFixed(2) : kb.toFixed(1);

        if (gzBytes !== undefined) {
          const gzKb = gzBytes / 1024;
          const gzStr = gzKb < 100 ? gzKb.toFixed(2) : gzKb.toFixed(1);
          return {
            size: sizeStr,
            gzip: gzStr,
          };
        }

        // Rough gzip estimation (typically 30-70% compression) if no actual gzip data
        const gzipKb = kb * 0.35;
        return {
          size: sizeStr,
          gzip: gzipKb < 100 ? gzipKb.toFixed(2) : gzipKb.toFixed(1),
        };
      };

      if (loaded.length > 0) {
        printLine("\n📁 Preloaded into memory:");
        printLine(
          "Path                                          │    Size │ Gzip Size",
        );
        loaded
          .sort((a, b) => a.route.localeCompare(b.route))
          .forEach((file) => {
            const { size, gzip } = formatFileSize(file.size);
            const paddedPath = file.route.padEnd(maxPathLength);
            const sizeStr = `${size.padStart(7)} kB`;
            const gzipStr = `${gzip.padStart(7)} kB`;
            printLine(`${paddedPath} │ ${sizeStr} │  ${gzipStr}`);
          });
      }

      if (skipped.length > 0) {
        printLine("\n💾 Served on-demand:");
        printLine(
          "Path                                          │    Size │ Gzip Size",
        );
        skipped
          .sort((a, b) => a.route.localeCompare(b.route))
          .forEach((file) => {
            const { size, gzip } = formatFileSize(file.size);
            const paddedPath = file.route.padEnd(maxPathLength);
            const sizeStr = `${size.padStart(7)} kB`;
            const gzipStr = `${gzip.padStart(7)} kB`;
            printLine(`${paddedPath} │ ${sizeStr} │  ${gzipStr}`);
          });
      }
    }

    // Show detailed verbose info if enabled
    if (VERBOSE) {
      if (loaded.length > 0 || skipped.length > 0) {
        const allFiles = [...loaded, ...skipped].sort((a, b) =>
          a.route.localeCompare(b.route),
        );
        printLine("\n📊 Detailed file information:");
        printLine(
          "Status       │ Path                            │ MIME Type                    │ Reason",
        );
        allFiles.forEach((file) => {
          const isPreloaded = loaded.includes(file);
          const status = isPreloaded ? "MEMORY" : "ON-DEMAND";
          const reason =
            !isPreloaded && file.size > MAX_PRELOAD_BYTES
              ? "too large"
              : !isPreloaded
                ? "filtered"
                : "preloaded";
          const route =
            file.route.length > 30
              ? file.route.substring(0, 27) + "..."
              : file.route;
          printLine(
            `${status.padEnd(12)} │ ${route.padEnd(30)} │ ${file.type.padEnd(28)} │ ${reason.padEnd(10)}`,
          );
        });
      } else {
        printLine("\n📊 No files found to display");
      }
    }

    // Log summary after the file list
    printLine(); // Empty line for separation
    if (loaded.length > 0) {
      log.success(
        `Preloaded ${String(loaded.length)} files (${(totalPreloadedBytes / 1024 / 1024).toFixed(2)} MB) into memory`,
      );
    } else {
      log.info("No files preloaded into memory");
    }

    if (skipped.length > 0) {
      const tooLarge = skipped.filter((f) => f.size > MAX_PRELOAD_BYTES).length;
      const filtered = skipped.length - tooLarge;
      log.info(
        `${String(skipped.length)} files will be served on-demand (${String(tooLarge)} too large, ${String(filtered)} filtered)`,
      );
    }
  } catch (error) {
    log.error(
      `Failed to load static files from ${clientDirectory}: ${String(error)}`,
    );
  }

  return { routes, loaded, skipped };
}

/**
 * Initialize the server
 */
const server = Effect.gen(function* () {
  log.header("Starting Production Server");

  // Load TanStack Start server handler
  const handler = yield* Effect.acquireRelease(
    Effect.promise(
      async (): Promise<AppServerEntry> =>
        (await import(SERVER_ENTRY_POINT)).default,
    ),
    (app) => Effect.promise(() => app.dispose()),
  );
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { routes } = yield* Effect.promise(() =>
    initializeStaticRoutes(CLIENT_DIRECTORY, fs, path),
  );
  const fallback = HttpRouter.add("*", "/*", (request) =>
    HttpServerRequest.toWeb(request).pipe(
      Effect.flatMap((web) =>
        Effect.tryPromise(() => Promise.resolve(handler.fetch(web))),
      ),
      Effect.map(HttpServerResponse.fromWeb),
      Effect.catch((error) =>
        Effect.logError("Server handler error", error).pipe(
          Effect.as(
            HttpServerResponse.text("Internal Server Error", { status: 500 }),
          ),
        ),
      ),
    ),
  );
  return yield* HttpRouter.serve(fallback, { disableLogger: true }).pipe(
    Layer.provide(BunHttpServer.layer({ port: SERVER_PORT, routes })),
    Layer.launch,
  );
});

server.pipe(
  Effect.scoped,
  Effect.provide(BunServices.layer),
  BunRuntime.runMain,
);
