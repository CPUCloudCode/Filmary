'use client';
import { useId, useState } from 'react';
import { BellRing, Check, HandCoins, Pencil, Plus, Ticket, UsersRound } from 'lucide-react';
import { Button, Dialog, Select } from '@taleshelf/ui';
import {
  PARTY_PAYERS_MAX,
  costTotals,
  parseAmount,
  partyCurrencies,
  type PartyCostItem,
  type PartyCostPerson,
  type PartyCosts,
  type PartyInviteCosts,
  type PartyOpenCost,
  type WatchPartyItem,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';
import { currencyFor } from '../../lib/currency';
import { Avatar } from '../shared/media/media';
import { useConfirm } from '../shared/feedback/confirm';
import { useToast } from '../shared/feedback/toast';
import { useOpenCosts, usePartyActions } from './party-actions';
import { usePartyTitle } from './party-season';

/** The viewer's username behind the costs; everybody listed there has a `me` row. */
const myName = (costs: PartyCosts) => costs.people.find((person) => person.me)?.key.slice(2);
const hasTicket = (person: PartyCostPerson) => person.items.some((item) => item.kind === 'TICKET');

/** "Ticket", "Ticket (reduced)" or what the extra is. */
function useItemLabel() {
  const { t } = useI18n();
  return (item: Pick<PartyCostItem, 'kind' | 'label'>) =>
    item.kind === 'EXTRA'
      ? item.label
      : t('cost.TICKET') + (item.label ? ' (' + item.label + ')' : '');
}

/** Runs a write once at a time and reports failures. */
function useRun() {
  const { error } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) toast(done);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function NoteField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useI18n();
  return (
    <label className="field">
      <span className="field-label">
        {t('cost.note')} <span className="muted">({t('forum.optional')})</span>
      </span>
      <input
        type="text"
        value={value}
        maxLength={120}
        placeholder={t('cost.notePlaceholder')}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="field-hint">{t('cost.noteHint')}</span>
    </label>
  );
}

