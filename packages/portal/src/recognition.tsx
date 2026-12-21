'use client';
import { useQuery } from '@tanstack/react-query';
import { Award, ShieldCheck } from 'lucide-react';
import { ideaStatusLabels, staffRoleLabels, type ProfileRecognition } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { PortalLink } from './links';

/**
 * Profile badges rendered by the TaleShelf app next to the profile visibility:
 * staff roles and the contributor badge for accepted public ideas.
 */
export function Recognition({ username }: { username: string; isSelf?: boolean }) {
  const query = useQuery({
    queryKey: ['support', 'recognition', username],
    queryFn: () => api<ProfileRecognition>('/support/recognition/' + username),
    staleTime: 60000,
  });
  if (!query.data) return null;
  const r = query.data;
  // OWNER is shown as Admin; avoid a duplicate Admin badge.
  const roles = [...new Set(r.roles.map((role) => (role === 'OWNER' ? 'ADMIN' : role)))];
  return (
    <span className="sp-recognition">
      {roles.map((role) => {
        const label = staffRoleLabels[role as keyof typeof staffRoleLabels] ?? role;
        const tip = 'Gehört zum TaleShelf-Team (' + label + ').';
        return (
          <span
            className={'sp-staff-badge sp-role-' + role.toLowerCase()}
            key={role}
            tabIndex={0}
            data-tip={tip}
            aria-description={tip}
          >
            <ShieldCheck size={13} aria-hidden="true" />
            {label}
          </span>
        );
      })}
      {r.count > 0 && (
        <span className="sp-contributor">
          <button
            type="button"
            className="sp-contributor-badge"
            aria-describedby={'sp-contrib-' + username}
          >
            <Award size={13} aria-hidden="true" /> Mitgestalter
            <b>{r.count}</b>
          </button>
          <span className="sp-contributor-card" role="tooltip" id={'sp-contrib-' + username}>
            <strong>
              {r.count} übernommene {r.count === 1 ? 'Idee' : 'Ideen'}
            </strong>
            <small>Vorschläge aus der Community, die TaleShelf übernommen hat.</small>
            {r.contributions.map((i) => (
              <PortalLink key={i.id} href={'/support/ideas/' + i.id}>
                <span>{i.title}</span>
                <small>{ideaStatusLabels[i.status]}</small>
              </PortalLink>
            ))}
          </span>
        </span>
      )}
    </span>
  );
}
