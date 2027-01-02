import { execFileSync } from "node:child_process";

/** The version from the latest git tag, for the builds; empty for a copy without git or tags. */
export function gitVersion(root: string): string {
  try {
    return execFileSync("git", ["describe", "--tags", "--match", "[0-9]*"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}