function PeopleField({
  people,
  chosen,
  onChange,
}: {
  people: PartyCostPerson[];
  chosen: string[];
  onChange: (keys: string[]) => void;
}) {
  const { t } = useI18n();
  const title = useId();
  const all = chosen.length === people.length;
  return (
    <div className="field" role="group" aria-labelledby={title}>
      <span className="cost-people-head">
        <span className="field-label" id={title}>
          {t('cost.people')}
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onChange(all ? [] : people.map((person) => person.key))}
        >
          {t(all ? 'cost.none' : 'cost.all')}
        </Button>
      </span>
      <ul className="party-link-people">
        {people.map((person) => (
          <li key={person.key}>
            <label>
              <input
                type="checkbox"
                checked={chosen.includes(person.key)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...chosen, person.key]
                      : chosen.filter((key) => key !== person.key),
                  )
                }
              />
              <Avatar name={person.name} src={person.avatarUrl} size="sm" />
              <span>
                {person.me ? t('cost.you', { name: person.name }) : person.name}
                {(hasTicket(person) || person.own) && (
                  <small>{t(person.own ? 'cost.getsOwn' : 'cost.hasTicket')}</small>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Payer: one price for one or more people. */
function AddCost({
  party,
  costs,
  onClose,
}: {
  party: WatchPartyItem;
  costs: PartyCosts;
  onClose: () => void;
}) {
  const { t, tp, f } = useI18n();
  const actions = usePartyActions();
  const { busy, run } = useRun();
  const people = costs.people.filter((person) => person.response !== 'NO' || person.items.length);
  // Everybody who is coming and still needs a ticket.
  const waiting = people
    .filter(
      (person) =>
        !hasTicket(person) &&
        !person.own &&
        (person.response === null || person.response === 'YES'),
    )
    .map((person) => person.key);
  const fixed = costs.people.some((person) => person.items.length);
  const ownNote = costs.payers.find((payer) => payer.user.username === myName(costs))?.note ?? '';
  const [kind, setKind] = useState<'TICKET' | 'EXTRA'>(waiting.length ? 'TICKET' : 'EXTRA');
  const [label, setLabel] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState(() => {
    if (fixed) return costs.currency;
    const likely = currencyFor(new Intl.Locale(navigator.language).region);
    return partyCurrencies.some((code) => code === likely) ? likely : 'EUR';
  });
  const [chosen, setChosen] = useState(waiting);
  const [note, setNote] = useState(ownNote);
  const amount = parseAmount(price);
  const ready = amount !== null && chosen.length > 0 && (kind === 'TICKET' || !!label.trim());
  const save = () =>
    run(async () => {
      if (note.trim() !== ownNote) await actions.paymentNote(party.id, note.trim());
      await actions.addCost(party.id, {
        kind,
        label: label.trim(),
        amount: amount!,
        people: chosen,
        ...(fixed ? {} : { currency }),
      });
    }, t('cost.added')).then((ok) => ok && onClose());
  return (
    <form
      className="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void save();
      }}
    >
      <div className="segmented" role="group" aria-label={t('cost.kind')}>
        {(['TICKET', 'EXTRA'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              setChosen(value === 'TICKET' ? waiting : []);
            }}
          >
            {t(('cost.' + value) as 'cost.TICKET')}
          </button>
        ))}
      </div>
      <label className="field">
        <span className="field-label">
          {t(kind === 'EXTRA' ? 'cost.extraLabel' : 'cost.ticketLabel')}
          {kind === 'TICKET' && <span className="muted"> ({t('forum.optional')})</span>}
        </span>
        <input
          type="text"
          value={label}
          maxLength={40}
          placeholder={t(
            kind === 'EXTRA' ? 'cost.extraLabelPlaceholder' : 'cost.ticketLabelPlaceholder',
          )}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <div className="cost-price">
        <label className="field">
          <span className="field-label">{t('cost.amount')}</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={price}
            placeholder={f.price(1250)}
            onChange={(event) => setPrice(event.target.value)}
          />
        </label>
        {fixed ? (
          <span className="cost-currency">{costs.currency}</span>
        ) : (
          <Select
            label={t('cost.currency')}
            value={currency}
            onValueChange={setCurrency}
            options={partyCurrencies.map((code) => ({ value: code, label: code }))}
          />
        )}
        <span className="field-hint">{t('cost.amountHint')}</span>
      </div>
      <PeopleField people={people} chosen={chosen} onChange={setChosen} />
      <NoteField value={note} onChange={setNote} />
      <div className="button-row end">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy || !ready}>
          {chosen.length ? tp('cost.submit', chosen.length) : t('cost.add')}
          {!!amount && chosen.length > 0 && ' · ' + f.amount(amount * chosen.length, currency)}
        </Button>
      </div>
    </form>
  );
}

function EditCost({
  party,
  currency,
  item,
  onClose,
}: {
  party: WatchPartyItem;
  currency: string;
  item: PartyCostItem;
  onClose: () => void;
}) {
  const { t, f } = useI18n();
  const actions = usePartyActions();
  const { busy, run } = useRun();
  const [label, setLabel] = useState(item.label);
  const [price, setPrice] = useState(() => f.price(item.amount));
  const amount = parseAmount(price);
  const changed = label.trim() !== item.label || amount !== item.amount;
  const ready = amount !== null && changed && (item.kind === 'TICKET' || !!label.trim());
  return (
    <form
      className="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        void run(
          () => actions.updateCost(party.id, item.id, { label: label.trim(), amount }),
          t('cost.saved'),
        ).then((ok) => ok && onClose());
      }}
    >
      <label className="field">
        <span className="field-label">
          {t(item.kind === 'EXTRA' ? 'cost.extraLabel' : 'cost.ticketLabel')}
        </span>
        <input
          type="text"
          value={label}
          maxLength={40}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <div className="cost-price">
        <label className="field">
          <span className="field-label">{t('cost.price')}</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
          />
        </label>
        <span className="cost-currency">{currency}</span>
        <span className="field-hint">{t('cost.editHint')}</span>
      </div>
      <div className="button-row end">
        <Button
          type="button"
          variant="danger"
          className="cost-delete"
          disabled={busy}
          onClick={() =>
            void run(() => actions.removeCost(party.id, item.id), t('cost.deleted')).then(
              (ok) => ok && onClose(),
            )
          }
        >
          {t('cost.delete')}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy || !ready}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function EditNote({
  party,
  note,
  onClose,
}: {
  party: WatchPartyItem;
  note: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const actions = usePartyActions();
  const { busy, run } = useRun();
  const [value, setValue] = useState(note);
  return (
    <form
      className="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => actions.paymentNote(party.id, value.trim()), t('cost.saved')).then(
          (ok) => ok && onClose(),
        );
      }}
    >
      <NoteField value={value} onChange={setValue} />
      <div className="button-row end">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy || value.trim() === note}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

