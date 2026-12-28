import { findPrivatePathViolations, loadForbiddenNames } from "../private-paths";
import { listRepoFiles, readSourceFiles } from "../repo";

const names = loadForbiddenNames();
if (names.length === 0) {
  process.stderr.write(
    "private-paths: no private names configured (FORKCAST_PRIVATE_NAMES or .private-names); " +
      "checking home paths only\n",
  );
}

const violations = findPrivatePathViolations(readSourceFiles(listRepoFiles()), names);
for (const violation of violations) {
  process.stderr.write(`private-paths: ${violation.rule} at ${violation.path}:${violation.line}\n`);
}
if (violations.length > 0) process.exit(1);
process.stdout.write("private-paths: ok\n");
