'use client';
import { useState } from 'react';
import { UserMinus, UserPlus } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import {
  LIST_MEMBERS_MAX,
  type CustomListDetail,
  type CustomListInvite,
} from '@taleshelf/contracts';
import { useActions } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { useConfirm } from '../shared/feedback/confirm';
import { FriendChecklist } from '../circles/circles';

/** Open invitations to other people's lists, in the library sidebar. */
export function ListInvites({
  invites,
  onJoined,
}: {
  invites: CustomListInvite[];
  onJoined: (id: string) => void;
}) {
  const { t, tp, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  if (!invites.length) return null;
  const answer = async (invite: CustomListInvite, accept: boolean) => {
    setBusy(invite.list.id);
    try {
      if (accept) {
        await actions.joinList(invite.list.id);
        toast(t('sharedLists.accepted', { name: invite.list.name }));
        onJoined(invite.list.id);
      } else {
        await actions.leaveList(invite.list.id);
        toast(t('sharedLists.declined'));
      }
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <section className="list-invites" aria-labelledby="list-invites-title">
      <p className="side-label" id="list-invites-title">
        {t('sharedLists.invites')}
      </p>
      <ul>
        {invites.map((invite) => (
          <li key={invite.list.id}>
            <p>
              <Avatar name={invite.owner.displayName} src={invite.owner.avatarUrl} size="xs" />
              <span>
                {t('sharedLists.inviteFrom', {
                  name: invite.owner.displayName,
                  list: invite.list.name,
                })}
                <small className="muted"> · {tp('common.titles', invite.list.count)}</small>
              </span>
            </p>
            <div className="button-row">
              <Button
                size="sm"
                disabled={busy === invite.list.id}
                onClick={() => void answer(invite, true)}
              >
                {t('sharedLists.accept')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy === invite.list.id}
                onClick={() => void answer(invite, false)}
              >
                {t('sharedLists.decline')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The owner shares a list with friends and sees who is on it. */
export function ShareListDialog({
  list,
  open,
  onOpenChange,
}: {
  list: CustomListDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, tp, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const confirm = useConfirm();
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const room = LIST_MEMBERS_MAX - list.members.length;
  const run = async (task: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await task();
      toast(done);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('sharedLists.shareTitle', { name: list.name })}
      description={t('sharedLists.shareHint')}
      closeLabel={t('common.close')}
    >
      {list.members.length > 0 && (
        <section className="list-members" aria-labelledby="list-members-title">
          <h3 id="list-members-title">{t('sharedLists.members')}</h3>
          <ul>
            {list.members.map((member) => (
              <li key={member.user.username}>
                <Avatar name={member.user.displayName} src={member.user.avatarUrl} size="xs" />
                <span className="list-member-name">
                  {member.user.displayName}
                  {!member.joined && <small className="muted"> · {t('sharedLists.pending')}</small>}
                </span>
                <Button
                  size="icon"
                  variant="danger"
                  disabled={busy}
                  aria-label={t('sharedLists.removeMember', { name: member.user.displayName })}
                  data-tip={t('sharedLists.removeMember', { name: member.user.displayName })}
                  onClick={async () => {
                    if (
                      await confirm({
                        message:
                          t('sharedLists.removeMember', { name: member.user.displayName }) + '?',
                        action: t('common.remove'),
                      })
                    )
                      await run(
                        () => actions.removeListMember(list.id, member.user.username),
                        t('sharedLists.memberRemoved', { name: member.user.displayName }),
                      );
                  }}
                >
                  <UserMinus size={15} />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {room > 0 && (
        <form
          className="dialog-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => actions.inviteToList(list.id, chosen.slice(0, room)),
              tp('sharedLists.invited', chosen.length),
            ).then((ok) => ok && setChosen([]));
          }}
        >
          <FriendChecklist
            value={chosen}
            onChange={setChosen}
            exclude={list.members.map((member) => member.user.username)}
          />
          <div className="button-row end">
            <Button type="submit" disabled={busy || !chosen.length || chosen.length > room}>
              <UserPlus size={15} /> {t('sharedLists.invite')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/** Members leave a list they joined; what they added stays. */
export function LeaveListButton({ list, onLeft }: { list: CustomListDetail; onLeft: () => void }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const confirm = useConfirm();
  return (
    <Button
      variant="danger"
      size="sm"
      onClick={async () => {
        if (
          !(await confirm({
            message: t('sharedLists.leaveConfirm', { name: list.name }),
            action: t('sharedLists.leave'),
          }))
        )
          return;
        try {
          await actions.leaveList(list.id);
          toast(t('sharedLists.left', { name: list.name }));
          onLeft();
        } catch (failure) {
          toast(error(failure), 'error');
        }
      }}
    >
      <UserMinus size={14} /> {t('sharedLists.leave')}
    </Button>
  );
}