/** Host: which guests may enter what they laid out. */
function ChoosePayers({
  party,
  costs,
  onClose,
}: {
  party: WatchPartyItem;
  costs: PartyCosts;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const before = costs.payers
    .map((payer) => payer.user.username)
    .filter((name) => name !== party.host.username);
  const [chosen, setChosen] = useState(before);
  const save = async () => {
    // Taking somebody off removes what they entered, so that is asked first.
    const losing = costs.payers.filter(
      (payer) =>
        before.includes(payer.user.username) &&
        !chosen.includes(payer.user.username) &&
        costs.people.some((person) =>
          person.items.some((item) => item.payer === payer.user.username),
        ),
    );
    for (const payer of losing)
      if (
        !(await confirm({
          message: t('cost.payersRemoveQuestion', { name: payer.user.displayName }),
          action: t('cost.payersRemoveAction'),
        }))
      )
        return;
    if (await run(() => actions.payers(party.id, chosen), t('cost.saved'))) onClose();
  };
  if (!party.guests.length) return <p>{t('cost.payersNobody')}</p>;
  return (
    <form
      className="party-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <ul className="party-link-people">
        {party.guests.map(({ user }) => (
          <li key={user.username}>
            <label>
              <input
                type="checkbox"
                checked={chosen.includes(user.username)}
                disabled={!chosen.includes(user.username) && chosen.length >= PARTY_PAYERS_MAX}
                onChange={(event) =>
                  setChosen(
                    event.target.checked
                      ? [...chosen, user.username]
                      : chosen.filter((name) => name !== user.username),
                  )
                }
              />
              <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
              <span>
                {user.displayName}
                <small>@{user.username}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="field-hint">{t('cost.payersHint', { count: PARTY_PAYERS_MAX })}</p>
      <div className="button-row end">
        <Button type="button" variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          disabled={busy || [...chosen].sort().join() === [...before].sort().join()}
        >
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

/** One person: their entries as a checklist (ticked = paid) and what is still open. */
function PersonCosts({
  party,
  costs,
  person,
  onEdit,
}: {
  party: WatchPartyItem;
  costs: PartyCosts;
  person: PartyCostPerson;
  onEdit: (item: PartyCostItem, person: PartyCostPerson) => void;
}) {
  const { t, f } = useI18n();
  const itemLabel = useItemLabel();
  const actions = usePartyActions();
  const { busy, run } = useRun();
  // A tick shows at once; the saved state follows.
  const [ticked, setTicked] = useState<{ id: string; paid: boolean } | null>(null);
  const me = myName(costs);
  const sums = costTotals(person.items.filter((item) => person.key !== 'u:' + item.payer));
  const reported = person.items.filter((item) => item.payer === me && item.state === 'REPORTED');
  const open = sums.open + sums.reported;
  const payerName = (username: string) =>
    costs.payers.find((payer) => payer.user.username === username)?.user.displayName ?? '';
  return (
    <li className="cost-person">
      <div className="cost-person-head">
        <Avatar name={person.name} src={person.avatarUrl} size="xs" />
        <strong>{person.me ? t('cost.you', { name: person.name }) : person.name}</strong>
        {open > 0 ? (
          <span className="cost-open">
            {t('cost.open', { sum: f.amount(open, costs.currency) })}
          </span>
        ) : (
          sums.total > 0 && (
            <span className="cost-done">
              <Check size={13} aria-hidden="true" /> {t('cost.allPaid')}
            </span>
          )
        )}
      </div>
      {person.items.length > 0 && (
        <ul className="cost-items">
          {person.items.map((item) => {
            const mine = item.payer === me;
            // A payer's own ticket is owed to nobody.
            const self = person.key === 'u:' + item.payer;
            const label = itemLabel(item);
            const text = (
              <>
                <span>
                  {label}
                  {!mine && !self && <small>{t('cost.to', { name: payerName(item.payer) })}</small>}
                  {item.state === 'REPORTED' && (
                    <small className="is-reported">{t('cost.reported')}</small>
                  )}
                </span>
                <span className="cost-sum">
                  {item.amount ? f.amount(item.amount, costs.currency) : t('cost.free')}
                </span>
              </>
            );
            const tickable = item.amount > 0 && !self;
            return (
              <li key={item.id}>
                {tickable ? (
                  <label>
                    <input
                      type="checkbox"
                      checked={ticked?.id === item.id ? ticked.paid : item.state === 'PAID'}
                      disabled={!mine || busy}
                      aria-label={t('cost.paid', { item: label, name: person.name })}
                      onChange={(event) => {
                        const paid = event.target.checked;
                        setTicked({ id: item.id, paid });
                        void run(() => actions.settle(party.id, [item.id], paid)).then(() =>
                          setTicked(null),
                        );
                      }}
                    />
                    {text}
                  </label>
                ) : (
                  <div>{text}</div>
                )}
                {mine && (
                  <button
                    type="button"
                    className="cost-edit"
                    aria-label={t('cost.edit', { item: label, name: person.name })}
                    onClick={() => onEdit(item, person)}
                  >
                    <Pencil size={13} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {reported.length > 0 && (
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(() =>
              actions.settle(
                party.id,
                reported.map((item) => item.id),
                true,
              ),
            )
          }
        >
          <Check size={14} /> {t('cost.confirm')}
        </Button>
      )}
      {!hasTicket(person) && (
        <p className="cost-ticketless">
          {t(person.own ? 'cost.getsOwn' : 'cost.noTicket')}
          <button
            type="button"
            className="cost-link"
            disabled={busy}
            aria-label={t(person.own ? 'cost.unmarkOwnFor' : 'cost.markOwnFor', {
              name: person.name,
            })}
            onClick={() => void run(() => actions.ownTicket(party.id, !person.own, person.key))}
          >
            {t(person.own ? 'cost.unmarkOwn' : 'cost.markOwn')}
          </button>
        </p>
      )}
    </li>
  );
}

/** Host and payers: who has a ticket, who still owes what, and entering it. */
function ManageCosts({ party, costs }: { party: WatchPartyItem; costs: PartyCosts }) {
  const { t, tp, f } = useI18n();
  const itemLabel = useItemLabel();
  const actions = usePartyActions();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const [adding, setAdding] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [noting, setNoting] = useState(false);
  const [editing, setEditing] = useState<{ item: PartyCostItem; person: string } | null>(null);
  const me = myName(costs);
  const used = costs.people.some((person) => person.items.length || person.own);
  const mine = costs.people.flatMap((person) =>
    person.me
      ? []
      : [
          {
            person,
            ...costTotals(person.items.filter((item) => item.payer === me)),
          },
        ],
  );
  const debtors = mine.filter((row) => row.open + row.reported > 0);
  const owed = debtors.reduce((sum, row) => sum + row.open + row.reported, 0);
  const entered = mine.some((row) => row.total > 0);
  // Only people with an account and nothing reported yet can be reminded in the app.
  const remindable = debtors.some((row) => row.open > 0 && row.person.key.startsWith('u:'));
  // Whoever is not coming and has nothing entered is left out.
  const people = costs.people.filter(
    (person) => person.items.length || person.own || person.response !== 'NO',
  );
  const coming = people.filter((person) => person.response === null || person.response === 'YES');
  const provided = coming.filter((person) => hasTicket(person) || person.own).length;
  const note = costs.payers.find((payer) => payer.user.username === me)?.note ?? '';
  const others = costs.payers.filter((payer) => payer.user.username !== me);
  const remind = async () => {
    if (
      await confirm({
        message: t('cost.remindQuestion'),
        action: t('cost.remind'),
        danger: false,
      })
    )
      void run(() => actions.remind(party.id), t('cost.remindedToast'));
  };
  return (
    <>
      {used ? (
        <p className="cost-summary">
          {entered && (
            <strong className={owed ? 'is-open' : 'is-done'}>
              {owed
                ? tp('cost.owed', debtors.length, { sum: f.amount(owed, costs.currency) })
                : t('cost.settled')}
            </strong>
          )}
          <span>{t('cost.tickets', { count: provided, total: coming.length })}</span>
        </p>
      ) : (
        <p className="field-hint">{t('cost.intro')}</p>
      )}
      {used && (
        <ul className="cost-people">
          {people.map((person) => (
            <PersonCosts
              key={person.key}
              party={party}
              costs={costs}
              person={person}
              onEdit={(item, owner) => setEditing({ item, person: owner.name })}
            />
          ))}
        </ul>
      )}
      <div className="cost-actions">
        {party.kind === 'CINEMA' && (
          <Button
            size="sm"
            variant={used ? 'primary' : 'secondary'}
            onClick={() => setAdding(true)}
          >
            <Plus size={14} /> {t('cost.add')}
          </Button>
        )}
        {(remindable || costs.reminded) && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || costs.reminded || !remindable}
            onClick={() => void remind()}
          >
            <BellRing size={14} /> {t(costs.reminded ? 'cost.reminded' : 'cost.remind')}
          </Button>
        )}
        {party.isHost && (
          <Button size="sm" variant="ghost" onClick={() => setChoosing(true)}>
            <UsersRound size={14} /> {t('cost.payersTitle')}
          </Button>
        )}
      </div>
      {others.length > 0 && (
        <p className="field-hint">
          {t('cost.payers', { names: others.map((payer) => payer.user.displayName).join(', ') })}
        </p>
      )}
      {entered && (
        <p className="field-hint cost-note">
          {note ? t('cost.noteShown', { note }) : t('cost.noteMissing')}
          <button type="button" className="cost-link" onClick={() => setNoting(true)}>
            {t(note ? 'cost.noteEdit' : 'cost.noteAdd')}
          </button>
        </p>
      )}
      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title={t('cost.addTitle')}
        description={party.media.title}
        closeLabel={t('common.close')}
      >
        {adding && <AddCost party={party} costs={costs} onClose={() => setAdding(false)} />}
      </Dialog>
      <Dialog
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        title={
          editing
            ? t('cost.editTitle', { item: itemLabel(editing.item), name: editing.person })
            : ''
        }
        size="sm"
        closeLabel={t('common.close')}
      >
        {editing && (
          <EditCost
            party={party}
            currency={costs.currency}
            item={editing.item}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
      <Dialog
        open={noting}
        onOpenChange={setNoting}
        title={t('cost.note')}
        size="sm"
        closeLabel={t('common.close')}
      >
        {noting && <EditNote party={party} note={note} onClose={() => setNoting(false)} />}
      </Dialog>
      <Dialog
        open={choosing}
        onOpenChange={setChoosing}
        title={t('cost.payersTitle')}
        description={t('cost.payersText')}
        closeLabel={t('common.close')}
      >
        {choosing && (
          <ChoosePayers party={party} costs={costs} onClose={() => setChoosing(false)} />
        )}
      </Dialog>
    </>
  );
}

interface Share {
  currency: string;
  own: boolean;
  payers: { key: string; name: string; avatarUrl: string | null; note: string }[];
  items: PartyCostItem[];
}
type ShareChange = { costs: string[]; paid: boolean } | { own: boolean };

/** What one person has to pay, per payer, with "I paid that". */
function OwnShare({
  share,
  canChoose,
  onSend,
}: {
  share: Share;
  /** Offer "I get my ticket myself" while there is no ticket. */
  canChoose: boolean;
  onSend: (change: ShareChange) => Promise<unknown>;
}) {
  const { t, f } = useI18n();
  const itemLabel = useItemLabel();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const send = async (change: ShareChange, done?: string) => {
    setBusy(true);
    if ((await onSend(change)) && done) toast(done);
    setBusy(false);
  };
  const ticket = share.items.some((item) => item.kind === 'TICKET');
  return (
    <>
      {share.payers.map((payer) => {
        const items = share.items.filter((item) => item.payer === payer.key);
        const sums = costTotals(items);
        const open = items.filter((item) => item.state === 'OPEN').map((item) => item.id);
        const reported = items.filter((item) => item.state === 'REPORTED').map((item) => item.id);
        return (
          <div key={payer.key} className="cost-bill">
            <div className="cost-person-head">
              <Avatar name={payer.name} src={payer.avatarUrl} size="xs" />
              <strong>{t('cost.payTo', { name: payer.name })}</strong>
              {sums.open > 0 ? (
                <span className="cost-open">
                  {t('cost.open', { sum: f.amount(sums.open, share.currency) })}
                </span>
              ) : (
                !reported.length && (
                  <span className="cost-done">
                    <Check size={13} aria-hidden="true" /> {t('cost.allPaid')}
                  </span>
                )
              )}
            </div>
            <ul className="cost-items">
              {items.map((item) => (
                <li key={item.id}>
                  <div>
                    <span>{itemLabel(item)}</span>
                    <span className="cost-sum">
                      {item.amount ? f.amount(item.amount, share.currency) : t('cost.free')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            {payer.note && sums.open > 0 && (
              <p className="cost-pay-note">{t('cost.howToPay', { note: payer.note })}</p>
            )}
            {open.length > 0 && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void send({ costs: open, paid: true }, t('cost.reportDone', { name: payer.name }))
                }
              >
                <Check size={14} /> {t('cost.report')}
              </Button>
            )}
            {reported.length > 0 && (
              <p className="cost-ticketless">
                {t('cost.reportedText', { name: payer.name })}
                <button
                  type="button"
                  className="cost-link"
                  disabled={busy}
                  onClick={() => void send({ costs: reported, paid: false })}
                >
                  {t('cost.takeBack')}
                </button>
              </p>
            )}
          </div>
        );
      })}
      {!ticket && (share.own || canChoose) && (
        <p className="cost-ticketless">
          {t(share.own ? 'cost.ownIs' : 'cost.noTicketYet')}
          <button
            type="button"
            className="cost-link"
            disabled={busy}
            onClick={() => void send({ own: !share.own })}
          >
            {t(share.own ? 'cost.unmarkOwn' : 'cost.ownYes')}
          </button>
        </p>
      )}
    </>
  );
}

/** Tickets and costs on a watch night: the overview for payers, the own share for guests. */
export function PartyCostsPanel({ party, past }: { party: WatchPartyItem; past: boolean }) {
  const { t, error } = useI18n();
  const actions = usePartyActions();
  const toast = useToast();
  const costs = party.costs;
  if (!costs) return null;
  const me = costs.people.find((person) => person.me);
  const username = me?.key.slice(2);
  // What the viewer laid out for themselves is not owed to anybody.
  const items = me?.items.filter((item) => item.payer !== username) ?? [];
  const over = past || party.cancelled;
  const canChoose = !costs.canManage && !over && me?.response !== 'NO';
  const share = items.length > 0 || (!costs.canManage && (me?.own || canChoose));
  const used = costs.people.some((person) => person.items.length);
  const manage = costs.canManage && (used || !over);
  if (!share && !manage) return null;
  const send = async (change: ShareChange) => {
    try {
      if ('own' in change) await actions.ownTicket(party.id, change.own);
      else await actions.report(party.id, change.costs, change.paid);
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    }
  };
  return (
    <section className="party-costs" aria-label={t('cost.title')}>
      {share && (
        <div className="cost-section">
          <h3 className="field-label">
            <Ticket size={13} aria-hidden="true" /> {t('cost.share')}
          </h3>
          <OwnShare
            share={{
              currency: costs.currency,
              own: !!me?.own,
              payers: costs.payers
                .filter((payer) => items.some((item) => item.payer === payer.user.username))
                .map(({ user, note }) => ({
                  key: user.username,
                  name: user.displayName,
                  avatarUrl: user.avatarUrl,
                  note,
                })),
              items,
            }}
            canChoose={canChoose}
            onSend={send}
          />
        </div>
      )}
      {manage && (
        <div className="cost-section">
          <h3 className="field-label">
            <HandCoins size={13} aria-hidden="true" /> {t('cost.title')}
          </h3>
          <ManageCosts party={party} costs={costs} />
        </div>
      )}
    </section>
  );
}

/** The own share on a personal invitation link. */
export function InviteShare({
  costs,
  canChoose,
  onSend,
}: {
  costs: PartyInviteCosts;
  canChoose: boolean;
  onSend: (change: ShareChange) => Promise<unknown>;
}) {
  const { t } = useI18n();
  if (!costs.items.length && !costs.own && !canChoose) return null;
  return (
    <section className="party-costs invite-costs" aria-label={t('cost.share')}>
      <h2 className="field-label">
        <Ticket size={14} aria-hidden="true" /> {t('cost.share')}
      </h2>
      <OwnShare share={costs} canChoose={canChoose} onSend={onSend} />
    </section>
  );
}

/** Short cards: "You still owe 12.50". */
export function OwnDebt({ party }: { party: WatchPartyItem }) {
  const { t, f } = useI18n();
  const me = party.costs?.people.find((person) => person.me);
  const open = me ? costTotals(me.items).open : 0;
  if (!party.costs || !open) return null;
  return (
    <strong className="cost-owe">
      {t('cost.owe', { sum: f.amount(open, party.costs.currency) })}
    </strong>
  );
}

/** Above the watch nights: where money is still open, also for past ones. */
export function OpenCosts({ onOpen }: { onOpen: (item: PartyOpenCost) => void }) {
  const { t, tp, f } = useI18n();
  const partyTitle = usePartyTitle();
  const query = useOpenCosts();
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="cost-overview" aria-labelledby="cost-overview-title">
      <h2 id="cost-overview-title" className="field-label">
        <HandCoins size={14} aria-hidden="true" /> {t('cost.openTitle')}
      </h2>
      <ul>
        {items.map((item) => (
          <li key={item.partyId}>
            <button type="button" onClick={() => onOpen(item)}>
              <span>
                <strong>{partyTitle(item.media.title, item.season)}</strong>
                {item.startsAt && <small>{f.date(item.startsAt)}</small>}
              </span>
              <span className="cost-overview-sums">
                {item.owe > 0 && (
                  <span className="is-owe">
                    {t('cost.owe', { sum: f.amount(item.owe, item.currency) })}
                  </span>
                )}
                {item.owed > 0 && (
                  <span>
                    {tp('cost.openOwed', item.debtors, { sum: f.amount(item.owed, item.currency) })}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
