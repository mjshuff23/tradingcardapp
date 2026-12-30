const { spawnSync } = require("node:child_process");
const scope = ["--workspaces", "--include-workspace-root"];
for (const [cmd, ...args] of [
  ["ls", "--all"],
  ["outdated"],
  ["audit", "--omit=dev"],
  ["audit"],
]) {
  const label = [cmd, ...args].join(" ");
  const result = spawnSync("npm", [cmd, ...args, ...scope, "--json"], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  const data = JSON.parse(result.stdout || "{}");
  if (
    result.error ||
    data.error ||
    result.status === null ||
    (!result.stdout && result.status !== 0)
  )
    throw Error("npm " + label + " unavailable");
  if (cmd === "audit") {
    if (!data.metadata?.vulnerabilities) throw Error("No audit results");
    console.log(label, data.metadata.vulnerabilities);
    console.table(
      Object.entries(data.vulnerabilities).map(([name, value]) => ({
        name,
        severity: value.severity,
        direct: value.isDirect,
      })),
    );
    if (result.status) process.exitCode = 1;
  } else if (cmd === "ls") {
    console.log("Dependency tree", data.problems ?? "OK");
    if (result.status) process.exitCode = 1;
  } else {
    console.table(
      Object.entries(data).flatMap(([name, entries]) =>
        [entries]
          .flat()
          .map(({ current, wanted, latest }) => ({
            name,
            current,
            wanted,
            latest,
          })),
      ),
    );
    if (result.status > 1) process.exitCode = 1;
  }
}
