<#--
  Filmary layout for every Keycloak login page (login, registration, password, e-mail
  verification, OTP, errors …). Keycloak's base templates render their forms into this
  shell, so authentication logic and security scripts stay untouched.
  Wide screens: cinematic brand panel left, form right. Phones: compact header + sheet.
-->
<#macro mark size=28>
<svg class="rl-mark" width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
  <defs><linearGradient id="rl-gloss-${size}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
  <rect width="28" height="28" rx="8.5" fill="currentColor"/>
  <rect width="28" height="28" rx="8.5" fill="url(#rl-gloss-${size})"/>
  <path fill-rule="evenodd" fill="#fff" d="M4.2 12.6a8.4 8.4 0 1 0 16.8 0a8.4 8.4 0 1 0 -16.8 0ZM10.65 8.1a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM14.93 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM13.3 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM8 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM6.37 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM11.6 12.6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"/>
  <rect x="12.6" y="18.95" width="10.9" height="2.05" rx="1.02" fill="#fff"/>
</svg>
</#macro>

<#-- The reel alone, as a placeholder inside illustrative posters. -->
<#macro reel size=22>
<svg class="rl-reel" width="${size}" height="${size}" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
  <path fill-rule="evenodd" fill="currentColor" d="M4.2 12.6a8.4 8.4 0 1 0 16.8 0a8.4 8.4 0 1 0 -16.8 0ZM10.65 8.1a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM14.93 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM13.3 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM8 16.24a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM6.37 11.21a1.95 1.95 0 1 0 3.9 0a1.95 1.95 0 1 0 -3.9 0ZM11.6 12.6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0Z"/>
  <rect x="12.6" y="18.95" width="10.9" height="2.05" rx="1.02" fill="currentColor"/>
</svg>
</#macro>

<#macro logo cls="">
  <a class="rl-logo ${cls}" href="${(client.baseUrl)!properties.appUrl}" aria-label="Filmary">
    <@mark size=28/><span class="rl-logo-word">filmary<span class="rl-logo-dot" aria-hidden="true"></span></span>
  </a>
</#macro>

<#-- An illustrative glimpse of the product: continue watching, a rating, the week. -->
<#macro scene>
<div class="rl-scene" aria-hidden="true">
  <div class="rl-wall">
    <#list 1..18 as i><span class="rl-tile rl-tile-${i % 6}"></span></#list>
  </div>
  <div class="rl-card-continue">
    <span class="rl-poster"><@reel size=22/></span>
    <span class="rl-continue-body">
      <span class="rl-kicker">${msg("rlSceneContinue")}</span>
      <strong>Nordlicht</strong>
      <span class="rl-muted">S2 · E5 · ${msg("rlSceneEpisode")}</span>
      <span class="rl-progress"><span style="width:62%"></span></span>
    </span>
    <span class="rl-plus">+1</span>
  </div>
  <div class="rl-card-rating">
    <span class="rl-star">★</span>
    <span><span class="rl-kicker">${msg("rlSceneRating")}</span><strong>86</strong></span>
  </div>
  <div class="rl-card-week">
    <span class="rl-kicker">${msg("rlSceneWeek")}</span>
    <span class="rl-heat">
      <#list [1,0,2,3,0,4,2,1,3,4,2,0,1,3] as level><i class="h${level}"></i></#list>
    </span>
    <span class="rl-muted">${msg("rlSceneWeekText")}</span>
  </div>
</div>
</#macro>

<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}" lang="${lang}"<#if realm.internationalizationEnabled> dir="${(locale.rtl)?then('rtl','ltr')}"</#if>>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="dark light">
  <meta name="theme-color" content="#0e0f12">
  <title>${title!} · Filmary</title>
  <link rel="icon" type="image/svg+xml" href="${url.resourcesPath}/img/favicon.svg">
  <link rel="preload" href="${url.resourcesPath}/fonts/figtree-latin.woff2" as="font" type="font/woff2" crossorigin>
  <#if properties.styles?has_content>
    <#list properties.styles?split(' ') as style>
      <link href="${url.resourcesPath}/${style}" rel="stylesheet">
    </#list>
  </#if>
  <#if scripts??>
    <#list scripts as script>
      <script src="${script}" type="text/javascript"></script>
    </#list>
  </#if>
  <script type="importmap">
    { "imports": { "rfc4648": "${url.resourcesCommonPath}/vendor/rfc4648/rfc4648.js" } }
  </script>
  <script type="module">
    <#outputformat "JavaScript">
    import { startSessionPolling } from ${(url.resourcesPath + "/js/authChecker.js")?c};
    startSessionPolling(${url.ssoLoginInOtherTabsUrl?c});
    </#outputformat>
  </script>
  <script type="module">
    document.addEventListener("click", (event) => {
      const link = event.target.closest("a[data-once-link]");
      if (!link) return;
      if (link.getAttribute("aria-disabled") === "true") { event.preventDefault(); return; }
      const { disabledClass } = link.dataset;
      if (disabledClass) link.classList.add(...disabledClass.trim().split(/\s+/));
      link.setAttribute("role", "link");
      link.setAttribute("aria-disabled", "true");
    });
  </script>
  <#if authenticationSession??>
    <script type="module">
      <#outputformat "JavaScript">
      import { checkAuthSession } from ${(url.resourcesPath + "/js/authChecker.js")?c};
      checkAuthSession(${authenticationSession.authSessionIdHash?c});
      </#outputformat>
    </script>
  </#if>
