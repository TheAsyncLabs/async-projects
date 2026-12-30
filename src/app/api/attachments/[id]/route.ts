import { asMember } from "@/server/http";
import { openAttachment } from "@/server/services/attachments";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return asMember(async (actor) => {
    const file = await openAttachment(actor, (await params).id);
    const name = encodeURIComponent(file.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(file.stream, {
      headers: {
        "Content-Type": file.inline ? file.contentType : "application/octet-stream",
        "Content-Length": String(file.size),
        "Content-Disposition": `${file.inline ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        // Never stored by shared caches, so access is checked on every request.
        "Cache-Control": "private, no-store",
      },
    });
  });
}
