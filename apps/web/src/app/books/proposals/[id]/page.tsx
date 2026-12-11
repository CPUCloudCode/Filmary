import { BookProposalPage } from '../../../../components/books/contributions/book-proposal-review';
import { pageTitle } from '../../../../i18n/server';

export const generateMetadata = () => pageTitle('books.pr.title');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BookProposalPage id={id} />;
}
