/**
 * Household vault (BR-VAULT-01, FSD §6.9). Pure. A file's type is decided by its first bytes, never by
 * its name or the browser's claim (AC2). Identity documents stay private unless the uploader confirms.
 */
import { containsIdNumber } from "@/lib/sensitive";

export const FOLDERS = [
  { folder: "lease", label: "Lease" },
  { folder: "deposit", label: "Deposit" },
  { folder: "bills", label: "Bills" },
  { folder: "receipts", label: "Receipts" },
  { folder: "warranties", label: "Warranties" },
  { folder: "contacts", label: "Contacts" },
  { folder: "society_rules", label: "Society rules" },
  { folder: "other", label: "Other" },
] as const;
export type Folder = (typeof FOLDERS)[number]["folder"];
export const folderLabel = (f: string) => FOLDERS.find((x) => x.folder === f)?.label ?? f;

export const SCOPES = [
  { scope: "household", label: "Everyone in the house" },
  { scope: "members", label: "Some of us" },
  { scope: "owner_private", label: "Only me" },
] as const;
export type Scope = (typeof SCOPES)[number]["scope"];
export const scopeLabel = (s: string) => SCOPES.find((x) => x.scope === s)?.label ?? s;

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const IDENTITY_WARNING = "Avoid storing Aadhaar or PAN. If you must, keep it to Only me.";

export interface FileType {
  mime: "application/pdf" | "image/jpeg" | "image/png" | "image/webp" | "image/heic";
  ext: "pdf" | "jpg" | "png" | "webp" | "heic";
}

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"]);

/** The allowed types only; everything else (HTML, SVG, archives, executables...) is null. */
export function sniffFileType(b: Uint8Array): FileType | null {
  if (b.length >= 5 && ascii(b, 0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return { mime: "image/png", ext: "png" };
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (b.length >= 12 && ascii(b, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(b, 8, 12))) return { mime: "image/heic", ext: "heic" };
  return null;
}

export function checkFile(head: Uint8Array, size: number): ({ ok: true } & FileType) | { ok: false; message: string } {
  if (size <= 0) return { ok: false, message: "That file is empty." };
  if (size > MAX_FILE_BYTES) return { ok: false, message: "Files can be up to 10 MB." };
  const t = sniffFileType(head);
  if (!t) return { ok: false, message: "Only PDF, JPEG, PNG, WebP or HEIC files." };
  return { ok: true, ...t };
}

export interface DocumentDraft {
  title: string;
  folder: Folder;
  scope: Scope;
  memberIds: string[];
  tags: string[];
  identity: boolean;
}

export function buildDocument(
  input: { title: string; folder: string; scope: string; memberIds: string[]; tags: string; identity: boolean; identityConfirmed: boolean },
  { uploaderId, members }: { uploaderId: string; members: readonly string[] },
): { ok: true; doc: DocumentDraft } | { ok: false; field: "title" | "folder" | "scope" | "memberIds" | "tags"; message: string } {
  const title = input.title.trim();
  if (title.length < 1 || title.length > 120 || containsIdNumber(title))
    return { ok: false, field: "title", message: "Name it in up to 120 characters, with no ID numbers." };
  if (!FOLDERS.some((f) => f.folder === input.folder)) return { ok: false, field: "folder", message: "Choose a folder." };
  if (!SCOPES.some((s) => s.scope === input.scope)) return { ok: false, field: "scope", message: "Choose who can see it." };
  let scope = input.scope as Scope;
  if (input.identity && !input.identityConfirmed) scope = "owner_private";
  let memberIds: string[] = [];
  if (scope === "members") {
    const picked = [...new Set(input.memberIds)];
    if (picked.filter((m) => m !== uploaderId).length === 0 || picked.some((m) => !members.includes(m)))
      return { ok: false, field: "memberIds", message: "Choose who can see it from the people who live here." };
    memberIds = [...new Set([uploaderId, ...picked])].sort();
  }
  const tags = [...new Set(input.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
  if (tags.length > 10 || tags.some((t) => t.length > 30 || containsIdNumber(t)))
    return { ok: false, field: "tags", message: "Up to 10 short tags, separated by commas." };
  return { ok: true, doc: { title, folder: input.folder as Folder, scope, memberIds, tags, identity: input.identity } };
}

/** Archived documents can be restored for 30 days. Purging after that needs the scheduler (D-010). */
export function canRestore(archivedAt: string, now: Date): boolean {
  return now.getTime() - new Date(archivedAt).getTime() < 30 * 86_400_000;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
};

/**
 * A file name for a document in the export (D-073): "<Folder>/<title>.<ext>", safe on Windows, macOS and
 * Linux, unique within the archive (", 2", ", 3"... on a clash, case-insensitively).
 */
export function exportFileName(folder: string, title: string, mime: string, taken: Set<string>): string {
  const clean = title
    .normalize("NFC")
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 80) || "Untitled";
  const dir = folderLabel(folder);
  const ext = EXT[mime] ?? "bin";
  for (let n = 1; ; n++) {
    const name = `${dir}/${clean}${n > 1 ? `, ${n}` : ""}.${ext}`;
    if (!taken.has(name.toLowerCase())) {
      taken.add(name.toLowerCase());
      return name;
    }
  }
}

/** One CSV cell: quoted, with leading formula characters neutralised for spreadsheet apps. */
export function csvCell(v: string): string {
  const safe = /^[=@\t\r]/.test(v) || /^[+-](?![\d\s()-]*$)/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}
