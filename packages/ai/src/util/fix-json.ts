type State =
  | 'ROOT'
  | 'FINISH'
  | 'INSIDE_STRING'
  | 'INSIDE_STRING_ESCAPE'
  | 'INSIDE_STRING_UNICODE_ESCAPE'
  | 'INSIDE_LITERAL'
  | 'INSIDE_NUMBER'
  | 'INSIDE_OBJECT_START'
  | 'INSIDE_OBJECT_KEY'
  | 'INSIDE_OBJECT_AFTER_KEY'
  | 'INSIDE_OBJECT_BEFORE_VALUE'
  | 'INSIDE_OBJECT_AFTER_VALUE'
  | 'INSIDE_OBJECT_AFTER_COMMA'
  | 'INSIDE_ARRAY_START'
  | 'INSIDE_ARRAY_AFTER_VALUE'
  | 'INSIDE_ARRAY_AFTER_COMMA';

// Implemented as a scanner with additional fixing
// that performs a single linear time scan pass over the partial JSON.
//
// The states should ideally match relevant states from the JSON spec:
// https://www.json.org/json-en.html
//
// Please note that invalid JSON is not considered/covered, because it
// is assumed that the resulting JSON will be processed by a standard
// JSON parser that will detect any invalid JSON.
export function fixJson(input: string): string {
  const fixer = createJsonFixer();
  fixer.append(input);
  return fixer.fix();
}

/**
 * Creates a resumable version of `fixJson` for text that arrives in chunks.
 * Each character is scanned once, when it is appended.
 */
