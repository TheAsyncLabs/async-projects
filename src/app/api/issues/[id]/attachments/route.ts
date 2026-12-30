import type { NextRequest } from "next/server";
import { MAX_ATTACHMENT_BYTES } from "@/lib/constants";
import { AppError } from "@/server/errors";
import { asMember } from "@/server/http";
import { addAttachment } from "@/server/services/attachments";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return asMember(async (actor) => {
    // Server Actions check this for us; a route handler has to do it itself.
    const origin = request.headers.get("origin");
    if (!origin || new URL(origin).host !== request.headers.get("host"))
      throw new AppError("Request came from another site.", 403);
    const length = Number(request.headers.get("content-length"));
    if (!length || length > MAX_ATTACHMENT_BYTES + 64 * 1024) throw new AppError("Files can be up to 4 MB.", 413);
    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) throw new AppError("Choose a file to attach.");
    return Response.json(await addAttachment(actor, (await params).id, file), { status: 201 });
  });
}
