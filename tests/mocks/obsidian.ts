/**
 * Minimal stand-in for the `obsidian` module. Later tasks extend it as they use more of the API.
 */

export class Plugin {
  private stored: unknown = null;

  constructor(
    public app: unknown = {},
    public manifest: unknown = {},
  ) {}

  async loadData(): Promise<unknown> {
    return this.stored;
  }

  async saveData(data: unknown): Promise<void> {
    this.stored = data;
  }

  addCommand(command: unknown): unknown {
    return command;
  }

  addStatusBarItem(): { setText(text: string): void } {
    return { setText: () => undefined };
  }

  async onload(): Promise<void> {}

  onunload(): void {}
}

export class Notice {
  constructor(public message: string) {}
}

export class Modal {
  constructor(public app: unknown) {}
  open(): void {}
  close(): void {}
}

export class FuzzySuggestModal<T> extends Modal {
  getItems(): T[] {
    return [];
  }
  getItemText(_item: T): string {
    return "";
  }
  onChooseItem(_item: T): void {}
}

export function setIcon(_parent: unknown, _iconId: string): void {}
