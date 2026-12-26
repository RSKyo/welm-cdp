// -----------------------------------------------------------------------------
// infra/config.js
// -----------------------------------------------------------------------------
// Application-specific persistent configuration management.
//
// Configuration file:
// - Windows: %LOCALAPPDATA%/<app-name>/config.json
// - macOS/Linux: ~/.local/share/<app-name>/config.json
//
// Public API:
// - config.load()
// - config.get(keyPath)
// - config.set(keyPath, value)
//
// Design:
// - The application name is automatically obtained from package.json.
// - The configuration directory is resolved based on the operating system.
// - Configuration is stored as a single JSON object.
// - Nested configuration values are accessed using dot-separated key paths.
// - Missing or empty configuration files are treated as empty objects.
// - Missing intermediate objects are created automatically when setting values.
// - Unsafe path keys are rejected to prevent prototype pollution.
// - The configuration directory is created automatically when needed.
// - Files are written through a temporary file and atomically replaced.
// - Read and write operations are synchronous because configuration files
//   are small and normally accessed during startup or configuration changes.
//
// Version: 0.3.0
// Last modified: 2026-12-26
// -----------------------------------------------------------------------------

import fs from "node:fs";
import os from "node:os";
import nodePath from "node:path";
import packageJson from "../package.json" with { type: "json" };

const APP_NAME = packageJson.name;
const APP_CONFIG_DIR = getAppConfigDir(APP_NAME);
const APP_CONFIG_PATH = nodePath.join(APP_CONFIG_DIR, "config.json");

const unsafePathKeys = new Set(["__proto__", "constructor", "prototype"]);

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

export const config = {
  load,
  get,
  set,
};

/**
 * Load the complete configuration object.
 *
 * @returns {Object}
 * Complete configuration object.
 */
function load() {
  return readConfigFile();
}

/**
 * Get a configuration value by dot path.
 *
 * @example
 * const chromeBin = config.get("cdp.chromeBin");
 *
 * @param {string} keyPath
 * Non-empty dot path such as "cdp.chromeBin".
 *
 * @returns {*}
 * Configuration value, or undefined when the path does not exist.
 */
function get(keyPath) {
  const keys = resolveKeyPath(keyPath);
  const configJson = readConfigFile();

  return getDeepValue(configJson, keys);
}

/**
 * Set a configuration value by dot path.
 *
 * Missing intermediate objects are created automatically.
 * Existing intermediate values that are not plain objects
 * are replaced with plain objects.
 *
 * @example
 * config.set(
 *   "cdp.chromeBin",
 *   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
 * );
 *
 * @param {string} keyPath
 * Non-empty dot path such as "cdp.chromeBin".
 *
 * @param {*} value
 * JSON-serializable configuration value.
 *
 * @returns {boolean}
 * Returns true after the value has been written.
 */
function set(keyPath, value) {
  const keys = resolveKeyPath(keyPath);

  if (value === undefined) {
    throw new Error("[config] value must not be undefined");
  }

  const configJson = readConfigFile();

  setDeepValue(configJson, keys, value);
  writeConfigFile(configJson);

  return true;
}

// -----------------------------------------------------------------------------
// Private Helpers
// -----------------------------------------------------------------------------

function getPlatform() {
  switch (process.platform) {
    case "win32":
      return "windows";

    case "darwin":
      return "macos";

    default:
      return process.platform;
  }
}

function getAppConfigDir(appName) {
  const homeDir = os.homedir();

  switch (getPlatform()) {
    case "windows":
      return nodePath.join(
        process.env.LOCALAPPDATA || nodePath.join(homeDir, "AppData", "Local"),
        appName,
      );

    default:
      return nodePath.join(homeDir, ".local", "share", appName);
  }
}

function readConfigFile() {
  let raw;

  try {
    raw = fs.readFileSync(APP_CONFIG_PATH, "utf-8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      return {};
    }

    throw error;
  }

  if (raw.trim() === "") {
    return {};
  }

  let configJson;

  try {
    configJson = JSON.parse(raw);
  } catch {
    throw new Error(`[config] invalid JSON file: ${APP_CONFIG_PATH}`);
  }

  if (!isPlainObject(configJson)) {
    throw new Error(
      `[config] config root must be a plain object: ${APP_CONFIG_PATH}`,
    );
  }

  return configJson;
}

function writeConfigFile(configJson) {
  fs.mkdirSync(APP_CONFIG_DIR, {
    recursive: true,
  });

  const content = JSON.stringify(configJson, null, 2);

  const tempPath = `${APP_CONFIG_PATH}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tempPath, content, "utf-8");
    fs.renameSync(tempPath, APP_CONFIG_PATH);
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
  }
}

function resolveKeyPath(keyPath) {
  if (typeof keyPath !== "string" || keyPath.trim() === "") {
    throw new Error("[config] path must be a non-empty string");
  }

  const keys = keyPath.split(".");

  return keys.map((key) => {
    if (key.trim() === "") {
      throw new Error(`[config] invalid path: ${keyPath}`);
    }

    if (unsafePathKeys.has(key.trim())) {
      throw new Error(`[config] unsafe path key: ${key}`);
    }

    return key.trim();
  });
}

function getDeepValue(obj, keys) {
  let current = obj;

  for (const key of keys) {
    if (
      current === null ||
      typeof current !== "object" ||
      !Object.hasOwn(current, key)
    ) {
      return undefined;
    }

    current = current[key];
  }

  return current;
}

function setDeepValue(obj, keys, value) {
  let current = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];

    if (!isPlainObject(current[key])) {
      current[key] = {};
    }

    current = current[key];
  }

  current[keys[keys.length - 1]] = value;
}

function isPlainObject(value) {
  if (value === null || typeof value !== "object") {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}
