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

export type WriteProtectionPathIdentities = ReadonlyMap<string, string | null>;

/*
 * realpath need not preserve the on-disk spelling on case-insensitive filesystems.
 * Compare existing prefixes by device/inode, not by JavaScript case conversion.
 * When an identity is missing or unavailable, conservatively protect every
 * case and Unicode variant of an ASCII name and require approval for any two
 * different non-ASCII names.
 * This deliberately also protects case-variant creations on case-sensitive disks.
 * Without identities (while deciding which symlink targets to scan), only
 * distinct ASCII names differ, so no possibly protected tree is skipped.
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
      if (parentIdentity === undefined || candidateIdentity === undefined)
        return true;
      if (parentIdentity !== null && candidateIdentity !== null) {
        if (parentIdentity !== candidateIdentity) return false;
        continue;
      }
    }

    // Unicode folding/normalization rules vary by filesystem, but every case,
    // normalization or ignorable-character spelling of an ASCII name folds to
    // it. Two non-ASCII names can still be one entry where foldName separates
    // them.
    const comparable =
      pathIdentities == null
        ? isAsciiSegment(parentSegment) && isAsciiSegment(candidateSegment)
        : isAsciiSegment(parentSegment) || isAsciiSegment(candidateSegment);
    if (comparable && foldName(parentSegment) !== foldName(candidateSegment)) {
      return false;
    }
  }
  return true;
}

function isAsciiSegment(segment: string): boolean {
  for (const character of segment) {
    if (character.charCodeAt(0) > 0x7f) return false;
  }
  return true;
}

/*
 * Folds away what filesystems ignore in names: canonical and compatibility
 * equivalence, default-ignorable code points (which HFS+ skips), and case,
 * through a lowercase/uppercase round trip that merges what full case folding
 * and upper-casing merge (ß, ẞ and SS fold alike). An ASCII name folds to its
 * lowercase form.
 */
function foldName(segment: string): string {
  return segment
    .normalize('NFKD')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKC');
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
