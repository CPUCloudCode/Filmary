import { SeriesPage } from '../../../../components/books/book-series';
import { pageTitle } from '../../../../i18n/server';

export const generateMetadata = () => pageTitle('books.series.kicker');

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SeriesPage id={id} />;
}
