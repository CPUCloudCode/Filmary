import type { StaffPermission, StaffRole } from '@filmary/contracts';

export const roleDescriptions: Record<StaffRole, string> = {
  ADMIN: 'Vollzugriff auf alle Bereiche, Teamrollen und das Audit-Protokoll.',
  DEVELOPER: 'Supporttickets bearbeiten, Ideen einordnen und die Roadmap pflegen.',
  SUPPORT: 'Supporttickets übernehmen und beantworten, Ideen einordnen.',
  MODERATOR: 'Alle Meldungen prüfen, Inhalte ausblenden und Communities moderieren.',
  COMMUNITY_EXPERT: 'Meldungen aus Communities bearbeiten und Communities global moderieren.',
  EDITOR: 'FAQ und Roadmap redaktionell pflegen, Ideen einordnen.',
};
export const permissionLabels: Record<StaffPermission, string> = {
  tickets: 'Supporttickets',
  reports: 'Alle Meldungen',
  community: 'Community-Meldungen',
  ideas: 'Ideen',
  content: 'FAQ',
  roadmap: 'Roadmap',
  team: 'Team',
  audit: 'Audit',
};
export const auditLabels: Record<string, string> = {
  'team.roles': 'Rollen geändert',
  'ticket.update': 'Ticket aktualisiert',
  'report.remove': 'Inhalt ausgeblendet',
  'report.dismiss': 'Meldung abgeschlossen',
  'idea.status': 'Idee eingeordnet',
  'faq.create': 'FAQ erstellt',
  'faq.update': 'FAQ bearbeitet',
  'faq.delete': 'FAQ gelöscht',
  'roadmap.create': 'Roadmap-Eintrag erstellt',
  'roadmap.update': 'Roadmap-Eintrag bearbeitet',
  'roadmap.delete': 'Roadmap-Eintrag gelöscht',
  'report.sanction': 'Meldung mit Maßnahme abgeschlossen',
  'user.mute': 'Timeout verhängt',
  'user.suspend': 'Konto gesperrt',
  'user.lift': 'Maßnahme aufgehoben',
  'user.reset': 'Profil zurückgesetzt',
};
export const auditAreas: Record<string, string> = {
  team: 'Team',
  ticket: 'Tickets',
  report: 'Moderation',
  user: 'Konten',
  idea: 'Ideen',
  faq: 'FAQ',
  roadmap: 'Roadmap',
};
