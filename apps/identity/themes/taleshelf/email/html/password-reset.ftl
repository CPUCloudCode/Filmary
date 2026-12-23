<#import "template.ftl" as layout>
<@layout.actionMail
  title=msg("mailResetTitle")
  text=msg("mailResetText")
  button=msg("mailResetButton")
  note=msg("mailResetIgnore")
  link=link
  linkExpiration=linkExpiration
/>
