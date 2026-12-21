/**
 * Community guidelines (/guidelines), in all five locales. Each section has a title, an intro
 * and bullet points separated by line breaks. No "|" in texts: it separates plural forms.
 */
const de = {
  'meta.guidelines': 'Community-Richtlinien',
  'footer.guidelines': 'Community-Richtlinien',
  'guidelines.title': 'Community-Richtlinien',
  'guidelines.lead':
    'TaleShelf lebt von Menschen, die Filme und Serien lieben. Diese Richtlinien gelten überall, wo du auf TaleShelf etwas teilst: in Profilen, Rezensionen, Kommentaren, Listen und Communities.',
  'guidelines.updated': 'Stand: November 2026',
  'guidelines.short': 'Kurz gesagt',
  'guidelines.shortText':
    'Sei respektvoll, markiere Spoiler, trag ehrlich ein, was du gesehen hast, und teile nichts, was andere gefährdet oder Rechte verletzt.',
  'guidelines.toc': 'Inhalt',
  'guidelines.respect.title': 'Respektvoll bleiben',
  'guidelines.respect.text':
    'Unterschiedliche Geschmäcker gehören dazu. Kritisiere Filme und Serien so hart du willst, aber nie die Menschen, die sie mögen oder nicht mögen.',
  'guidelines.respect.points':
    'Keine Beleidigungen, Drohungen, Belästigung oder persönlichen Angriffe.\nKeine Hassrede gegen Menschen wegen Herkunft, Religion, Geschlecht, sexueller Orientierung, Behinderung oder Alter.\nVerfolge niemanden über Profile, Rezensionen und Communities hinweg.\nDiskutiere über Argumente, nicht über Personen.',
  'guidelines.spoilers.title': 'Spoiler kennzeichnen',
  'guidelines.spoilers.text':
    'Niemand soll sich eine Wendung verderben lassen, nur weil er durch TaleShelf scrollt.',
  'guidelines.spoilers.points':
    'Nutze die Spoiler-Markierung bei Rezensionen, Beiträgen und Kommentaren, sobald du Handlung über den Anfang hinaus verrätst.\nKeine Spoiler in Beitragstiteln, Listennamen, Benutzernamen oder Bios.\nSei bei neuen Episoden und aktuellen Kinostarts besonders vorsichtig.',
  'guidelines.honest.title': 'Ehrlich eintragen und bewerten',
  'guidelines.honest.text':
    'Ranglisten, Trends und die TaleShelf-Wertung entstehen aus euren Einträgen. Sie sind nur so gut wie die Daten dahinter.',
  'guidelines.honest.points':
    'Trag Sichtungen und Bewertungen nur für Titel ein, die du wirklich gesehen hast.\nKeine Zweitkonten und keine abgesprochenen Aktionen, um Bewertungen, Ranglisten oder Trends zu beeinflussen.\nRezensionen geben deine eigene Meinung wieder. Kopiere keine fremden Texte und kennzeichne Zitate.',
  'guidelines.piracy.title': 'Keine Piraterie',
  'guidelines.piracy.text':
    'TaleShelf zeigt auf Titelseiten, wo es Filme und Serien legal zu sehen gibt. Dabei soll es bleiben.',
  'guidelines.piracy.points':
    'Keine Links zu illegalen Streams, Downloads oder Torrents und keine Anleitungen dazu.\nKeine Fragen oder Tauschangebote für solche Quellen.\nTeile Trailer, Clips und Bilder über offizielle Quellen.',
  'guidelines.spam.title': 'Kein Spam, keine Werbung',
  'guidelines.spam.text': 'Beiträge sollen etwas zur Unterhaltung beitragen.',
  'guidelines.spam.points':
    'Keine Werbung, Affiliate- oder Empfehlungslinks und keine Kettenbriefe.\nPoste denselben Inhalt nicht mehrfach in verschiedenen Communities.\nEigene Projekte nur dort, wo eine Community es ausdrücklich erlaubt.\nKeine sinnlosen Kommentare, nur um Zähler oder Meilensteine zu erhöhen.',
  'guidelines.content.title': 'Angemessene Inhalte',
  'guidelines.content.text':
    'TaleShelf wird von sehr unterschiedlichen Menschen genutzt. Was du öffentlich teilst, sollte für alle in Ordnung sein.',
  'guidelines.content.points':
    'Keine pornografischen, extrem gewalttätigen oder verstörenden Bilder und GIFs, auch nicht als Profilbild oder Banner.\nVeröffentliche keine privaten Daten anderer, etwa Adressen, Telefonnummern oder Fotos ohne Zustimmung.\nNichts, was gegen geltendes Recht verstößt oder zu Straftaten aufruft.',
  'guidelines.profiles.title': 'Profile und Identität',
  'guidelines.profiles.text':
    'Dein Profil ist deine Visitenkarte. Gestalte es frei, solange es niemanden täuscht oder verletzt.',
  'guidelines.profiles.points':
    'Gib dich nicht als andere Person, als bekannte Persönlichkeit oder als TaleShelf-Team aus.\nBenutzernamen, Anzeigenamen und Bios folgen denselben Regeln wie alle anderen Inhalte.\nPrivatsphäre-Einstellungen anderer sind zu respektieren: Teile keine Inhalte, die jemand nur Freunden zeigt.',
  'guidelines.communities.title': 'Communities und Moderation',
  'guidelines.communities.text':
    'Jede Community kann eigene Regeln festlegen. Sie gelten zusätzlich zu diesen Richtlinien, nie stattdessen.',
  'guidelines.communities.points':
    'Lies die Regeln einer Community, bevor du dort postest.\nModeration kann Beiträge anheften, Diskussionen sperren und Inhalte entfernen.\nOffizielle Communities werden vom TaleShelf-Team moderiert.\nRespektiere Entscheidungen der Moderation und kläre Fragen sachlich.',
  'guidelines.report.title': 'Melden und Blockieren',
  'guidelines.report.text':
    'Wenn dir etwas begegnet, das gegen diese Richtlinien verstößt, hilf mit, statt zu streiten.',
  'guidelines.report.points':
    'Melde Beiträge, Kommentare und Rezensionen über die Meldefunktion am jeweiligen Inhalt.\nBlockieren wirkt in beide Richtungen: Ihr seht eure Inhalte gegenseitig nicht mehr.\nStarte keine öffentlichen Anprangerungen gegen andere Mitglieder.',
  'guidelines.consequences.title': 'Was bei Verstößen passiert',
  'guidelines.consequences.text':
    'Inhalte, die gegen diese Richtlinien oder die Regeln einer Community verstoßen, können ausgeblendet oder entfernt werden, Diskussionen können gesperrt werden. Entfernte Inhalte sind danach für niemanden mehr sichtbar.',
  'guidelines.closing':
    'Diese Richtlinien entwickeln sich mit der Community weiter. Vorschläge sind willkommen in:',
  'guidelines.toCommunity': 'Zu den Communities',
  'guidelines.forumHint': 'Überall gelten außerdem die Community-Richtlinien.',
};
type Messages = Record<keyof typeof de, string>;

