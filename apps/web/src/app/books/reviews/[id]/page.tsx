import { BookReviewDetail } from '../../../../components/books/book-community';
import { pageTitle } from '../../../../i18n/server';

export const generateMetadata = () => pageTitle('review.title');

type Props = { params: Promise<{ id: string }> };
export default async function Page({ params }: Props) {
  return <BookReviewDetail id={(await params).id} />;
}
