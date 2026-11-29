import { handle, HttpError } from "@/lib/http";
import { BUCKET, requireUser } from "@/lib/supabase/server";

/**
 * Streams a private storage object. Your own files always; team members (shared workspace) can also read
 * teammates' files. Storage RLS enforces the same rule.
 */
export const GET = handle(async (req: Request) => {
  const { sb, user } = await requireUser();
  const path = new URL(req.url).searchParams.get("path") ?? "";
  if (!path || path.includes("..") || path.startsWith("/")) throw new HttpError(403, "Forbidden");
  if (!path.startsWith(`${user.id}/`)) {
    const { data: member } = await sb.rpc("is_studio_member");
    if (member !== true) throw new HttpError(403, "Forbidden");
  }
  const { data, error } = await sb.storage.from(BUCKET).download(path);
  if (error || !data) throw new HttpError(404, "Not found");
  return new Response(data, {
    headers: { "Content-Type": data.type || "application/octet-stream", "Cache-Control": "private, max-age=3600" },
  });
});
