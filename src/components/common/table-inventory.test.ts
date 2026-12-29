import { readFileSync, readdirSync } from "node:fs";
import { resolve, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const src = resolve(root, "src");
const patterns = new Set(["list", "ledger", "editor", "import", "preview"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const absolute = resolve(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(absolute);
    return entry.name.endsWith(".tsx") && !/\.(?:test|spec)\.tsx$/.test(entry.name) ? [absolute] : [];
  });
}

function attr(node: ts.JsxOpeningElement | ts.JsxSelfClosingElement, name: string): string | undefined {
  const found = node.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === name);
  const value = found?.initializer;
  if (!value) return undefined;
  if (ts.isStringLiteral(value)) return value.text;
  if (ts.isJsxExpression(value) && value.expression && ts.isStringLiteral(value.expression)) return value.expression.text;
  return undefined;
}

describe("inventory of every operational table surface", () => {
  it("requires an explicit documented ID and pattern; raw HTML tables are only primitive or print", () => {
    const inventory = readFileSync(resolve(root, "docs/table-inventory-ux.md"), "utf8");
    const expected = new Map([...inventory.matchAll(/^\| ([a-z][a-z0-9-]+) \| (src\/[^| ]+) \| (list|ledger|editor|import|preview) \|/gm)].map(m => [m[1], { path: m[2], pattern: m[3] }]));
    expect(expected.size).toBeGreaterThanOrEqual(51);
    const seen = new Set<string>();
    const violations: string[] = [];
    for (const absolute of sourceFiles(src)) {
      const file = relative(root, absolute).replace(/\\/g, "/");
      const contents = readFileSync(absolute, "utf8");
      const parsed = ts.createSourceFile(absolute, contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      function visit(node: ts.Node) {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(parsed);
          const at = `${file}:${parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1}`;
          if (tag === "table") {
            const allowed = file === "src/components/ui/table.tsx" || (file === "src/pages/Technicians.tsx" && attr(node, "className") === "print-table");
            if (!allowed) violations.push(`${at}: HTML table fuera del contrato`);
          }
          const dynamicPrimitive = file === "src/components/data-table/DataTable.tsx" || file === "src/components/ui/table.tsx";
          if (!dynamicPrimitive) {
            const canonical = tag === "Table" || tag === "DataTable";
            const id = attr(node, canonical ? "tableId" : "data-table-id");
            const pattern = attr(node, canonical ? "pattern" : "data-table-pattern");
            if (canonical && !id) violations.push(`${at}: ${tag} sin tableId explícito`);
            if (id) {
              seen.add(id);
              if (!pattern || !patterns.has(pattern)) violations.push(`${at}: ${id} sin patrón válido`);
              const registered = expected.get(id);
              if (!registered) violations.push(`${at}: ${id} no está en el inventario`);
              else if (registered.path !== file || registered.pattern !== pattern) violations.push(`${at}: ${id} difiere del inventario (${registered.path}, ${registered.pattern})`);
            }
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(parsed);
    }
    for (const id of expected.keys()) if (!seen.has(id)) violations.push(`${id} figura en inventario pero no se encuentra en JSX`);
    expect(violations).toEqual([]);
  });
});
