/**
 * Minimal stand-in for the `obsidian` module. Later tasks extend it as they use more of the API.
 */

type Handler = (...args: unknown[]) => unknown;

export interface ElOptions {
  cls?: string;
  text?: string;
  type?: string;
  placeholder?: string;
  value?: string;
  attr?: Record<string, string>;
}

/** A tiny element that supports the Obsidian helpers the plugin uses. */
export class MockEl {
  children: MockEl[] = [];
  classes = new Set<string>();
  attrs = new Map<string, string>();
  listeners = new Map<string, Handler[]>();
  textContent = "";
  icon: string | null = null;
  disabled = false;
  value = "";
  checked = false;
  parent: MockEl | null = null;

  constructor(public tag = "div") {}

  addClass(...names: string[]): void {
    names.forEach((n) => this.classes.add(n));
  }
  removeClass(...names: string[]): void {
    names.forEach((n) => this.classes.delete(n));
  }
  hasClass(name: string): boolean {
    return this.classes.has(name);
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  setText(text: string): void {
    this.textContent = text;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  empty(): void {
    this.children = [];
    this.textContent = "";
  }
  addEventListener(type: string, handler: Handler): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), handler]);
  }
  dispatch(type: string, event: unknown = {}): void {
    if (type === "click" && this.disabled) return;
    (this.listeners.get(type) ?? []).forEach((h) => h(event));
  }
  createEl(tag: string, options: ElOptions = {}): MockEl {
    const el = new MockEl(tag);
    if (options.cls) el.addClass(...options.cls.split(" "));
    if (options.text) el.textContent = options.text;
    if (options.type) el.attrs.set("type", options.type);
    if (options.placeholder) el.attrs.set("placeholder", options.placeholder);
    if (options.value) el.value = options.value;
    for (const [k, v] of Object.entries(options.attr ?? {})) el.attrs.set(k, v);
    el.parent = this;
    this.children.push(el);
    return el;
  }
  createDiv(options: ElOptions = {}): MockEl {
    return this.createEl("div", options);
  }
  createSpan(options: ElOptions = {}): MockEl {
    return this.createEl("span", options);
  }
  /** All text under this element, joined with spaces. */
  allText(): string {
    return [this.textContent, ...this.children.map((c) => c.allText())].filter(Boolean).join(" ");
  }
  findAll(cls: string): MockEl[] {
    return [
      ...(this.classes.has(cls) ? [this] : []),
      ...this.children.flatMap((c) => c.findAll(cls)),
    ];
  }
  find(cls: string): MockEl | undefined {
    if (this.classes.has(cls)) return this;
    for (const child of this.children) {
      const hit = child.find(cls);
      if (hit) return hit;
    }
    return undefined;
  }
}

export class TFile {
  constructor(public path: string) {}
}

/** The mock app behaves like a current Obsidian. */
export function requireApiVersion(_version: string): boolean {
  return true;
}

export class TFolder {
  constructor(public path: string) {}
}

/** Stand-in for `requestUrl`. Tests that need the network inject an `Http` instead. */
export function requestUrl(_request: unknown): Promise<{ status: number; text: string }> {
  return Promise.reject(new Error("requestUrl is not available in tests"));
}

export class Plugin {
  private stored: unknown = null;
  commands: { id: string; name: string; callback?: () => void; hotkeys?: unknown }[] = [];
  statusBarItems: MockEl[] = [];
  registeredEvents: unknown[] = [];

  constructor(
    public app: unknown = {},
    public manifest: unknown = {},
  ) {}

  async loadData(): Promise<unknown> {
    return this.stored;
  }

  async saveData(data: unknown): Promise<void> {
    this.stored = structuredClone(data);
  }

  addCommand<T extends { id: string; name: string }>(command: T): T {
    this.commands.push(command);
    return command;
  }

  addStatusBarItem(): MockEl {
    const el = new MockEl();
    this.statusBarItems.push(el);
    return el;
  }

  registerEvent(ref: unknown): void {
    this.registeredEvents.push(ref);
  }

  registerDomEvent(el: MockEl, type: string, handler: Handler): void {
    el.addEventListener(type, handler);
  }

  async onload(): Promise<void> {}

  onunload(): void {}
}

export const notices: string[] = [];

export class Notice {
  constructor(public message: string) {
    notices.push(message);
  }
}

export class Modal {
  opened = false;
  contentEl = new MockEl();
  titleEl = new MockEl();
  constructor(public app: unknown) {}
  open(): void {
    this.opened = true;
    openedModals.push(this);
    this.onOpen();
  }
  close(): void {
    this.opened = false;
    this.onClose();
  }
  onOpen(): void {}
  onClose(): void {}
}

