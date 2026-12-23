<#import "template.ftl" as layout>
<@layout.actionMail
  title=msg("mailLinkTitle", identityProviderDisplayName)
  text=msg("mailLinkText", identityProviderDisplayName, identityProviderContext.username)
  button=msg("mailLinkButton")
  note=msg("mailLinkIgnore")
  link=link
  linkExpiration=linkExpiration
/>
