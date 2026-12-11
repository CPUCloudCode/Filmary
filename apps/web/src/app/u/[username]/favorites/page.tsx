import { ProfileFavorites } from '../../../../components/profile/profile';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: '@' + (await params).username };
}
export default async function Page({ params }: Props) {
  return <ProfileFavorites username={(await params).username} />;
}
