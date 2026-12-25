/** The bundle format name, written into every bundle. */
export const BUNDLE_FORMAT = "bts-publish-bundle";
/** The bundle format version. A site refuses any other value. */
export const BUNDLE_VERSION = 1;
/** The campaign note key that opts the campaign in to publishing. Only `true` counts. */
export const PUBLISH_KEY = "bts-publish";

/** A frontmatter value that may leave the vault: a short string or a finite number. */
export type FrontmatterValue = string | number;

export interface BundleNote {
  /** Unique, lowercase, kebab-case. Internal links use `bts-note:<slug>`. */
  slug: string;
  type: string;
  title: string;
  frontmatter: Record<string, FrontmatterValue>;
  markdown: string;
}

export interface Bundle {
  format: typeof BUNDLE_FORMAT;
  version: 1;
  campaign: { id: string; name: string; system?: string; status?: string };
  /** The slug of the campaign note when it was exported, otherwise null. */
  home: string | null;
  notes: BundleNote[];
}
