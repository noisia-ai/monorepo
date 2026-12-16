// A display preference can only narrow reads. The authenticated actor, brand
// access and capabilities are always resolved separately by the server.
export const previewCookie = (workspaceId: string) => "noisia-listening-preview-" + encodeURIComponent(workspaceId);
export function previewRequested(request: Request, workspaceId: string) {
  return request.headers.get("cookie")?.split(";").some(pair =>
    pair.trim() === previewCookie(workspaceId) + "=1"
  ) ?? false;
}
