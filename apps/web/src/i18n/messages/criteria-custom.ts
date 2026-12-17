/** Own criteria and weights, criteria in reviews and community means per criterion (F05). */
const de = {
  'criteria.weightHint': 'Zählt {weight}-fach im Vorschlag für die Gesamtwertung',
  'criteria.customize': 'Kriterien und Gewichtung anpassen',
  'criteria.settings.title': 'Eigene Kriterien',
  'criteria.settings.text':
    'Lege fest, wie stark jedes Kriterium in den Vorschlag für die Gesamtwertung einfließt, blende Kriterien aus, die dir egal sind, und ergänze bis zu fünf eigene.',
  'criteria.settings.set': 'Kriterien für',
  'criteria.settings.kind.MOVIE': 'Filme',
  'criteria.settings.kind.TV': 'Serien',
  'criteria.settings.kind.BOOK': 'Bücher',
  'criteria.settings.listLabel': 'Kriterien und Gewichtung',
  'criteria.settings.rename': 'Name des eigenen Kriteriums',
  'criteria.settings.weightLabel': 'Gewichtung von {criterion}',
  'criteria.settings.weight.1': 'Normal',
  'criteria.settings.weight.2': 'Wichtiger (×2)',
  'criteria.settings.weight.3': 'Sehr wichtig (×3)',
  'criteria.settings.remove': '{criterion} löschen',
  'criteria.settings.show': '{criterion} im Editor zeigen',
  'criteria.settings.addPlaceholder': 'z. B. Humor oder Soundtrack',
  'criteria.settings.addLabel': 'Neues eigenes Kriterium',
  'criteria.settings.add': 'Hinzufügen',
  'criteria.settings.addHint':
    'Noch {count} eigene Kriterien möglich. Umbenennen behält die Werte.',
  'criteria.settings.taken': 'Ein Kriterium mit diesem Namen gibt es schon.',
  'criteria.settings.save': 'Kriterien speichern',
  'criteria.settings.discard': 'Verwerfen',
  'criteria.settings.saved': 'Kriterien gespeichert',
  'criteria.settings.removeConfirm':
    'Eigenes Kriterium löschen? {names} und alle Werte dazu werden bei jedem Titel entfernt.|{count} eigene Kriterien löschen? {names} und alle Werte dazu werden bei jedem Titel entfernt.',
  'criteria.settings.removeAction': 'Löschen und speichern',
  'criteria.share': 'Kriterien anonym für Community-Durchschnitte teilen',
  'criteria.shareHint':
    'Nur die festen Kriterien öffentlicher Titel, nie deine eigenen Kriterien oder Namen. Ein Durchschnitt erscheint erst ab fünf Personen. Aus ist Standard.',
  'criteria.compareTitle': 'Kriterien',
  'criteria.communityMean':
    'Community {value} · {count} Person|Community {value} · {count} Personen',
  'criteria.compareOwn': 'Deine Werte sieht nur du',
  'criteria.compareCommunity':
    'Strich: Durchschnitt der Mitglieder, die ihre Kriterien teilen (ab {count} Werten).',
  'criteria.compareFew':
    'Community-Durchschnitte erscheinen ab {count} Mitgliedern, die ihre Kriterien teilen.',
  'criteria.reviewLabel': 'Kriterien der Rezension',
  'review.showCriteria': 'Meine Kriterien zeigen',
  'review.showCriteriaHint':
    'Zeigt deine aktuellen Kriterien zu diesem Titel unter der Rezension, für alle, die sie lesen dürfen.',
  'review.showCriteriaEmpty': 'Bewerte im Editor erst einzelne Kriterien.',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'criteria.weightHint': 'Counts {weight} times in the suggested overall rating',
  'criteria.customize': 'Adjust criteria and weights',
  'criteria.settings.title': 'Own criteria',
  'criteria.settings.text':
    'Choose how much each criterion counts in the suggested overall rating, hide criteria you do not care about, and add up to five of your own.',
  'criteria.settings.set': 'Criteria for',
  'criteria.settings.kind.MOVIE': 'Films',
  'criteria.settings.kind.TV': 'Series',
  'criteria.settings.kind.BOOK': 'Books',
  'criteria.settings.listLabel': 'Criteria and weights',
  'criteria.settings.rename': 'Name of your own criterion',
  'criteria.settings.weightLabel': 'Weight of {criterion}',
  'criteria.settings.weight.1': 'Normal',
  'criteria.settings.weight.2': 'More important (×2)',
  'criteria.settings.weight.3': 'Very important (×3)',
  'criteria.settings.remove': 'Delete {criterion}',
  'criteria.settings.show': 'Show {criterion} in the editor',
  'criteria.settings.addPlaceholder': 'e.g. Humour or Soundtrack',
  'criteria.settings.addLabel': 'New own criterion',
  'criteria.settings.add': 'Add',
  'criteria.settings.addHint': '{count} more own criteria possible. Renaming keeps the values.',
  'criteria.settings.taken': 'There already is a criterion with this name.',
  'criteria.settings.save': 'Save criteria',
  'criteria.settings.discard': 'Discard',
  'criteria.settings.saved': 'Criteria saved',
  'criteria.settings.removeConfirm':
    'Delete your own criterion? {names} and all its values are removed from every title.|Delete {count} own criteria? {names} and all their values are removed from every title.',
  'criteria.settings.removeAction': 'Delete and save',
  'criteria.share': 'Share criteria anonymously for community means',
  'criteria.shareHint':
    'Only the fixed criteria of public titles, never your own criteria or names. A mean only appears from five people on. Off by default.',
  'criteria.compareTitle': 'Criteria',
  'criteria.communityMean': 'Community {value} · {count} person|Community {value} · {count} people',
  'criteria.compareOwn': 'Only you see your values',
  'criteria.compareCommunity':
    'Line: mean of members who share their criteria (from {count} values).',
  'criteria.compareFew': 'Community means appear once {count} members share their criteria.',
  'criteria.reviewLabel': 'Criteria of the review',
  'review.showCriteria': 'Show my criteria',
  'review.showCriteriaHint':
    'Shows your current criteria for this title below the review, to everyone allowed to read it.',
  'review.showCriteriaEmpty': 'Rate single criteria in the editor first.',
};
const fr: Messages = {
  'criteria.weightHint': 'Compte {weight} fois dans la note globale suggérée',
  'criteria.customize': 'Ajuster les critères et leur poids',
  'criteria.settings.title': 'Critères personnels',
  'criteria.settings.text':
    'Choisis le poids de chaque critère dans la note globale suggérée, masque ceux qui ne t’intéressent pas et ajoute jusqu’à cinq critères à toi.',
  'criteria.settings.set': 'Critères pour',
  'criteria.settings.kind.MOVIE': 'Films',
  'criteria.settings.kind.TV': 'Séries',
  'criteria.settings.kind.BOOK': 'Livres',
  'criteria.settings.listLabel': 'Critères et poids',
  'criteria.settings.rename': 'Nom du critère personnel',
  'criteria.settings.weightLabel': 'Poids de {criterion}',
  'criteria.settings.weight.1': 'Normal',
  'criteria.settings.weight.2': 'Plus important (×2)',
  'criteria.settings.weight.3': 'Très important (×3)',
  'criteria.settings.remove': 'Supprimer {criterion}',
  'criteria.settings.show': 'Afficher {criterion} dans l’éditeur',
  'criteria.settings.addPlaceholder': 'p. ex. Humour ou Bande originale',
  'criteria.settings.addLabel': 'Nouveau critère personnel',
  'criteria.settings.add': 'Ajouter',
  'criteria.settings.addHint':
    'Encore {count} critères personnels possibles. Renommer conserve les valeurs.',
  'criteria.settings.taken': 'Un critère porte déjà ce nom.',
  'criteria.settings.save': 'Enregistrer les critères',
  'criteria.settings.discard': 'Annuler',
  'criteria.settings.saved': 'Critères enregistrés',
  'criteria.settings.removeConfirm':
    'Supprimer ton critère ? {names} et toutes ses valeurs disparaissent de chaque titre.|Supprimer {count} critères ? {names} et toutes leurs valeurs disparaissent de chaque titre.',
  'criteria.settings.removeAction': 'Supprimer et enregistrer',
  'criteria.share': 'Partager mes critères anonymement pour les moyennes',
  'criteria.shareHint':
    'Seulement les critères fixes des titres publics, jamais tes critères personnels ni leurs noms. Une moyenne n’apparaît qu’à partir de cinq personnes. Désactivé par défaut.',
  'criteria.compareTitle': 'Critères',
  'criteria.communityMean':
    'Communauté {value} · {count} personne|Communauté {value} · {count} personnes',
  'criteria.compareOwn': 'Toi seul vois tes valeurs',
  'criteria.compareCommunity':
    'Trait : moyenne des membres qui partagent leurs critères (dès {count} valeurs).',
  'criteria.compareFew':
    'Les moyennes apparaissent dès que {count} membres partagent leurs critères.',
  'criteria.reviewLabel': 'Critères de la critique',
  'review.showCriteria': 'Afficher mes critères',
  'review.showCriteriaHint':
    'Affiche tes critères actuels pour ce titre sous la critique, pour tous ceux qui peuvent la lire.',
  'review.showCriteriaEmpty': 'Note d’abord des critères dans l’éditeur.',
};
const es: Messages = {
  'criteria.weightHint': 'Cuenta {weight} veces en la nota global sugerida',
  'criteria.customize': 'Ajustar criterios y pesos',
  'criteria.settings.title': 'Criterios propios',
  'criteria.settings.text':
    'Elige cuánto pesa cada criterio en la nota global sugerida, oculta los que no te importan y añade hasta cinco propios.',
  'criteria.settings.set': 'Criterios para',
  'criteria.settings.kind.MOVIE': 'Películas',
  'criteria.settings.kind.TV': 'Series',
  'criteria.settings.kind.BOOK': 'Libros',
  'criteria.settings.listLabel': 'Criterios y pesos',
  'criteria.settings.rename': 'Nombre del criterio propio',
  'criteria.settings.weightLabel': 'Peso de {criterion}',
  'criteria.settings.weight.1': 'Normal',
  'criteria.settings.weight.2': 'Más importante (×2)',
  'criteria.settings.weight.3': 'Muy importante (×3)',
  'criteria.settings.remove': 'Eliminar {criterion}',
  'criteria.settings.show': 'Mostrar {criterion} en el editor',
  'criteria.settings.addPlaceholder': 'p. ej. Humor o Banda sonora',
  'criteria.settings.addLabel': 'Nuevo criterio propio',
  'criteria.settings.add': 'Añadir',
  'criteria.settings.addHint':
    'Aún puedes añadir {count} criterios propios. Renombrar conserva los valores.',
  'criteria.settings.taken': 'Ya existe un criterio con ese nombre.',
  'criteria.settings.save': 'Guardar criterios',
  'criteria.settings.discard': 'Descartar',
  'criteria.settings.saved': 'Criterios guardados',
  'criteria.settings.removeConfirm':
    '¿Eliminar tu criterio? {names} y todos sus valores se quitan de cada título.|¿Eliminar {count} criterios propios? {names} y todos sus valores se quitan de cada título.',
  'criteria.settings.removeAction': 'Eliminar y guardar',
  'criteria.share': 'Compartir criterios de forma anónima para las medias',
  'criteria.shareHint':
    'Solo los criterios fijos de títulos públicos, nunca tus criterios propios ni sus nombres. Una media solo aparece a partir de cinco personas. Desactivado por defecto.',
  'criteria.compareTitle': 'Criterios',
  'criteria.communityMean':
    'Comunidad {value} · {count} persona|Comunidad {value} · {count} personas',
  'criteria.compareOwn': 'Solo tú ves tus valores',
  'criteria.compareCommunity':
    'Línea: media de los miembros que comparten sus criterios (desde {count} valores).',
  'criteria.compareFew': 'Las medias aparecen cuando {count} miembros comparten sus criterios.',
  'criteria.reviewLabel': 'Criterios de la reseña',
  'review.showCriteria': 'Mostrar mis criterios',
  'review.showCriteriaHint':
    'Muestra tus criterios actuales de este título bajo la reseña, para quien pueda leerla.',
  'review.showCriteriaEmpty': 'Primero valora criterios en el editor.',
};
const it: Messages = {
  'criteria.weightHint': 'Conta {weight} volte nel voto complessivo suggerito',
  'criteria.customize': 'Modifica criteri e pesi',
  'criteria.settings.title': 'Criteri personali',
  'criteria.settings.text':
    'Scegli quanto pesa ogni criterio nel voto complessivo suggerito, nascondi quelli che non ti interessano e aggiungine fino a cinque tuoi.',
  'criteria.settings.set': 'Criteri per',
  'criteria.settings.kind.MOVIE': 'Film',
  'criteria.settings.kind.TV': 'Serie',
  'criteria.settings.kind.BOOK': 'Libri',
  'criteria.settings.listLabel': 'Criteri e pesi',
  'criteria.settings.rename': 'Nome del criterio personale',
  'criteria.settings.weightLabel': 'Peso di {criterion}',
  'criteria.settings.weight.1': 'Normale',
  'criteria.settings.weight.2': 'Più importante (×2)',
  'criteria.settings.weight.3': 'Molto importante (×3)',
  'criteria.settings.remove': 'Elimina {criterion}',
  'criteria.settings.show': 'Mostra {criterion} nell’editor',
  'criteria.settings.addPlaceholder': 'ad es. Umorismo o Colonna sonora',
  'criteria.settings.addLabel': 'Nuovo criterio personale',
  'criteria.settings.add': 'Aggiungi',
  'criteria.settings.addHint':
    'Puoi aggiungere ancora {count} criteri personali. Rinominare mantiene i valori.',
  'criteria.settings.taken': 'Esiste già un criterio con questo nome.',
  'criteria.settings.save': 'Salva criteri',
  'criteria.settings.discard': 'Annulla',
  'criteria.settings.saved': 'Criteri salvati',
  'criteria.settings.removeConfirm':
    'Eliminare il tuo criterio? {names} e tutti i suoi valori vengono rimossi da ogni titolo.|Eliminare {count} criteri personali? {names} e tutti i loro valori vengono rimossi da ogni titolo.',
  'criteria.settings.removeAction': 'Elimina e salva',
  'criteria.share': 'Condividi i criteri in forma anonima per le medie',
  'criteria.shareHint':
    'Solo i criteri fissi dei titoli pubblici, mai i tuoi criteri personali o i loro nomi. Una media compare solo da cinque persone in su. Disattivato di default.',
  'criteria.compareTitle': 'Criteri',
  'criteria.communityMean':
    'Community {value} · {count} persona|Community {value} · {count} persone',
  'criteria.compareOwn': 'Solo tu vedi i tuoi valori',
  'criteria.compareCommunity':
    'Linea: media dei membri che condividono i criteri (da {count} valori).',
  'criteria.compareFew': 'Le medie compaiono quando {count} membri condividono i criteri.',
  'criteria.reviewLabel': 'Criteri della recensione',
  'review.showCriteria': 'Mostra i miei criteri',
  'review.showCriteriaHint':
    'Mostra i tuoi criteri attuali per questo titolo sotto la recensione, a chi può leggerla.',
  'review.showCriteriaEmpty': 'Prima valuta dei criteri nell’editor.',
};
export const criteriaCustomMessages = { de, en, fr, es, it };
