<#ftl output_format="plainText">
${msg("mailLinkText", identityProviderDisplayName, identityProviderContext.username)}

${msg("mailLinkButton")}: ${link}

${msg("mailExpires", linkExpirationFormatter(linkExpiration))}
${msg("mailLinkIgnore")}

—
Taleshelf
