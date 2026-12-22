import { VIEWING_ROUTE_RULE, type ViewingRouteApprovals } from '@taleshelf/contracts';

interface Review {
  reviewerId: string;
  revision: number;
  verdict: string;
  admin: boolean;
}

/**
 * Where a proposal stands: only reviews of the current revision count, and one's own never does,
 * except an admin's.
 */
export function routeTally(
  route: { authorId: string | null; revision: number },
  reviews: Review[],
): { approvals: ViewingRouteApprovals; approved: boolean; rejected: boolean } {
  const counted = reviews.filter(
    (review) =>
      review.revision === route.revision && (review.reviewerId !== route.authorId || review.admin),
  );
  const count = (verdict: string): ViewingRouteApprovals => {
    const matching = counted.filter((review) => review.verdict === verdict);
    const admins = matching.filter((review) => review.admin).length;
    return { admins, moderators: matching.length - admins };
  };
  const reached = (value: ViewingRouteApprovals) =>
    value.admins >= VIEWING_ROUTE_RULE.admins ||
    value.admins + value.moderators >= VIEWING_ROUTE_RULE.moderators;
  const approvals = count('APPROVE');
  return { approvals, approved: reached(approvals), rejected: reached(count('REJECT')) };
}
