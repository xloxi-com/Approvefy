"use strict";

/**
 * Fail-closed development safety guard for Approvefy.
 *
 * Prevents local development, diagnostic, migration, and reset commands from
 * accidentally targeting production databases, production Supabase projects,
 * or production Shopify Partners app configurations.
 *
 * Design principles:
 * - Never rely solely on NODE_ENV to assume an environment is safe.
 * - Require positive identification of a local or explicitly allowlisted
 *   staging environment (APPROVEFY_DEV_ENV=local|staging).
 * - Cross-check DATABASE_URL and DIRECT_URL for environment consistency.
 * - Require explicit CLI flags (not env vars alone) for production migrations.
 * - Protect db:reset against non-disposable DBs and SSH tunnels.
 * - Never print raw secrets, passwords, access tokens, or connection strings.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const KNOWN_PROD_SHOPIFY_CLIENT_IDS = new Set([
  // Declared in shopify.app.toml, shopify.app.approvefy.toml, shopify.app.customer-b2b.toml
  "d915bdc3b1b08393f68636970989c5e8",
]);

/**
 * Narrow owner-authorized dev-preview exception ONLY for Next-Gen Dev Platform
 * store-isolated `shopify app dev` previews (never deploy/release, never prod DB/Storage,
 * never production TOML files, never any other store).
 */
const AUTHORIZED_DEV_PREVIEW_EXCEPTIONS = new Map();

function isAuthorizedDevPreviewException(clientId, env, argv, mode) {
  if (!clientId) return false;
  if (mode !== "shopify-dev" && mode !== "localhost") return false;
  const devEnv = (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  if (devEnv !== "local") return false;
  const allowedStores = AUTHORIZED_DEV_PREVIEW_EXCEPTIONS.get(clientId);
  if (!allowedStores) return false;
  const declaredApp = (env.APPROVEFY_AUTHORIZED_DEV_PREVIEW_APP || "").trim();
  const declaredStore = (env.APPROVEFY_AUTHORIZED_DEV_PREVIEW_STORE || "").trim().toLowerCase();
  if (declaredApp !== clientId || !allowedStores.has(declaredStore)) return false;
  if (mode === "shopify-dev") {
    const cliStore = (extractArgValue(argv, ["--store", "-s"]) || env.SHOPIFY_FLAG_STORE || "").trim().toLowerCase();
    if (cliStore !== declaredStore) return false;
    const configFile = resolveShopifyConfigFilename(argv, env).toLowerCase();
    if (configFile !== "shopify.app.staging-dev.toml") return false;
  }
  return true;
}

const KNOWN_PROD_APP_HOSTS = new Set([
  "approvefy.vercel.app",
  "approvefy-prod.vercel.app",
  "approvefy-app.vercel.app",
  "approvefy-production.nirojannirojan68.workers.dev",
]);

const KNOWN_PROD_SHOPIFY_CONFIG_FILES = new Set([
  "shopify.app.toml",
  "shopify.app.approvefy.toml",
  "shopify.app.customer-b2b.toml",
]);

const LOCAL_DB_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "host.docker.internal",
]);

const DISPOSABLE_DB_NAME_PATTERN = /(dev|test|local|disposable|sandbox|ephemeral|blocked)/i;
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;

/**
 * Safely parses non-secret structural metadata from a URL (never returns password).
 * @param {string | undefined} raw
 * @returns {{ hostname: string, port: string, database: string, username: string, supabaseRef: string | null } | null}
 */
function safeParseDbUrlInfo(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const hostname = (u.hostname || "").toLowerCase();
    if (!hostname) return null;
    const port = u.port || "";
    const database = (u.pathname || "").replace(/^\/+/, "").split("/")[0] || "";
    const username = decodeURIComponent(u.username || "");
    let supabaseRef = null;
    // Supabase direct host: db.<ref>.supabase.co
    const directMatch = hostname.match(/^db\.([a-z0-9]{10,})\.supabase\.co$/i);
    if (directMatch) {
      supabaseRef = directMatch[1].toLowerCase();
    } else if (hostname.endsWith(".pooler.supabase.com") && username.includes(".")) {
      // Supabase pooler username format: postgres.<ref>
      const parts = username.split(".");
      const candidate = parts[parts.length - 1];
      if (/^[a-z0-9]{10,}$/i.test(candidate)) {
        supabaseRef = candidate.toLowerCase();
      }
    }
    return { hostname, port, database, username, supabaseRef };
  } catch {
    return null;
  }
}

