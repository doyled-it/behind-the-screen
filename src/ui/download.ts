/** Offer text as a file download. Browser only; it never touches the vault. */
export function saveTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = activeDocument.body.createEl("a", { attr: { href: url, download: fileName } });
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
