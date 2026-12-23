<#ftl output_format="plainText">
<#assign actions><#if requiredActions??><#list requiredActions as item>${msg("requiredAction." + item)}<#sep>, </#sep></#list></#if></#assign>
${msg("mailActionsText", actions)}

${msg("mailActionsButton")}: ${link}

${msg("mailExpires", linkExpirationFormatter(linkExpiration))}
${msg("mailActionsIgnore")}

—
Taleshelf
