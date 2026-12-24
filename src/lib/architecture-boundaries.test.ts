import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;

const FORBIDDEN_LAYER_EDGES: Record<string, ReadonlySet<string>> = {
  components: new Set(["app", "settings"]),
  lib: new Set(["app", "settings", "components"]),
  styles: new Set(["app", "settings", "components", "modules", "lib"]),
  modules: new Set(["app", "settings"]),
};

function layerFor(absPath: string): string | null {
  const rel = path.relative(path.join(ROOT, "src"), absPath);
  if (rel.startsWith("..")) return null;
  return rel.split(path.sep)[0] ?? null;
}

function findViolationsInSource(filePath: string, source: string): string[] {
  const fromLayer = layerFor(filePath);
  if (!fromLayer) return [];
  const forbidden = FORBIDDEN_LAYER_EDGES[fromLayer];
  if (!forbidden) return [];
  const hits: string[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2] ?? "";
    let toLayer: string | null = null;
    if (spec.startsWith("@/")) {
      toLayer = spec.slice(2).split("/")[0] ?? null;
    } else if (spec.startsWith(".")) {
      toLayer = layerFor(path.resolve(path.dirname(filePath), spec));
    }
    if (toLayer && forbidden.has(toLayer)) {
      hits.push(`${path.relative(ROOT, filePath)}: ${fromLayer} -> ${toLayer} (${spec})`);
    }
  }
  return hits;
}

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.(?:ts|tsx|js|jsx|mts|cts)$/.test(entry) && !/\.(?:test|spec)\./.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe("architecture boundaries", () => {
  it("flags synthetic forbidden cross-layer imports", () => {
    const fakeUi = path.join(ROOT, "src/components/bad.tsx");
    const violations = findViolationsInSource(fakeUi, `import { x } from "../app/root";\n`);
    expect(violations).toHaveLength(1);
    const fakeLib = path.join(ROOT, "src/lib/bad.ts");
    expect(findViolationsInSource(fakeLib, `import { y } from "@/settings/store";\n`)).toHaveLength(1);
  });

  it("has zero forbidden cross-layer imports across src/", () => {
    const violations = listSourceFiles(path.join(ROOT, "src")).flatMap((file) =>
      findViolationsInSource(file, readFileSync(file, "utf8")),
    );
    expect(violations).toEqual([]);
  });
});
