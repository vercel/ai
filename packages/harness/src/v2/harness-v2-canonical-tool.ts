/**
 * Runtime representation of a canonical tool call carried under
 * `toolMetadata.canonicalTool`.
 *
 * Each variant identifies a cross-harness tool kind and carries the runtime
 * value of its primary argument.
 */
export type HarnessV2CanonicalToolCall =
  | {
      /**
       * Reads a file from the filesystem.
       */
      readonly kind: 'readFile';

      /**
       * Path of the file being read.
       */
      readonly filePath: string;
    }
  | {
      /**
       * Creates or overwrites a file on the filesystem.
       */
      readonly kind: 'writeFile';

      /**
       * Path of the file being written.
       */
      readonly filePath: string;
    }
  | {
      /**
       * Applies a targeted edit to an existing file.
       */
      readonly kind: 'editFile';

      /**
       * Path of the file being edited.
       */
      readonly filePath: string;
    }
  | {
      /**
       * Deletes a file from the filesystem.
       */
      readonly kind: 'deleteFile';

      /**
       * Path of the file being deleted.
       */
      readonly filePath: string;
    }
  | {
      /**
       * Applies a multi-file patch (adding, updating, moving, or deleting
       * files).
       */
      readonly kind: 'patchFiles';

      /**
       * Paths of the files touched by the patch.
       */
      readonly filePaths: readonly string[];
    }
  | {
      /**
       * Lists entries in a directory.
       *
       * Evaluated against the top-level `builtinToolApprovalPolicy.status`
       * rather than `overrides.fileReads` path rules.
       */
      readonly kind: 'listDirectory';

      /**
       * Path of the directory being listed (empty string for the working
       * directory).
       */
      readonly dirPath: string;
    }
  | {
      /**
       * Finds files matching a glob or filename pattern.
       *
       * Evaluated against the top-level `builtinToolApprovalPolicy.status`
       * rather than `overrides.fileReads` path rules.
       */
      readonly kind: 'glob';

      /**
       * Glob or filename pattern being matched.
       */
      readonly pattern: string;
    }
  | {
      /**
       * Searches file contents for a text or regex pattern.
       *
       * Evaluated against the top-level `builtinToolApprovalPolicy.status`
       * rather than `overrides.fileReads` path rules; when the top-level
       * status is `'approved'`, grep tools may return matching lines from
       * files restricted by `fileReads`.
       */
      readonly kind: 'grep';

      /**
       * Search pattern being matched.
       */
      readonly pattern: string;
    }
  | {
      /**
       * Executes a shell command.
       *
       * Evaluated exclusively against `overrides.bashCommands` (or the
       * top-level `builtinToolApprovalPolicy.status`), never against
       * `overrides.fileReads` or `overrides.fileEdits`.
       */
      readonly kind: 'shell';

      /**
       * Shell command being executed.
       */
      readonly command: string;

      /**
       * Optional working directory override for the command.
       */
      readonly cwd?: string;
    }
  | {
      /**
       * Searches the web.
       */
      readonly kind: 'webSearch';

      /**
       * Search query being run.
       */
      readonly query: string;
    }
  | {
      /**
       * Fetches content from a URL.
       */
      readonly kind: 'webFetch';

      /**
       * Target URL being fetched.
       */
      readonly url: string;
    }
  | {
      /**
       * Loads a skill by name.
       */
      readonly kind: 'skill';

      /**
       * Name of the skill being loaded.
       */
      readonly name: string;
    };

/**
 * Union of all canonical tool kind identifiers.
 */
export type HarnessV2CanonicalToolKind = HarnessV2CanonicalToolCall['kind'];

/**
 * Static canonical tool declaration on a `HarnessV2BuiltinTool`.
 *
 * Declares the tool's canonical `kind` and an extractor that derives the
 * runtime primary argument from the tool's parsed input. Returning `undefined`
 * from the extractor indicates that the call does not match this canonical
 * tool (for example, a multi-action shell tool invoked with `stop` rather than
 * `run`), in which case no `canonicalTool` metadata is attached to the call.
 */