</head>
<body class="${properties.kcBodyClass!} ${bodyClass}" data-page-id="login-${pageId}">
<a class="rl-skip" href="#rl-main">${msg("rlSkip")}</a>
<div class="rl-shell">

  <aside class="rl-brand">
    <@logo cls="rl-brand-logo"/>
    <div class="rl-stage"><@scene/></div>
    <div class="rl-brand-copy">
      <p class="rl-tagline">Your Stories. Your Universe.</p>
      <p class="rl-headline">${msg("rlHeadline")}</p>
      <p class="rl-lead">${msg("rlLead")}</p>
      <ul class="rl-badges">
        <li>${msg("rlBadge1")}</li>
        <li>${msg("rlBadge2")}</li>
        <li>${msg("rlBadge3")}</li>
        <li>${msg("rlBadge4")}</li>
      </ul>
    </div>
  </aside>

  <div class="rl-pane">
    <header class="rl-topbar">
      <@logo cls="rl-top-logo"/>
      <#if realm.internationalizationEnabled && locale.supported?size gt 1>
        <details class="rl-lang">
          <summary aria-label="${msg("languages")}">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
            <span>${locale.current}</span>
          </summary>
          <ul>
            <#list locale.supported as l>
              <li><a href="${l.url}" lang="${l.languageTag}"<#if l.languageTag == locale.currentLanguageTag> aria-current="true"</#if>>${l.label}</a></li>
            </#list>
          </ul>
        </details>
      </#if>
    </header>

    <main class="rl-center" id="rl-main">
      <div class="rl-card">
        <#assign subtitleKey = "rlSub-" + pageId>
        <#assign subtitle = msg(subtitleKey)>
        <#if !(auth?has_content && auth.showUsername() && !auth.showResetCredentials())>
          <h1 class="rl-title" id="kc-page-title"><#nested "header"></h1>
          <#if subtitle != subtitleKey><p class="rl-subtitle">${subtitle}</p></#if>
        <#else>
          <h1 class="rl-title" id="kc-page-title"><#nested "header"></h1>
          <#nested "show-username">
          <div id="kc-username" class="rl-user">
            <span class="rl-user-avatar" aria-hidden="true">${(auth.attemptedUsername!'?')?substring(0,1)?upper_case}</span>
            <label id="kc-attempted-username">${auth.attemptedUsername}</label>
            <a id="reset-login" href="${url.loginRestartFlowUrl}">${msg("rlChangeUser")}</a>
          </div>
        </#if>

        <#if displayRequiredFields>
          <p class="rl-required"><span class="required">*</span> ${msg("requiredFields")}</p>
        </#if>

        <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
          <div class="rl-alert rl-alert-${message.type}" role="<#if message.type = 'error'>alert<#else>status</#if>">
            <span class="rl-alert-icon" aria-hidden="true"></span>
            <span class="rl-alert-text">${kcSanitize(message.summary)?no_esc}</span>
          </div>
        </#if>

        <#nested "form">

        <#if auth?has_content && auth.showTryAnotherWayLink()>
          <form id="kc-select-try-another-way-form" action="${url.loginAction}" method="post">
            <input type="hidden" name="tryAnotherWay" value="on"/>
            <button type="submit" class="rl-link-button" id="try-another-way">${msg("doTryAnotherWay")}</button>
          </form>
        </#if>

        <#if switchOrganizationEnabled?? && switchOrganizationEnabled>
          <form id="kc-switch-organization-form" action="${url.loginAction}" method="post">
            <input type="hidden" name="switchOrganization" value="true"/>
            <button type="submit" class="rl-link-button" id="switch-organization">${msg("doSwitchOrganization")}</button>
          </form>
        </#if>

        <#nested "socialProviders">

        <#if displayInfo>
          <div id="kc-info" class="rl-info">
            <div id="kc-info-wrapper" class="rl-info-inner">
              <#nested "info">
            </div>
          </div>
        </#if>
      </div>
    </main>

    <footer class="rl-foot">
      <span class="rl-secure">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
        ${msg("rlSecure")}
      </span>
      <span aria-hidden="true">·</span>
      <a href="${properties.appUrl}/about">${msg("rlPrivacy")}</a>
      <span aria-hidden="true">·</span>
      <a href="${(client.baseUrl)!properties.appUrl}">${msg("rlBackToApp")}</a>
      <span class="rl-copy">© ${.now?string('yyyy')} Filmary</span>
    </footer>
  </div>
</div>
</body>
</html>
</#macro>
