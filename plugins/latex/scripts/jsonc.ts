/**
 * Strip C-style line (//) and block (/* … *) comments from a JSON-like string.
 * String literals are respected, so comment markers inside strings are preserved.
 */
export function stripJsonComments(jsonString: string): string {
  let result = ""
  let inString = false
  let escaped = false
  let inComment: false | "line" | "block" = false

  for (let index = 0; index < jsonString.length; index++) {
    const char = jsonString[index]
    const nextChar = jsonString[index + 1]

    if (inString) {
      if (escaped) {
        result += char
        escaped = false
      } else if (char === "\\") {
        result += char
        escaped = true
      } else if (char === '"') {
        result += char
        inString = false
      } else {
        result += char
      }
      continue
    }

    if (inComment === "line") {
      if (char === "\n") {
        inComment = false
        result += char
      }
      continue
    }

    if (inComment === "block") {
      if (char === "*" && nextChar === "/") {
        inComment = false
        index += 1
      }
      continue
    }

    if (char === '"') {
      inString = true
      result += char
    } else if (char === "/" && nextChar === "/") {
      inComment = "line"
      index += 1
    } else if (char === "/" && nextChar === "*") {
      inComment = "block"
      index += 1
    } else {
      result += char
    }
  }

  return result
}