export type HarnessV2CanonicalTool<INPUT = unknown> =
  | {
      /**
       * Reads a file from the filesystem.
       */
      readonly kind: 'readFile';

      /**
       * Extracts the target file path from the tool's input, or `undefined` if
       * the call does not match.
       */
      getFilePath(input: INPUT): string | undefined;
    }
  | {
      /**
       * Creates or overwrites a file on the filesystem.
       */
      readonly kind: 'writeFile';

      /**
       * Extracts the target file path from the tool's input, or `undefined` if
       * the call does not match.
       */
      getFilePath(input: INPUT): string | undefined;
    }
  | {
      /**
       * Applies a targeted edit to an existing file.
       */
      readonly kind: 'editFile';

      /**
       * Extracts the target file path from the tool's input, or `undefined` if
       * the call does not match.
       */
      getFilePath(input: INPUT): string | undefined;
    }
  | {
      /**
       * Deletes a file from the filesystem.
       */
      readonly kind: 'deleteFile';

      /**
       * Extracts the target file path from the tool's input, or `undefined` if
       * the call does not match.
       */
      getFilePath(input: INPUT): string | undefined;
    }
  | {
      /**
       * Applies a multi-file patch (adding, updating, moving, or deleting
       * files).
       */
      readonly kind: 'patchFiles';

      /**
       * Extracts the target file paths from the tool's input, or `undefined`
       * if the call does not match.
       */
      getFilePaths(input: INPUT): readonly string[] | undefined;
    }
  | {
      /**
       * Lists entries in a directory.
       */
      readonly kind: 'listDirectory';

      /**
       * Extracts the target directory path from the tool's input, or
       * `undefined` if the call does not match.
       */
      getDirPath(input: INPUT): string | undefined;
    }
  | {
      /**
       * Finds files matching a glob or filename pattern.
       */
      readonly kind: 'glob';

      /**
       * Extracts the glob or filename pattern from the tool's input, or
       * `undefined` if the call does not match.
       */
      getPattern(input: INPUT): string | undefined;
    }
  | {
      /**
       * Searches file contents for a text or regex pattern.
       */
      readonly kind: 'grep';

      /**
       * Extracts the search pattern from the tool's input, or `undefined` if
       * the call does not match.
       */
      getPattern(input: INPUT): string | undefined;
    }
  | {
      /**
       * Executes a shell command.
       *
       * Evaluated exclusively against `overrides.bashCommands` (or the
       * top-level `builtinToolApprovalPolicy.status`), never against
       * `overrides.fileReads` or `overrides.fileEdits`.
       */
      readonly kind: 'shell';

      /**
       * Extracts the shell command from the tool's input, or `undefined` if
       * the call does not match.
       */
      getCommand(input: INPUT): string | undefined;

      /**
       * Optionally extracts the working directory override from the tool's
       * input, or `undefined` when the command runs in the session work
       * directory.
       */
      getCwd?(input: INPUT): string | undefined;
    }
  | {
      /**
       * Searches the web.
       */
      readonly kind: 'webSearch';

      /**
       * Extracts the search query from the tool's input, or `undefined` if the
       * call does not match.
       */
      getQuery(input: INPUT): string | undefined;
    }
  | {
      /**
       * Fetches content from a URL.
       */
      readonly kind: 'webFetch';

      /**
       * Extracts the target URL from the tool's input, or `undefined` if the
       * call does not match.
       */
      getUrl(input: INPUT): string | undefined;
    }
  | {
      /**
       * Loads a skill by name.
       */
      readonly kind: 'skill';

      /**
       * Extracts the skill name from the tool's input, or `undefined` if the
       * call does not match.
       */
      getName(input: INPUT): string | undefined;
    };