/**
 * Safely parses a URL and returns its lowercased hostname (or null on invalid input).
 * Never returns credentials or query strings.
 * @param {string | undefined} raw
 * @returns {string | null}
 */
function safeParseHostname(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    return (u.hostname || "").toLowerCase() || null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a hostname is a local loopback / disposable dev host.
 * @param {string | null} hostname
 * @returns {boolean}
 */
function isLocalHost(hostname) {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  return LOCAL_DB_HOSTS.has(h) || h.endsWith(".local");
}

/**
 * Parses a comma-separated allowlist/denylist env var into a lowercase Set.
 * @param {string | undefined} raw
 * @returns {Set<string>}
 */
function parseCsvSet(raw) {
  if (!raw || typeof raw !== "string") return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Extracts a CLI flag value from argv (supports `--flag=val` and `--flag val`).
 * @param {string[]} argv
 * @param {string[]} names
 * @returns {string | null}
 */
function extractArgValue(argv, names) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (const name of names) {
      if (a === name && i + 1 < argv.length) {
        return argv[i + 1];
      }
      if (a.startsWith(`${name}=`)) {
        return a.slice(name.length + 1);
      }
    }
  }
  return null;
}

/**
 * Resolves a Shopify CLI config file name/path from argv or SHOPIFY_FLAG_CONFIG.
 * Shopify CLI accepts `-c <name>` / `--config <name>` where `<name>` can be
 * a filename (`shopify.app.dev.toml`) or shorthand (`approvefy` -> `shopify.app.approvefy.toml`).
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} [env]
 * @returns {string}
 */
function resolveShopifyConfigFilename(argv, env = process.env) {
  const raw = extractArgValue(argv, ["--config", "-c"]) || (env && env.SHOPIFY_FLAG_CONFIG) || "";
  if (!raw || !raw.trim()) {
    // Shopify CLI defaults to shopify.app.toml when --config is omitted.
    return "shopify.app.toml";
  }
  const trimmed = raw.trim();
  const base = path.basename(trimmed);
  if (base.endsWith(".toml")) {
    return base;
  }
  return `shopify.app.${base}.toml`;
}

/**
 * Reads non-secret identifiers (`client_id`, `application_url`, `app_proxy.url`, `redirect_urls`)
 * from a Shopify TOML file if present.
 * @param {string} configPath
 * @returns {{ exists: boolean, clientId: string | null, appUrlHost: string | null, referencedHosts: string[] }}
 */