const en: Messages = {
  'meta.guidelines': 'Community guidelines',
  'footer.guidelines': 'Community guidelines',
  'guidelines.title': 'Community guidelines',
  'guidelines.lead':
    'TaleShelf thrives on people who love films and series. These guidelines apply wherever you share something on TaleShelf: profiles, reviews, comments, lists and communities.',
  'guidelines.updated': 'Last updated: November 2026',
  'guidelines.short': 'In short',
  'guidelines.shortText':
    'Be respectful, mark spoilers, log honestly what you have watched, and share nothing that endangers others or infringes rights.',
  'guidelines.toc': 'Contents',
  'guidelines.respect.title': 'Stay respectful',
  'guidelines.respect.text':
    'Different tastes are part of the fun. Criticise films and series as harshly as you like, but never the people who like or dislike them.',
  'guidelines.respect.points':
    'No insults, threats, harassment or personal attacks.\nNo hate speech against people because of origin, religion, gender, sexual orientation, disability or age.\nDo not follow anyone around across profiles, reviews and communities.\nDiscuss arguments, not people.',
  'guidelines.spoilers.title': 'Mark spoilers',
  'guidelines.spoilers.text':
    'Nobody should have a twist ruined just by scrolling through TaleShelf.',
  'guidelines.spoilers.points':
    'Use the spoiler flag on reviews, posts and comments as soon as you reveal plot beyond the opening.\nNo spoilers in post titles, list names, usernames or bios.\nTake extra care with new episodes and current cinema releases.',
  'guidelines.honest.title': 'Log and rate honestly',
  'guidelines.honest.text':
    'Rankings, trends and the TaleShelf score are built from your entries. They are only as good as the data behind them.',
  'guidelines.honest.points':
    'Only log views and ratings for titles you have actually watched.\nNo second accounts and no coordinated actions to influence ratings, rankings or trends.\nReviews reflect your own opinion. Do not copy other people’s texts, and mark quotes.',
  'guidelines.piracy.title': 'No piracy',
  'guidelines.piracy.text':
    'Title pages show where films and series can be watched legally. Let’s keep it that way.',
  'guidelines.piracy.points':
    'No links to illegal streams, downloads or torrents, and no instructions for them.\nNo requests or swap offers for such sources.\nShare trailers, clips and images from official sources.',
  'guidelines.spam.title': 'No spam, no advertising',
  'guidelines.spam.text': 'Posts should add something to the conversation.',
  'guidelines.spam.points':
    'No advertising, affiliate or referral links, and no chain letters.\nDo not post the same content repeatedly across communities.\nOwn projects only where a community explicitly allows it.\nNo pointless comments just to raise counters or milestones.',
  'guidelines.content.title': 'Appropriate content',
  'guidelines.content.text':
    'TaleShelf is used by very different people. What you share publicly should be fine for everyone.',
  'guidelines.content.points':
    'No pornographic, extremely violent or disturbing images and GIFs, including as avatar or banner.\nDo not publish other people’s private data, such as addresses, phone numbers or photos without consent.\nNothing that breaks the law or calls for crimes.',
  'guidelines.profiles.title': 'Profiles and identity',
  'guidelines.profiles.text':
    'Your profile is your calling card. Design it freely, as long as it does not deceive or hurt anyone.',
  'guidelines.profiles.points':
    'Do not pretend to be another person, a public figure or the TaleShelf team.\nUsernames, display names and bios follow the same rules as all other content.\nRespect other people’s privacy settings: do not repost content someone only shares with friends.',
  'guidelines.communities.title': 'Communities and moderation',
  'guidelines.communities.text':
    'Each community can set its own rules. They apply in addition to these guidelines, never instead of them.',
  'guidelines.communities.points':
    'Read a community’s rules before posting there.\nModerators can pin posts, lock discussions and remove content.\nOfficial communities are moderated by the TaleShelf team.\nRespect moderation decisions and raise questions calmly.',
  'guidelines.report.title': 'Report and block',
  'guidelines.report.text':
    'If you come across something that breaks these guidelines, help out instead of arguing.',
  'guidelines.report.points':
    'Report posts, comments and reviews with the report option on the content itself.\nBlocking works both ways: you no longer see each other’s content.\nDo not start public call-outs against other members.',
  'guidelines.consequences.title': 'What happens after a violation',
  'guidelines.consequences.text':
    'Content that breaks these guidelines or a community’s rules can be hidden or removed, and discussions can be locked. Removed content is no longer visible to anyone.',
  'guidelines.closing': 'These guidelines evolve with the community. Suggestions are welcome in:',
  'guidelines.toCommunity': 'Go to communities',
  'guidelines.forumHint': 'The community guidelines apply everywhere as well.',
};

