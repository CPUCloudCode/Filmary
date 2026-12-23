<#import "template.ftl" as layout>
<#outputformat "plainText">
<#assign actions><#if requiredActions??><#list requiredActions as item>${msg("requiredAction." + item)}<#sep>, </#sep></#list></#if></#assign>
</#outputformat>
<@layout.actionMail
  title=msg("mailActionsTitle")
  text=msg("mailActionsText", actions)
  button=msg("mailActionsButton")
  note=msg("mailActionsIgnore")
  link=link
  linkExpiration=linkExpiration
/>