export function createJsonFixer() {
  const stack: State[] = ['ROOT'];
  let input = '';
  let lastValidIndex = -1;
  let literalStart: number | null = null;
  let unicodeEscapeDigits = 0;
  let stringStart = -1;
  // Exact nesting for valid JSON, unlike the states above, which do not
  // recognize escapes in object keys.
  let depth = 0;
  let isQuoted = false;
  let isEscaped = false;

  function isHexDigit(char: string) {
    return (
      (char >= '0' && char <= '9') ||
      (char >= 'A' && char <= 'F') ||
      (char >= 'a' && char <= 'f')
    );
  }

  function processValueStart(char: string, i: number, swapState: State) {
    {
      switch (char) {
        case '"': {
          lastValidIndex = i;
          stringStart = i;
          stack.pop();
          stack.push(swapState);
          stack.push('INSIDE_STRING');
          break;
        }

        case 'f':
        case 't':
        case 'n': {
          lastValidIndex = i;
          literalStart = i;
          stack.pop();
          stack.push(swapState);
          stack.push('INSIDE_LITERAL');
          break;
        }

        case '-': {
          stack.pop();
          stack.push(swapState);
          stack.push('INSIDE_NUMBER');
          break;
        }
        case '0':
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8':
        case '9': {
          lastValidIndex = i;
          stack.pop();
          stack.push(swapState);
          stack.push('INSIDE_NUMBER');
          break;
        }

        case '{': {
          lastValidIndex = i;
          stack.pop();
          stack.push(swapState);
          stack.push('INSIDE_OBJECT_START');
          break;
        }

        case '[': {
          lastValidIndex = i;
          stack.pop();
          stack.push(swapState);
          stack.push('INSIDE_ARRAY_START');
          break;
        }
      }
    }
  }

  function processAfterObjectValue(char: string, i: number) {
    switch (char) {
      case ',': {
        stack.pop();
        stack.push('INSIDE_OBJECT_AFTER_COMMA');
        break;
      }
      case '}': {
        lastValidIndex = i;
        stack.pop();
        break;
      }
    }
  }

  function processAfterArrayValue(char: string, i: number) {
    switch (char) {
      case ',': {
        stack.pop();
        stack.push('INSIDE_ARRAY_AFTER_COMMA');
        break;
      }
      case ']': {
        lastValidIndex = i;
        stack.pop();
        break;
      }
    }
  }

  function append(chunk: string) {
    const start = input.length;
    input += chunk;

    for (let offset = 0; offset < chunk.length; offset++) {
      scan(chunk[offset], start + offset);
      trackNesting(chunk[offset]);
    }
  }

  function trackNesting(char: string) {
    if (isEscaped) {
      isEscaped = false;
    } else if (isQuoted) {
      isEscaped = char === '\\';
      isQuoted = char !== '"';
    } else if (char === '"') {
      isQuoted = true;
    } else if (char === '{' || char === '[') {
      depth++;
    } else if (char === '}' || char === ']') {
      depth--;
    }
  }

  function scan(char: string, i: number) {
    const currentState = stack[stack.length - 1];

    switch (currentState) {
      case 'ROOT':
        processValueStart(char, i, 'FINISH');
        break;

      case 'INSIDE_OBJECT_START': {
        switch (char) {
          case '"': {
            stack.pop();
            stack.push('INSIDE_OBJECT_KEY');
            break;
          }
          case '}': {
            lastValidIndex = i;
            stack.pop();
            break;
          }
        }
        break;
      }

      case 'INSIDE_OBJECT_AFTER_COMMA': {
        switch (char) {
          case '"': {
            stack.pop();
            stack.push('INSIDE_OBJECT_KEY');
            break;
          }
        }
        break;
      }

      case 'INSIDE_OBJECT_KEY': {
        switch (char) {
          case '"': {
            stack.pop();
            stack.push('INSIDE_OBJECT_AFTER_KEY');
            break;
          }
        }
        break;
      }

      case 'INSIDE_OBJECT_AFTER_KEY': {
        switch (char) {
          case ':': {
            stack.pop();
            stack.push('INSIDE_OBJECT_BEFORE_VALUE');

            break;
          }
        }
        break;
      }

      case 'INSIDE_OBJECT_BEFORE_VALUE': {
        processValueStart(char, i, 'INSIDE_OBJECT_AFTER_VALUE');
        break;
      }

      case 'INSIDE_OBJECT_AFTER_VALUE': {
        processAfterObjectValue(char, i);
        break;
      }

      case 'INSIDE_STRING': {
        switch (char) {
          case '"': {
            stack.pop();
            lastValidIndex = i;
            break;
          }

          case '\\': {
            stack.push('INSIDE_STRING_ESCAPE');
            break;
          }

          default: {
            lastValidIndex = i;
          }
        }

        break;
      }

      case 'INSIDE_ARRAY_START': {
        switch (char) {
          case ']': {
            lastValidIndex = i;
            stack.pop();
            break;
          }

          default: {
            processValueStart(char, i, 'INSIDE_ARRAY_AFTER_VALUE');
            break;
          }
        }
        break;
      }

      case 'INSIDE_ARRAY_AFTER_VALUE': {
        switch (char) {
          case ',': {
            stack.pop();
            stack.push('INSIDE_ARRAY_AFTER_COMMA');
            break;
          }

          case ']': {
            lastValidIndex = i;
            stack.pop();
            break;
          }

          default: {
            lastValidIndex = i;
            break;
          }
        }

        break;
      }

      case 'INSIDE_ARRAY_AFTER_COMMA': {
        processValueStart(char, i, 'INSIDE_ARRAY_AFTER_VALUE');
        break;
      }

      case 'INSIDE_STRING_ESCAPE': {
        stack.pop();

        if (char === 'u') {
          unicodeEscapeDigits = 0;
          stack.push('INSIDE_STRING_UNICODE_ESCAPE');
        } else {
          lastValidIndex = i;
        }

        break;
      }

      case 'INSIDE_STRING_UNICODE_ESCAPE': {
        if (isHexDigit(char)) {
          unicodeEscapeDigits++;

          if (unicodeEscapeDigits === 4) {
            stack.pop();
            lastValidIndex = i;
          }
        }

        break;
      }

      case 'INSIDE_NUMBER': {
        switch (char) {
          case '0':
          case '1':
          case '2':
          case '3':
          case '4':
          case '5':
          case '6':
          case '7':
          case '8':
          case '9': {
            lastValidIndex = i;
            break;
          }

          case 'e':
          case 'E':
          case '-':
          case '.': {
            break;
          }

          case ',': {
            stack.pop();

            if (stack[stack.length - 1] === 'INSIDE_ARRAY_AFTER_VALUE') {
              processAfterArrayValue(char, i);
            }

            if (stack[stack.length - 1] === 'INSIDE_OBJECT_AFTER_VALUE') {
              processAfterObjectValue(char, i);
            }

            break;
          }

          case '}': {
            stack.pop();

            if (stack[stack.length - 1] === 'INSIDE_OBJECT_AFTER_VALUE') {
              processAfterObjectValue(char, i);
            }

            break;
          }

          case ']': {
            stack.pop();

            if (stack[stack.length - 1] === 'INSIDE_ARRAY_AFTER_VALUE') {
              processAfterArrayValue(char, i);
            }

            break;
          }

          default: {
            stack.pop();
            break;
          }
        }

        break;
      }

      case 'INSIDE_LITERAL': {
        const partialLiteral = input.substring(literalStart!, i + 1);

        if (
          !'false'.startsWith(partialLiteral) &&
          !'true'.startsWith(partialLiteral) &&
          !'null'.startsWith(partialLiteral)
        ) {
          stack.pop();

          if (stack[stack.length - 1] === 'INSIDE_OBJECT_AFTER_VALUE') {
            processAfterObjectValue(char, i);
          } else if (stack[stack.length - 1] === 'INSIDE_ARRAY_AFTER_VALUE') {
            processAfterArrayValue(char, i);
          }
        } else {
          lastValidIndex = i;
        }

        break;
      }
    }
  }

  /** Closes everything that is still open after the last valid character. */
  function fix(validInput = input.slice(0, lastValidIndex + 1)): string {
    let result = validInput;

    for (let i = stack.length - 1; i >= 0; i--) {
      const state = stack[i];

      switch (state) {
        case 'INSIDE_STRING': {
          result += '"';
          break;
        }

        case 'INSIDE_OBJECT_KEY':
        case 'INSIDE_OBJECT_AFTER_KEY':
        case 'INSIDE_OBJECT_AFTER_COMMA':
        case 'INSIDE_OBJECT_START':
        case 'INSIDE_OBJECT_BEFORE_VALUE':
        case 'INSIDE_OBJECT_AFTER_VALUE': {
          result += '}';
          break;
        }

        case 'INSIDE_ARRAY_START':
        case 'INSIDE_ARRAY_AFTER_COMMA':
        case 'INSIDE_ARRAY_AFTER_VALUE': {
          result += ']';
          break;
        }

        case 'INSIDE_LITERAL': {
          const partialLiteral = input.substring(literalStart!, input.length);

          if ('true'.startsWith(partialLiteral)) {
            result += 'true'.slice(partialLiteral.length);
          } else if ('false'.startsWith(partialLiteral)) {
            result += 'false'.slice(partialLiteral.length);
          } else if ('null'.startsWith(partialLiteral)) {
            result += 'null'.slice(partialLiteral.length);
          }
        }
      }
    }

    return result;
  }

  /**
   * Whether a string, object, or array is still open. Such text cannot be
   * valid JSON until it is repaired.
   */
  function isOpen(): boolean {
    return isQuoted || depth > 0;
  }

  /**
   * The string value that is still open: `start` is the index of its opening
   * quote, `end` the index after its last complete character.
   */
  function getOpenString(): { start: number; end: number } | undefined {
    return stack.includes('INSIDE_STRING')
      ? { start: stringStart, end: lastValidIndex + 1 }
      : undefined;
  }

  return { append, fix, isOpen, getOpenString };
}