const fr: Messages = {
  'meta.guidelines': 'Règles de la communauté',
  'footer.guidelines': 'Règles de la communauté',
  'guidelines.title': 'Règles de la communauté',
  'guidelines.lead':
    'TaleShelf vit grâce à des personnes qui aiment les films et les séries. Ces règles s’appliquent partout où tu partages quelque chose sur TaleShelf : profils, critiques, commentaires, listes et communautés.',
  'guidelines.updated': 'Mise à jour : novembre 2026',
  'guidelines.short': 'En bref',
  'guidelines.shortText':
    'Sois respectueux·se, signale les spoilers, enregistre honnêtement ce que tu as vu et ne partage rien qui mette d’autres personnes en danger ou porte atteinte à des droits.',
  'guidelines.toc': 'Sommaire',
  'guidelines.respect.title': 'Rester respectueux',
  'guidelines.respect.text':
    'Les goûts différents font partie du jeu. Critique les films et les séries aussi durement que tu veux, mais jamais les personnes qui les aiment ou non.',
  'guidelines.respect.points':
    'Pas d’insultes, de menaces, de harcèlement ni d’attaques personnelles.\nPas de discours de haine en raison de l’origine, de la religion, du genre, de l’orientation sexuelle, d’un handicap ou de l’âge.\nNe poursuis personne à travers les profils, critiques et communautés.\nDébats des arguments, pas des personnes.',
  'guidelines.spoilers.title': 'Signaler les spoilers',
  'guidelines.spoilers.text':
    'Personne ne devrait se faire gâcher un rebondissement en parcourant TaleShelf.',
  'guidelines.spoilers.points':
    'Utilise le marquage spoiler sur les critiques, publications et commentaires dès que tu révèles l’intrigue au-delà du début.\nPas de spoilers dans les titres de publications, noms de listes, noms d’utilisateur ou bios.\nSois particulièrement prudent·e avec les nouveaux épisodes et les sorties en salle récentes.',
  'guidelines.honest.title': 'Enregistrer et noter honnêtement',
  'guidelines.honest.text':
    'Les classements, tendances et la note TaleShelf reposent sur vos entrées. Ils ne valent que par les données qui les composent.',
  'guidelines.honest.points':
    'N’enregistre des visionnages et des notes que pour des titres que tu as réellement vus.\nPas de comptes secondaires ni d’actions concertées pour influencer les notes, classements ou tendances.\nLes critiques reflètent ton propre avis. Ne copie pas les textes d’autrui et signale les citations.',
  'guidelines.piracy.title': 'Pas de piratage',
  'guidelines.piracy.text':
    'Les pages de titres indiquent où regarder légalement films et séries. Gardons-le ainsi.',
  'guidelines.piracy.points':
    'Pas de liens vers des streams, téléchargements ou torrents illégaux, ni d’instructions pour y accéder.\nPas de demandes ni d’offres d’échange pour de telles sources.\nPartage bandes-annonces, extraits et images depuis des sources officielles.',
  'guidelines.spam.title': 'Pas de spam ni de publicité',
  'guidelines.spam.text': 'Les publications doivent apporter quelque chose à la discussion.',
  'guidelines.spam.points':
    'Pas de publicité, de liens d’affiliation ou de parrainage, ni de chaînes.\nNe publie pas le même contenu plusieurs fois dans différentes communautés.\nTes propres projets uniquement là où une communauté l’autorise expressément.\nPas de commentaires vides de sens juste pour augmenter des compteurs ou des jalons.',
  'guidelines.content.title': 'Contenus appropriés',
  'guidelines.content.text':
    'TaleShelf est utilisé par des personnes très différentes. Ce que tu partages publiquement doit convenir à tout le monde.',
  'guidelines.content.points':
    'Pas d’images ni de GIF pornographiques, extrêmement violents ou choquants, y compris en photo de profil ou bannière.\nNe publie pas les données privées d’autrui, comme des adresses, numéros de téléphone ou photos sans consentement.\nRien qui enfreigne la loi ou incite à commettre des infractions.',
  'guidelines.profiles.title': 'Profils et identité',
  'guidelines.profiles.text':
    'Ton profil est ta carte de visite. Personnalise-le librement, tant qu’il ne trompe ni ne blesse personne.',
  'guidelines.profiles.points':
    'Ne te fais pas passer pour une autre personne, une personnalité connue ou l’équipe TaleShelf.\nLes noms d’utilisateur, noms affichés et bios suivent les mêmes règles que tous les autres contenus.\nRespecte les paramètres de confidentialité des autres : ne republie pas ce que quelqu’un ne partage qu’avec ses amis.',
  'guidelines.communities.title': 'Communautés et modération',
  'guidelines.communities.text':
    'Chaque communauté peut fixer ses propres règles. Elles s’ajoutent à ces règles, sans jamais les remplacer.',
  'guidelines.communities.points':
    'Lis les règles d’une communauté avant d’y publier.\nLa modération peut épingler des publications, verrouiller des discussions et retirer des contenus.\nLes communautés officielles sont modérées par l’équipe TaleShelf.\nRespecte les décisions de modération et pose tes questions calmement.',
  'guidelines.report.title': 'Signaler et bloquer',
  'guidelines.report.text':
    'Si tu tombes sur quelque chose qui enfreint ces règles, aide plutôt que de te disputer.',
  'guidelines.report.points':
    'Signale publications, commentaires et critiques via l’option de signalement sur le contenu concerné.\nLe blocage fonctionne dans les deux sens : vous ne voyez plus vos contenus respectifs.\nNe lance pas de mises au pilori publiques contre d’autres membres.',
  'guidelines.consequences.title': 'Que se passe-t-il en cas d’infraction',
  'guidelines.consequences.text':
    'Les contenus qui enfreignent ces règles ou celles d’une communauté peuvent être masqués ou retirés, et les discussions verrouillées. Les contenus retirés ne sont ensuite plus visibles par personne.',
  'guidelines.closing':
    'Ces règles évoluent avec la communauté. Les suggestions sont les bienvenues ici :',
  'guidelines.toCommunity': 'Vers les communautés',
  'guidelines.forumHint': 'Les règles de la communauté s’appliquent aussi partout.',
};

