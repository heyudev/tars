import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/**
 * Packages and prefixes that src/core/** must never import directly.
 * Keep platform SDKs, LLM vendor SDKs, and concrete storage drivers behind ports/adapters.
 */
export const FORBIDDEN_CORE_PACKAGES = [
  "@larksuiteoapi/",
  "@slack/",
  "discord.js",
  "@discordjs/",
  "grammy",
  "telegraf",
  "openai",
  "@anthropic-ai/",
  "@google/genai",
  "@google/generative-ai",
  "node:sqlite",
  "better-sqlite3",
  "pg",
  "mysql2",
  "drizzle-orm",
  "@prisma/",
];

const FORBIDDEN_CORE_INTERNAL_SEGMENTS = [
  "src/adapters/",
  "src/support/",
  "src/replay/",
];

/**
 * Recursively collects source files under a directory.
 * @param {string} dir
 * @returns {string[]}
 */
function collectSourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath));
    } else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Extracts all static import, export-from, dynamic import(), and require() specifiers via TypeScript AST.
 * @param {string} filePath
 * @param {string} sourceText
 * @returns {Array<{ specifier: string, line: number }>}
 */
function extractModuleSpecifiers(filePath, sourceText) {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );
  const specifiers = [];

  /** @param {ts.Node} node */
  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(
        node.moduleSpecifier.getStart(sourceFile),
      );
      specifiers.push({ specifier: node.moduleSpecifier.text, line: line + 1 });
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === "require";
      if (isDynamicImport || isRequire) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.arguments[0].getStart(sourceFile),
        );
        specifiers.push({ specifier: node.arguments[0].text, line: line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specifiers;
}

/**
 * Checks architectural dependency boundaries under `<rootDir>/src/core`.
 * @param {string} rootDir
 * @returns {Array<{ file: string, line: number, specifier: string, reason: string }>}
 */
export function checkCoreDependencies(rootDir) {
  const coreDir = path.join(rootDir, "src", "core");
  const files = collectSourceFiles(coreDir);
  const violations = [];

  for (const filePath of files) {
    const sourceText = fs.readFileSync(filePath, "utf8");
    const relFile = path.relative(rootDir, filePath).replaceAll(path.sep, "/");
    const specifiers = extractModuleSpecifiers(filePath, sourceText);

    for (const { specifier, line } of specifiers) {
      const forbiddenPkg = FORBIDDEN_CORE_PACKAGES.find(
        (prefix) =>
          prefix.endsWith("/")
            ? specifier.startsWith(prefix)
            : specifier === prefix || specifier.startsWith(`${prefix}/`),
      );
      if (forbiddenPkg) {
        violations.push({
          file: relFile,
          line,
          specifier,
          reason: `src/core must not import external platform/vendor SDK "${specifier}"`,
        });
        continue;
      }

      if (specifier.startsWith(".")) {
        const resolved = path.resolve(path.dirname(filePath), specifier);
        const relResolved = path
          .relative(rootDir, resolved)
          .replaceAll(path.sep, "/");
        const forbiddenSeg = FORBIDDEN_CORE_INTERNAL_SEGMENTS.find((seg) =>
          relResolved.startsWith(seg) || `${relResolved}/` === seg,
        );
        if (forbiddenSeg) {
          violations.push({
            file: relFile,
            line,
            specifier,
            reason: `src/core must not depend on "${relResolved}" (forbidden layer: ${forbiddenSeg})`,
          });
        }
      }
    }
  }

  return violations;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const violations = checkCoreDependencies(rootDir);
  if (violations.length > 0) {
    console.error("Architecture dependency violations found:");
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} imports "${v.specifier}": ${v.reason}`);
    }
    process.exit(1);
  }
  console.log("Dependency boundary check passed (src/core is isolated).");
}
