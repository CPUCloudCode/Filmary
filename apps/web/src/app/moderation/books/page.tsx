import { BookModeration } from '../../../components/books/book-community';
import { pageTitle } from '../../../i18n/server';

export const generateMetadata = () => pageTitle('books.mod.title');

export default function Page() {
  return <BookModeration />;
}