const es: Messages = {
  'meta.guidelines': 'Normas de la comunidad',
  'footer.guidelines': 'Normas de la comunidad',
  'guidelines.title': 'Normas de la comunidad',
  'guidelines.lead':
    'TaleShelf vive de personas a las que les encantan las películas y las series. Estas normas se aplican en todo lo que compartes en TaleShelf: perfiles, reseñas, comentarios, listas y comunidades.',
  'guidelines.updated': 'Actualizado: noviembre de 2026',
  'guidelines.short': 'En resumen',
  'guidelines.shortText':
    'Sé respetuoso, marca los spoilers, registra con honestidad lo que has visto y no compartas nada que ponga en peligro a otros o vulnere derechos.',
  'guidelines.toc': 'Contenido',
  'guidelines.respect.title': 'Mantener el respeto',
  'guidelines.respect.text':
    'Los gustos distintos forman parte de la diversión. Critica películas y series con toda la dureza que quieras, pero nunca a las personas a las que les gustan o no.',
  'guidelines.respect.points':
    'Nada de insultos, amenazas, acoso ni ataques personales.\nNada de discursos de odio por origen, religión, género, orientación sexual, discapacidad o edad.\nNo persigas a nadie por perfiles, reseñas y comunidades.\nDebate argumentos, no personas.',
  'guidelines.spoilers.title': 'Marcar los spoilers',
  'guidelines.spoilers.text':
    'Nadie debería encontrarse un giro destripado solo por navegar por TaleShelf.',
  'guidelines.spoilers.points':
    'Usa la marca de spoiler en reseñas, publicaciones y comentarios en cuanto reveles la trama más allá del inicio.\nNada de spoilers en títulos de publicaciones, nombres de listas, nombres de usuario o biografías.\nTen especial cuidado con los episodios nuevos y los estrenos de cine recientes.',
  'guidelines.honest.title': 'Registrar y valorar con honestidad',
  'guidelines.honest.text':
    'Las clasificaciones, tendencias y la nota de TaleShelf surgen de vuestras entradas. Solo son tan buenas como los datos que las sostienen.',
  'guidelines.honest.points':
    'Registra visionados y valoraciones solo de títulos que hayas visto de verdad.\nNada de cuentas secundarias ni acciones coordinadas para influir en valoraciones, clasificaciones o tendencias.\nLas reseñas reflejan tu propia opinión. No copies textos ajenos y señala las citas.',
  'guidelines.piracy.title': 'Nada de piratería',
  'guidelines.piracy.text':
    'Las páginas de cada título muestran dónde ver legalmente películas y series. Que siga así.',
  'guidelines.piracy.points':
    'Nada de enlaces a streams, descargas o torrents ilegales, ni instrucciones para ello.\nNada de peticiones ni ofertas de intercambio de esas fuentes.\nComparte tráileres, clips e imágenes de fuentes oficiales.',
  'guidelines.spam.title': 'Sin spam ni publicidad',
  'guidelines.spam.text': 'Las publicaciones deben aportar algo a la conversación.',
  'guidelines.spam.points':
    'Nada de publicidad, enlaces de afiliados o de referidos, ni cadenas.\nNo publiques el mismo contenido varias veces en distintas comunidades.\nTus propios proyectos solo donde una comunidad lo permita expresamente.\nNada de comentarios sin sentido solo para subir contadores o logros.',
  'guidelines.content.title': 'Contenido apropiado',
  'guidelines.content.text':
    'TaleShelf lo usan personas muy distintas. Lo que compartes públicamente debería estar bien para todo el mundo.',
  'guidelines.content.points':
    'Nada de imágenes o GIF pornográficos, extremadamente violentos o perturbadores, tampoco como foto de perfil o banner.\nNo publiques datos privados de otras personas, como direcciones, teléfonos o fotos sin consentimiento.\nNada que infrinja la ley o incite a cometer delitos.',
  'guidelines.profiles.title': 'Perfiles e identidad',
  'guidelines.profiles.text':
    'Tu perfil es tu carta de presentación. Personalízalo libremente, siempre que no engañe ni hiera a nadie.',
  'guidelines.profiles.points':
    'No te hagas pasar por otra persona, una figura pública o el equipo de TaleShelf.\nLos nombres de usuario, nombres visibles y biografías siguen las mismas normas que el resto del contenido.\nRespeta la privacidad de los demás: no compartas contenido que alguien solo muestra a sus amigos.',
  'guidelines.communities.title': 'Comunidades y moderación',
  'guidelines.communities.text':
    'Cada comunidad puede fijar sus propias normas. Se aplican además de estas, nunca en su lugar.',
  'guidelines.communities.points':
    'Lee las normas de una comunidad antes de publicar en ella.\nLa moderación puede fijar publicaciones, cerrar debates y retirar contenido.\nLas comunidades oficiales las modera el equipo de TaleShelf.\nRespeta las decisiones de moderación y plantea tus dudas con calma.',
  'guidelines.report.title': 'Denunciar y bloquear',
  'guidelines.report.text':
    'Si encuentras algo que incumple estas normas, ayuda en lugar de discutir.',
  'guidelines.report.points':
    'Denuncia publicaciones, comentarios y reseñas con la opción de denuncia del propio contenido.\nEl bloqueo funciona en ambos sentidos: dejáis de ver el contenido del otro.\nNo inicies escraches públicos contra otros miembros.',
  'guidelines.consequences.title': 'Qué pasa si se incumplen',
  'guidelines.consequences.text':
    'El contenido que incumple estas normas o las de una comunidad puede ocultarse o retirarse, y los debates pueden cerrarse. El contenido retirado deja de ser visible para todo el mundo.',
  'guidelines.closing':
    'Estas normas evolucionan con la comunidad. Las sugerencias son bienvenidas en:',
  'guidelines.toCommunity': 'Ir a las comunidades',
  'guidelines.forumHint': 'Además, las normas de la comunidad se aplican en todas partes.',
};

