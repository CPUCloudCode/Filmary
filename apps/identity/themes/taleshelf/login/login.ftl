<#import "template.ftl" as layout>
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
            <input tabindex="5" id="rememberMe" name="rememberMe" type="checkbox" <#if login.rememberMe??>checked</#if>>
            <span>${msg("rememberMe")}</span>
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
    <#if realm.password && social?? && social.providers?has_content>
      <div id="kc-social-providers" class="rl-social">
        <div class="rl-divider"><span>${msg("identity-provider-login-label")}</span></div>
        <ul class="rl-social-list">
          <#list social.providers as p>
            <li>
              <a data-once-link data-disabled-class="is-disabled" id="social-${p.alias}" class="rl-btn rl-btn-secondary rl-btn-block" href="${p.loginUrl}">
                <#if p.alias == "google">
                  <svg class="rl-social-icon" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
                  <span class="rl-social-name">${msg("rlContinueGoogle")}</span>
                <#else>
                  <span class="rl-social-name">${p.displayName!}</span>
                </#if>
              </a>
            </li>
          </#list>
        </ul>
      </div>
    </#if>
  </#if>
</@layout.registrationLayout>
