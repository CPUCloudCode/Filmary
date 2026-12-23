<#import "template.ftl" as layout>
<@layout.actionMail
  title=msg("mailVerifyTitle")
  text=msg("mailVerifyText")
  button=msg("mailVerifyButton")
  note=msg("mailVerifyIgnore")
  link=link
  linkExpiration=linkExpiration
/>
