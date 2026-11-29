import path from 'node:path';

/*
 * Upper bound on the entries scanned inside write-protected directories per
 * check. Exceeding it makes the check report the write as protected, so a
 * large protected directory costs a host approval instead of an unbounded
 * filesystem walk.
 */
export const WRITE_PROTECTION_SCAN_LIMIT = 2000;

export function assertWriteProtectedPathEntries(
  entries: ReadonlyArray<string>,
): void {
  for (const entry of entries) {
    if (
      typeof entry !== 'string' ||
      entry.length === 0 ||
      path.posix.isAbsolute(entry) ||
      entry
        .split('/')
        .some(segment => segment === '' || segment === '.' || segment === '..')
    ) {
      throw new TypeError(
        `Write-protected path entries must be relative paths without empty, "." or ".." segments; received ${JSON.stringify(entry)}.`,
      );
    }
  }
}

/** A null identity means ENOENT, not an unsuccessful filesystem inspection. */
export type WriteProtectionPathIdentities = ReadonlyMap<string, string | null>;

/*
 * realpath need not preserve the on-disk spelling on case-insensitive filesystems.
 * Compare existing prefixes by device/inode, not by JavaScript case conversion.
 * For missing prefixes there is no filesystem object to compare: conservatively
 * protect ASCII case variants, and require approval for ambiguous Unicode names.
 * This deliberately also protects case-variant creations on case-sensitive disks.
 * Without identities (while deciding which symlink targets to scan), use that
 * same conservative comparison rather than skipping a possibly protected tree.
 */
export function isInsideWriteProtectionPath({
  parent,
  candidate,
  pathIdentities,
}: {
  parent: string;
  candidate: string;
  pathIdentities?: WriteProtectionPathIdentities;
}): boolean {
  const parentSegments = path.posix
    .normalize(parent)
    .split('/')
    .filter(Boolean);
  const candidateSegments = path.posix
    .normalize(candidate)
    .split('/')
    .filter(Boolean);
  if (parentSegments.length > candidateSegments.length) return false;

  let parentPrefix = '';
  let candidatePrefix = '';
  for (let index = 0; index < parentSegments.length; index++) {
    const parentSegment = parentSegments[index]!;
    const candidateSegment = candidateSegments[index]!;
    parentPrefix += `/${parentSegment}`;
    candidatePrefix += `/${candidateSegment}`;
    if (parentSegment === candidateSegment) continue;

    if (pathIdentities != null) {
      const parentIdentity = pathIdentities.get(parentPrefix);
      const candidateIdentity = pathIdentities.get(candidatePrefix);
      // Missing inspection records must never turn into an automatic approval.
      if (parentIdentity === undefined || candidateIdentity === undefined)
        return true;
      if (parentIdentity !== null || candidateIdentity !== null) {
        if (parentIdentity !== candidateIdentity) return false;
        continue;
      }
    }

    // Unicode folding/normalization rules vary by filesystem. Do not guess them
    // for names that do not exist yet. Only distinct ASCII names prove a mismatch.
    if (
      /^[\x00-\x7f]*$/.test(parentSegment) &&
      /^[\x00-\x7f]*$/.test(candidateSegment) &&
      parentSegment.toLowerCase() !== candidateSegment.toLowerCase()
    ) {
      return false;
    }
  }
  return true;
}

/*
 * A target matches when it is a protected path, lies inside one, or is a
 * parent of one, since moving or deleting a parent replaces the protected
 * contents. Hard links are invisible to path resolution, so while any
 * protected path exists, files with more than one link match as well.
 */
export function matchesWriteProtectedPath({
  targets,
  protectedPaths,
  anyProtectedPathExists,
  pathIdentities,
}: {
  targets: ReadonlyArray<{ path: string; isMultiLinkFile: boolean }>;
  protectedPaths: ReadonlyArray<string>;
  anyProtectedPathExists: boolean;
  pathIdentities: WriteProtectionPathIdentities;
}): boolean {
  return targets.some(
    target =>
      protectedPaths.some(
        protectedPath =>
          isInsideWriteProtectionPath({
            parent: protectedPath,
            candidate: target.path,
            pathIdentities,
          }) ||
          isInsideWriteProtectionPath({
            parent: target.path,
            candidate: protectedPath,
            pathIdentities,
          }),
      ) ||
      (anyProtectedPathExists && target.isMultiLinkFile),
  );
}
