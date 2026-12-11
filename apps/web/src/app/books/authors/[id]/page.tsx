import { AuthorPage } from '../../../../components/books/book-author';
import { pageTitle } from '../../../../i18n/server';

export const generateMetadata = () => pageTitle('books.author.kicker');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AuthorPage id={id} />;
}
