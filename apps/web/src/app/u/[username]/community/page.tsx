import { ProfileForum } from '../../../../components/community/forum-profile';
type Props = { params: Promise<{ username: string }> };
export async function generateMetadata({ params }: Props) {
  return { title: '@' + (await params).username };
}
export default async function Page({ params }: Props) {
  const { username } = await params;
  return <ProfileForum username={username} />;
}
