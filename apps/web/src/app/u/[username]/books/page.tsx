import { ProfileBooks } from '../../../../components/books/book-shelf';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: '@' + (await params).username };
}
export default async function Page({ params }: Props) {
  return <ProfileBooks username={(await params).username} />;
}