function inspectShopifyTomlFile(configPath) {
  if (!configPath || !fs.existsSync(configPath)) {
    return { exists: false, clientId: null, appUrlHost: null, referencedHosts: [] };
  }
  const raw = fs.readFileSync(configPath, "utf8");
  const clientMatch = raw.match(/^\s*client_id\s*=\s*["']([^"']+)["']/m);
  const urlMatch = raw.match(/^\s*application_url\s*=\s*["']([^"']+)["']/m);
  const referencedHosts = new Set();
  const urlMatches = raw.matchAll(/https?:\/\/[^\s"',\]]+/gi);
  for (const m of urlMatches) {
    const h = safeParseHostname(m[0]);
    if (h) referencedHosts.add(h);
  }
  return {
    exists: true,
    clientId: clientMatch ? clientMatch[1].trim() : null,
    appUrlHost: urlMatch ? safeParseHostname(urlMatch[1]) : null,
    referencedHosts: [...referencedHosts],
  };
}

/**
 * Validates that a database URL is safe for the declared development environment.
 * @param {string} varName
 * @param {string | undefined} rawUrl
 * @param {Record<string, string | undefined>} env
 * @param {{ requireLocalOnly?: boolean, requireDisposableDbName?: boolean }} [opts]
 * @returns {string[]} errors
 */
function validateDatabaseUrlForDev(varName, rawUrl, env, opts = {}) {
  const errors = [];
  if (!rawUrl || !rawUrl.trim()) {
    errors.push(`${varName} is not set. Refusing to proceed without a positively identified development database.`);
    return errors;
  }

  const info = safeParseDbUrlInfo(rawUrl);
  if (!info) {
    errors.push(`${varName} is not a valid URL. Refusing to proceed (fail-closed).`);
    return errors;
  }

  const prodHostDenylist = parseCsvSet(env.APPROVEFY_PROD_DB_HOST_DENYLIST);
  const prodRefDenylist = parseCsvSet(env.APPROVEFY_PROD_SUPABASE_REF_DENYLIST);

  if (prodHostDenylist.has(info.hostname)) {
    errors.push(`${varName} targets explicitly denylisted production database host "${info.hostname}".`);
    return errors;
  }
  if (info.supabaseRef && prodRefDenylist.has(info.supabaseRef)) {
    errors.push(`${varName} targets explicitly denylisted production Supabase project ref "${info.supabaseRef}".`);
    return errors;
  }

  if (isLocalHost(info.hostname)) {
    if (opts.requireDisposableDbName) {
      if (info.port === "6543") {
        errors.push(
          `${varName} uses local host "${info.hostname}" on port 6543 (Supabase PgBouncer pooler port, common for SSH tunnels to remote DBs). Refusing destructive reset.`
        );
      }
      if (!info.database || !DISPOSABLE_DB_NAME_PATTERN.test(info.database)) {
        errors.push(
          `${varName} database name "${info.database || "<empty>"}" is not marked disposable (must contain dev/test/local/disposable/sandbox/ephemeral/blocked; generic "postgres" is rejected to guard against SSH tunnels).`
        );
      }
    }
    return errors;
  }

  if (opts.requireLocalOnly) {
    errors.push(
      `${varName} points to non-local host "${info.hostname}". Destructive reset operations are strictly limited to local loopback hosts (localhost / 127.0.0.1 / ::1).`
    );
    return errors;
  }

  const devEnv = (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  const allowedStagingHosts = parseCsvSet(env.APPROVEFY_SAFE_DEV_DB_HOST);
  const allowedStagingRef = (env.APPROVEFY_SAFE_DEV_SUPABASE_REF || "").trim().toLowerCase();

  // Reject wildcard allowlists to prevent accidental broad matches to production hosts.
  for (const entry of allowedStagingHosts) {
    if (entry.includes("*")) {
      errors.push("APPROVEFY_SAFE_DEV_DB_HOST must contain exact hostnames only (wildcards are prohibited).");
      return errors;
    }
  }

  if (devEnv === "staging" && allowedStagingHosts.has(info.hostname)) {
    if (info.supabaseRef && allowedStagingRef && info.supabaseRef !== allowedStagingRef) {
      errors.push(
        `${varName} Supabase project ref "${info.supabaseRef}" does not match APPROVEFY_SAFE_DEV_SUPABASE_REF="${allowedStagingRef}".`
      );
      return errors;
    }
    return errors;
  }

  errors.push(
    `${varName} targets remote host "${info.hostname}", which is not positively verified as a safe non-production database. ` +
      `Use a local database (127.0.0.1/localhost) with APPROVEFY_DEV_ENV=local, or explicitly confirm a dedicated staging host with ` +
      `APPROVEFY_DEV_ENV=staging and APPROVEFY_SAFE_DEV_DB_HOST="${info.hostname}".`
  );
  return errors;
}

/**
 * Validates that DATABASE_URL and DIRECT_URL belong to the SAME environment
 * (prevents split-brain dev DATABASE_URL + prod DIRECT_URL accidents).
 * @param {string | undefined} dbUrl
 * @param {string | undefined} directUrl
 * @returns {string[]} errors
 */
function validateDatabaseUrlConsistency(dbUrl, directUrl) {
  const errors = [];
  if (!dbUrl || !dbUrl.trim() || !directUrl || !directUrl.trim()) {
    return errors;
  }
  const a = safeParseDbUrlInfo(dbUrl);
  const b = safeParseDbUrlInfo(directUrl);
  if (!a || !b) return errors;

  const aLocal = isLocalHost(a.hostname);
  const bLocal = isLocalHost(b.hostname);
  if (aLocal !== bLocal) {
    errors.push(
      `DATABASE_URL ("${a.hostname}") and DIRECT_URL ("${b.hostname}") point to different environments (one local, one remote). Refusing split-environment configuration.`
    );
    return errors;
  }

  if (a.database && b.database && a.database !== b.database) {
    errors.push(
      `DATABASE_URL database ("${a.database}") and DIRECT_URL database ("${b.database}") do not match.`
    );
  }

  if (a.supabaseRef && b.supabaseRef && a.supabaseRef !== b.supabaseRef) {
    errors.push(
      `DATABASE_URL Supabase project ref ("${a.supabaseRef}") and DIRECT_URL Supabase project ref ("${b.supabaseRef}") do not match.`
    );
  } else if (!aLocal && !bLocal && a.hostname !== b.hostname) {
    // Allow Supabase pooler + direct host pair ONLY when both parse to the SAME verified supabaseRef.
    const sameSupabasePair = Boolean(a.supabaseRef && b.supabaseRef && a.supabaseRef === b.supabaseRef);
    if (!sameSupabasePair) {
      errors.push(
        `DATABASE_URL ("${a.hostname}") and DIRECT_URL ("${b.hostname}") target different remote hosts without a matching Supabase project ref.`
      );
    }
  }

  return errors;
}

/**
 * Evaluates whether the current environment is safe for a given development operation.
 * Returns `{ ok: boolean, errors: string[] }` without exiting the process.
 *
 * @param {{
 *   mode: "localhost" | "shopify-dev" | "diag-theme" | "migrate" | "db-reset",
 *   env?: Record<string, string | undefined>,
 *   argv?: string[],
 *   cwd?: string,
 * }} options
 * @returns {{ ok: boolean, errors: string[] }}
 */
function evaluateDevSafety(options) {
  const mode = options.mode;
  const env = options.env || process.env;
  const argv = options.argv || [];
  const cwd = options.cwd || process.cwd();
  const errors = [];

  // 1. Refuse inside production cloud runtimes regardless of NODE_ENV.
  if (env.VERCEL === "1" || (env.VERCEL_ENV || "").toLowerCase() === "production") {
    errors.push("Detected Vercel/production runtime environment. Development commands cannot run here.");
  }

  // 2. Require positive development environment identification (never rely on NODE_ENV alone).
  const devEnv = (env.APPROVEFY_DEV_ENV || "").trim().toLowerCase();
  if (devEnv !== "local" && devEnv !== "staging") {
    errors.push(
      `Development environment is not positively identified (APPROVEFY_DEV_ENV is "${devEnv || "<unset>"}"). ` +
        `Set APPROVEFY_DEV_ENV=local (with local DB/placeholders) or APPROVEFY_DEV_ENV=staging (with explicit staging host allowlists). ` +
        `NODE_ENV alone is not trusted.`
    );
  }

  // 3. Validate database URLs and cross-URL environment consistency.
  const requireLocalOnly = mode === "db-reset";
  const requireDisposableDbName = mode === "db-reset";
  errors.push(
    ...validateDatabaseUrlForDev("DATABASE_URL", env.DATABASE_URL, env, {
      requireLocalOnly,
      requireDisposableDbName,
    })
  );
  if (env.DIRECT_URL && env.DIRECT_URL.trim()) {
    errors.push(
      ...validateDatabaseUrlForDev("DIRECT_URL", env.DIRECT_URL, env, {
        requireLocalOnly,
        requireDisposableDbName,
      })
    );
    errors.push(...validateDatabaseUrlConsistency(env.DATABASE_URL, env.DIRECT_URL));
  } else if (mode === "migrate" || mode === "db-reset") {
    errors.push("DIRECT_URL must be explicitly set and verified before running database migration or reset commands.");
  }

  // 4. Validate Supabase URL if configured (prevent accidental connection to production Supabase storage).
  if (env.SUPABASE_URL && env.SUPABASE_URL.trim()) {
    const sbHost = safeParseHostname(env.SUPABASE_URL);
    if (!sbHost) {
      errors.push("SUPABASE_URL is set but invalid. Refusing to proceed (fail-closed).");
    } else if (!isLocalHost(sbHost)) {
      const prodSbDenylist = parseCsvSet(env.APPROVEFY_PROD_SUPABASE_HOST_DENYLIST);
      if (prodSbDenylist.has(sbHost)) {
        errors.push(`SUPABASE_URL targets explicitly denylisted production Supabase host "${sbHost}".`);
      } else {
        const allowedSbHost = (env.APPROVEFY_SAFE_DEV_SUPABASE_HOST || "").trim().toLowerCase();
        if (allowedSbHost.includes("*")) {
          errors.push("APPROVEFY_SAFE_DEV_SUPABASE_HOST must be an exact hostname (wildcards prohibited).");
        } else if (!(devEnv === "staging" && allowedSbHost && sbHost === allowedSbHost)) {
          errors.push(
            `SUPABASE_URL targets remote host "${sbHost}". Clear SUPABASE_URL for local development or explicitly allowlist a staging project with ` +
              `APPROVEFY_DEV_ENV=staging and APPROVEFY_SAFE_DEV_SUPABASE_HOST="${sbHost}".`
          );
        }
      }
    }
  }

  // 5. Validate Shopify app URL and credentials against known production identifiers.
  const appUrlHost = safeParseHostname(env.SHOPIFY_APP_URL || env.HOST);
  if (appUrlHost && KNOWN_PROD_APP_HOSTS.has(appUrlHost)) {
    errors.push(`SHOPIFY_APP_URL/HOST targets known production domain "${appUrlHost}". Refusing to run dev command.`);
  }

  const expectedDevClientId = (env.APPROVEFY_EXPECTED_DEV_CLIENT_ID || "").trim();
  if (expectedDevClientId) {
    if (
      KNOWN_PROD_SHOPIFY_CLIENT_IDS.has(expectedDevClientId) &&
      !isAuthorizedDevPreviewException(expectedDevClientId, env, argv, mode)
    ) {
      errors.push("APPROVEFY_EXPECTED_DEV_CLIENT_ID matches the production Approvefy Shopify App client_id.");
    }
    const actualKey = (env.SHOPIFY_API_KEY || "").trim();
    if (actualKey && actualKey !== expectedDevClientId) {
      errors.push(
        `SHOPIFY_API_KEY ("${actualKey}") does not match expected isolated development app client_id ("${expectedDevClientId}").`
      );
    }
  }

  const cliClientId = extractArgValue(argv, ["--client-id"]);
  const candidateClientIds = [
    { label: "--client-id", val: cliClientId },
    { label: "SHOPIFY_FLAG_CLIENT_ID", val: env.SHOPIFY_FLAG_CLIENT_ID },
    { label: "SHOPIFY_CLIENT_ID", val: env.SHOPIFY_CLIENT_ID },
    { label: "SHOPIFY_API_KEY", val: env.SHOPIFY_API_KEY },
  ];
  for (const item of candidateClientIds) {
    const v = (item.val || "").trim();
    if (v && KNOWN_PROD_SHOPIFY_CLIENT_IDS.has(v) && !isAuthorizedDevPreviewException(v, env, argv, mode)) {
      errors.push(
        `${item.label} matches the production Approvefy Shopify App client_id. Refusing to run "${mode}" against a production Shopify app.`
      );
    }
  }

  // 6. For shopify-dev mode, require an explicit non-production Shopify app TOML config.
  if (mode === "shopify-dev") {
    const configFile = resolveShopifyConfigFilename(argv, env);
    if (KNOWN_PROD_SHOPIFY_CONFIG_FILES.has(configFile.toLowerCase())) {
      errors.push(
        `Shopify app config "${configFile}" is a production configuration file. ` +
          `Pass a dedicated non-production config (e.g. --config=shopify.app.dev.toml copied from shopify.app.dev.example.toml).`
      );
    } else {
      const rawArg = extractArgValue(argv, ["--config", "-c"]) || env.SHOPIFY_FLAG_CONFIG;
      const fullPath = rawArg && fs.existsSync(path.resolve(cwd, rawArg))
        ? path.resolve(cwd, rawArg)
        : path.resolve(cwd, configFile);
      const info = inspectShopifyTomlFile(fullPath);
      if (!info.exists) {
        errors.push(
          `Development Shopify config "${configFile}" was not found. Copy shopify.app.dev.example.toml to "${configFile}" and fill in dedicated non-production dev app values.`
        );
      } else {
        if (
          info.clientId &&
          KNOWN_PROD_SHOPIFY_CLIENT_IDS.has(info.clientId) &&
          !isAuthorizedDevPreviewException(info.clientId, env, argv, mode)
        ) {
          errors.push(`Config "${configFile}" references the production Approvefy client_id. Refusing to start shopify app dev.`);
        }
        if (configFile.toLowerCase() === "shopify.app.staging-dev.toml") {
          const previewClient = "d45d785991a477fcd9ce2bdca1d1d691";
          const previewStore = "test-kqnmlfaz.myshopify.com";
          if (info.clientId && info.clientId !== previewClient) {
            errors.push(`Config "${configFile}" must use the dedicated Approvefy Preview client_id.`);
          }
          const cliStore = (extractArgValue(argv, ["--store", "-s"]) || env.SHOPIFY_FLAG_STORE || "").trim().toLowerCase();
          if (cliStore !== previewStore) {
            errors.push(`Isolated local preview requires --store=${previewStore}.`);
          }
        }
        if (info.appUrlHost && KNOWN_PROD_APP_HOSTS.has(info.appUrlHost)) {
          errors.push(`Config "${configFile}" references production application_url host "${info.appUrlHost}". Refusing to start shopify app dev.`);
        }
        for (const host of info.referencedHosts) {
          if (KNOWN_PROD_APP_HOSTS.has(host)) {
            errors.push(`Config "${configFile}" references production host "${host}" (e.g. app_proxy or redirect_urls). Refusing to start shopify app dev.`);
          }
        }
      }
    }
  }

  // 7. Additional strict checks for db-reset mode.
  if (mode === "db-reset") {
    if (devEnv !== "local") {
      errors.push("db:reset requires APPROVEFY_DEV_ENV=local (staging/remote resets are blocked).");
    }
    if ((env.APPROVEFY_ALLOW_DB_RESET || "").trim() !== "yes-wipe-disposable-local-db") {
      errors.push(
        'db:reset is protected. To reset a disposable local database, explicitly set APPROVEFY_ALLOW_DB_RESET="yes-wipe-disposable-local-db".'
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Evaluates explicit safety requirements for `npm run db:migrate`.
 * Production migrations CANNOT be authorized by environment flags alone — they also
 * require explicit CLI flags `--confirm-production-migration` and `--backup-checksum=<64-hex-sha256>`.
 * @param {Record<string, string | undefined>} [env]
 * @param {string[]} [argv]
 * @returns {{ ok: boolean, target: string, errors: string[] }}
 */
function evaluateMigrateSafety(env = process.env, argv = []) {
  const errors = [];
  if ((env.APPROVEFY_ALLOW_DB_MIGRATE || "").trim() !== "1") {
    errors.push(
      "Database migrations require explicit confirmation. Set APPROVEFY_ALLOW_DB_MIGRATE=1 after verifying target DATABASE_URL and DIRECT_URL."
    );
    return { ok: false, target: "unverified", errors };
  }

  const target = (env.APPROVEFY_MIGRATE_TARGET || "").trim().toLowerCase();
  if (target === "production") {
    if ((env.APPROVEFY_PRODUCTION_BACKUP_VERIFIED || "").trim() !== "1") {
      errors.push(
        "Production migration blocked: set APPROVEFY_PRODUCTION_BACKUP_VERIFIED=1 only after confirming a verified PostgreSQL backup and PITR restore point."
      );
    }
    if (!argv.includes("--confirm-production-migration")) {
      errors.push(
        "Production migration blocked: ambient environment flags alone are insufficient. Explicitly pass --confirm-production-migration on the command line."
      );
    }
    const backupFile = (extractArgValue(argv, ["--backup-file"]) || "").trim();
    const backupChecksum = (extractArgValue(argv, ["--backup-checksum"]) || "").trim().toLowerCase();
    if (!backupFile) {
      errors.push(
        "Production migration blocked: pass --backup-file=<path> pointing to the verified backup archive on disk (a manually supplied checksum or env flag alone is not accepted)."
      );
    } else if (!fs.existsSync(backupFile)) {
      errors.push(`Production migration blocked: --backup-file not found on disk ("${backupFile}").`);
    }
    if (!SHA256_HEX_PATTERN.test(backupChecksum)) {
      errors.push(
        "Production migration blocked: pass --backup-checksum=<64-char-sha256> matching the actual SHA-256 digest of --backup-file."
      );
    } else if (backupFile && fs.existsSync(backupFile)) {
      const actualDigest = crypto.createHash("sha256").update(fs.readFileSync(backupFile)).digest("hex").toLowerCase();
      if (actualDigest !== backupChecksum) {
        errors.push(
          `Production migration blocked: --backup-file SHA-256 mismatch (expected ${backupChecksum}, got ${actualDigest}).`
        );
      }
    }
    if (!safeParseHostname(env.DATABASE_URL) || !safeParseHostname(env.DIRECT_URL)) {
      errors.push("Production migration blocked: both DATABASE_URL and DIRECT_URL must be valid URLs.");
    } else {
      errors.push(...validateDatabaseUrlConsistency(env.DATABASE_URL, env.DIRECT_URL));
    }
    return { ok: errors.length === 0, target: "production", errors };
  }

  const devCheck = evaluateDevSafety({ mode: "migrate", env, argv });
  return {
    ok: devCheck.ok,
    target: (env.APPROVEFY_DEV_ENV || "unverified").trim().toLowerCase(),
    errors: devCheck.errors,
  };
}

/**
 * Asserts dev safety and exits with code 1 and clear diagnostics on failure.
 * @param {Parameters<typeof evaluateDevSafety>[0]} options
 */
function assertSafeDevEnvironment(options) {
  const result = evaluateDevSafety(options);
  if (!result.ok) {
    console.error(`\n[APPROVEFY SAFETY GUARD] Blocked "${options.mode}" command (fail-closed):\n`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    console.error("\nNo external or database actions were executed.\n");
    process.exit(1);
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const mode = extractArgValue(argv, ["--mode"]) || "localhost";
  const validModes = new Set(["localhost", "shopify-dev", "diag-theme", "migrate", "db-reset"]);
  if (!validModes.has(mode)) {
    console.error(`[APPROVEFY SAFETY GUARD] Unknown --mode "${mode}".`);
    process.exit(1);
  }
  assertSafeDevEnvironment({ mode, argv });
}

module.exports = {
  KNOWN_PROD_SHOPIFY_CLIENT_IDS,
  KNOWN_PROD_APP_HOSTS,
  KNOWN_PROD_SHOPIFY_CONFIG_FILES,
  DISPOSABLE_DB_NAME_PATTERN,
  safeParseDbUrlInfo,
  safeParseHostname,
  isLocalHost,
  parseCsvSet,
  extractArgValue,
  resolveShopifyConfigFilename,
  inspectShopifyTomlFile,
  validateDatabaseUrlForDev,
  validateDatabaseUrlConsistency,
  evaluateDevSafety,
  evaluateMigrateSafety,
  assertSafeDevEnvironment,
};
