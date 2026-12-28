import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

// Temporary, explicit debt baseline. Unlike the previous empty solution check,
// both projects are compiled and every new diagnostic fails CI.
const baseline = JSON.parse(readFileSync(new URL("./typecheck-baseline.json", import.meta.url), "utf8"));
const actual = {};
const unexpected = [];
const compiler = path.resolve("node_modules/typescript/bin/tsc");
for (const project of ["tsconfig.app.json", "tsconfig.node.json"]) {
  const result = spawnSync(process.execPath, [compiler, "-p", project, "--noEmit", "--pretty", "false"], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (result.error || result.signal) {
    console.error(`TypeScript could not run for ${project}`, result.error?.message ?? result.signal);
    process.exit(1);
  }
  const lines = (result.stdout + result.stderr).split(/\r?\n/);
  let diagnostics = 0;
  for (const line of lines) {
    const match = line.match(/^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/);
    if (!match) {
      if (/^error TS\d+:/.test(line)) unexpected.push(line);
      continue;
    }
    diagnostics++;
    const key = `${match[1].replaceAll("\\", "/")}: ${match[2]}`;
    actual[key] = (actual[key] ?? 0) + 1;
    if (actual[key] > (baseline[key] ?? 0)) unexpected.push(line);
  }
  if (result.status !== 0 && diagnostics === 0) {
    unexpected.push(`${project} failed without parseable file diagnostics:\n${result.stdout}${result.stderr}`);
  }
}
const outstanding = Object.values(actual).reduce((sum, count) => sum + count, 0);
console.log(`TypeScript: ${outstanding} existing/current diagnostics; ${unexpected.length} new or unclassified.`);
console.log("Use npm run typecheck:strict for the full diagnostic output. The debt baseline must be reduced, never expanded for a feature.");
if (unexpected.length) {
  console.error(unexpected.join("\n"));
  process.exitCode = 1;
}
