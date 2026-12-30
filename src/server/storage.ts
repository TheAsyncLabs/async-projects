import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { del, get, put } from "@vercel/blob";
import { isProduction } from "./env";

/**
 * Attachments are private. In production they live in a private Vercel Blob
 * store; locally they are files in .local/uploads. Either way the only way to
 * read one is through /api/attachments/[id], which checks the session.
 */
const usesBlob = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

function localPath(key: string) {
  if (isProduction) throw new Error("File storage is not set up: BLOB_READ_WRITE_TOKEN is missing.");
  if (!/^attachments\/[\w-]+$/.test(key)) throw new Error("Invalid storage key.");
  return path.join(/* turbopackIgnore: true */ process.cwd(), process.env.LOCAL_UPLOADS_DIR ?? ".local/uploads", key);
}

export async function saveFile(key: string, data: Uint8Array, contentType: string) {
  if (usesBlob()) {
    await put(key, Buffer.from(data), { access: "private", contentType });
    return;
  }
  const file = localPath(key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data, { flag: "wx" });
}

export async function readFile(key: string): Promise<ReadableStream<Uint8Array> | null> {
  if (usesBlob()) {
    const result = await get(key, { access: "private" });
    return result?.statusCode === 200 ? result.stream : null;
  }
  const file = localPath(key);
  if (!(await stat(file).catch(() => null))) return null;
  return Readable.toWeb(createReadStream(file)) as ReadableStream<Uint8Array>;
}

/** Best effort: the database row is already gone, so a leftover file is unreachable. */
export async function deleteFile(key: string) {
  try {
    if (usesBlob()) await del(key);
    else await rm(localPath(key), { force: true });
  } catch (error) {
    console.error(`Could not delete stored file ${key}:`, error);
  }
}
