<#import "template.ftl" as layout>
<@layout.actionMail
  title=msg("mailNewAddressTitle")
  text=msg("mailNewAddressText", newEmail)
  button=msg("mailNewAddressButton")
  note=msg("mailNewAddressIgnore")
  link=link
  linkExpiration=linkExpiration
/>
