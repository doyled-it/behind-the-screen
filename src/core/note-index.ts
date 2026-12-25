import { parseNote } from "./frontmatter";
import type { VaultAdapter } from "./vault-adapter";

/** A note that has frontmatter. The body is not kept, so the index stays small. */
export interface NoteEntry {
  path: string;
  frontmatter: Record<string, unknown>;
}

/** A note's path and frontmatter from any source, such as Obsidian's metadata cache. */
export interface IndexSource {
  path: string;
  frontmatter: Record<string, unknown> | null | undefined;
}

/** True for a Markdown note outside dot-directories and `_templates` folders. */
export function isIndexablePath(path: string): boolean {
  if (!path.toLowerCase().endsWith(".md")) return false;
  return !path.split("/").some((segment) => segment.startsWith(".") || segment === "_templates");
}

/** Build the index from frontmatter that is already parsed. */
export function indexFromSources(sources: Iterable<IndexSource>): NoteEntry[] {
  const out: NoteEntry[] = [];
  for (const { path, frontmatter } of sources) {
    if (frontmatter && isIndexablePath(path)) out.push({ path, frontmatter });
  }
  return out;
}

const BATCH = 64;

/** Read every note through the adapter and keep those that have frontmatter. */
export async function buildNoteIndex(vault: VaultAdapter): Promise<NoteEntry[]> {
  const paths = (await vault.listFiles()).filter(isIndexablePath);
  const sources: IndexSource[] = [];
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    const parsed = await Promise.all(
      batch.map(async (path) => ({
        path,
        frontmatter: parseNote(await vault.read(path)).frontmatter,
      })),
    );
    sources.push(...parsed);
  }
  return indexFromSources(sources);
}
