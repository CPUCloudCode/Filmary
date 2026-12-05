import { ReviewDetail } from '../../../components/reviews';
type Props = { params: Promise<{ id: string }> };
export default async function Page({ params }: Props) {
  return <ReviewDetail id={(await params).id} />;
}
