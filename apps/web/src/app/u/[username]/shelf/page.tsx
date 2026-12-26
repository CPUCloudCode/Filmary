import { ProfileShelfPage } from '../../../../components/shelf/shelf-tab';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: 'Shelf · @' + (await params).username };
}
export default async function Page({ params }: Props) {
  return <ProfileShelfPage username={(await params).username} />;
}
