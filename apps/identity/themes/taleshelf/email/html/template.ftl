<#--
  Frame of every mail from the login server. It mirrors packages/utils/src/mail.ts, which explains
  the markup; tests/unit/mail-layout.test.ts keeps the two in step. Mails without a template of
  their own here (Keycloak's rarer ones) still get this frame through emailLayout.
-->
<#macro emailLayout title="" preview="">
<!doctype html>
<html lang="${locale.language}" dir="${(ltr)?then('ltr','rtl')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${title?has_content?then(title, "Taleshelf")}</title>
<style>:root{color-scheme:light dark;supported-color-schemes:light dark}
a{text-decoration:none}
@media (max-width:480px){.m-page{padding:0!important}.m-card{border-radius:0!important}.m-body{padding:26px 22px 30px!important}.m-foot{padding:20px 22px 28px!important}}
@media (prefers-color-scheme:dark){.m-bg{background:#17181d!important}.m-card{background:#23242b!important}.m-title{color:#ecedf2!important}.m-text{color:#c3c5d0!important}.m-quiet{color:#9a9dab!important}.m-link{color:#b3a9ff!important}.m-code{background:#32343f!important;color:#ecedf2!important}}</style>
</head>
<body class="m-bg" style="margin:0;padding:0;background:#f4f4f7;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${preview}</div>
<table role="presentation" class="m-bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<tr><td class="m-page" align="center" style="padding:32px 16px">
<table role="presentation" class="m-card" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td bgcolor="#0e0f12" style="background:#0e0f12;line-height:0"><a href="${properties.appUrl}" style="color:#ecedf2;text-decoration:none"><img src="${properties.appUrl}/icons/mail-banner.png" width="560" alt="Taleshelf" style="display:block;width:100%;height:auto;border:0;background:#0e0f12;color:#ecedf2;font-size:24px;line-height:72px;font-weight:800;text-indent:32px"></a></td></tr>
<tr><td class="m-body" style="padding:32px 32px 36px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<#if title?has_content>
<tr><td class="m-title" style="font-size:22px;line-height:1.3;font-weight:700;letter-spacing:-0.01em;color:#15161b">${title}</td></tr>
</#if>
<tr><td class="m-text" style="padding-top:12px;font-size:16px;line-height:1.55;color:#3d3f4a"><#nested></td></tr>
</table></td></tr></table>
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px">
<tr><td class="m-foot m-quiet" align="center" style="padding:20px 32px 0;font-size:13px;line-height:1.55;color:#6b6e7b"><a class="m-quiet" href="${properties.appUrl}" style="color:#6b6e7b;font-weight:700">Taleshelf</a></td></tr>
</table>
</td></tr></table>
</body>
</html>
</#macro>

<#-- A mail that asks for one click: headline, text, button, how long the link works, and what to
     do when it was not you. All values are escaped by FreeMarker. -->
<#macro actionMail title text button note link linkExpiration>
<@emailLayout title=title preview=text>
${text}
<div style="padding-top:24px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#5a46e0" style="background:#5a46e0;border-radius:10px;mso-padding-alt:13px 22px"><a href="${link}" style="display:inline-block;padding:13px 22px;font-size:16px;line-height:1.25;font-weight:700;color:#ffffff;text-decoration:none">${button}</a></td></tr></table></div>
<div class="m-quiet" style="padding-top:22px;font-size:14px;line-height:1.5;color:#6b6e7b">${msg("mailExpires", linkExpirationFormatter(linkExpiration))}</div>
<div class="m-quiet" style="padding-top:6px;font-size:14px;line-height:1.5;color:#6b6e7b">${note}</div>
</@emailLayout>
</#macro>
