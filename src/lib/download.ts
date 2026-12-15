/** Save text as a file via a temporary object URL (nothing leaves the device). */
export function downloadText(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([mime === 'text/csv' ? `\uFEFF${text}` : text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileText(file: File, maxBytes = 25 * 1024 * 1024): Promise<string> {
  if (file.size > maxBytes) return Promise.reject(new Error('File is too large.'));
  return file.text();
}