export const openedModals: Modal[] = [];

export class FuzzySuggestModal<T> extends Modal {
  placeholder = "";
  getItems(): T[] {
    return [];
  }
  getItemText(_item: T): string {
    return "";
  }
  setPlaceholder(text: string): void {
    this.placeholder = text;
  }
  renderSuggestion(match: { item: T }, el: MockEl): void {
    el.createDiv({ text: this.getItemText(match.item) });
  }
  onChooseItem(_item: T, _evt?: unknown): void {}
}

export function setIcon(parent: MockEl, iconId: string): void {
  parent.icon = iconId;
}

export function debounce<A extends unknown[]>(
  fn: (...args: A) => void,
  _wait?: number,
  _resetTimer?: boolean,
): ((...args: A) => void) & { cancel(): void } {
  return Object.assign((...args: A) => fn(...args), { cancel: () => undefined });
}

type Frontmatter = Record<string, unknown> | null;

/** A fake app: the vault is a map of path to text, with parsed frontmatter given beside it. */
export class MockApp {
  private readonly handlers = new Map<string, Handler[]>();
  layoutReady = true;
  private pendingLayout: (() => void)[] = [];

  folders = new Set<string>();
  /** Set to an object with `setSecret` and `getSecret` to model Obsidian's SecretStorage. */
  secretStorage:
    { setSecret(id: string, v: string): void; getSecret(id: string): string | null } | undefined =
    undefined;

  constructor(public files: Record<string, { text?: string; frontmatter?: Frontmatter }>) {}

  vault = {
    create: (path: string, data: string): Promise<TFile> => {
      if (path in this.files || this.folders.has(path)) {
        return Promise.reject(new Error("File already exists."));
      }
      this.files[path] = { text: data };
      return Promise.resolve(new TFile(path));
    },
    createFolder: (path: string): Promise<TFolder> => {
      if (this.folders.has(path)) return Promise.reject(new Error("Folder already exists."));
      this.folders.add(path);
      return Promise.resolve(new TFolder(path));
    },
    delete: (file: TFile): Promise<void> => {
      delete this.files[file.path];
      return Promise.resolve();
    },
    getMarkdownFiles: (): TFile[] =>
      Object.keys(this.files)
        .filter((p) => p.endsWith(".md"))
        .map((p) => new TFile(p)),
    getAbstractFileByPath: (path: string): TFile | TFolder | null =>
      path in this.files ? new TFile(path) : this.folders.has(path) ? new TFolder(path) : null,
    cachedRead: (file: TFile): Promise<string> =>
      Promise.resolve(this.files[file.path]?.text ?? ""),
    read: (file: TFile): Promise<string> => Promise.resolve(this.files[file.path]?.text ?? ""),
    modify: (file: TFile, data: string): Promise<void> => {
      const entry = this.files[file.path];
      if (!entry) return Promise.reject(new Error(`No such file: ${file.path}`));
      entry.text = data;
      return Promise.resolve();
    },
    process: (file: TFile, fn: (data: string) => string): Promise<string> => {
      const entry = this.files[file.path];
      if (!entry) return Promise.reject(new Error(`No such file: ${file.path}`));
      entry.text = fn(entry.text ?? "");
      return Promise.resolve(entry.text);
    },
    on: (name: string, cb: Handler) => this.on(`vault:${name}`, cb),
  };

  metadataCache = {
    getFileCache: (file: TFile): { frontmatter?: Record<string, unknown> } | null => {
      const frontmatter = this.files[file.path]?.frontmatter;
      return frontmatter ? { frontmatter } : {};
    },
    on: (name: string, cb: Handler) => this.on(`meta:${name}`, cb),
  };

  workspace = {
    onLayoutReady: (cb: () => void): void => {
      if (this.layoutReady) cb();
      else this.pendingLayout.push(cb);
    },
  };

  private on(key: string, cb: Handler): { key: string } {
    this.handlers.set(key, [...(this.handlers.get(key) ?? []), cb]);
    return { key };
  }

  /** Fire an event, for example `emit("meta:changed")`. */
  emit(key: string, ...args: unknown[]): void {
    (this.handlers.get(key) ?? []).forEach((h) => h(...args));
  }

  finishLayout(): void {
    this.layoutReady = true;
    this.pendingLayout.splice(0).forEach((cb) => cb());
  }
}
