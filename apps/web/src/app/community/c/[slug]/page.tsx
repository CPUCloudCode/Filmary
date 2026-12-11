import { ChannelPage } from '../../../../components/community/forum-channel';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: 'c/' + (await params).slug };
}
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ChannelPage slug={slug} />;
}
