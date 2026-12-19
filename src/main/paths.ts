import path from "path";
import fs from "fs";

/**
 * Zamienia ścieżkę podaną przez model na ścieżkę bezwzględną wewnątrz `root`.
 * Rzuca błąd, gdy ścieżka próbuje wyjść poza folder (np. "..", ścieżka bezwzględna gdzie indziej).
 */
export function confine(root: string, requested: string): string {
  const base = path.resolve(root);
  const target = path.resolve(base, requested);
  const rel = path.relative(base, target);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
    throw new Error(`Ścieżka wychodzi poza dozwolony folder: ${requested}`);
  }
  // Jeśli plik istnieje, sprawdź też prawdziwą ścieżkę (dowiązania symboliczne).
  if (fs.existsSync(target)) {
    const real = fs.realpathSync(target);
    const realBase = fs.existsSync(base) ? fs.realpathSync(base) : base;
    const realRel = path.relative(realBase, real);
    if (realRel.startsWith("..") || path.isAbsolute(realRel)) {
      throw new Error(`Ścieżka wychodzi poza dozwolony folder: ${requested}`);
    }
  }
  return target;
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
