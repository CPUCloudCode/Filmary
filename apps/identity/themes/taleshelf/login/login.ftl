<#import "template.ftl" as layout>
<#import "social-login.ftl" as socialLogin>
<#import "passkeys.ftl" as passkeys>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('username','password') displayInfo=realm.password && realm.registrationAllowed && !registrationDisabled??; section>
  <#if section = "header">
    ${msg("rlLoginTitle")}
  <#elseif section = "form">
    <#if realm.password>
      <form id="kc-form-login" class="rl-form" onsubmit="login.disabled = true; return true;" action="${url.loginAction}" method="post">
        <#if !usernameHidden??>
          <div class="rl-group">
            <label for="username" class="rl-label"><#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if></label>
            <input tabindex="2" id="username" class="rl-input" name="username" value="${(login.username!'')}" type="text"
                   autofocus autocomplete="${(enableWebAuthnConditionalUI?has_content)?then('username webauthn', 'username')}"
                   aria-invalid="<#if messagesPerField.existsError('username','password')>true</#if>" dir="ltr"/>
            <#if messagesPerField.existsError('username','password')>
              <span id="input-error" class="rl-field-error" aria-live="polite">${kcSanitize(messagesPerField.getFirstError('username','password'))?no_esc}</span>
            </#if>
          </div>
        </#if>

        <div class="rl-group">
          <div class="rl-label-row">
            <label for="password" class="rl-label">${msg("password")}</label>
            <#if realm.resetPasswordAllowed>
              <a class="rl-forgot" tabindex="6" href="${url.loginResetCredentialsUrl}">${msg("doForgotPassword")}</a>
            </#if>
          </div>
          <div class="rl-input-wrap" dir="ltr">
            <input tabindex="3" id="password" class="rl-input" name="password" type="password" autocomplete="current-password"
                   aria-invalid="<#if messagesPerField.existsError('username','password')>true</#if>"/>
            <button class="rl-pw-toggle" type="button" aria-label="${msg('showPassword')}" aria-controls="password" data-password-toggle tabindex="4"
                    data-icon-show="rl-icon rl-icon-eye" data-icon-hide="rl-icon rl-icon-eye-off"
                    data-label-show="${msg('showPassword')}" data-label-hide="${msg('hidePassword')}">
              <i class="rl-icon rl-icon-eye" aria-hidden="true"></i>
            </button>
          </div>
          <#if usernameHidden?? && messagesPerField.existsError('username','password')>
            <span id="input-error" class="rl-field-error" aria-live="polite">${kcSanitize(messagesPerField.getFirstError('username','password'))?no_esc}</span>
          </#if>
        </div>

        <#if realm.rememberMe && !usernameHidden??>
          <label class="rl-checkbox">
            <input tabindex="5" id="rememberMe" name="rememberMe" type="checkbox" aria-describedby="rememberMe-help" <#if login.rememberMe??>checked</#if>>
            <span class="rl-checkbox-text">
              <span>${msg("rememberMe")}</span>
              <span id="rememberMe-help" class="rl-help">${msg("rlRememberHint")}</span>
            </span>
          </label>
        </#if>

        <input type="hidden" id="id-hidden-input" name="credentialId" <#if auth.selectedCredential?has_content>value="${auth.selectedCredential}"</#if>/>
        <button tabindex="7" class="rl-btn rl-btn-primary rl-btn-block rl-btn-lg" name="login" id="kc-login" type="submit">
          ${msg("doLogIn")}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        </button>
      </form>
    </#if>
    <@passkeys.conditionalUIData />
    <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
  <#elseif section = "info">
    <#if realm.password && realm.registrationAllowed && !registrationDisabled??>
      <p id="kc-registration">${msg("noAccount")} <a tabindex="8" href="${url.registrationUrl}">${msg("doRegister")}</a></p>
    </#if>
  <#elseif section = "socialProviders">
    <@socialLogin.buttons/>
  </#if>
</@layout.registrationLayout>
