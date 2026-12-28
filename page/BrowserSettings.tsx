import { useState, type ReactElement } from "react";
import { Button, SettingsPanel, SettingsRow, SettingsSection } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

const SESSIONS_ROUTE = "/settings/browser-sessions";
const TOO_OLD = "Update RightPlace to use this here.";

/** "Browser" in this Browser's settings window. What it opens belongs to RightPlace, and every
 *  Browser of the person shares it: one history, one set of sign-ins. */
export default function BrowserSettings({ ctx }: { ctx: AppletCtx }): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const { browserView, navigation } = ctx.sdk;
  const manageData = browserView?.manageData;
  const manageLogins = browserView?.logins?.manage;
  const openRoute = navigation?.setActiveRoute;

  const run = (work: Promise<unknown>) => {
    setError(null);
    work.catch(() => setError(TOO_OLD));
  };

  return (
    <SettingsPanel title="Browser" description="These settings are the same for all your Browsers." className="page-browser-settings">
      {error && <div className="page-browser-settings__error mb-4">{error}</div>}
      <SettingsSection title="Data">
        <SettingsRow className="page-browser-settings__data" label="History and sites" description="Pages you visited, cookies and site data.">
          <Button variant="outline" size="sm" disabled={!manageData} title={manageData ? undefined : TOO_OLD}
            onClick={() => manageData && run(manageData({ view: "history" }))}>Manage</Button>
        </SettingsRow>
        <SettingsRow className="page-browser-settings__import" label="Import from another browser" description="Bring what you have in Chrome, Edge, Brave, Arc or Firefox on this computer." last>
          <Button variant="outline" size="sm" disabled={!manageData} title={manageData ? undefined : TOO_OLD}
            onClick={() => manageData && run(manageData({ view: "import" }))}>Import</Button>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title="Sign-ins and agents">
        <SettingsRow className="page-browser-settings__logins" label="Saved logins" description="User names and passwords, kept on this computer only.">
          <Button variant="outline" size="sm" disabled={!manageLogins} title={manageLogins ? undefined : TOO_OLD}
            onClick={() => manageLogins && run(manageLogins())}>Manage</Button>
        </SettingsRow>
        <SettingsRow className="page-browser-settings__sessions" label="Private mode and agent access" description="Whether pages keep anything, and where agents may work." last>
          <Button variant="outline" size="sm" disabled={!openRoute} title={openRoute ? undefined : TOO_OLD}
            onClick={() => openRoute && run(Promise.resolve(openRoute(SESSIONS_ROUTE)))}>Open</Button>
        </SettingsRow>
      </SettingsSection>
    </SettingsPanel>
  );
}
