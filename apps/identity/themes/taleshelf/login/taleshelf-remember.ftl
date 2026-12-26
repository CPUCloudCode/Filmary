<#--
  "Stay signed in?" after a sign-in through Google, Hardcover or Trakt, which never pass the form
  with the checkbox. Shown by the authenticator taleshelf-remember-login (apps/identity/providers).
-->
<#import "template.ftl" as layout>
<@layout.registrationLayout; section>
  <#if section = "header">
    ${msg("rlRememberTitle")}
  <#elseif section = "form">
    <form id="rl-remember-form" class="rl-form" action="${url.loginAction}" method="post">
      <p class="rl-remember-text">${msg("rlRememberText")}</p>
      <div class="rl-buttons">
        <button type="submit" id="rl-remember-yes" name="remember" value="yes" autofocus
                class="rl-btn rl-btn-primary rl-btn-block rl-btn-lg">${msg("rlRememberYes")}</button>
        <button type="submit" id="rl-remember-no" name="remember" value="no"
                class="rl-btn rl-btn-secondary rl-btn-block rl-btn-lg">${msg("rlRememberNo")}</button>
      </div>
      <p class="rl-help">${msg("rlRememberNoHint")}</p>
    </form>
  </#if>
</@layout.registrationLayout>