const it: Messages = {
  'meta.guidelines': 'Linee guida della community',
  'footer.guidelines': 'Linee guida della community',
  'guidelines.title': 'Linee guida della community',
  'guidelines.lead':
    'TaleShelf vive grazie a persone che amano film e serie. Queste linee guida valgono ovunque condividi qualcosa su TaleShelf: profili, recensioni, commenti, liste e community.',
  'guidelines.updated': 'Aggiornate a novembre 2026',
  'guidelines.short': 'In breve',
  'guidelines.shortText':
    'Sii rispettoso, segnala gli spoiler, registra onestamente ciò che hai visto e non condividere nulla che metta in pericolo altri o violi diritti.',
  'guidelines.toc': 'Indice',
  'guidelines.respect.title': 'Restare rispettosi',
  'guidelines.respect.text':
    'Gusti diversi fanno parte del divertimento. Critica film e serie duramente quanto vuoi, ma mai le persone a cui piacciono o non piacciono.',
  'guidelines.respect.points':
    'Niente insulti, minacce, molestie o attacchi personali.\nNiente incitamento all’odio per origine, religione, genere, orientamento sessuale, disabilità o età.\nNon perseguitare nessuno tra profili, recensioni e community.\nDiscuti di argomenti, non di persone.',
  'guidelines.spoilers.title': 'Segnalare gli spoiler',
  'guidelines.spoilers.text':
    'Nessuno dovrebbe vedersi rovinare un colpo di scena solo scorrendo TaleShelf.',
  'guidelines.spoilers.points':
    'Usa il contrassegno spoiler in recensioni, post e commenti appena riveli la trama oltre l’inizio.\nNiente spoiler nei titoli dei post, nei nomi delle liste, nei nomi utente o nelle bio.\nFai particolare attenzione con i nuovi episodi e le uscite al cinema recenti.',
  'guidelines.honest.title': 'Registrare e votare con onestà',
  'guidelines.honest.text':
    'Classifiche, tendenze e il voto TaleShelf nascono dalle vostre voci. Valgono quanto i dati che le compongono.',
  'guidelines.honest.points':
    'Registra visioni e voti solo per titoli che hai davvero visto.\nNiente account secondari né azioni coordinate per influenzare voti, classifiche o tendenze.\nLe recensioni riflettono la tua opinione. Non copiare testi altrui e segnala le citazioni.',
  'guidelines.piracy.title': 'Niente pirateria',
  'guidelines.piracy.text':
    'Le pagine dei titoli mostrano dove guardare legalmente film e serie. Che resti così.',
  'guidelines.piracy.points':
    'Niente link a stream, download o torrent illegali, né istruzioni per accedervi.\nNiente richieste o offerte di scambio per tali fonti.\nCondividi trailer, clip e immagini da fonti ufficiali.',
  'guidelines.spam.title': 'Niente spam né pubblicità',
  'guidelines.spam.text': 'I post dovrebbero aggiungere qualcosa alla conversazione.',
  'guidelines.spam.points':
    'Niente pubblicità, link di affiliazione o referral, né catene di Sant’Antonio.\nNon pubblicare lo stesso contenuto più volte in community diverse.\nProgetti propri solo dove una community lo consente espressamente.\nNiente commenti senza senso solo per aumentare contatori o traguardi.',
  'guidelines.content.title': 'Contenuti appropriati',
  'guidelines.content.text':
    'TaleShelf è usato da persone molto diverse. Ciò che condividi pubblicamente dovrebbe andare bene per tutti.',
  'guidelines.content.points':
    'Niente immagini o GIF pornografiche, estremamente violente o disturbanti, nemmeno come immagine del profilo o banner.\nNon pubblicare dati privati altrui, come indirizzi, numeri di telefono o foto senza consenso.\nNulla che violi la legge o inciti a commettere reati.',
  'guidelines.profiles.title': 'Profili e identità',
  'guidelines.profiles.text':
    'Il tuo profilo è il tuo biglietto da visita. Personalizzalo liberamente, purché non inganni né ferisca nessuno.',
  'guidelines.profiles.points':
    'Non spacciarti per un’altra persona, un personaggio pubblico o il team di TaleShelf.\nNomi utente, nomi visualizzati e bio seguono le stesse regole di tutti gli altri contenuti.\nRispetta la privacy altrui: non ricondividere contenuti che qualcuno mostra solo agli amici.',
  'guidelines.communities.title': 'Community e moderazione',
  'guidelines.communities.text':
    'Ogni community può stabilire regole proprie. Valgono in aggiunta a queste linee guida, mai al loro posto.',
  'guidelines.communities.points':
    'Leggi le regole di una community prima di pubblicarvi.\nLa moderazione può fissare post, chiudere discussioni e rimuovere contenuti.\nLe community ufficiali sono moderate dal team di TaleShelf.\nRispetta le decisioni della moderazione e poni le tue domande con calma.',
  'guidelines.report.title': 'Segnalare e bloccare',
  'guidelines.report.text':
    'Se incontri qualcosa che viola queste linee guida, aiuta invece di litigare.',
  'guidelines.report.points':
    'Segnala post, commenti e recensioni con l’opzione di segnalazione sul contenuto stesso.\nIl blocco funziona in entrambe le direzioni: non vedete più i contenuti l’uno dell’altro.\nNon avviare gogne pubbliche contro altri membri.',
  'guidelines.consequences.title': 'Cosa succede in caso di violazioni',
  'guidelines.consequences.text':
    'I contenuti che violano queste linee guida o le regole di una community possono essere nascosti o rimossi, e le discussioni chiuse. I contenuti rimossi non sono più visibili a nessuno.',
  'guidelines.closing':
    'Queste linee guida evolvono con la community. I suggerimenti sono benvenuti in:',
  'guidelines.toCommunity': 'Vai alle community',
  'guidelines.forumHint': 'Ovunque valgono inoltre le linee guida della community.',
};

export const guidelineMessages = { de, en, fr, es, it };
