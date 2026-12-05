/**
 * Placeholder while a client page loads. It gives the router an element at the top of the new
 * page, so client navigation scrolls up instead of keeping the previous page's scroll offset.
 */
export function PageFallback() {
  return <div className="container page" aria-busy="true" />;
}
