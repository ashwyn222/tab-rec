/**
 * Build a download filename of the form:
 *   <sanitized-tab-title>_<YYYY-MM-DD_HH-mm-ss>.webm
 *
 * Falls back to "tab" when no title is available.
 */
export function buildFilename(tabTitle: string | null, date: Date = new Date()): string {
  const sanitized = sanitizeTitle(tabTitle ?? "tab");
  const stamp = formatTimestamp(date);
  return `${sanitized}_${stamp}.webm`;
}

export function sanitizeTitle(title: string): string {
  // Replace anything that's not alphanumeric, dash, underscore, or dot with "-"
  // and collapse runs of dashes. Cap length to keep filenames sane.
  const cleaned = title
    .normalize("NFKD")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, "-")
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : "tab";
}

export function formatTimestamp(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const mi = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${mi}-${ss}`;
}
