/** What `git describe` says: 1.12.1 on a release, 1.12.1-3-gabc1234 three commits after it. */
const DESCRIBED = /^(\d+)\.(\d+)\.(\d+)(?:-(\d+)-g([0-9a-f]+))?$/;

/** As shown in the app: "1.12.1", or "1.12.1 + 3 (abc1234)" between releases; undefined when not known. */
export function versionLabel(version: string | undefined): string | undefined {
  const m = DESCRIBED.exec(version ?? "");
  // 0.0.0 is an Android build made without git.
  if (!m || version === "0.0.0") return undefined;
  const release = `${m[1]}.${m[2]}.${m[3]}`;
  return m[4] ? `${release} + ${m[4]} (${m[5]})` : release;
}

/** Whether the release `latest` is newer than the running `version`. */
export function isNewer(latest: string, version: string | undefined): boolean {
  const a = DESCRIBED.exec(latest);
  const b = DESCRIBED.exec(version ?? "");
  if (!a || !b) return false;
  for (const i of [1, 2, 3]) if (+a[i] !== +b[i]) return +a[i] > +b[i];
  return false;
}
