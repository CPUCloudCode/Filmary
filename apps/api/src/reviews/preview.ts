/** Keep list payloads small and avoid cutting a Unicode surrogate pair in half. */
export function reviewPreview(body: string, limit = 600) {
  const characters = Array.from(body);
  return { body: characters.slice(0, limit).join(''), bodyTruncated: characters.length > limit };
}
