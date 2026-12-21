import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@taleshelf/ui';
import {
  developerClientLimit,
  developerRedirectLimit,
  developerTesterLimit,
  developerTokenLifetimes,
  developerTokenLimit,
} from '@taleshelf/contracts';
import { DeveloperCode } from '../../components/developer/developer-code';
import { PageHeader } from '../../components/shared/feedback/states';
import { createTranslator } from '../../i18n/core';
import { getLocale, pageTitle } from '../../i18n/server';
import '../styles/developer.css';

export const generateMetadata = () => pageTitle('developer.docs');

const sections = [
  ['overview', 'Overview'],
  ['quickstart', 'Quickstart'],
  ['apps', 'Apps and environments'],
  ['authorize', 'Authorization request'],
  ['tokens', 'Tokens'],
  ['personal', 'Personal access tokens'],
  ['endpoints', 'Endpoints'],
  ['pagination', 'Pagination'],
  ['errors', 'Errors'],
  ['limits', 'Limits'],
  ['security', 'Security checklist'],
  ['data', 'Data scope'],
] as const;

function Section({
  id,
  title,
  children,
}: {
  id: (typeof sections)[number][0];
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="developer-doc-section" aria-labelledby={id + '-title'}>
      <h2 id={id + '-title'}>
        <a href={'#' + id}>{title}</a>
      </h2>
      {children}
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="developer-table" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const pkce = `// Run in the browser or Node 20+.
const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');

const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
const challenge = base64url(
  await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
);
const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
// Keep verifier and state with this sign-in attempt, e.g. in sessionStorage.`;

export default async function Page() {
  const { t } = createTranslator(await getLocale());
  const origin = process.env.APP_ORIGIN ?? 'http://localhost:4180';
  const authorize = `${origin}/api/oauth/authorize
  ?response_type=code
  &client_id=CLIENT_ID
  &redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fcallback
  &scope=library%3Aread%20history%3Aread
  &state=STATE
  &code_challenge=CHALLENGE
  &code_challenge_method=S256`;
  const exchange = `curl -X POST ${origin}/api/oauth/token \\
  -d grant_type=authorization_code \\
  -d client_id=CLIENT_ID \\
  -d code=CODE \\
  --data-urlencode redirect_uri=http://localhost:3000/callback \\
  -d code_verifier=VERIFIER`;
  const exchangeJs = `const response = await fetch('${origin}/api/oauth/token', {
  method: 'POST',
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    code,                      // from the callback query
    redirect_uri: REDIRECT_URI, // exactly as registered
    code_verifier: verifier,
  }),
});
const tokens = await response.json();`;
  const tokenResponse = `{
  "access_token": "q2r…",
  "token_type": "Bearer",
  "expires_in": 600,
  "refresh_token": "Zx9…",
  "scope": "library:read history:read"
}`;
  const refresh = `curl -X POST ${origin}/api/oauth/token \\
  -u "\${CLIENT_ID}" \\
  -d grant_type=refresh_token \\
  -d refresh_token=REFRESH_TOKEN`;
  const revoke = `curl -X POST ${origin}/api/oauth/revoke \\
  -d client_id=CLIENT_ID \\
  -d token=REFRESH_TOKEN`;
  const history = `curl ${origin}/api/v1/me/history?limit=50 \\
  -H "Authorization: Bearer \${ACCESS_TOKEN}"`;
  const libraryResponse = `{
  "items": [
    {
      "id": "6f1c0c1e-3b0e-4a51-9a59-2d0f5f3f8b21",
      "mediaId": "0b8f6c1d-7d0e-4c2b-8f0a-91d1c1b5a6e4",
      "status": "WATCHING",
      "rating": 85,
      "favorite": true,
      "updatedAt": "2026-12-01T18:30:00.000Z"
    }
  ],
  "next_cursor": "2026-12-01T18:30:00.000Z_6f1c0c1e-3b0e-4a51-9a59-2d0f5f3f8b21"
}`;
  const historyResponse = `{
  "items": [
    {
      "id": "a3d1e7f2-5c4b-4e8a-b1f0-7c2d9e6a4b13",
      "mediaId": "0b8f6c1d-7d0e-4c2b-8f0a-91d1c1b5a6e4",
      "episodeId": "e41b2c7d-9a8f-4d3e-b6c5-1f0e2d3c4b5a",
      "watchedAt": "2026-11-28T12:00:00.000Z",
      "datePrecision": "DAY",
      "backfill": false
    }
  ],
  "next_cursor": null
}`;
  const pages = `let cursor = null;
do {
  const url = new URL('${origin}/api/v1/me/library');
  url.searchParams.set('limit', '100');
  if (cursor) url.searchParams.set('cursor', cursor);
  const page = await fetch(url, { headers: { Authorization: 'Bearer ' + accessToken } })
    .then((response) => response.json());
  handle(page.items);
  cursor = page.next_cursor;
} while (cursor);`;

  return (
    <div className="container page developer-docs-page">
      <PageHeader
        title={t('developer.docs')}
        description={t('developer.intro')}
        actions={
          <Button asChild variant="secondary">
            <Link href="/settings?section=developer">{t('developer.apps')}</Link>
          </Button>
        }
      />
      <div className="developer-docs-layout">
        <nav className="developer-toc" aria-label="Contents" lang="en">
          <p>On this page</p>
          <ol>
            {sections.map(([id, title]) => (
              <li key={id}>
                <a href={'#' + id}>{title}</a>
              </li>
            ))}
          </ol>
          <p>Reference</p>
          <ul>
            <li>
              <a href="/.well-known/oauth-authorization-server">Server metadata (RFC 8414)</a>
            </li>
            <li>
              <a href="https://www.rfc-editor.org/rfc/rfc9700.html" rel="noreferrer">
                OAuth security BCP (RFC 9700)
              </a>
            </li>
          </ul>
        </nav>

        <article className="developer-docs" lang="en">
          <Section id="overview" title="Overview">
            <p>
              The Taleshelf API lets an app read a member’s own tracking data after the member
              agrees on a Taleshelf consent page. Access is read-only, limited to the scopes the
              member approved and revocable at any time from <em>Settings → Developer</em>.
            </p>
            <div className="developer-facts">
              <div>
                <strong>OAuth 2.0</strong>
                <span>Authorization Code with mandatory PKCE (S256)</span>
              </div>
              <div>
                <strong>Read-only</strong>
                <span>Library and watch history of the consenting account</span>
              </div>
              <div>
                <strong>Taleshelf IDs</strong>
                <span>UUIDs, no catalog metadata in responses</span>
              </div>
            </div>
            <Table
              head={['Scope', 'Grants access to', 'Endpoint']}
              rows={[
                [
                  <code key="s">library:read</code>,
                  'Library entries: status, rating, favourite, last change',
                  <code key="e">GET /api/v1/me/library</code>,
                ],
                [
                  <code key="s">history:read</code>,
                  'Watched movies and episodes with date and precision',
                  <code key="e">GET /api/v1/me/history</code>,
                ],
              ]}
            />
            <p className="developer-callout">
              Both scopes include entries the member has marked as private. The consent page says so
              explicitly.
            </p>
          </Section>

          <Section id="quickstart" title="Quickstart">
            <ol className="developer-doc-steps">
              <li>
                <h3>Register an app</h3>
                <p>
                  Open <Link href="/settings?section=developer">Settings → Developer</Link>, choose{' '}
                  <strong>New app</strong>, add your callback URL and pick the scopes you need.
                  Start with a DEV app: it accepts <code>http://localhost</code> callbacks.
                </p>
              </li>
              <li>
                <h3>Create a PKCE verifier and state</h3>
                <DeveloperCode label="JavaScript · PKCE" code={pkce} />
              </li>
              <li>
                <h3>Send the member to Taleshelf</h3>
                <p>Open the authorization URL in the browser (line breaks added for reading):</p>
                <DeveloperCode
                  label="Authorization URL"
                  code={authorize}
                  copy={authorize.replace(/\n\s*/g, '')}
                />
                <p>
                  The member signs in if needed, reviews the request and allows or denies it.
                  Taleshelf then redirects to your callback with <code>code</code>,{' '}
                  <code>state</code> and <code>iss</code>, or with <code>error</code>.
                </p>
              </li>
              <li>
                <h3>Exchange the code within two minutes</h3>
                <DeveloperCode label="cURL" code={exchange} />
                <DeveloperCode label="JavaScript" code={exchangeJs} />
                <DeveloperCode label="Response · 200" code={tokenResponse} />
              </li>
              <li>
                <h3>Call the API</h3>
                <DeveloperCode label="cURL" code={history} />
              </li>
            </ol>
          </Section>

          <Section id="apps" title="Apps and environments">
            <p>
              Each app has a fixed environment and client type. To change either, register a second
              app; it receives its own client ID.
            </p>
            <Table
              head={['', 'DEV', 'PROD']}
              rows={[
                [
                  'Who can authorise',
                  `Owner and up to ${developerTesterLimit - 1} invited test accounts`,
                  'Any Taleshelf member',
                ],
                ['Callback URLs', 'HTTPS, or HTTP on localhost, 127.0.0.1 and [::1]', 'HTTPS only'],
                ['Test invitations', 'Single-use links, valid for 24 hours', '—'],
              ]}
            />
            <Table
              head={['Client type', 'Use for', 'Authentication at the token endpoint']}
              rows={[
                [
                  'Public',
                  'Single-page, mobile and desktop apps',
                  <>
                    <code>client_id</code> in the form, no secret
                  </>,
                ],
                [
                  'Confidential',
                  'Apps with a backend that can keep a secret',
                  <>
                    HTTP Basic (<code>client_secret_basic</code>) or <code>client_secret</code> in
                    the form (<code>client_secret_post</code>)
                  </>,
                ],
              ]}
            />
            <p>
              The secret of a confidential app is shown once at creation or rotation. Taleshelf only
              stores a hash. Rotating the secret, changing callback URLs or scopes, deleting the app
              or removing a tester revokes the affected grants, so members authorise again.
            </p>
            <p>
              Callback URLs match exactly, character for character, including port, path and query.
              Fragments, wildcards, credentials and the reserved parameters <code>code</code>,{' '}
              <code>state</code>, <code>iss</code> and <code>error</code> are rejected.
            </p>
            <p>
              Custom URI schemes such as <code>myapp://callback</code> are not supported. Native
              apps use a loopback callback with a fixed port during development and an HTTPS app
              link (universal link) in production.
            </p>
          </Section>

          <Section id="authorize" title="Authorization request">
            <p>
              <code>GET /api/oauth/authorize</code> runs in the member’s browser. If the client ID
              or callback URL is unknown, Taleshelf answers with <code>400 invalid_request</code>{' '}
              and never redirects to an unregistered address.
            </p>
            <Table
              head={['Parameter', 'Required', 'Value']}
              rows={[
                [<code key="p">response_type</code>, 'yes', <code key="v">code</code>],
                [<code key="p">client_id</code>, 'yes', 'Your client ID'],
                [<code key="p">redirect_uri</code>, 'yes', 'One of the registered callback URLs'],
                [
                  <code key="p">scope</code>,
                  'yes',
                  'Space-separated subset of the app’s registered scopes',
                ],
                [
                  <code key="p">code_challenge</code>,
                  'yes',
                  'Base64url SHA-256 of the verifier (43 characters)',
                ],
                [<code key="p">code_challenge_method</code>, 'yes', <code key="v">S256</code>],
                [
                  <code key="p">state</code>,
                  'recommended',
                  'Random value, up to 512 printable ASCII characters; returned unchanged',
                ],
              ]}
            />
            <p>
              At the callback, compare <code>state</code> with the stored value and <code>iss</code>{' '}
              with <code>{origin}</code> before you use the code.
            </p>
          </Section>

          <Section id="tokens" title="Tokens">
            <p>
              <code>POST /api/oauth/token</code> and <code>POST /api/oauth/revoke</code> accept{' '}
              <code>application/x-www-form-urlencoded</code> bodies and allow cross-origin calls
              without cookies.
            </p>
            <Table
              head={['Credential', 'Lifetime', 'Notes']}
              rows={[
                ['Authorization code', '2 minutes', 'Single use; reuse revokes the grant'],
                ['Access token', '10 minutes', 'Send as Bearer token'],
                [
                  'Refresh token',
                  'Until the grant ends',
                  'Rotates on every refresh; reuse of an old one revokes the grant',
                ],
                ['Grant', '30 days', 'Counted from the first code exchange'],
              ]}
            />
            <h3>Refresh</h3>
            <p>
              Store the new refresh token from every response and send refresh calls for one grant
              one at a time. Optionally narrow <code>scope</code> to a subset.
            </p>
            <DeveloperCode label="cURL · confidential client" code={refresh} />
            <h3>Revoke</h3>
            <p>
              Revoking an access or refresh token ends the whole grant. Use the same client
              authentication as for the token endpoint.
            </p>
            <DeveloperCode label="cURL · public client" code={revoke} />
          </Section>

          <Section id="personal" title="Personal access tokens">
            <p>
              For your own scripts and backups you don’t need an OAuth app. Create a personal access
              token under <Link href="/settings?section=developer">Settings → Developer</Link>. It
              reads only your own data, with the scopes you pick, and works on the same endpoints as
              an OAuth access token.
            </p>
            <DeveloperCode
              label="cURL"
              code={`curl ${origin}/api/v1/me/library?limit=100 \\
  -H "Authorization: Bearer fpat_…"`}
            />
            <Table
              head={['Property', 'Value']}
              rows={[
                ['Format', <code key="v">fpat_</code>],
                [
                  'Lifetime',
                  developerTokenLifetimes.join(', ') + ' days; tokens never live forever',
                ],
                ['Active tokens per account', String(developerTokenLimit)],
                ['Storage', 'Only a SHA-256 hash; the token is shown once'],
                ['Revocation', 'Immediate, in Settings → Developer'],
              ]}
            />
            <p>
              Tokens stop working when they expire, when you revoke them or while your account is
              suspended. Settings show when each token was last used (updated at most every five
              minutes). Never put a personal token into an app that other people use; register an
              OAuth app for that.
            </p>
          </Section>

          <Section id="endpoints" title="Endpoints">
            <p>
              Both endpoints derive the account from the access token. Query parameters such as a
              user ID are ignored.
            </p>
            <h3 className="developer-endpoint">
              <span>GET</span> /api/v1/me/library <code>library:read</code>
            </h3>
            <p>Library entries, most recently changed first.</p>
            <Table
              head={['Field', 'Type', 'Description']}
              rows={[
                [<code key="f">id</code>, 'UUID', 'Library entry'],
                [<code key="f">mediaId</code>, 'UUID', 'Movie or show; opens at /media/<id>'],
                [
                  <code key="f">status</code>,
                  'string',
                  'PLANNING, WATCHING, COMPLETED, ON_HOLD, DROPPED or REWATCHING',
                ],
                [<code key="f">rating</code>, 'number | null', '1–100'],
                [<code key="f">favorite</code>, 'boolean', 'Marked as favourite'],
                [<code key="f">updatedAt</code>, 'ISO 8601', 'Last change'],
              ]}
            />
            <DeveloperCode label="Response · 200" code={libraryResponse} />
            <h3 className="developer-endpoint">
              <span>GET</span> /api/v1/me/history <code>history:read</code>
            </h3>
            <p>Watch events, most recent first.</p>
            <DeveloperCode label="cURL" code={history} />
            <Table
              head={['Field', 'Type', 'Description']}
              rows={[
                [<code key="f">id</code>, 'UUID', 'Watch event'],
                [<code key="f">mediaId</code>, 'UUID', 'Movie or show'],
                [<code key="f">episodeId</code>, 'UUID | null', 'Episode; null for movies'],
                [<code key="f">watchedAt</code>, 'ISO 8601', 'When it was watched'],
                [
                  <code key="f">datePrecision</code>,
                  'string',
                  'DAY, MONTH or YEAR: how exact watchedAt is',
                ],
                [<code key="f">backfill</code>, 'boolean', 'Catch-up entry without a known date'],
              ]}
            />
            <DeveloperCode label="Response · 200" code={historyResponse} />
          </Section>

          <Section id="pagination" title="Pagination">
            <p>
              Responses contain <code>items</code> and <code>next_cursor</code>. Pass the cursor
              unchanged as <code>cursor</code> to get the next page; it is <code>null</code> on the
              last page. <code>limit</code> accepts 1–100 and defaults to 50.
            </p>
            <DeveloperCode label="JavaScript · all pages" code={pages} />
          </Section>

          <Section id="errors" title="Errors">
            <p>
              Machine endpoints answer with JSON such as{' '}
              <code>{'{ "error": "invalid_grant" }'}</code>. The authorization endpoint reports
              errors to the callback URL as <code>error</code> query parameter.
            </p>
            <Table
              head={['Error', 'Status', 'Meaning']}
              rows={[
                [
                  <code key="e">access_denied</code>,
                  'redirect',
                  'Member denied, or the account may not use this DEV app',
                ],
                [
                  <code key="e">invalid_scope</code>,
                  'redirect · 400',
                  'Scope not registered for the app or outside the grant',
                ],
                [
                  <code key="e">invalid_request</code>,
                  '400',
                  'Missing or malformed parameter, e.g. a bad cursor',
                ],
                [
                  <code key="e">invalid_client</code>,
                  '401',
                  'Unknown client, wrong secret or a secret sent by a public client',
                ],
                [
                  <code key="e">invalid_grant</code>,
                  '400',
                  'Code or refresh token expired, used, revoked or not matching the verifier',
                ],
                [
                  <code key="e">unsupported_grant_type</code>,
                  '400',
                  'Only authorization_code and refresh_token are supported',
                ],
                [
                  <code key="e">invalid_token</code>,
                  '401',
                  'Access token missing, expired or revoked: refresh it',
                ],
                [
                  <code key="e">insufficient_scope</code>,
                  '403',
                  'The grant lacks the scope this endpoint needs',
                ],
                [
                  <code key="e">rate_limit_exceeded</code>,
                  '429',
                  'Too many requests; wait for the Retry-After seconds',
                ],
              ]}
            />
          </Section>

          <Section id="limits" title="Limits">
            <Table
              head={['Limit', 'Value']}
              rows={[
                ['Apps per account', String(developerClientLimit)],
                ['Personal access tokens per account', String(developerTokenLimit)],
                ['Callback URLs per app', String(developerRedirectLimit)],
                ['Invited test accounts per DEV app', String(developerTesterLimit - 1)],
                ['Items per page', '1–100 (default 50)'],
                ['Requests to OAuth and API endpoints', '120 per minute per IP address'],
              ]}
            />
          </Section>

          <Section id="security" title="Security checklist">
            <ul className="developer-checklist">
              <li>Create a fresh verifier and state for every authorization attempt.</li>
              <li>
                Check <code>state</code> and <code>iss</code> at the callback before exchanging the
                code.
              </li>
              <li>
                Keep tokens out of URLs and logs. In browser apps, keep them in memory or in session
                storage rather than long-lived storage.
              </li>
              <li>Store client secrets only on your server, never in a browser or mobile app.</li>
              <li>Request only the scopes you use. Members see every scope you ask for.</li>
              <li>Revoke tokens when a member disconnects inside your app.</li>
            </ul>
          </Section>

          <Section id="data" title="Data scope">
            <p>
              The API covers the consenting member’s own tracking data and Taleshelf identifiers.
              Titles, images, TMDB IDs, provider data, private notes and other members’ data are not
              part of the API. Link to <code>{origin}/media/&lt;mediaId&gt;</code> to show a title
              in Taleshelf.
            </p>
            <p>
              Catalog metadata comes from TMDB under its own terms; apps that need it use their own
              TMDB access. Write access is not available.
            </p>
          </Section>
        </article>
      </div>
    </div>
  );
}
