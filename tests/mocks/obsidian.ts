/**
 * Minimal stand-in for the `obsidian` module. Later tasks extend it as they use more of the API.
 */

type Handler = (...args: unknown[]) => unknown;

export interface ElOptions {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | number | boolean | null>;
  type?: string;
  value?: string;
  placeholder?: string;
  title?: string;
}

/** The part of `CSSStyleDeclaration` the plugin uses: custom properties. */
export class MockStyle {
  props = new Map<string, string>();
  setProperty(name: string, value: string): void {
    this.props.set(name, value);
  }
  getPropertyValue(name: string): string {
    return this.props.get(name) ?? "";
  }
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
  type = "";
  placeholder = "";
  title = "";
  parent: MockEl | null = null;
  open = false;
  style = new MockStyle();

  constructor(public tag = "div") {}

  toggleClass(name: string, on: boolean): void {
    if (on) this.addClass(name);
    else this.removeClass(name);
  }
  detach(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  focus(): void {}
  click(): void {
    // As in the DOM: nothing inside a disabled button fires, and a click bubbles to the parents.
    const path: MockEl[] = [this];
    for (let p = this.parent; p; p = p.parent) path.push(p);
    if (path.some((el) => el.disabled)) return;
    if (this.type === "checkbox") {
      this.checked = !this.checked;
      this.dispatch("change");
    }
    path.forEach((el) => el.dispatch("click"));
  }
  /** Set the value as a user typing would. */
  enter(value: string): void {
    this.value = value;
    this.dispatch("input");
    this.dispatch("change");
  }
  findAll(cls: string): MockEl[] {
    const own = this.classes.has(cls) ? [this] : [];
    return [...own, ...this.children.flatMap((c) => c.findAll(cls))];
  }
  /** The first descendant (or self) whose own text contains `text`. */
  findByText(text: string): MockEl | undefined {
    if (this.textContent.includes(text)) return this;
    for (const child of this.children) {
      const hit = child.findByText(text);
      if (hit) return hit;
    }
    return undefined;
  }
  findTag(tag: string): MockEl[] {
    const own = this.tag === tag ? [this] : [];
    return [...own, ...this.children.flatMap((c) => c.findTag(tag))];
  }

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
    this.children.forEach((c) => (c.parent = null));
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
    if (options.cls) {
      const names = Array.isArray(options.cls) ? options.cls : options.cls.split(" ");
      el.addClass(...names);
    }
    if (options.text) el.textContent = options.text;
    if (options.type) {
      el.type = options.type;
      el.attrs.set("type", options.type);
    }
    if (options.value !== undefined) el.value = options.value;
    if (options.placeholder) {
      el.placeholder = options.placeholder;
      el.attrs.set("placeholder", options.placeholder);
    }
    if (options.title) el.title = options.title;
    for (const [k, v] of Object.entries(options.attr ?? {})) {
      if (v !== null) el.attrs.set(k, String(v));
    }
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
  allButtons(): MockEl[] {
    return [
      ...(this.tag === "button" ? [this] : []),
      ...this.children.flatMap((c) => c.allButtons()),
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

export class TFolder {
  constructor(public path: string) {}
}

export const Platform = { isMobile: false, isDesktopApp: true };

/** Set `supported` to false to exercise the fallbacks for older Obsidian versions. */
export const apiVersion = { supported: true };
export function requireApiVersion(_version: string): boolean {
  return apiVersion.supported;
}

export class Setting {
  settingEl: MockEl;
  infoEl: MockEl;
  nameEl: MockEl;
  descEl: MockEl;
  controlEl: MockEl;

  constructor(containerEl: MockEl) {
    this.settingEl = containerEl.createDiv({ cls: "setting-item" });
    this.infoEl = this.settingEl.createDiv({ cls: "setting-item-info" });
    this.nameEl = this.infoEl.createDiv({ cls: "setting-item-name" });
    this.descEl = this.infoEl.createDiv({ cls: "setting-item-description" });
    this.controlEl = this.settingEl.createDiv({ cls: "setting-item-control" });
  }
  setName(name: string): this {
    this.nameEl.textContent = name;
    return this;
  }
  setDesc(desc: string): this {
    this.descEl.textContent = desc;
    return this;
  }
  setHeading(): this {
    this.settingEl.addClass("setting-item-heading");
    return this;
  }
  setClass(cls: string): this {
    this.settingEl.addClass(cls);
    return this;
  }
  addText(cb: (c: TextComponent) => void): this {
    cb(new TextComponent(this.controlEl, "input"));
    return this;
  }
  addTextArea(cb: (c: TextComponent) => void): this {
    cb(new TextComponent(this.controlEl, "textarea"));
    return this;
  }
  addDropdown(cb: (c: DropdownComponent) => void): this {
    cb(new DropdownComponent(this.controlEl));
    return this;
  }
  addToggle(cb: (c: ToggleComponent) => void): this {
    cb(new ToggleComponent(this.controlEl));
    return this;
  }
  addButton(cb: (c: ButtonComponent) => void): this {
    cb(new ButtonComponent(this.controlEl));
    return this;
  }
  addExtraButton(cb: (c: ButtonComponent) => void): this {
    cb(new ButtonComponent(this.controlEl));
    return this;
  }
}

export class TextComponent {
  inputEl: MockEl;
  constructor(parent: MockEl, tag: string) {
    this.inputEl = parent.createEl(tag);
  }
  setValue(value: string): this {
    this.inputEl.value = value;
    return this;
  }
  getValue(): string {
    return this.inputEl.value;
  }
  setPlaceholder(text: string): this {
    this.inputEl.placeholder = text;
    return this;
  }
  setDisabled(disabled: boolean): this {
    this.inputEl.disabled = disabled;
    return this;
  }
  onChange(cb: (value: string) => void): this {
    this.inputEl.addEventListener("input", () => cb(this.inputEl.value));
    return this;
  }
}

export class ToggleComponent {
  toggleEl: MockEl;
  constructor(parent: MockEl) {
    this.toggleEl = parent.createEl("input", { type: "checkbox" });
  }
  setValue(value: boolean): this {
    this.toggleEl.checked = value;
    return this;
  }
  getValue(): boolean {
    return this.toggleEl.checked;
  }
  setDisabled(disabled: boolean): this {
    this.toggleEl.disabled = disabled;
    return this;
  }
  onChange(cb: (value: boolean) => void): this {
    this.toggleEl.addEventListener("change", () => cb(this.toggleEl.checked));
    return this;
  }
}

export class DropdownComponent {
  selectEl: MockEl;
  options: { value: string; label: string }[] = [];
  constructor(parent: MockEl) {
    this.selectEl = parent.createEl("select");
  }
  addOption(value: string, label: string): this {
    this.options.push({ value, label });
    this.selectEl.createEl("option", { text: label, value });
    return this;
  }
  addOptions(options: Record<string, string>): this {
    for (const [value, label] of Object.entries(options)) this.addOption(value, label);
    return this;
  }
  setValue(value: string): this {
    this.selectEl.value = value;
    return this;
  }
  getValue(): string {
    return this.selectEl.value;
  }
  setDisabled(disabled: boolean): this {
    this.selectEl.disabled = disabled;
    return this;
  }
  onChange(cb: (value: string) => void): this {
    this.selectEl.addEventListener("change", () => cb(this.selectEl.value));
    return this;
  }
}

export class ButtonComponent {
  buttonEl: MockEl;
  extraSettingsEl: MockEl;
  constructor(parent: MockEl) {
    this.buttonEl = parent.createEl("button");
    this.extraSettingsEl = this.buttonEl;
  }
  setButtonText(text: string): this {
    this.buttonEl.textContent = text;
    return this;
  }
  setIcon(icon: string): this {
    // As in Obsidian: the icon replaces whatever the button held, label included.
    this.buttonEl.empty();
    this.buttonEl.textContent = "";
    this.buttonEl.icon = icon;
    return this;
  }
  setTooltip(text: string): this {
    this.buttonEl.setAttribute("aria-label", text);
    return this;
  }
  setCta(): this {
    this.buttonEl.addClass("mod-cta");
    return this;
  }
  setWarning(): this {
    this.buttonEl.addClass("mod-warning");
    return this;
  }
  setDisabled(disabled: boolean): this {
    this.buttonEl.disabled = disabled;
    return this;
  }
  onClick(cb: () => void): this {
    this.buttonEl.addEventListener("click", () => cb());
    return this;
  }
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

  settingTabs: unknown[] = [];
  cleanups: (() => void)[] = [];

  addSettingTab(tab: unknown): void {
    this.settingTabs.push(tab);
  }

  register(cb: () => void): void {
    this.cleanups.push(cb);
  }

  async onload(): Promise<void> {}

  onunload(): void {
    this.cleanups.splice(0).forEach((c) => c());
  }
}

export class PluginSettingTab {
  containerEl = new MockEl();
  constructor(
    public app: unknown,
    public plugin: unknown,
  ) {}
  display(): void {}
  hide(): void {}
}

export interface RequestUrlParamMock {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  throw?: boolean;
}
/** Tests never reach a network. A test that gets here has forgotten to inject a transport. */
export function requestUrl(_req: RequestUrlParamMock | string): Promise<never> {
  return Promise.reject(new Error("requestUrl is not available in tests"));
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
  modalEl = new MockEl();
  constructor(public app: unknown) {}
  open(): void {
    this.opened = true;
    openedModals.push(this);
    this.onOpen();
  }
  close(): void {
    if (!this.opened) return;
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
  constructor(public files: Record<string, { text?: string; frontmatter?: Frontmatter }>) {}

  localStorage = new Map<string, unknown>();
  loadLocalStorage(key: string): unknown {
    const v = this.localStorage.get(key);
    return v === undefined ? null : structuredClone(v);
  }
  saveLocalStorage(key: string, data: unknown): void {
    if (data === null) this.localStorage.delete(key);
    else this.localStorage.set(key, structuredClone(data));
  }
  secrets = new Map<string, string>();
  secretStorage = {
    getSecret: (id: string): string | null => this.secrets.get(id) ?? null,
    setSecret: (id: string, value: string): void => {
      this.secrets.set(id, value);
    },
  };
  /** Every adapter write, so a test can prove nothing was written. */
  adapterWrites: string[] = [];

  vault = {
    configDir: ".obsidian",
    /** The raw file adapter. Reads only: the plugin never writes through it. */
    adapter: {
      exists: (path: string): Promise<boolean> =>
        Promise.resolve(path in this.files || this.hasFolder(path)),
      read: (path: string): Promise<string> => {
        const entry = this.files[path];
        return entry
          ? Promise.resolve(entry.text ?? "")
          : Promise.reject(new Error(`ENOENT: ${path}`));
      },
      write: (path: string, _text: string): Promise<void> => {
        this.adapterWrites.push(path);
        return Promise.resolve();
      },
    },
    create: (path: string, text: string): Promise<TFile> => {
      if (path in this.files) return Promise.reject(new Error(`File already exists: ${path}`));
      const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (dir !== "" && !this.folders.has(dir) && !this.hasFolder(dir)) {
        return Promise.reject(new Error(`Folder does not exist: ${dir}`));
      }
      this.files[path] = { text };
      return Promise.resolve(new TFile(path));
    },
    createFolder: (path: string): Promise<void> => {
      this.folders.add(path);
      return Promise.resolve();
    },
    delete: (file: TFile): Promise<void> => {
      delete this.files[file.path];
      return Promise.resolve();
    },
    trash: (file: TFile, _system: boolean): Promise<void> => {
      delete this.files[file.path];
      return Promise.resolve();
    },
    getMarkdownFiles: (): TFile[] =>
      Object.keys(this.files)
        .filter((p) => p.endsWith(".md"))
        .map((p) => new TFile(p)),
    getAbstractFileByPath: (path: string): TFile | TFolder | null => {
      if (path in this.files) return new TFile(path);
      return this.hasFolder(path) ? new TFolder(path) : null;
    },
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

  fileManager = {
    trashFile: (file: TFile): Promise<void> => {
      delete this.files[file.path];
      return Promise.resolve();
    },
  };

  private hasFolder(path: string): boolean {
    return this.folders.has(path) || Object.keys(this.files).some((p) => p.startsWith(`${path}/`));
  }

  metadataCache = {
    getFileCache: (file: TFile): { frontmatter?: Record<string, unknown> } | null => {
      const frontmatter = this.files[file.path]?.frontmatter;
      return frontmatter ? { frontmatter } : {};
    },
    on: (name: string, cb: Handler) => this.on(`meta:${name}`, cb),
  };

  workspace = {
    on: (name: string, cb: Handler) => this.on(`ws:${name}`, cb),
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
